import type { SeriesReleaseOverviewRelease, SeriesReleaseOverviewSeries } from '@bookorbit/types'
import { CHECK_EVERY_DAYS, isCoverCheckDue, overviewCoverCheck, parseLocalDay, seriesStatus, type TrackedReleaseKind } from './release-state'

/**
 * One card on the Upcoming page: one tracked series. A series waiting on several volumes shows once,
 * placed by the oldest of them (its anchor); the others ride along as colored chips.
 */
export interface UpcomingItem {
  key: string
  seriesId: number
  seriesName: string
  kind: TrackedReleaseKind
  /** The oldest dated volume not marked Got it; null when nothing dated waits. */
  anchor: SeriesReleaseOverviewRelease | null
  /** The anchor's day: the month the card sits in. */
  day: Date | null
  /** Every dated volume waiting, oldest first, the anchor included. */
  releases: SeriesReleaseOverviewRelease[]
  /** The waiting volumes whose "look for a cover" reminder is due. Not a status: the card keeps its own. */
  coverChecks: number[]
  /** Up to date: days until the next check is due (zero or less once due). */
  checkInDays: number | null
  /** The day tracking started, `YYYY-MM-DD`. */
  trackedSince: string | null
  /** The series' store link; volumes have none of their own. */
  storeUrl: string | null
  libraryIds: number[]
  coverBookId: number | null
}

/** The page's tabs: dated series by month, the ones nobody has worked on yet, the caught-up ones, and the options. */
export const UPCOMING_TABS = ['upcoming', 'nodate', 'uptodate', 'options'] as const
export type UpcomingTab = (typeof UPCOMING_TABS)[number]

/** Chips inside the Upcoming tab: the statuses, then the series with a cover to look for. */
export const UPCOMING_FILTERS = ['all', 'out', 'soon', 'scheduled', 'check', 'cover'] as const
export type UpcomingFilter = (typeof UPCOMING_FILTERS)[number]

/** Sort fields per tab, the first being the default. */
export const UPCOMING_SORTS = {
  upcoming: ['date', 'name'],
  nodate: ['added', 'name'],
  uptodate: ['check', 'name'],
  options: ['date'],
} as const satisfies Record<UpcomingTab, readonly string[]>
export type UpcomingSort = (typeof UPCOMING_SORTS)[UpcomingTab][number]

/** The natural direction of a sort: newest tracked first, everything else ascending. */
export function defaultOrder(sort: UpcomingSort): 'asc' | 'desc' {
  return sort === 'added' ? 'desc' : 'asc'
}

export type UpcomingView = 'grid' | 'list'

const FILTER_KINDS: Record<Exclude<UpcomingFilter, 'all' | 'cover'>, readonly TrackedReleaseKind[]> = {
  out: ['today', 'overdue'],
  soon: ['soon'],
  scheduled: ['scheduled'],
  check: ['check'],
}

const DATED_KINDS: readonly TrackedReleaseKind[] = ['overdue', 'today', 'soon', 'scheduled']

/** Which tab a card belongs to. Finished series appear in none. Check due ones open the Upcoming tab. */
export function tabOf(item: Pick<UpcomingItem, 'kind'>): UpcomingTab | null {
  if (DATED_KINDS.includes(item.kind) || item.kind === 'check') return 'upcoming'
  if (item.kind === 'undated') return 'nodate'
  if (item.kind === 'caughtUp') return 'uptodate'
  return null
}

/** One card per tracked series that is still expecting volumes. */
export function buildUpcomingItems(
  series: readonly SeriesReleaseOverviewSeries[],
  now: Date = new Date(),
  everyDays: number = CHECK_EVERY_DAYS,
): UpcomingItem[] {
  const items: UpcomingItem[] = []
  for (const entry of series) {
    const status = seriesStatus(entry, now, everyDays)
    if (status.kind === 'finished') continue
    const releases = status.anchor ? entry.releases.filter((release) => release.releaseDate !== null && parseLocalDay(release.releaseDate)) : []
    releases.sort((a, b) => a.releaseDate!.localeCompare(b.releaseDate!) || a.id - b.id)
    items.push({
      key: `series-${entry.seriesId}`,
      seriesId: entry.seriesId,
      seriesName: entry.name,
      kind: status.kind,
      anchor: status.anchor,
      day: status.anchor?.releaseDate ? parseLocalDay(status.anchor.releaseDate) : null,
      releases,
      coverChecks: releases.filter((release) => isCoverCheckDue(overviewCoverCheck(release), now)).map((release) => release.id),
      checkInDays: status.checkInDays,
      trackedSince: entry.trackedSince ?? null,
      storeUrl: entry.storeUrl ?? null,
      libraryIds: entry.libraryIds ?? [],
      coverBookId: entry.coverBookId ?? null,
    })
  }
  return items
}

