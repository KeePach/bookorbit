import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import {
  SERIES_RELEASE_COVER_CHECK_DAYS_MAX,
  SERIES_RELEASE_MAX_OPEN_PER_SERIES,
  SERIES_RELEASE_NOTE_MAX_LENGTH,
  SERIES_RELEASE_VOLUME_MAX_LENGTH,
  type SeriesRelease,
  type SeriesReleaseCollectResult,
  type SeriesReleaseImportRequest,
  type SeriesReleaseImportResult,
  type SeriesReleaseOverviewRelease,
  type SeriesReleaseOverviewSeries,
  type SeriesReleasesOverviewResponse,
  type SeriesReleasesResponse,
  type SeriesReleaseTracking,
} from '@bookorbit/types';

import type { RequestUser } from '../../common/types/request-user';
import type { SeriesReleaseRow, SeriesReleaseTrackingRow } from '../../db/schema';
import { LibraryService } from '../library/library.service';
import { SeriesRepository } from '../series/series.repository';
import type { CreateSeriesReleaseDto } from './dto/create-series-release.dto';
import type { UpdateSeriesReleaseDto } from './dto/update-series-release.dto';
import type { UpdateSeriesReleaseTrackingDto } from './dto/update-series-release-tracking.dto';
import { SeriesLicenseRepository } from './series-license.repository';
import { toSeriesLicense } from './series-license.service';
import { SeriesReleaseRepository, type SeriesReleasePatch, type SeriesReleaseTrackingPatch } from './series-release.repository';
import { isIsoDate, normalizeCover, normalizeHttpUrl, todayIso } from './series-release.validation';

type ReleaseFields = Pick<SeriesReleasePatch, 'releaseDate' | 'note' | 'cover' | 'coverCheckDays'>;

