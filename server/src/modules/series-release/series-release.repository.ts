import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, exists, inArray, isNotNull, isNull, lte, notExists, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { ContentFilterRules, SeriesReleaseStatus } from '@bookorbit/types';

import { buildContentFilterClauses } from '../../common/utils/content-filter-sql.utils';
import { isUniqueViolation } from '../../common/utils/db-error.utils';
import { seriesIndexOrderBy } from '../../common/utils/series-index-sql.utils';
import { DB } from '../../db';
import * as schema from '../../db/schema';
import {
  bookMetadata,
  bookSeries,
  bookSeriesMemberships,
  books,
  seriesLicenses,
  seriesReleases,
  seriesReleaseTracking,
  type NewSeriesRelease,
  type SeriesReleaseRow,
  type SeriesReleaseTrackingRow,
} from '../../db/schema';

type Db = NodePgDatabase<typeof schema>;

export interface OpenReleaseRow {
  id: number;
  seriesId: number;
  volume: string;
  releaseDate: string | null;
  note: string | null;
  hasCover: boolean;
  coverCheckDays: number | null;
  coverCheckedAt: string | null;
  updatedAt: Date;
}

export interface SeriesFacts {
  libraryIds: number[];
  coverBookId: number | null;
  licensed: boolean | null;
}

export type SeriesReleaseInsert = Pick<NewSeriesRelease, 'seriesId' | 'volume' | 'releaseDate' | 'note' | 'cover' | 'createdBy'> &
  Partial<Pick<NewSeriesRelease, 'coverCheckDays' | 'coverCheckedAt'>>;
export type SeriesReleasePatch = Partial<
  Pick<NewSeriesRelease, 'volume' | 'releaseDate' | 'note' | 'cover' | 'status' | 'coverCheckDays' | 'coverCheckedAt'>
>;
export type SeriesReleaseTrackingPatch = Partial<Pick<SeriesReleaseTrackingRow, 'finished' | 'checkedAt' | 'storeUrl' | 'autoAdded'>>;

export interface TrackedSeriesRow {
  seriesId: number;
  name: string;
  finished: boolean;
  checkedAt: string | null;
  storeUrl: string | null;
  createdAt: Date;
  /** A volume of the series was marked Got it (or skipped) at some point. */
  hasHistory: boolean;
}

export interface DueReleaseRow {
  id: number;
  seriesId: number;
  seriesName: string;
  volume: string;
  releaseDate: string;
  notifiedStage: 'soon' | 'today' | null;
}

export interface CoverCheckDueRow {
  id: number;
  seriesId: number;
  seriesName: string;
  volume: string;
}

export interface CheckDueSeriesRow {
  seriesId: number;
  seriesName: string;
}