export function matchesFilter(item: UpcomingItem, filter: UpcomingFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'cover') return item.coverChecks.length > 0
  return FILTER_KINDS[filter].includes(item.kind)
}

export interface UpcomingNarrowing {
  q: string
  libraryId: number | null
}

/** The search box and the library picker, before any tab or status chip. */
export function narrowItems(items: readonly UpcomingItem[], narrowing: UpcomingNarrowing): UpcomingItem[] {
  const needle = narrowing.q.trim().toLocaleLowerCase()
  return items.filter((item) => {
    if (narrowing.libraryId !== null && !item.libraryIds.includes(narrowing.libraryId)) return false
    if (!needle) return true
    return (
      item.seriesName.toLocaleLowerCase().includes(needle) || item.releases.some((release) => release.volume.toLocaleLowerCase().includes(needle))
    )
  })
}

/** Cards per tab, over the narrowed set. */
export function countByTab(items: readonly UpcomingItem[]): Record<UpcomingTab, number> {
  const counts: Record<UpcomingTab, number> = { upcoming: 0, nodate: 0, uptodate: 0, options: 0 }
  for (const item of items) {
    const tab = tabOf(item)
    if (tab) counts[tab]++
  }
  return counts
}

/** Cards per status chip of the Upcoming tab. */
export function countByFilter(items: readonly UpcomingItem[]): Record<UpcomingFilter, number> {
  const counts = Object.fromEntries(UPCOMING_FILTERS.map((filter) => [filter, 0])) as Record<UpcomingFilter, number>
  for (const item of items) {
    if (tabOf(item) !== 'upcoming') continue
    for (const filter of UPCOMING_FILTERS) if (matchesFilter(item, filter)) counts[filter]++
  }
  return counts
}

function byName(a: UpcomingItem, b: UpcomingItem): number {
  return a.seriesName.localeCompare(b.seriesName, undefined, { numeric: true, sensitivity: 'base' })
}

function monthKey(day: Date): number {
  return day.getFullYear() * 12 + day.getMonth()
}

/**
 * The cards of a tab in page order.
 * - Upcoming: the Check due cards first (A to Z) whatever the sort, then the dated cards. By release
 *   date: month by month (the direction sets the order of the months), A to Z inside each month. By
 *   series name: one A to Z list (Z to A when reversed), no months.
 * - No date: by the day tracking started (newest first by default) or by name.
 * - Up to date: by the next check (soonest first by default) or by name.
 */
export function sortItems(items: readonly UpcomingItem[], tab: UpcomingTab, sort: UpcomingSort, order: 'asc' | 'desc'): UpcomingItem[] {
  const sign = order === 'asc' ? 1 : -1
  const list = [...items]
  if (tab === 'upcoming') {
    const checks = list.filter((item) => item.kind === 'check').sort(byName)
    const dated = list
      .filter((item) => item.day !== null)
      .sort((a, b) => {
        if (sort === 'name') return sign * byName(a, b) || a.day!.getTime() - b.day!.getTime()
        const month = monthKey(a.day!) - monthKey(b.day!)
        if (month !== 0) return sign * month
        return byName(a, b) || a.day!.getTime() - b.day!.getTime()
      })
    return [...checks, ...dated]
  }
  if (sort === 'name') return list.sort((a, b) => sign * byName(a, b))
  if (tab === 'nodate') return list.sort((a, b) => sign * (a.trackedSince ?? '').localeCompare(b.trackedSince ?? '') || byName(a, b))
  return list.sort((a, b) => sign * ((a.checkInDays ?? 0) - (b.checkInDays ?? 0)) || byName(a, b))
}

