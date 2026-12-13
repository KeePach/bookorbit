import { PassThrough } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SeriesLicensingProgress } from '@bookorbit/types';

// The download is zstd; a pass-through stands in for the decompressor (not every Node has zstd).
vi.mock('node:zlib', () => ({ createZstdDecompress: () => new PassThrough() }));

import { SeriesLicenseService } from './series-license.service';

const LIST = [
  JSON.stringify({ id: '10', is_licensed: true, title: 'Aria', publishers: [{ name: 'Yen Press', type: 'English' }] }),
  JSON.stringify({ id: '11', is_licensed: false, title: 'Other' }),
  JSON.stringify({ id: '12', is_licensed: true, title: 'Beta' }),
].join('\n');

function makeService() {
  const seen: SeriesLicensingProgress[] = [];
  const holder: { service?: SeriesLicenseService } = {};
  const snapshot = async () => {
    const progress = (await holder.service!.overview()).status.progress;
    if (progress) seen.push({ ...progress });
  };
  const licenseRepo = {
    getSettings: vi.fn().mockResolvedValue({ libraryIds: [1], checkEveryDays: 30 }),
    listCandidates: vi.fn().mockResolvedValue([
      { seriesId: 1, name: 'Aria' },
      { seriesId: 2, name: 'Beta' },
    ]),
    listMangabakaIds: vi.fn().mockResolvedValue(new Map()),
    upsertMatches: vi.fn(async (matches: unknown[], _at: Date, onSaved?: (saved: number) => void) => {
      await snapshot();
      onSaved?.(matches.length);
      await snapshot();
    }),
    listAutoTrackCandidates: vi.fn(async () => {
      await snapshot();
      return [{ seriesId: 1 }, { seriesId: 2 }];
    }),
    markAutoTracked: vi.fn(async () => snapshot()),
    listAutoUntrackCandidates: vi.fn().mockResolvedValue([{ seriesId: 9 }]),
    autoUntrack: vi.fn().mockResolvedValue(undefined),
    saveRunResult: vi.fn().mockResolvedValue(undefined),
  };
  const releaseRepo = { findTracking: vi.fn().mockResolvedValue(null), upsertTracking: vi.fn().mockResolvedValue({}) };
  const service = new SeriesLicenseService(licenseRepo as never, releaseRepo as never, {} as never, {} as never);
  holder.service = service;
  return { service, licenseRepo, seen, snapshot };
}

/** Runs a check to the end; the run itself goes on in the background. */
async function runToEnd(service: SeriesLicenseService, licenseRepo: ReturnType<typeof makeService>['licenseRepo']) {
  await service.startRun();
  await vi.waitFor(() => expect(licenseRepo.saveRunResult).toHaveBeenCalled());
}

describe('SeriesLicenseService progress', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports the download in bytes of the announced size, then saving and tracking counts', async () => {
    const { service, licenseRepo, seen } = makeService();
    const body = new TextEncoder().encode(LIST);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { headers: { 'content-length': String(body.length) } })));

    await runToEnd(service, licenseRepo);

    expect(seen[0]).toMatchObject({ phase: 'save', downloadedBytes: body.length, totalBytes: body.length, linesRead: 3, checked: 0, checkTotal: 2 });
    expect(seen[1]).toMatchObject({ phase: 'save', checked: 2, checkTotal: 2 });
    expect(seen[2]).toMatchObject({ phase: 'save' });
    expect(seen.at(-1)).toMatchObject({ phase: 'track', checked: 2, checkTotal: 2 });
    expect(licenseRepo.saveRunResult).toHaveBeenCalledWith(expect.objectContaining({ lastRunSeries: 2, lastRunLicensed: 2, lastRunError: null }));
    expect((await service.overview()).status).toMatchObject({ running: false, progress: null });
  });

  it('stops tracking the untouched series it had tracked that are no longer licensed, and marks the ones it starts', async () => {
    const { service, licenseRepo } = makeService();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new TextEncoder().encode(LIST))));

    await runToEnd(service, licenseRepo);

    expect(licenseRepo.autoUntrack).toHaveBeenCalledWith([9]);
    const releaseRepo = (service as unknown as { releaseRepo: { upsertTracking: ReturnType<typeof vi.fn> } }).releaseRepo;
    expect(releaseRepo.upsertTracking).toHaveBeenCalledWith(1, { autoAdded: true });
  });

  it('leaves the size unknown when MangaBaka does not say it', async () => {
    const { service, licenseRepo, seen } = makeService();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new TextEncoder().encode(LIST))));

    await runToEnd(service, licenseRepo);

    expect(seen[0]).toMatchObject({ totalBytes: null, downloadedBytes: LIST.length });
  });

  it('shows the download as it happens', async () => {
    const { service, licenseRepo, snapshot, seen } = makeService();
    const half = LIST.length >> 1;
    let push!: (text: string | null) => void;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        push = (text) => (text === null ? controller.close() : controller.enqueue(new TextEncoder().encode(text)));
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { headers: { 'content-length': String(LIST.length) } })));

    await service.startRun();
    push(LIST.slice(0, half));
    await vi.waitFor(async () => {
      await snapshot();
      expect(seen.at(-1)).toMatchObject({ phase: 'download', downloadedBytes: half, totalBytes: LIST.length });
    });
    push(LIST.slice(half));
    push(null);
    await vi.waitFor(() => expect(licenseRepo.saveRunResult).toHaveBeenCalled());
  });
});
