import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { EMPTY_CONTENT_FILTER_RULES } from '@bookorbit/types';

import type { RequestUser } from '../../common/types/request-user';
import type { SeriesReleaseRow, SeriesReleaseTrackingRow } from '../../db/schema';
import type { CreateSeriesReleaseDto } from './dto/create-series-release.dto';
import { SeriesReleaseService, toSeriesRelease, toSeriesReleaseTracking } from './series-release.service';

const NOW = new Date('2026-11-14T12:00:00.000Z');

function makeUser(overrides?: Partial<RequestUser>): RequestUser {
  return {
    id: 7,
    username: 'reader',
    name: 'Reader',
    email: null,
    active: true,
    isSuperuser: false,
    isDefaultPassword: false,
    tokenVersion: 1,
    settings: {},
    avatarUrl: null,
    provisioningMethod: 'local',
    permissions: [],
    contentFilters: EMPTY_CONTENT_FILTER_RULES,
    ...overrides,
  };
}

function makeRow(overrides?: Partial<SeriesReleaseRow>): SeriesReleaseRow {
  return {
    id: 1,
    seriesId: 3,
    volume: '6',
    releaseDate: '2026-12-19',
    note: null,
    cover: null,
    coverCheckDays: null,
    coverCheckedAt: null,
    status: 'upcoming',
    notifiedStage: null,
    createdBy: 7,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeTrackingRow(overrides?: Partial<SeriesReleaseTrackingRow>): SeriesReleaseTrackingRow {
  return { seriesId: 3, finished: false, checkedAt: null, checkNotifiedAt: null, storeUrl: null, createdAt: NOW, updatedAt: NOW, ...overrides };
}

/** The series is visible in libraries 1 and 2; only library 1 is editable unless stated. */
function makeService(options: { visible?: number[]; editable?: number[]; seriesLibraries?: number[] } = {}) {
  const { visible = [1, 2], editable = [1], seriesLibraries = [1] } = options;
  const releaseRepo = {
    findTracking: vi.fn().mockResolvedValue(null),
    upsertTracking: vi.fn().mockImplementation((seriesId: number, patch: object) => Promise.resolve(makeTrackingRow({ seriesId, ...patch }))),
    stopTracking: vi.fn().mockResolvedValue(undefined),
    listByStatus: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue(makeRow()),
    countByStatus: vi.fn().mockResolvedValue(0),
    insert: vi.fn().mockImplementation((values: object) => Promise.resolve(makeRow(values))),
    update: vi.fn().mockResolvedValue(makeRow()),
    delete: vi.fn().mockResolvedValue(true),
    collect: vi.fn(),
    listTracked: vi.fn().mockResolvedValue([]),
    listOpenForSeries: vi.fn().mockResolvedValue([]),
    listSeriesFacts: vi.fn().mockResolvedValue(new Map()),
    findCover: vi.fn().mockResolvedValue(null),
    hasHistory: vi.fn().mockResolvedValue(false),
    findOpenByVolume: vi.fn().mockResolvedValue(null),
  };
  const seriesRepo = {
    // Series 3 lives in `seriesLibraries`; every other id does not exist.
    findDetail: vi
      .fn()
      .mockImplementation((params: { seriesId: number; libraryIds: number[] }) =>
        Promise.resolve(params.seriesId === 3 && params.libraryIds.some((id) => seriesLibraries.includes(id)) ? { id: 3 } : null),
      ),
  };
  const libraryService = {
    findAccessibleLibraryIds: vi.fn().mockResolvedValue(visible),
    findEditableLibraryIds: vi.fn().mockResolvedValue(editable),
  };
  const licenseRepo = { findForSeries: vi.fn().mockResolvedValue(null), getCheckEveryDays: vi.fn().mockResolvedValue(30) };
  const service = new SeriesReleaseService(releaseRepo as never, seriesRepo as never, libraryService as never, licenseRepo as never);
  return { service, releaseRepo, seriesRepo, libraryService, licenseRepo };
}

function createDto(overrides?: Partial<CreateSeriesReleaseDto>): CreateSeriesReleaseDto {
  return { volume: '6', releaseDate: '2026-12-19', ...overrides } as CreateSeriesReleaseDto;
}

describe('SeriesReleaseService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 14, 12, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('get', () => {
    it('returns the tracking state, the upcoming volumes and whether the caller may edit', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.findTracking.mockResolvedValue(makeTrackingRow({ checkedAt: '2026-11-10' }));
      releaseRepo.listByStatus.mockResolvedValue([makeRow()]);

      const result = await service.get(makeUser(), 3);

      expect(releaseRepo.listByStatus).toHaveBeenCalledWith(3, 'upcoming');
      expect(result.tracking).toEqual({ seriesId: 3, tracking: true, finished: false, checkedAt: '2026-11-10', storeUrl: null, started: true });
      expect(result.releases).toEqual([toSeriesRelease(makeRow())]);
      expect(result.canEdit).toBe(true);
      expect(result.checkEveryDays).toBe(30);
    });

    it('reads a tracked series nobody worked on yet as not started, and one with a collected volume as started', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.findTracking.mockResolvedValue(makeTrackingRow());
      expect((await service.get(makeUser(), 3)).tracking.started).toBe(false);

      releaseRepo.hasHistory.mockResolvedValue(true);
      expect((await service.get(makeUser(), 3)).tracking.started).toBe(true);
      expect(releaseRepo.hasHistory).toHaveBeenCalledWith(3);
    });

    it('reports an untracked series and a read-only caller', async () => {
      const { service } = makeService({ editable: [2] });

      const result = await service.get(makeUser(), 3);

      expect(result.tracking).toEqual({ seriesId: 3, tracking: false, finished: false, checkedAt: null, storeUrl: null, started: false });
      expect(result.canEdit).toBe(false);
    });

    it('does not reveal a series the caller cannot see', async () => {
      const { service, releaseRepo } = makeService({ visible: [2], seriesLibraries: [1] });

      await expect(service.get(makeUser(), 3)).rejects.toBeInstanceOf(NotFoundException);
      expect(releaseRepo.listByStatus).not.toHaveBeenCalled();
    });

    it('applies content filters to everyone except superusers', async () => {
      const { service, seriesRepo } = makeService();
      await service.get(makeUser(), 3);
      expect(seriesRepo.findDetail.mock.calls[0][0].contentFilters).toBe(EMPTY_CONTENT_FILTER_RULES);

      const admin = makeService();
      await admin.service.get(makeUser({ isSuperuser: true }), 3);
      expect(admin.seriesRepo.findDetail.mock.calls[0][0].contentFilters).toBeUndefined();
    });
  });

  describe('create', () => {
    it('adds the volume, clears "no more volumes" and records who added it', async () => {
      const { service, releaseRepo } = makeService();

      const result = await service.create(makeUser(), 3, createDto({ releaseDate: '2026-12-19', note: ' preorder ' }));

      expect(releaseRepo.upsertTracking).toHaveBeenCalledWith(3, { finished: false });
      expect(releaseRepo.insert).toHaveBeenCalledWith({
        seriesId: 3,
        volume: '6',
        releaseDate: '2026-12-19',
        note: 'preorder',
        cover: null,
        coverCheckDays: null,
        coverCheckedAt: null,
        createdBy: 7,
      });
      expect(result.volume).toBe('6');
    });

    it('starts a cover reminder the day it is set', async () => {
      const { service, releaseRepo } = makeService();

      await service.create(makeUser(), 3, createDto({ coverCheckDays: 14 }));

      expect(releaseRepo.insert.mock.calls[0][0]).toMatchObject({ coverCheckDays: 14, coverCheckedAt: '2026-11-14' });
      await expect(service.create(makeUser(), 3, createDto({ coverCheckDays: 0 }))).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.create(makeUser(), 3, createDto({ coverCheckDays: 2.5 }))).rejects.toBeInstanceOf(BadRequestException);
    });

    it('takes the label of a dateless leftover, but not of a dated volume', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.findOpenByVolume.mockResolvedValueOnce(makeRow({ id: 9, volume: '6', releaseDate: null }));

      await service.create(makeUser(), 3, createDto());
      expect(releaseRepo.findOpenByVolume).toHaveBeenCalledWith(3, '6');
      expect(releaseRepo.delete).toHaveBeenCalledWith(3, 9);

      releaseRepo.delete.mockClear();
      releaseRepo.findOpenByVolume.mockResolvedValueOnce(makeRow({ id: 9, volume: '6' }));
      releaseRepo.insert.mockResolvedValueOnce(null);
      await expect(service.create(makeUser(), 3, createDto())).rejects.toThrow('6 is already an upcoming volume of this series');
      expect(releaseRepo.delete).not.toHaveBeenCalled();
    });

    it('refuses a caller who can only read the series', async () => {
      const { service, releaseRepo } = makeService({ editable: [2] });

      await expect(service.create(makeUser(), 3, createDto())).rejects.toBeInstanceOf(ForbiddenException);
      expect(releaseRepo.insert).not.toHaveBeenCalled();
    });

    it('answers not found, not forbidden, for a series out of sight', async () => {
      const { service } = makeService({ visible: [2], editable: [2], seriesLibraries: [1] });

      await expect(service.create(makeUser(), 3, createDto())).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects a date that is not a real day and a bad cover before writing anything', async () => {
      const { service, releaseRepo } = makeService();

      await expect(service.create(makeUser(), 3, createDto({ releaseDate: '2026-02-30' }))).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.create(makeUser(), 3, createDto({ cover: 'http://img.example/c.jpg' }))).rejects.toBeInstanceOf(BadRequestException);
      expect(releaseRepo.upsertTracking).not.toHaveBeenCalled();
      expect(releaseRepo.insert).not.toHaveBeenCalled();
    });

    it('needs a release date', async () => {
      const { service, releaseRepo } = makeService();

      await expect(service.create(makeUser(), 3, createDto({ releaseDate: undefined }))).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.create(makeUser(), 3, createDto({ releaseDate: null }))).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.create(makeUser(), 3, createDto({ releaseDate: '  ' }))).rejects.toBeInstanceOf(BadRequestException);
      expect(releaseRepo.insert).not.toHaveBeenCalled();
      expect(releaseRepo.upsertTracking).not.toHaveBeenCalled();
    });

    it('answers a conflict when the volume is already upcoming', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.insert.mockResolvedValue(null);

      await expect(service.create(makeUser(), 3, createDto())).rejects.toBeInstanceOf(ConflictException);
    });

    it('stops at the limit of upcoming volumes per series', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.countByStatus.mockResolvedValue(20);

      await expect(service.create(makeUser(), 3, createDto())).rejects.toBeInstanceOf(BadRequestException);
      expect(releaseRepo.insert).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('changes only what was sent and clears a field with null', async () => {
      const { service, releaseRepo } = makeService();

      await service.update(makeUser(), 3, 1, { releaseDate: '2027-01-12', note: null });

      expect(releaseRepo.update).toHaveBeenCalledWith(3, 1, { releaseDate: '2027-01-12', note: null });
    });

    it('renames over a dateless leftover with the same label', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.findOpenByVolume.mockResolvedValueOnce(makeRow({ id: 9, volume: 'Vol. 7', releaseDate: null }));

      await service.update(makeUser(), 3, 1, { volume: 'Vol. 7' });

      expect(releaseRepo.delete).toHaveBeenCalledWith(3, 9);
      expect(releaseRepo.update).toHaveBeenCalledWith(3, 1, { volume: 'Vol. 7' });
    });

    it('keeps a dated volume that holds the new label and names the clash', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.findOpenByVolume.mockResolvedValueOnce(makeRow({ id: 9, volume: 'Vol. 7' }));
      releaseRepo.update.mockResolvedValueOnce('conflict');

      await expect(service.update(makeUser(), 3, 1, { volume: 'Vol. 7' })).rejects.toThrow('Vol. 7 is already an upcoming volume of this series');
      expect(releaseRepo.delete).not.toHaveBeenCalled();
    });

    it('starts the cover reminder over when its days change or on "checked, no cover yet", not when they stay', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.findById.mockResolvedValue(makeRow({ coverCheckDays: 14, coverCheckedAt: '2026-11-01' }));

      await service.update(makeUser(), 3, 1, { coverCheckDays: 14, note: 'x' });
      expect(releaseRepo.update).toHaveBeenLastCalledWith(3, 1, { coverCheckDays: 14, note: 'x' });

      await service.update(makeUser(), 3, 1, { coverCheckDays: 30 });
      expect(releaseRepo.update).toHaveBeenLastCalledWith(3, 1, { coverCheckDays: 30, coverCheckedAt: '2026-11-14' });

      await service.update(makeUser(), 3, 1, { coverCheckedToday: true });
      expect(releaseRepo.update).toHaveBeenLastCalledWith(3, 1, { coverCheckedAt: '2026-11-14' });

      await service.update(makeUser(), 3, 1, { coverCheckDays: null });
      expect(releaseRepo.update).toHaveBeenLastCalledWith(3, 1, { coverCheckDays: null, coverCheckedAt: null });
    });

    it('refuses to clear the date', async () => {
      const { service, releaseRepo } = makeService();

      await expect(service.update(makeUser(), 3, 1, { releaseDate: null })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.update(makeUser(), 3, 1, { releaseDate: '' })).rejects.toBeInstanceOf(BadRequestException);
      expect(releaseRepo.update).not.toHaveBeenCalled();
    });

    it('returns the entry as it is when nothing was sent', async () => {
      const { service, releaseRepo } = makeService();

      const result = await service.update(makeUser(), 3, 1, {});

      expect(releaseRepo.update).not.toHaveBeenCalled();
      expect(result).toEqual(toSeriesRelease(makeRow()));
    });

    it('answers a conflict when the new label is taken and not found when the entry is gone', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.update.mockResolvedValueOnce('conflict');
      await expect(service.update(makeUser(), 3, 1, { volume: '7' })).rejects.toBeInstanceOf(ConflictException);

      releaseRepo.findById.mockResolvedValue(null);
      await expect(service.update(makeUser(), 3, 99, { note: 'x' })).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('remove', () => {
    it('deletes the entry and reports a missing one', async () => {
      const { service, releaseRepo } = makeService();
      await service.remove(makeUser(), 3, 1);
      expect(releaseRepo.delete).toHaveBeenCalledWith(3, 1);

      releaseRepo.delete.mockResolvedValue(false);
      await expect(service.remove(makeUser(), 3, 1)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('collect', () => {
    it('closes the volume, opens no next one and counts the day as a check', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.findById.mockResolvedValue(makeRow({ volume: 'Vol. 6' }));
      releaseRepo.collect.mockResolvedValue({ collected: makeRow({ status: 'collected' }), next: null });

      const result = await service.collect(makeUser(), 3, 1);

      expect(releaseRepo.collect).toHaveBeenCalledWith(3, 1, null);
      expect(releaseRepo.upsertTracking).toHaveBeenCalledWith(3, { checkedAt: '2026-11-14' });
      expect(result.collected.status).toBe('collected');
      expect(result.next).toBeNull();
    });

    it('refuses a volume that is not upcoming', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.findById.mockResolvedValue(makeRow({ status: 'collected' }));

      await expect(service.collect(makeUser(), 3, 1)).rejects.toBeInstanceOf(NotFoundException);
      expect(releaseRepo.collect).not.toHaveBeenCalled();
    });

    it('reports a volume that was collected by someone else a moment earlier', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.collect.mockResolvedValue(null);

      await expect(service.collect(makeUser(), 3, 1)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('updateTracking', () => {
    it('stops following the series and reports it untracked', async () => {
      const { service, releaseRepo } = makeService();

      const result = await service.updateTracking(makeUser(), 3, { tracking: false });

      expect(releaseRepo.stopTracking).toHaveBeenCalledWith(3);
      expect(result).toEqual(toSeriesReleaseTracking(3, null));
    });

    it('marks the series finished and checked today', async () => {
      const { service, releaseRepo } = makeService();

      const result = await service.updateTracking(makeUser(), 3, { finished: true, checkedToday: true });

      expect(releaseRepo.upsertTracking).toHaveBeenCalledWith(3, { finished: true, checkedAt: '2026-11-14' });
      expect(result).toMatchObject({ tracking: true, finished: true, checkedAt: '2026-11-14', started: true });
    });

    it('starts following with no other change, and changes nothing for an empty request', async () => {
      const { service, releaseRepo } = makeService();
      const started = await service.updateTracking(makeUser(), 3, { tracking: true });
      expect(releaseRepo.upsertTracking).toHaveBeenCalledWith(3, {});
      // Nothing worked on yet: the series is in the "No date" status.
      expect(started.started).toBe(false);

      releaseRepo.upsertTracking.mockClear();
      await service.updateTracking(makeUser(), 3, {});
      expect(releaseRepo.upsertTracking).not.toHaveBeenCalled();
    });

    it('saves a series store link with no volume listed, and clears it with an empty value', async () => {
      const { service, releaseRepo } = makeService();

      const result = await service.updateTracking(makeUser(), 3, { storeUrl: '  https://store.example/series  ' });
      expect(releaseRepo.upsertTracking).toHaveBeenCalledWith(3, { storeUrl: 'https://store.example/series' });
      expect(result.storeUrl).toBe('https://store.example/series');

      await service.updateTracking(makeUser(), 3, { storeUrl: '' });
      expect(releaseRepo.upsertTracking).toHaveBeenLastCalledWith(3, { storeUrl: null });
      await service.updateTracking(makeUser(), 3, { storeUrl: null });
      expect(releaseRepo.upsertTracking).toHaveBeenLastCalledWith(3, { storeUrl: null });
    });

    it('refuses a store link that is not http or https', async () => {
      const { service, releaseRepo } = makeService();
      await expect(service.updateTracking(makeUser(), 3, { storeUrl: 'javascript:alert(1)' })).rejects.toBeInstanceOf(BadRequestException);
      expect(releaseRepo.upsertTracking).not.toHaveBeenCalled();
    });

    it('needs edit access', async () => {
      const { service } = makeService({ editable: [2] });
      await expect(service.updateTracking(makeUser(), 3, { finished: true })).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.updateTracking(makeUser(), 3, { storeUrl: 'https://store.example/series' })).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('importEntries', () => {
    it('imports what it can place and reports the rest', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.insert.mockResolvedValueOnce(makeRow()).mockResolvedValueOnce(null);

      const result = await service.importEntries(makeUser(), {
        entries: [
          {
            sid: 3,
            title: 'Series',
            volume: '6',
            date: '2026-12-19',
            store: 'https://store.example/6',
            cover: 'https://img.example/c.jpg',
            checked: '2026-11-01',
          },
          { title: 'No id', volume: '2' },
          { sid: '3', title: 'Again', volume: '6', date: '2026-12-19' },
          { sid: 3, title: 'Empty' },
          { sid: 99, title: 'Elsewhere', volume: '1' },
          { sid: 3, title: 'Undated', volume: '9' },
        ],
      });

      expect(result.imported).toBe(1);
      expect(result.skipped).toEqual([
        { key: 'No id', reason: 'no_series_id' },
        { key: 'Again', reason: 'already_listed' },
        { key: 'Empty', reason: 'no_volume' },
        { key: 'Elsewhere', reason: 'series_not_editable' },
        { key: 'Undated', reason: 'no_date' },
      ]);
      expect(releaseRepo.insert.mock.calls[0][0]).toMatchObject({
        seriesId: 3,
        volume: '6',
        releaseDate: '2026-12-19',
        cover: 'https://img.example/c.jpg',
      });
      expect(releaseRepo.insert.mock.calls[0][0]).not.toHaveProperty('storeUrl');
      expect(releaseRepo.upsertTracking).toHaveBeenCalledWith(3, { finished: false, checkedAt: '2026-11-01', storeUrl: 'https://store.example/6' });
    });

    it('treats a link in the note as the series store link, as the script allowed', async () => {
      const { service, releaseRepo } = makeService();

      await service.importEntries(makeUser(), { entries: [{ sid: 3, volume: '6', date: '2026-12-19', note: 'https://store.example/6' }] });

      expect(releaseRepo.upsertTracking).toHaveBeenCalledWith(3, { finished: false, storeUrl: 'https://store.example/6' });
      expect(releaseRepo.insert.mock.calls[0][0]).toMatchObject({ note: null });
    });

    it('drops an invalid cover instead of failing the entry, and skips the volume of an entry without a real date', async () => {
      const { service, releaseRepo } = makeService();

      const result = await service.importEntries(makeUser(), {
        entries: [
          { sid: 3, volume: '6', date: '2026-12-19', cover: 'javascript:alert(1)' },
          { sid: 3, title: 'Bad date', volume: '7', date: '12/19/2026' },
        ],
      });

      expect(result.imported).toBe(1);
      expect(result.skipped).toEqual([{ key: 'Bad date', reason: 'no_date' }]);
      expect(releaseRepo.insert).toHaveBeenCalledTimes(1);
      expect(releaseRepo.insert.mock.calls[0][0]).toMatchObject({ releaseDate: '2026-12-19', cover: null });
      // The series is still tracked, so it shows as "No date".
      expect(releaseRepo.upsertTracking).toHaveBeenCalledTimes(2);
    });

    it('records a finished series without adding a volume', async () => {
      const { service, releaseRepo } = makeService();

      const result = await service.importEntries(makeUser(), { entries: [{ sid: 3, volume: '12', finished: true }] });

      expect(result.imported).toBe(1);
      expect(releaseRepo.upsertTracking).toHaveBeenCalledWith(3, { finished: true });
      expect(releaseRepo.insert).not.toHaveBeenCalled();
    });

    it('keeps the store link of an entry with no volume as the series link', async () => {
      const { service, releaseRepo } = makeService();

      const result = await service.importEntries(makeUser(), { entries: [{ sid: 3, store: 'https://store.example/series' }] });

      expect(result.imported).toBe(1);
      expect(releaseRepo.upsertTracking).toHaveBeenCalledWith(3, { finished: false, storeUrl: 'https://store.example/series' });
      expect(releaseRepo.insert).not.toHaveBeenCalled();
    });

    it('checks edit access once per series', async () => {
      const { service, seriesRepo } = makeService();

      await service.importEntries(makeUser(), {
        entries: [
          { sid: 3, volume: '6' },
          { sid: 3, volume: '7' },
          { sid: 3, volume: '8' },
        ],
      });

      expect(seriesRepo.findDetail).toHaveBeenCalledTimes(1);
    });
  });

  describe('overview', () => {
    it('groups the open volumes under their series, nearest date first, undated series last', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.listTracked.mockResolvedValue([
        { seriesId: 3, name: 'Beta', finished: false, checkedAt: '2026-11-01', storeUrl: null, createdAt: NOW, hasHistory: false },
        { seriesId: 5, name: 'Alpha', finished: false, checkedAt: null, storeUrl: 'https://store.example/alpha', createdAt: NOW, hasHistory: false },
        { seriesId: 8, name: 'Gamma', finished: true, checkedAt: null, storeUrl: null, createdAt: NOW, hasHistory: true },
      ]);
      releaseRepo.listOpenForSeries.mockResolvedValue([
        makeRow({ id: 1, seriesId: 3, volume: '6', releaseDate: '2026-12-19' }),
        makeRow({ id: 2, seriesId: 3, volume: '7', releaseDate: null }),
        makeRow({ id: 4, seriesId: 5, volume: '2', releaseDate: null }),
      ]);

      const result = await service.overview(makeUser());

      expect(releaseRepo.listOpenForSeries).toHaveBeenCalledWith([3, 5, 8]);
      expect(result.series.map((entry) => entry.seriesId)).toEqual([3, 5, 8]);
      expect(result.series[0].releases.map((release) => release.volume)).toEqual(['6', '7']);
      expect(result.series[1]).toMatchObject({
        name: 'Alpha',
        checkedAt: '2026-11-14',
        trackedSince: '2026-11-14',
        storeUrl: 'https://store.example/alpha',
        releases: [{ volume: '2' }],
        started: false,
      });
      // Marked checked, or a volume collected: started.
      expect(result.series[0].started).toBe(true);
      expect(result.series[2]).toMatchObject({ started: true, releases: [] });
      expect(result.series[0].releases[0]).not.toHaveProperty('cover');
      expect(result.checkEveryDays).toBe(30);
    });

    it('passes content filters for ordinary users and none for superusers', async () => {
      const { service, releaseRepo } = makeService();
      await service.overview(makeUser());
      expect(releaseRepo.listTracked).toHaveBeenCalledWith([1, 2], EMPTY_CONTENT_FILTER_RULES);

      const admin = makeService();
      await admin.service.overview(makeUser({ isSuperuser: true }));
      expect(admin.releaseRepo.listTracked).toHaveBeenCalledWith([1, 2], undefined);
    });

    it('answers empty without queries when the caller can see no library', async () => {
      const { service, releaseRepo, libraryService } = makeService();
      libraryService.findAccessibleLibraryIds.mockResolvedValue([]);

      await expect(service.overview(makeUser())).resolves.toEqual({ series: [], checkEveryDays: 30 });
      expect(releaseRepo.listTracked).not.toHaveBeenCalled();
    });

    it('adds the browse facts: cover versions, fallback cover, libraries and licensing', async () => {
      const { service, releaseRepo } = makeService();
      const edited = new Date('2026-11-10T12:00:00Z');
      releaseRepo.listTracked.mockResolvedValue([
        { seriesId: 3, name: 'Beta', finished: false, checkedAt: '2026-11-01', storeUrl: null, createdAt: NOW, hasHistory: false },
        { seriesId: 5, name: 'Alpha', finished: false, checkedAt: '2026-11-01', storeUrl: null, createdAt: NOW, hasHistory: false },
      ]);
      releaseRepo.listOpenForSeries.mockResolvedValue([
        { id: 1, seriesId: 3, volume: '6', releaseDate: '2026-12-19', note: null, hasCover: true, updatedAt: edited },
        { id: 2, seriesId: 3, volume: '7', releaseDate: null, note: null, hasCover: false, updatedAt: edited },
      ]);
      releaseRepo.listSeriesFacts.mockResolvedValue(new Map([[3, { libraryIds: [1, 2], coverBookId: 40, licensed: true }]]));

      const result = await service.overview(makeUser());

      expect(releaseRepo.listSeriesFacts).toHaveBeenCalledWith([3, 5], [1, 2], EMPTY_CONTENT_FILTER_RULES);
      expect(result.series[0]).toMatchObject({ seriesId: 3, coverBookId: 40, libraryIds: [1, 2], licensed: true });
      expect(result.series[0].releases.map((release) => release.coverVersion)).toEqual([edited.getTime(), null]);
      expect(result.series[1]).toMatchObject({ seriesId: 5, coverBookId: null, libraryIds: [], licensed: null });
    });
  });

  describe('cover', () => {
    const PNG = 'data:image/png;base64,iVBORw0KGgo=';

    it('decodes a stored data URL into bytes with its type and a version tag', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.findCover.mockResolvedValue({ seriesId: 3, cover: PNG, updatedAt: NOW });

      const image = await service.cover(makeUser(), 1);

      expect(image).toEqual({ type: 'image/png', body: Buffer.from('iVBORw0KGgo=', 'base64'), etag: `"${NOW.getTime()}"` });
    });

    it('sends an https cover on to its address', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.findCover.mockResolvedValue({ seriesId: 3, cover: 'https://img.example/6.jpg', updatedAt: NOW });

      await expect(service.cover(makeUser(), 1)).resolves.toEqual({ redirect: 'https://img.example/6.jpg' });
    });

    it('answers null for a volume without a cover', async () => {
      const { service, releaseRepo } = makeService();
      releaseRepo.findCover.mockResolvedValue({ seriesId: 3, cover: null, updatedAt: NOW });

      await expect(service.cover(makeUser(), 1)).resolves.toBeNull();
    });

    it('hides volumes that do not exist or whose series is out of sight', async () => {
      const { service, releaseRepo } = makeService();
      await expect(service.cover(makeUser(), 1)).rejects.toBeInstanceOf(NotFoundException);

      releaseRepo.findCover.mockResolvedValue({ seriesId: 99, cover: PNG, updatedAt: NOW });
      await expect(service.cover(makeUser(), 1)).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});

describe('toSeriesReleaseTracking', () => {
  it('reads an absent row as not tracked', () => {
    expect(toSeriesReleaseTracking(3, null)).toEqual({
      seriesId: 3,
      tracking: false,
      finished: false,
      checkedAt: null,
      storeUrl: null,
      started: false,
    });
  });

  it('counts the day tracking started as a check, so the reminder waits its full interval', () => {
    expect(toSeriesReleaseTracking(3, makeTrackingRow())).toEqual({
      seriesId: 3,
      tracking: true,
      finished: false,
      checkedAt: '2026-11-14',
      storeUrl: null,
      started: false,
    });
    expect(toSeriesReleaseTracking(3, makeTrackingRow({ checkedAt: '2026-11-01' }))).toMatchObject({ checkedAt: '2026-11-01', started: true });
    expect(toSeriesReleaseTracking(3, makeTrackingRow(), true).started).toBe(true);
  });
});