export function toSeriesRelease(row: SeriesReleaseRow): SeriesRelease {
  return {
    id: row.id,
    seriesId: row.seriesId,
    volume: row.volume,
    releaseDate: row.releaseDate,
    note: row.note,
    cover: row.cover,
    coverCheckDays: row.coverCheckDays,
    coverCheckedAt: row.coverCheckedAt,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * `hasHistory`: a volume of the series was marked Got it (or skipped). With a Checked today it makes
 * the series "started"; a tracked series that is not started is in the "No date" status.
 */
export function toSeriesReleaseTracking(seriesId: number, row: SeriesReleaseTrackingRow | null, hasHistory = false): SeriesReleaseTracking {
  if (!row) return { seriesId, tracking: false, finished: false, checkedAt: null, storeUrl: null, started: false };
  // The day tracking started stands in for a check, so a started series never counts as due at once.
  return {
    seriesId,
    tracking: true,
    finished: row.finished,
    checkedAt: row.checkedAt ?? todayIso(row.createdAt),
    storeUrl: row.storeUrl,
    started: hasHistory || row.checkedAt !== null,
  };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parseSeriesId(value: unknown): number | null {
  const id = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
}

@Injectable()
export class SeriesReleaseService {
  constructor(
    private readonly releaseRepo: SeriesReleaseRepository,
    private readonly seriesRepo: SeriesRepository,
    private readonly libraryService: LibraryService,
    private readonly licenseRepo: SeriesLicenseRepository,
  ) {}

  /**
   * Every tracked series the caller can see, with its upcoming volumes. The series with the
   * nearest date come first; series whose volumes all lack a date follow, by name.
   */
  async overview(user: RequestUser): Promise<SeriesReleasesOverviewResponse> {
    const [libraryIds, checkEveryDays] = await Promise.all([
      this.libraryService.findAccessibleLibraryIds(user),
      this.licenseRepo.getCheckEveryDays(),
    ]);
    if (libraryIds.length === 0) return { series: [], checkEveryDays };

    const contentFilters = user.isSuperuser ? undefined : user.contentFilters;
    const tracked = await this.releaseRepo.listTracked(libraryIds, contentFilters);
    const seriesIds = tracked.map((row) => row.seriesId);
    const [open, facts] = await Promise.all([
      this.releaseRepo.listOpenForSeries(seriesIds),
      this.releaseRepo.listSeriesFacts(seriesIds, libraryIds, contentFilters),
    ]);
    const releasesBySeries = new Map<number, SeriesReleaseOverviewRelease[]>();
    for (const row of open) {
      const list = releasesBySeries.get(row.seriesId) ?? [];
      list.push({
        id: row.id,
        volume: row.volume,
        releaseDate: row.releaseDate,
        note: row.note,
        coverVersion: row.hasCover ? row.updatedAt.getTime() : null,
        coverCheckDays: row.coverCheckDays,
        coverCheckedAt: row.coverCheckedAt,
      });
      releasesBySeries.set(row.seriesId, list);
    }

    const series: SeriesReleaseOverviewSeries[] = tracked.map((row) => {
      const fact = facts.get(row.seriesId);
      return {
        seriesId: row.seriesId,
        name: row.name,
        finished: row.finished,
        // The day tracking started counts as a check, as in toSeriesReleaseTracking.
        checkedAt: row.checkedAt ?? todayIso(row.createdAt),
        started: row.hasHistory || row.checkedAt !== null,
        trackedSince: todayIso(row.createdAt),
        storeUrl: row.storeUrl,
        releases: releasesBySeries.get(row.seriesId) ?? [],
        coverBookId: fact?.coverBookId ?? null,
        libraryIds: fact?.libraryIds ?? [],
        licensed: fact?.licensed ?? null,
      };
    });
    const nearest = (entry: SeriesReleaseOverviewSeries) => entry.releases[0]?.releaseDate ?? '9999-99-99';
    series.sort((a, b) => nearest(a).localeCompare(nearest(b)) || a.name.localeCompare(b.name));
    return { series, checkEveryDays };
  }

  /**
   * A release's own cover as bytes and type, decoded from its stored data URL, or the https
   * address to send the browser to. Null when the volume has none; 404 when it cannot be seen.
   */
  async cover(user: RequestUser, releaseId: number): Promise<{ redirect: string } | { type: string; body: Buffer; etag: string } | null> {
    const row = await this.releaseRepo.findCover(releaseId);
    const accessible = row ? await this.libraryService.findAccessibleLibraryIds(user) : [];
    if (!row || !(await this.canSee(user, row.seriesId, accessible))) throw new NotFoundException('Release not found');
    if (!row.cover) return null;
    if (/^https:\/\//i.test(row.cover)) return { redirect: row.cover };
    const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i.exec(row.cover);
    if (!match) return null;
    return { type: match[1].toLowerCase(), body: Buffer.from(match[2], 'base64'), etag: `"${row.updatedAt.getTime()}"` };
  }

  async get(user: RequestUser, seriesId: number): Promise<SeriesReleasesResponse> {
    const accessible = await this.libraryService.findAccessibleLibraryIds(user);
    if (!(await this.canSee(user, seriesId, accessible))) throw new NotFoundException('Series not found');

    const [tracking, rows, canEdit, licenseRow, hasHistory, checkEveryDays] = await Promise.all([
      this.releaseRepo.findTracking(seriesId),
      this.releaseRepo.listByStatus(seriesId, 'upcoming'),
      this.canSee(user, seriesId, await this.libraryService.findEditableLibraryIds(user)),
      this.licenseRepo.findForSeries(seriesId),
      this.releaseRepo.hasHistory(seriesId),
      this.licenseRepo.getCheckEveryDays(),
    ]);
    return {
      tracking: toSeriesReleaseTracking(seriesId, tracking, hasHistory),
      releases: rows.map(toSeriesRelease),
      canEdit,
      license: toSeriesLicense(licenseRow),
      checkEveryDays,
    };
  }

  async create(user: RequestUser, seriesId: number, dto: CreateSeriesReleaseDto): Promise<SeriesRelease> {
    await this.assertEditable(user, seriesId);
    const fields = this.readFields(dto);
    const volume = this.readVolume(dto.volume);
    // A volume is tracked once its date is announced; "nothing announced yet" is the series' status.
    if (!fields.releaseDate) throw new BadRequestException('releaseDate is required');
    await this.clearDatelessLeftover(seriesId, volume, null);
    if ((await this.releaseRepo.countByStatus(seriesId, 'upcoming')) >= SERIES_RELEASE_MAX_OPEN_PER_SERIES) {
      throw new BadRequestException(`A series can hold at most ${SERIES_RELEASE_MAX_OPEN_PER_SERIES} upcoming volumes`);
    }

    // Adding a volume means more are coming, so it also clears "no more volumes".
    await this.releaseRepo.upsertTracking(seriesId, { finished: false });
    const row = await this.releaseRepo.insert({
      seriesId,
      volume,
      releaseDate: fields.releaseDate ?? null,
      note: fields.note ?? null,
      cover: fields.cover ?? null,
      // The cover reminder's wait starts the day it is set.
      coverCheckDays: fields.coverCheckDays ?? null,
      coverCheckedAt: fields.coverCheckDays ? todayIso() : null,
      createdBy: user.id,
    });
    if (!row) throw new ConflictException(`${volume} is already an upcoming volume of this series`);
    return toSeriesRelease(row);
  }

  async update(user: RequestUser, seriesId: number, releaseId: number, dto: UpdateSeriesReleaseDto): Promise<SeriesRelease> {
    await this.assertEditable(user, seriesId);
    const existing = await this.releaseRepo.findById(seriesId, releaseId);
    if (!existing) throw new NotFoundException('Release not found');

    const patch: SeriesReleasePatch = { ...this.readFields(dto) };
    if (patch.releaseDate === null) throw new BadRequestException('releaseDate is required');
    if (dto.volume !== undefined) patch.volume = this.readVolume(dto.volume);
    if (dto.status !== undefined) patch.status = dto.status;
    // A new or changed number of days starts the cover reminder over; the same number leaves it running.
    if (patch.coverCheckDays !== undefined) {
      if (patch.coverCheckDays === null) patch.coverCheckedAt = null;
      else if (patch.coverCheckDays !== existing.coverCheckDays || existing.coverCheckedAt === null) patch.coverCheckedAt = todayIso();
    }
    if (dto.coverCheckedToday === true) patch.coverCheckedAt = todayIso();
    if (Object.keys(patch).length === 0) return toSeriesRelease(existing);
    if (patch.volume !== undefined && patch.volume !== existing.volume) await this.clearDatelessLeftover(seriesId, patch.volume, releaseId);

    const row = await this.releaseRepo.update(seriesId, releaseId, patch);
    if (row === 'conflict') throw new ConflictException(`${patch.volume ?? existing.volume} is already an upcoming volume of this series`);
    if (!row) throw new NotFoundException('Release not found');
    return toSeriesRelease(row);
  }

  async remove(user: RequestUser, seriesId: number, releaseId: number): Promise<void> {
    await this.assertEditable(user, seriesId);
    if (!(await this.releaseRepo.delete(seriesId, releaseId))) throw new NotFoundException('Release not found');
  }

  /**
   * The volume arrived (Got it, always by hand). It is closed and the day counts as a check, so once
   * the last tracked volume is in, the series is "Up to date" for the check interval. No next volume
   * is opened: volumes are tracked once their date is announced.
   */
  async collect(user: RequestUser, seriesId: number, releaseId: number): Promise<SeriesReleaseCollectResult> {
    await this.assertEditable(user, seriesId);
    const existing = await this.releaseRepo.findById(seriesId, releaseId);
    if (!existing || existing.status !== 'upcoming') throw new NotFoundException('Upcoming volume not found');

    const result = await this.releaseRepo.collect(seriesId, releaseId, null);
    if (!result) throw new NotFoundException('Upcoming volume not found');

    await this.releaseRepo.upsertTracking(seriesId, { checkedAt: todayIso() });
    return { collected: toSeriesRelease(result.collected), next: null };
  }

  async updateTracking(user: RequestUser, seriesId: number, dto: UpdateSeriesReleaseTrackingDto): Promise<SeriesReleaseTracking> {
    await this.assertEditable(user, seriesId);

    if (dto.tracking === false) {
      await this.releaseRepo.stopTracking(seriesId);
      return toSeriesReleaseTracking(seriesId, null);
    }

    const patch: SeriesReleaseTrackingPatch = {};
    if (dto.finished !== undefined) patch.finished = dto.finished;
    if (dto.checkedToday === true) patch.checkedAt = todayIso();
    if (dto.storeUrl !== undefined) patch.storeUrl = this.readUrl(dto.storeUrl);
    const hasHistory = await this.releaseRepo.hasHistory(seriesId);
    if (dto.tracking !== true && Object.keys(patch).length === 0) {
      return toSeriesReleaseTracking(seriesId, await this.releaseRepo.findTracking(seriesId), hasHistory);
    }
    return toSeriesReleaseTracking(seriesId, await this.releaseRepo.upsertTracking(seriesId, patch), hasHistory);
  }

  /**
   * Reads the backup the userscript wrote. An entry is placed by BookOrbit's own series id; one it
   * cannot place is reported and skipped, never guessed at, so the rest still imports.
   */
  async importEntries(user: RequestUser, dto: SeriesReleaseImportRequest): Promise<SeriesReleaseImportResult> {
    const editableIds = await this.libraryService.findEditableLibraryIds(user);
    const editable = new Map<number, boolean>();
    const result: SeriesReleaseImportResult = { imported: 0, skipped: [] };

    for (const [index, entry] of dto.entries.entries()) {
      const raw = entry as Record<string, unknown>;
      const key = text(raw.title) || text(raw.volume) || `#${index + 1}`;
      const outcome = await this.importEntry(user, raw, editableIds, editable);
      if (outcome === 'imported') result.imported += 1;
      else result.skipped.push({ key, reason: outcome });
    }
    return result;
  }

  private async importEntry(user: RequestUser, raw: Record<string, unknown>, editableIds: number[], editable: Map<number, boolean>): Promise<string> {
    const seriesId = parseSeriesId(raw.sid);
    if (seriesId === null) return 'no_series_id';

    let canEdit = editable.get(seriesId);
    if (canEdit === undefined) {
      canEdit = await this.canSee(user, seriesId, editableIds);
      editable.set(seriesId, canEdit);
    }
    if (!canEdit) return 'series_not_editable';

    const volume = text(raw.volume);
    const finished = raw.finished === true;
    const note = text(raw.note);
    // The script let a link live in the note field; a link there is the store link. Store links
    // belong to the series, so the volume keeps none.
    const noteUrl = normalizeHttpUrl(note);
    const storeUrl = normalizeHttpUrl(raw.store) ?? noteUrl;
    if (!volume && !finished && !storeUrl) return 'no_volume';

    const checked = text(raw.checked);
    await this.releaseRepo.upsertTracking(seriesId, {
      finished,
      ...(isIsoDate(checked) ? { checkedAt: checked } : {}),
      ...(storeUrl ? { storeUrl } : {}),
    });
    if (finished || !volume) return 'imported';

    if (volume.length > SERIES_RELEASE_VOLUME_MAX_LENGTH) return 'volume_too_long';
    // Volumes need a date; the series is still tracked (above), so it shows as "No date".
    const date = text(raw.date);
    if (!isIsoDate(date)) return 'no_date';
    if ((await this.releaseRepo.countByStatus(seriesId, 'upcoming')) >= SERIES_RELEASE_MAX_OPEN_PER_SERIES) return 'too_many_volumes';

    const row = await this.releaseRepo.insert({
      seriesId,
      volume,
      releaseDate: date,
      note: noteUrl ? null : note.slice(0, SERIES_RELEASE_NOTE_MAX_LENGTH) || null,
      cover: normalizeCover(raw.cover),
      createdBy: user.id,
    });
    return row ? 'imported' : 'already_listed';
  }

  /**
   * Before dates were required, Got it opened the next volume with no date ("Vol. 7"). Such a leftover
   * holds its label, so adding or renaming a volume to that label would clash with it; it gives way
   * instead. A volume with a date keeps its label and the clash is reported.
   */
  private async clearDatelessLeftover(seriesId: number, volume: string, keepId: number | null): Promise<void> {
    const holder = await this.releaseRepo.findOpenByVolume(seriesId, volume);
    if (holder && holder.id !== keepId && holder.releaseDate === null) await this.releaseRepo.delete(seriesId, holder.id);
  }

  /** Null for an empty value; a value that is not an http or https link is refused rather than dropped. */
  private readUrl(input: string | null): string | null {
    const value = text(input);
    const url = normalizeHttpUrl(value);
    if (value && !url) throw new BadRequestException('storeUrl must be an http or https link');
    return url;
  }

  private readVolume(value: string): string {
    const volume = value.trim();
    if (!volume) throw new BadRequestException('volume must not be empty');
    return volume;
  }

  /** Only the fields the caller sent: `undefined` leaves a field alone and `null` or an empty string clears it. */
  private readFields(input: {
    releaseDate?: string | null;
    note?: string | null;
    cover?: string | null;
    coverCheckDays?: number | null;
  }): ReleaseFields {
    const fields: ReleaseFields = {};

    if (input.releaseDate !== undefined) {
      const value = text(input.releaseDate);
      if (value && !isIsoDate(value)) throw new BadRequestException('releaseDate must be a calendar day written YYYY-MM-DD');
      fields.releaseDate = value || null;
    }
    if (input.note !== undefined) fields.note = text(input.note) || null;
    if (input.cover !== undefined) {
      const value = text(input.cover);
      const cover = normalizeCover(value);
      if (value && !cover) throw new BadRequestException('cover must be an https link or a small inline jpeg, png or webp image');
      fields.cover = cover;
    }
    if (input.coverCheckDays !== undefined) {
      const days = input.coverCheckDays;
      if (days !== null && (!Number.isInteger(days) || days < 1 || days > SERIES_RELEASE_COVER_CHECK_DAYS_MAX)) {
        throw new BadRequestException(`coverCheckDays must be a whole number from 1 to ${SERIES_RELEASE_COVER_CHECK_DAYS_MAX}, or null`);
      }
      fields.coverCheckDays = days;
    }
    return fields;
  }

  private async canSee(user: RequestUser, seriesId: number, libraryIds: number[]): Promise<boolean> {
    if (libraryIds.length === 0) return false;
    const detail = await this.seriesRepo.findDetail({
      seriesId,
      userId: user.id,
      libraryIds,
      contentFilters: user.isSuperuser ? undefined : user.contentFilters,
    });
    return detail !== null;
  }

  /** Not found when the series is out of sight, forbidden when it is visible but only to read. */
  private async assertEditable(user: RequestUser, seriesId: number): Promise<void> {
    const accessible = await this.libraryService.findAccessibleLibraryIds(user);
    if (!(await this.canSee(user, seriesId, accessible))) throw new NotFoundException('Series not found');
    if (!(await this.canSee(user, seriesId, await this.libraryService.findEditableLibraryIds(user)))) {
      throw new ForbiddenException('You cannot edit this series');
    }
  }
}