@Injectable()
export class SeriesReleaseRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Every tracked series with at least one book the caller can see, by name. The content filter
   * runs inside the visibility check, so a series whose books are all filtered away stays hidden.
   */
  listTracked(libraryIds: number[], contentFilters?: ContentFilterRules): Promise<TrackedSeriesRow[]> {
    const filterClauses = contentFilters ? buildContentFilterClauses(contentFilters, this.db) : [];
    return this.db
      .select({
        seriesId: seriesReleaseTracking.seriesId,
        name: bookSeries.name,
        finished: seriesReleaseTracking.finished,
        checkedAt: seriesReleaseTracking.checkedAt,
        storeUrl: seriesReleaseTracking.storeUrl,
        createdAt: seriesReleaseTracking.createdAt,
        hasHistory: sql<boolean>`${this.historyExists(seriesReleaseTracking.seriesId)}`,
      })
      .from(seriesReleaseTracking)
      .innerJoin(bookSeries, eq(bookSeries.id, seriesReleaseTracking.seriesId))
      .where(
        exists(
          this.db
            .select({ one: sql`1` })
            .from(bookSeriesMemberships)
            .innerJoin(books, eq(books.id, bookSeriesMemberships.bookId))
            .where(and(eq(bookSeriesMemberships.seriesId, seriesReleaseTracking.seriesId), inArray(books.libraryId, libraryIds), ...filterClauses)),
        ),
      )
      .orderBy(asc(bookSeries.name));
  }

  /**
   * The upcoming volumes of several series in one query; nearest date first within each.
   * Covers stay behind (they can be large data URLs): only whether one exists comes along.
   */
  listOpenForSeries(seriesIds: number[]): Promise<OpenReleaseRow[]> {
    if (seriesIds.length === 0) return Promise.resolve([]);
    return this.db
      .select({
        id: seriesReleases.id,
        seriesId: seriesReleases.seriesId,
        volume: seriesReleases.volume,
        releaseDate: seriesReleases.releaseDate,
        note: seriesReleases.note,
        hasCover: sql<boolean>`${seriesReleases.cover} is not null`,
        coverCheckDays: seriesReleases.coverCheckDays,
        coverCheckedAt: seriesReleases.coverCheckedAt,
        updatedAt: seriesReleases.updatedAt,
      })
      .from(seriesReleases)
      .where(and(inArray(seriesReleases.seriesId, seriesIds), eq(seriesReleases.status, 'upcoming')))
      .orderBy(sql`${seriesReleases.releaseDate} asc nulls last`, asc(seriesReleases.id));
  }

  /**
   * For the browse page: which of the caller's libraries hold each series, the latest volume
   * they own (its cover stands in for releases without one) and the licensing verdict.
   */
  async listSeriesFacts(seriesIds: number[], libraryIds: number[], contentFilters?: ContentFilterRules): Promise<Map<number, SeriesFacts>> {
    const facts = new Map<number, SeriesFacts>();
    if (seriesIds.length === 0 || libraryIds.length === 0) return facts;
    const filterClauses = contentFilters ? buildContentFilterClauses(contentFilters, this.db) : [];
    const [volumes, licenses] = await Promise.all([
      this.db
        .select({
          seriesId: bookSeriesMemberships.seriesId,
          bookId: books.id,
          libraryId: books.libraryId,
          hasCover: sql<boolean>`${bookMetadata.coverSource} is not null`,
        })
        .from(bookSeriesMemberships)
        .innerJoin(books, eq(books.id, bookSeriesMemberships.bookId))
        .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
        .where(and(inArray(bookSeriesMemberships.seriesId, seriesIds), inArray(books.libraryId, libraryIds), ...filterClauses))
        .orderBy(
          bookSeriesMemberships.seriesId,
          ...seriesIndexOrderBy(bookSeriesMemberships.seriesIndex, bookSeriesMemberships.seriesUnit, bookSeriesMemberships.seriesVolumeIndex, 'DESC'),
          desc(books.addedAt),
        ),
      this.db
        .select({ seriesId: seriesLicenses.seriesId, licensed: seriesLicenses.licensed, override: seriesLicenses.override })
        .from(seriesLicenses)
        .where(inArray(seriesLicenses.seriesId, seriesIds)),
    ]);
    for (const row of volumes) {
      const entry = facts.get(row.seriesId) ?? { libraryIds: [], coverBookId: null, licensed: null };
      if (!entry.libraryIds.includes(row.libraryId)) entry.libraryIds.push(row.libraryId);
      // Rows come latest volume first, so the first one with a cover wins.
      if (entry.coverBookId === null && row.hasCover) entry.coverBookId = row.bookId;
      facts.set(row.seriesId, entry);
    }
    for (const row of licenses) {
      const entry = facts.get(row.seriesId);
      if (!entry) continue;
      entry.licensed = row.override ? row.override === 'always' : row.licensed;
    }
    return facts;
  }

  /** One release's stored cover and the series it belongs to, for the visibility check. */
  async findCover(id: number): Promise<{ seriesId: number; cover: string | null; updatedAt: Date } | null> {
    const [row] = await this.db
      .select({ seriesId: seriesReleases.seriesId, cover: seriesReleases.cover, updatedAt: seriesReleases.updatedAt })
      .from(seriesReleases)
      .where(eq(seriesReleases.id, id))
      .limit(1);
    return row ?? null;
  }

  /** `exists (...)`: the series has a volume that was marked Got it or skipped. */
  private historyExists(seriesId: typeof seriesReleaseTracking.seriesId) {
    return sql`exists (select 1 from ${seriesReleases} where ${seriesReleases.seriesId} = ${seriesId} and ${seriesReleases.status} in ('collected', 'skipped'))`;
  }

  /** Whether a volume of the series was ever marked Got it (or skipped). */
  async hasHistory(seriesId: number): Promise<boolean> {
    const [row] = await this.db
      .select({ one: sql`1` })
      .from(seriesReleases)
      .where(and(eq(seriesReleases.seriesId, seriesId), inArray(seriesReleases.status, ['collected', 'skipped'])))
      .limit(1);
    return row !== undefined;
  }

  async findTracking(seriesId: number): Promise<SeriesReleaseTrackingRow | null> {
    const [row] = await this.db.select().from(seriesReleaseTracking).where(eq(seriesReleaseTracking.seriesId, seriesId)).limit(1);
    return row ?? null;
  }

  /** Starts following the series, or changes how it is followed. */
  async upsertTracking(seriesId: number, patch: SeriesReleaseTrackingPatch): Promise<SeriesReleaseTrackingRow> {
    const [row] = await this.db
      .insert(seriesReleaseTracking)
      .values({ seriesId, ...patch })
      .onConflictDoUpdate({ target: seriesReleaseTracking.seriesId, set: { ...patch, updatedAt: new Date() } })
      .returning();
    return row;
  }

  /** Stops following the series and drops its upcoming volumes; volumes already collected stay as history. */
  async stopTracking(seriesId: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(seriesReleases).where(and(eq(seriesReleases.seriesId, seriesId), eq(seriesReleases.status, 'upcoming')));
      await tx.delete(seriesReleaseTracking).where(eq(seriesReleaseTracking.seriesId, seriesId));
    });
  }

  /** Nearest date first, volumes without a date last. */
  listByStatus(seriesId: number, status: SeriesReleaseStatus): Promise<SeriesReleaseRow[]> {
    return this.db
      .select()
      .from(seriesReleases)
      .where(and(eq(seriesReleases.seriesId, seriesId), eq(seriesReleases.status, status)))
      .orderBy(sql`${seriesReleases.releaseDate} asc nulls last`, asc(seriesReleases.id));
  }

  async findById(seriesId: number, id: number): Promise<SeriesReleaseRow | null> {
    const [row] = await this.db
      .select()
      .from(seriesReleases)
      .where(and(eq(seriesReleases.seriesId, seriesId), eq(seriesReleases.id, id)))
      .limit(1);
    return row ?? null;
  }

  /** The series' upcoming volume with exactly this label, if any. */
  async findOpenByVolume(seriesId: number, volume: string): Promise<SeriesReleaseRow | null> {
    const [row] = await this.db
      .select()
      .from(seriesReleases)
      .where(and(eq(seriesReleases.seriesId, seriesId), eq(seriesReleases.status, 'upcoming'), eq(seriesReleases.volume, volume)))
      .limit(1);
    return row ?? null;
  }

  async countByStatus(seriesId: number, status: SeriesReleaseStatus): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(seriesReleases)
      .where(and(eq(seriesReleases.seriesId, seriesId), eq(seriesReleases.status, status)));
    return row?.total ?? 0;
  }

  /** Null when the series already has an upcoming volume with this label. */
  async insert(values: SeriesReleaseInsert): Promise<SeriesReleaseRow | null> {
    const [row] = await this.db.insert(seriesReleases).values(values).onConflictDoNothing().returning();
    return row ?? null;
  }

  /** Null when the entry is gone, or `conflict` when the new label is taken by another upcoming volume. */
  async update(seriesId: number, id: number, patch: SeriesReleasePatch): Promise<SeriesReleaseRow | null | 'conflict'> {
    try {
      // A changed date re-arms the reminders, so the moved volume is announced again.
      const resolved = 'releaseDate' in patch ? { ...patch, notifiedStage: null } : patch;
      const [row] = await this.db
        .update(seriesReleases)
        .set(resolved)
        .where(and(eq(seriesReleases.seriesId, seriesId), eq(seriesReleases.id, id)))
        .returning();
      return row ?? null;
    } catch (error) {
      if (isUniqueViolation(error)) return 'conflict';
      throw error;
    }
  }

  async delete(seriesId: number, id: number): Promise<boolean> {
    const deleted = await this.db
      .delete(seriesReleases)
      .where(and(eq(seriesReleases.seriesId, seriesId), eq(seriesReleases.id, id)))
      .returning({ id: seriesReleases.id });
    return deleted.length > 0;
  }

  /**
   * Marks an upcoming volume as collected and, when asked, opens the next one with no date yet, in
   * one step so a failure cannot leave the series with neither.
   */
  async collect(
    seriesId: number,
    id: number,
    next: Omit<SeriesReleaseInsert, 'seriesId'> | null,
  ): Promise<{ collected: SeriesReleaseRow; next: SeriesReleaseRow | null } | null> {
    return this.db.transaction(async (tx) => {
      const [collected] = await tx
        .update(seriesReleases)
        .set({ status: 'collected' })
        .where(and(eq(seriesReleases.seriesId, seriesId), eq(seriesReleases.id, id), eq(seriesReleases.status, 'upcoming')))
        .returning();
      if (!collected) return null;
      if (!next) return { collected, next: null };
      const [opened] = await tx
        .insert(seriesReleases)
        .values({ ...next, seriesId })
        .onConflictDoNothing()
        .returning();
      return { collected, next: opened ?? null };
    });
  }

  /** Upcoming dated volumes inside the reminder window that have not had their "out" reminder yet. */
  listDueForNotification(horizon: string): Promise<DueReleaseRow[]> {
    return this.db
      .select({
        id: seriesReleases.id,
        seriesId: seriesReleases.seriesId,
        seriesName: bookSeries.name,
        volume: seriesReleases.volume,
        releaseDate: sql<string>`${seriesReleases.releaseDate}`,
        notifiedStage: seriesReleases.notifiedStage,
      })
      .from(seriesReleases)
      .innerJoin(bookSeries, eq(bookSeries.id, seriesReleases.seriesId))
      .where(
        and(
          eq(seriesReleases.status, 'upcoming'),
          isNotNull(seriesReleases.releaseDate),
          lte(seriesReleases.releaseDate, horizon),
          sql`${seriesReleases.notifiedStage} is distinct from 'today'`,
        ),
      )
      .orderBy(asc(seriesReleases.releaseDate), asc(seriesReleases.id));
  }

  /** The libraries whose users should hear about a series, via the books it already has there. */
  listLibrariesForSeries(seriesIds: number[]): Promise<{ seriesId: number; libraryId: number }[]> {
    if (seriesIds.length === 0) return Promise.resolve([]);
    return this.db
      .selectDistinct({ seriesId: bookSeriesMemberships.seriesId, libraryId: books.libraryId })
      .from(bookSeriesMemberships)
      .innerJoin(books, eq(books.id, bookSeriesMemberships.bookId))
      .where(inArray(bookSeriesMemberships.seriesId, seriesIds));
  }

  /**
   * Tracked, unfinished, started series (a volume was marked Got it, or someone marked it checked)
   * with no dated upcoming volume, whose last check, and the last reminder about it, are both at
   * least a check interval old. A series nobody has worked on yet is "No date", not due.
   */
  listCheckDueForNotification(cutoff: string): Promise<CheckDueSeriesRow[]> {
    return this.db
      .select({ seriesId: seriesReleaseTracking.seriesId, seriesName: bookSeries.name })
      .from(seriesReleaseTracking)
      .innerJoin(bookSeries, eq(bookSeries.id, seriesReleaseTracking.seriesId))
      .where(
        and(
          eq(seriesReleaseTracking.finished, false),
          sql`(${seriesReleaseTracking.checkedAt} is not null or ${this.historyExists(seriesReleaseTracking.seriesId)})`,
          sql`coalesce(${seriesReleaseTracking.checkedAt}, date(${seriesReleaseTracking.createdAt})) <= ${cutoff}`,
          sql`(${seriesReleaseTracking.checkNotifiedAt} is null or ${seriesReleaseTracking.checkNotifiedAt} <= ${cutoff})`,
          notExists(
            this.db
              .select({ one: sql`1` })
              .from(seriesReleases)
              .where(
                and(
                  eq(seriesReleases.seriesId, seriesReleaseTracking.seriesId),
                  eq(seriesReleases.status, 'upcoming'),
                  isNotNull(seriesReleases.releaseDate),
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(bookSeries.name));
  }

  /**
   * Upcoming volumes without a cover whose own "look for a cover" wait has run out, and that have not
   * been notified since: not this time it fell due, and not within their own number of days.
   */
  listCoverChecksDueForNotification(today: string): Promise<CoverCheckDueRow[]> {
    const dueOn = sql`(coalesce(${seriesReleases.coverCheckedAt}, ${seriesReleases.createdAt}::date) + ${seriesReleases.coverCheckDays})`;
    return this.db
      .select({ id: seriesReleases.id, seriesId: seriesReleases.seriesId, seriesName: bookSeries.name, volume: seriesReleases.volume })
      .from(seriesReleases)
      .innerJoin(bookSeries, eq(bookSeries.id, seriesReleases.seriesId))
      .where(
        and(
          eq(seriesReleases.status, 'upcoming'),
          isNull(seriesReleases.cover),
          isNotNull(seriesReleases.coverCheckDays),
          sql`${dueOn} <= ${today}::date`,
          sql`(${seriesReleases.coverNotifiedAt} is null or ${seriesReleases.coverNotifiedAt} < ${dueOn} or ${seriesReleases.coverNotifiedAt} + ${seriesReleases.coverCheckDays} <= ${today}::date)`,
        ),
      )
      .orderBy(asc(bookSeries.name), asc(seriesReleases.id));
  }

  async setCoverNotified(ids: number[], day: string): Promise<void> {
    if (ids.length === 0) return;
    await this.db.update(seriesReleases).set({ coverNotifiedAt: day }).where(inArray(seriesReleases.id, ids));
  }

  async setNotifiedStage(id: number, stage: 'soon' | 'today'): Promise<void> {
    await this.db.update(seriesReleases).set({ notifiedStage: stage }).where(eq(seriesReleases.id, id));
  }

  async setCheckNotified(seriesIds: number[], day: string): Promise<void> {
    if (seriesIds.length === 0) return;
    await this.db.update(seriesReleaseTracking).set({ checkNotifiedAt: day }).where(inArray(seriesReleaseTracking.seriesId, seriesIds));
  }
}
