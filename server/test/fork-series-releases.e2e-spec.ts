import { randomUUID } from 'crypto';

import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { SeriesReleasesOverviewResponse, SeriesReleasesResponse } from '@bookorbit/types';

import * as schema from '../src/db/schema';
import { SeriesLicenseRepository } from '../src/modules/series-release/series-license.repository';
import { SeriesReleaseRepository } from '../src/modules/series-release/series-release.repository';
import {
  authHeader,
  closeMetadataWriteE2EContext,
  createLibraryWithFolder,
  createMetadataWriteE2EContext,
  type CreatedLibrary,
  type MetadataWriteE2EContext,
} from './e2e/metadata-write/metadata-write-harness';

const TIMEOUT_MS = 120_000;

/**
 * The release statuses as the server reports them: a tracked series nobody has worked on is not
 * started ("No date"), a Got it starts it and counts as a check ("Up to date"), volumes need a date,
 * and the check interval is a setting the reminders follow.
 */
describe('Fork: upcoming volume statuses (e2e)', () => {
  let ctx: MetadataWriteE2EContext;
  let library: CreatedLibrary;
  let seriesId: number;
  let newSeriesId: number;
  const runId = randomUUID().slice(0, 8);

  async function addSeries(name: string): Promise<number> {
    const [series] = await ctx.db
      .insert(schema.bookSeries)
      .values({ name: `${name} ${runId}`, normalizedName: `${name.toLowerCase()} ${runId}` })
      .returning();
    const [book] = await ctx.db
      .insert(schema.books)
      .values({ libraryId: library.libraryId, libraryFolderId: library.libraryFolderId, folderPath: `${library.folderPath}/${name}-1.cbz` })
      .returning({ id: schema.books.id });
    await ctx.db.insert(schema.bookMetadata).values({ bookId: book.id, title: `${name} 1` });
    await ctx.db.insert(schema.bookSeriesMemberships).values({ bookId: book.id, seriesId: series.id, seriesIndex: '1' });
    return series.id;
  }

  function call(method: 'GET' | 'PATCH' | 'POST', url: string, payload?: unknown) {
    return ctx.app.inject({ method, url: `/api/v1${url}`, headers: authHeader(ctx.adminToken), payload: payload as never });
  }

  async function overviewEntry(id: number) {
    const response = await call('GET', '/series-releases/overview');
    expect(response.statusCode).toBe(200);
    const body = response.json() as SeriesReleasesOverviewResponse;
    return { body, entry: body.series.find((entry) => entry.seriesId === id) };
  }

  beforeAll(async () => {
    ctx = await createMetadataWriteE2EContext();
    library = await createLibraryWithFolder(ctx, { name: `Release statuses e2e ${runId}`, mode: 'book_per_file' });
    seriesId = await addSeries('Tracked');
    newSeriesId = await addSeries('Untouched');
    // The setting is one row for the whole server: start from the default whatever ran before.
    await call('PATCH', '/series-releases/licensing', { checkEveryDays: 30 });
  }, TIMEOUT_MS);

  afterAll(async () => {
    if (ctx) {
      await call('PATCH', '/series-releases/licensing', { checkEveryDays: 30 });
      await closeMetadataWriteE2EContext(ctx);
    }
  });

  it(
    'starts tracking without a volume and reports the series as not started',
    async () => {
      for (const id of [seriesId, newSeriesId]) {
        const started = await call('PATCH', `/series/${id}/release-tracking`, { tracking: true });
        expect(started.statusCode).toBe(200);
        expect(started.json()).toMatchObject({ tracking: true, started: false });
      }

      const { body, entry } = await overviewEntry(seriesId);
      expect(body.checkEveryDays).toBe(30);
      expect(entry).toMatchObject({ started: false, releases: [] });
      expect(entry?.trackedSince).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    },
    TIMEOUT_MS,
  );

  it(
    'refuses a volume without a date, and a date cleared later',
    async () => {
      const undated = await call('POST', `/series/${seriesId}/releases`, { volume: 'Vol. 6' });
      expect(undated.statusCode).toBe(400);

      const dated = await call('POST', `/series/${seriesId}/releases`, { volume: 'Vol. 6', releaseDate: '2026-10-07' });
      expect(dated.statusCode).toBe(201);
      const cleared = await call('PATCH', `/series/${seriesId}/releases/${(dated.json() as { id: number }).id}`, { releaseDate: null });
      expect(cleared.statusCode).toBe(400);

      const { entry } = await overviewEntry(seriesId);
      expect(entry).toMatchObject({ started: false, releases: [{ volume: 'Vol. 6', releaseDate: '2026-10-07' }] });
    },
    TIMEOUT_MS,
  );

  it(
    'closes a volume on Got it without opening a next one, and starts the series',
    async () => {
      const { entry } = await overviewEntry(seriesId);
      const releaseId = entry!.releases[0].id;

      const collected = await call('POST', `/series/${seriesId}/releases/${releaseId}/collect`);
      expect(collected.statusCode).toBe(200);
      expect(collected.json()).toMatchObject({ collected: { status: 'collected' }, next: null });

      const after = await overviewEntry(seriesId);
      expect(after.entry).toMatchObject({ started: true, releases: [] });
      const page = (await call('GET', `/series/${seriesId}/releases`)).json() as SeriesReleasesResponse;
      expect(page.tracking).toMatchObject({ tracking: true, started: true });
      expect(page.checkEveryDays).toBe(30);
    },
    TIMEOUT_MS,
  );

  it(
    'renames a volume over a dateless leftover, and keeps a cover reminder per volume',
    async () => {
      const coversId = await addSeries('Covers');
      await call('PATCH', `/series/${coversId}/release-tracking`, { tracking: true });
      const [leftover] = await ctx.db.insert(schema.seriesReleases).values({ seriesId: coversId, volume: 'Vol. 8', releaseDate: null }).returning();
      const created = await call('POST', `/series/${coversId}/releases`, { volume: 'Vol 8', releaseDate: '2027-02-01', coverCheckDays: 14 });
      expect(created.statusCode).toBe(201);
      const volume = created.json() as { id: number; coverCheckDays: number; coverCheckedAt: string };
      expect(volume.coverCheckDays).toBe(14);
      expect(volume.coverCheckedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      const renamed = await call('PATCH', `/series/${coversId}/releases/${volume.id}`, {
        volume: 'Vol. 8',
        releaseDate: '2027-02-01',
        coverCheckDays: 14,
      });
      expect(renamed.statusCode).toBe(200);
      const rows = await ctx.db.select().from(schema.seriesReleases).where(eq(schema.seriesReleases.id, leftover.id));
      expect(rows).toEqual([]);

      const other = await call('POST', `/series/${coversId}/releases`, { volume: 'Vol. 9', releaseDate: '2027-05-01' });
      const clash = await call('PATCH', `/series/${coversId}/releases/${(other.json() as { id: number }).id}`, { volume: 'Vol. 8' });
      expect(clash.statusCode).toBe(409);
      expect(clash.json()).toMatchObject({ message: 'Vol. 8 is already an upcoming volume of this series' });

      await ctx.db.update(schema.seriesReleases).set({ coverCheckedAt: '2026-01-01' }).where(eq(schema.seriesReleases.id, volume.id));
      const checked = await call('PATCH', `/series/${coversId}/releases/${volume.id}`, { coverCheckedToday: true });
      expect(checked.statusCode).toBe(200);
      expect((checked.json() as { coverCheckedAt: string }).coverCheckedAt).not.toBe('2026-01-01');
      expect((await call('PATCH', `/series/${coversId}/releases/${volume.id}`, { coverCheckDays: 0 })).statusCode).toBe(400);

      // Due once its own wait has run out; notified once, then again only after its own days.
      await ctx.db
        .update(schema.seriesReleases)
        .set({ coverCheckedAt: '2026-01-01', coverNotifiedAt: null })
        .where(eq(schema.seriesReleases.id, volume.id));
      const repo = ctx.app.get(SeriesReleaseRepository);
      expect((await repo.listCoverChecksDueForNotification('2026-01-14')).map((row) => row.id)).not.toContain(volume.id);
      expect((await repo.listCoverChecksDueForNotification('2026-01-15')).map((row) => row.id)).toContain(volume.id);
      await repo.setCoverNotified([volume.id], '2026-01-15');
      expect((await repo.listCoverChecksDueForNotification('2026-01-20')).map((row) => row.id)).not.toContain(volume.id);
      expect((await repo.listCoverChecksDueForNotification('2026-01-29')).map((row) => row.id)).toContain(volume.id);
      await ctx.db.update(schema.seriesReleases).set({ cover: 'https://img.example/8.jpg' }).where(eq(schema.seriesReleases.id, volume.id));
      expect((await repo.listCoverChecksDueForNotification('2026-03-01')).map((row) => row.id)).not.toContain(volume.id);
      await ctx.db.update(schema.seriesReleases).set({ cover: null }).where(eq(schema.seriesReleases.id, volume.id));

      const { entry } = await overviewEntry(coversId);
      expect(entry?.releases.find((release) => release.id === volume.id)).toMatchObject({ coverCheckDays: 14 });
    },
    TIMEOUT_MS,
  );

  it(
    'stops tracking only the untouched series a licensing check had tracked once they are no longer licensed',
    async () => {
      const licenses = ctx.app.get(SeriesLicenseRepository);
      const autoAt = new Date('2026-11-28T12:00:00Z');
      async function series(
        name: string,
        tracking: Partial<typeof schema.seriesReleaseTracking.$inferInsert>,
        license: Partial<typeof schema.seriesLicenses.$inferInsert>,
      ) {
        const id = await addSeries(name);
        await ctx.db.insert(schema.seriesReleaseTracking).values({ seriesId: id, autoAdded: true, ...tracking });
        await ctx.db.insert(schema.seriesLicenses).values({ seriesId: id, licensed: false, autoTrackedAt: autoAt, ...license });
        return id;
      }
      const untouched = await series('Unlicensed now', {}, {});
      const byHand = await series('Tracked by hand', { autoAdded: false }, {});
      const checked = await series('Checked once', { checkedAt: '2026-12-01' }, {});
      const linked = await series('Has a store link', { storeUrl: 'https://store.example/x' }, {});
      const stillLicensed = await series('Still licensed', {}, { licensed: true });
      const forced = await series('Override always', {}, { override: 'always' });
      const refused = await series('Override never', {}, { licensed: true, override: 'never' });
      const withVolume = await series('Had a volume', {}, {});
      await ctx.db.insert(schema.seriesReleases).values({ seriesId: withVolume, volume: 'Vol. 1', releaseDate: '2026-01-01', status: 'collected' });

      const ids = (await licenses.listAutoUntrackCandidates()).map((row) => row.seriesId);
      expect(ids).toEqual(expect.arrayContaining([untouched, refused]));
      for (const kept of [byHand, checked, linked, stillLicensed, forced, withVolume]) expect(ids).not.toContain(kept);

      await licenses.autoUntrack([untouched, refused]);
      const left = await ctx.db.select({ id: schema.seriesReleaseTracking.seriesId }).from(schema.seriesReleaseTracking);
      expect(left.map((row) => row.id)).not.toContain(untouched);
      expect(left.map((row) => row.id)).toContain(byHand);
      const [license] = await ctx.db.select().from(schema.seriesLicenses).where(eq(schema.seriesLicenses.seriesId, untouched));
      expect(license.autoTrackedAt).toBeNull();
    },
    TIMEOUT_MS,
  );

  it(
    'keeps the check interval setting, refuses one out of range, and reminds only started series',
    async () => {
      const saved = await call('PATCH', '/series-releases/licensing', { checkEveryDays: 10 });
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toMatchObject({ settings: { checkEveryDays: 10 } });
      expect((await call('PATCH', '/series-releases/licensing', { checkEveryDays: 0 })).statusCode).toBe(400);
      expect((await overviewEntry(seriesId)).body.checkEveryDays).toBe(10);

      // Both series were last looked at long ago; only the started one is due for a reminder.
      await ctx.db.update(schema.seriesReleaseTracking).set({ checkedAt: '2026-01-01' }).where(eq(schema.seriesReleaseTracking.seriesId, seriesId));
      await ctx.db
        .update(schema.seriesReleaseTracking)
        .set({ createdAt: new Date('2026-01-01T00:00:00Z') })
        .where(eq(schema.seriesReleaseTracking.seriesId, newSeriesId));
      const due = await ctx.app.get(SeriesReleaseRepository).listCheckDueForNotification('2026-06-01');
      const ids = due.map((row) => row.seriesId);
      expect(ids).toContain(seriesId);
      expect(ids).not.toContain(newSeriesId);
    },
    TIMEOUT_MS,
  );
});