export interface UpcomingGroup {
  key: string
  /** `check` for the Check due row, `month` for a month, `all` for one run with no heading. */
  type: 'check' | 'month' | 'all'
  /** The month the group covers, for its heading. */
  day: Date | null
  items: UpcomingItem[]
}

/**
 * Upcoming by release date: the Check due row, then one group per month, in the order given.
 * Upcoming by series name: the Check due row, then one run with no heading. Other tabs: one run.
 */
export function groupItems(items: readonly UpcomingItem[], tab: UpcomingTab, sort: UpcomingSort = 'date'): UpcomingGroup[] {
  if (items.length === 0) return []
  if (tab !== 'upcoming') return [{ key: 'all', type: 'all', day: null, items: [...items] }]
  const groups: UpcomingGroup[] = []
  for (const item of items) {
    const last = groups.at(-1)
    if (item.kind === 'check' || !item.day) {
      if (last?.type === 'check') last.items.push(item)
      else groups.push({ key: 'check', type: 'check', day: null, items: [item] })
      continue
    }
    if (sort === 'name') {
      if (last?.type === 'all') last.items.push(item)
      else groups.push({ key: 'all', type: 'all', day: null, items: [item] })
      continue
    }
    const key = `month-${item.day.getFullYear()}-${item.day.getMonth()}`
    if (last?.key === key) last.items.push(item)
    else groups.push({ key, type: 'month', day: new Date(item.day.getFullYear(), item.day.getMonth(), 1), items: [item] })
  }
  return groups
}

export interface UpcomingQuery extends UpcomingNarrowing {
  tab: UpcomingTab
  filter: UpcomingFilter
  sort: UpcomingSort
  order: 'asc' | 'desc'
  view: UpcomingView
}

function one(value: unknown): string | null {
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' ? first : null
}

/** Reads the page state from the address, ignoring anything it does not recognise. */
export function parseUpcomingQuery(query: Record<string, unknown>): UpcomingQuery {
  const tabValue = one(query.tab)
  const tab: UpcomingTab = (UPCOMING_TABS as readonly string[]).includes(tabValue ?? '') ? (tabValue as UpcomingTab) : 'upcoming'
  const filter = one(query.state)
  const sorts: readonly string[] = UPCOMING_SORTS[tab]
  const sortValue = one(query.sort)
  const sort = (sorts.includes(sortValue ?? '') ? sortValue : sorts[0]) as UpcomingSort
  const orderValue = one(query.order)
  const library = Number(one(query.libraryId))
  return {
    tab,
    filter: tab === 'upcoming' && (UPCOMING_FILTERS as readonly string[]).includes(filter ?? '') ? (filter as UpcomingFilter) : 'all',
    sort,
    order: orderValue === 'asc' || orderValue === 'desc' ? orderValue : defaultOrder(sort),
    view: one(query.view) === 'list' ? 'list' : 'grid',
    libraryId: Number.isInteger(library) && library > 0 ? library : null,
    q: one(query.q) ?? '',
  }
}

/** The address for a page state, defaults left out so a plain visit stays `/releases`. */
export function toUpcomingQuery(state: UpcomingQuery): Record<string, string> {
  const query: Record<string, string> = {}
  if (state.tab !== 'upcoming') query.tab = state.tab
  if (state.tab === 'upcoming' && state.filter !== 'all') query.state = state.filter
  if (state.sort !== UPCOMING_SORTS[state.tab][0]) query.sort = state.sort
  if (state.order !== defaultOrder(state.sort)) query.order = state.order
  if (state.view !== 'grid') query.view = state.view
  if (state.libraryId !== null) query.libraryId = String(state.libraryId)
  if (state.q.trim()) query.q = state.q
  return query
}

/** A release's own cover, or null to fall back on the series' latest owned volume. */
export function releaseCoverUrl(release: SeriesReleaseOverviewRelease | null): string | null {
  if (!release?.coverVersion) return null
  return `/api/v1/series-releases/${release.id}/cover?v=${release.coverVersion}`
}
