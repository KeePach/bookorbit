import type { SeriesReleaseOverviewRelease } from '@bookorbit/types'
import { formatDate } from '@/i18n/formatters'
import { daysUntil, parseLocalDay, releaseState, type ReleaseState, type TrackedReleaseKind } from './release-state'

type Translate = (key: string, values?: Record<string, unknown>) => string

/** The short status pill a card or row wears: how close its volume is, or why it has none. */
export function statusPill(
  t: Translate,
  kind: TrackedReleaseKind,
  anchor: Pick<SeriesReleaseOverviewRelease, 'releaseDate'> | null,
  checkInDays: number | null,
  now: Date = new Date(),
): string {
  switch (kind) {
    case 'today':
      return t('seriesReleases.badge.today')
    case 'overdue':
      return t('seriesReleases.badge.out')
    case 'soon':
      return t('seriesReleases.badge.inDays', { count: daysUntil(anchor?.releaseDate ?? null, now) ?? 0 })
    case 'scheduled': {
      const day = anchor?.releaseDate ? parseLocalDay(anchor.releaseDate) : null
      return day ? formatDate(day, { month: 'short', day: 'numeric' }) : ''
    }
    case 'check':
      return t('seriesReleases.badge.check')
    case 'caughtUp':
      return checkInDays !== null ? t('seriesReleases.upcoming.checkIn', { count: Math.max(checkInDays, 0) }) : t('seriesReleases.badge.upToDate')
    case 'finished':
      return t('seriesReleases.badge.finished')
    default:
      return t('seriesReleases.badge.noDate')
  }
}

/** "Vol. 6 · Jan 12, 2027", for the volume a card waits on and for each chip. */
export function volumeLine(release: Pick<SeriesReleaseOverviewRelease, 'volume' | 'releaseDate'>, withYear = true): string {
  const day = release.releaseDate ? parseLocalDay(release.releaseDate) : null
  if (!day) return release.volume
  return `${release.volume} · ${formatDate(day, withYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' })}`
}

/** One waiting volume's state, by its own date. */
export function chipState(release: Pick<SeriesReleaseOverviewRelease, 'releaseDate'>, now: Date = new Date()): ReleaseState {
  return releaseState(release, now)
}
