import { SERIES_RELEASE_CHECK_EVERY_DAYS_DEFAULT, type SeriesRelease, type SeriesReleaseTracking } from '@bookorbit/types'

/** A volume this close counts as coming up soon. */
export const SOON_DAYS = 14
/** Days an Up to date series waits before a check is due, until the server says otherwise (a setting). */
export const CHECK_EVERY_DAYS = SERIES_RELEASE_CHECK_EVERY_DAYS_DEFAULT

export type ReleaseState = 'undated' | 'scheduled' | 'soon' | 'today' | 'overdue'

/**
 * What a tracked series shows: the state of its oldest waiting volume; `undated` ("No date") while
 * nobody has worked on it yet; `caughtUp` ("Up to date") once every volume is in, then `check` when a
 * look is due; `finished` when no more volumes are expected. `undated` also names the state of a single
 * volume saved without a date, before dates were required.
 */
export type TrackedReleaseKind = 'today' | 'soon' | 'overdue' | 'scheduled' | 'check' | 'undated' | 'caughtUp' | 'finished'

export const TRACKED_RELEASE_KINDS: readonly TrackedReleaseKind[] = [
  'overdue',
  'today',
  'soon',
  'scheduled',
  'undated',
  'check',
  'caughtUp',
  'finished',
]

/** `YYYY-MM-DD` as the local day it names, so a release date never shifts with the time zone. */
export function parseLocalDay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null
}

function startOfDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate())
}

/** Whole days from today to the date: 0 is today, negative is past. Null for a missing or invalid date. */
export function daysUntil(date: string | null, now: Date = new Date()): number | null {
  const day = date ? parseLocalDay(date) : null
  if (!day) return null
  return Math.round((day.getTime() - startOfDay(now).getTime()) / 86_400_000)
}

export function releaseState(release: Pick<SeriesRelease, 'releaseDate'>, now: Date = new Date(), soonDays: number = SOON_DAYS): ReleaseState {
  const days = daysUntil(release.releaseDate, now)
  if (days === null) return 'undated'
  if (days < 0) return 'overdue'
  if (days === 0) return 'today'
  return days <= soonDays ? 'soon' : 'scheduled'
}

/** What a tracked series needs to work out its status. */
export interface SeriesStatusInput {
  finished: boolean
  /** The last check, or the day tracking started. */
  checkedAt: string | null
  /** See `SeriesReleaseTracking.started`; missing (an older server) counts as started. */
  started?: boolean
  releases: readonly Pick<SeriesRelease, 'releaseDate'>[]
}

export interface SeriesStatus<R extends Pick<SeriesRelease, 'releaseDate'> = Pick<SeriesRelease, 'releaseDate'>> {
  kind: TrackedReleaseKind
  /** The volume the series is waiting on: its oldest dated volume not marked Got it. */
  anchor: R | null
  /** How many dated volumes are waiting. */
  count: number
  /** Up to date: whole days until the next check is due. Zero or less once due; null in every other status. */
  checkInDays: number | null
}

/** The dated volumes, oldest date first. Volumes saved without a date (before dates were required) are left out. */
export function datedReleases<R extends Pick<SeriesRelease, 'releaseDate'>>(releases: readonly R[]): R[] {
  return releases
    .filter((release) => release.releaseDate !== null && parseLocalDay(release.releaseDate) !== null)
    .sort((a, b) => a.releaseDate!.localeCompare(b.releaseDate!))
}

/**
 * The status of a tracked series:
 * - a dated volume is waiting: the status of the oldest one (Out, Today, Soon, Scheduled);
 * - otherwise, no more volumes expected: `finished`;
 * - nothing done yet (no volume ever marked Got it, never marked checked): `undated`, "No date";
 * - otherwise `caughtUp` ("Up to date") for `everyDays` after the last Got it or Checked today, then `check`.
 */
export function seriesStatus<R extends Pick<SeriesRelease, 'releaseDate'>>(
  series: Omit<SeriesStatusInput, 'releases'> & { releases: readonly R[] },
  now: Date = new Date(),
  everyDays: number = CHECK_EVERY_DAYS,
): SeriesStatus<R> {
  const dated = datedReleases(series.releases)
  const anchor = dated[0] ?? null
  if (anchor) return { kind: releaseState(anchor, now), anchor, count: dated.length, checkInDays: null }
  if (series.finished) return { kind: 'finished', anchor: null, count: 0, checkInDays: null }
  if (series.started === false) return { kind: 'undated', anchor: null, count: 0, checkInDays: null }
  const since = daysUntil(series.checkedAt, now)
  const checkInDays = since === null ? 0 : everyDays + since
  return { kind: checkInDays <= 0 ? 'check' : 'caughtUp', anchor: null, count: 0, checkInDays }
}

/** Whether a followed series is due for a look: Up to date for `everyDays` already. */
export function isCheckDue(
  tracking: Pick<SeriesReleaseTracking, 'tracking' | 'finished' | 'checkedAt'> & { started?: boolean },
  releases: readonly Pick<SeriesRelease, 'releaseDate'>[],
  now: Date = new Date(),
  everyDays: number = CHECK_EVERY_DAYS,
): boolean {
  return tracking.tracking && seriesStatus({ ...tracking, releases }, now, everyDays).kind === 'check'
}

/** The status a tracked series wears on covers. */
export function trackedKind(series: SeriesStatusInput, now: Date = new Date(), everyDays: number = CHECK_EVERY_DAYS): TrackedReleaseKind {
  return seriesStatus(series, now, everyDays).kind
}

/** What a volume needs for its cover reminder. */
export interface CoverCheckInput {
  hasCover: boolean
  coverCheckDays?: number | null
  coverCheckedAt?: string | null
}

/**
 * Whole days until a volume's "look for a cover" reminder is due (zero or less once due), counted
 * from the day it last started over. Null when the volume has a cover or no reminder was set. Not
 * a status: it never changes the series' status or colors.
 */
export function coverCheckInDays(input: CoverCheckInput, now: Date = new Date()): number | null {
  if (input.hasCover || !input.coverCheckDays) return null
  const since = daysUntil(input.coverCheckedAt ?? null, now)
  return since === null ? 0 : input.coverCheckDays + since
}

export function isCoverCheckDue(input: CoverCheckInput, now: Date = new Date()): boolean {
  const days = coverCheckInDays(input, now)
  return days !== null && days <= 0
}

/** The cover reminder input of a volume in the overview, where a cover shows as its version. */
export function overviewCoverCheck(release: {
  coverVersion?: number | null
  coverCheckDays?: number | null
  coverCheckedAt?: string | null
}): CoverCheckInput {
  return { hasCover: release.coverVersion != null, coverCheckDays: release.coverCheckDays, coverCheckedAt: release.coverCheckedAt }
}
