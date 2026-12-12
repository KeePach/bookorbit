import { describe, expect, it } from 'vitest'
import type { SeriesReleaseOverviewSeries } from '@bookorbit/types'
import {
  buildUpcomingItems,
  countByFilter,
  countByTab,
  groupItems,
  narrowItems,
  parseUpcomingQuery,
  releaseCoverUrl,
  sortItems,
  tabOf,
  toUpcomingQuery,
  type UpcomingItem,
} from './upcoming-items'

const NOW = new Date(2026, 11, 12, 12)

function series(overrides: Partial<SeriesReleaseOverviewSeries>): SeriesReleaseOverviewSeries {
  return {
    seriesId: 1,
    name: 'Series',
    finished: false,
    checkedAt: '2026-12-01',
    started: true,
    trackedSince: '2026-11-01',
    releases: [],
    libraryIds: [1],
    licensed: true,
    coverBookId: null,
    ...overrides,
  }
}

const volume = (id: number, label: string, releaseDate: string | null) => ({ id, volume: label, releaseDate, note: null, coverVersion: null })

/** Betrayed by the Hero: two volumes out, two far off, one saved without a date long ago. */
const BETRAYED = series({
  seriesId: 3890,
  name: 'Betrayed by the Hero',
  releases: [
    volume(7, 'Vol. 7', '2027-06-15'),
    volume(2, 'Vol. 2', '2025-07-29'),
    volume(6, 'Vol. 6', '2027-01-12'),
    volume(3, 'Vol. 3', '2025-10-07'),
    volume(9, 'Vol. 9', null),
  ],
})

const SAMPLE: SeriesReleaseOverviewSeries[] = [
  BETRAYED,
  series({ seriesId: 2, name: 'Asobi Asobase', releases: [volume(20, 'Omnibus 1', '2027-01-05'), volume(21, 'Omnibus 2', '2027-04-20')] }),
  series({ seriesId: 4, name: 'Aria', releases: [volume(40, 'Vol. 3', '2026-12-20')] }),
  series({ seriesId: 5, name: 'Zom 100', started: false, trackedSince: '2026-11-28', libraryIds: [2] }),
  series({ seriesId: 6, name: 'Akane-banashi', started: false, trackedSince: '2026-10-02' }),
  series({ seriesId: 7, name: 'Animan', checkedAt: '2026-12-10' }),
  series({ seriesId: 8, name: 'Ayako', checkedAt: '2026-10-01' }),
  series({ seriesId: 9, name: 'Done', finished: true }),
]

const ITEMS = buildUpcomingItems(SAMPLE, NOW)
const byId = (id: number) => ITEMS.find((item) => item.seriesId === id)!

describe('buildUpcomingItems', () => {
  it('makes one card per series, waiting on its oldest dated volume, with every dated volume along', () => {
    const betrayed = byId(3890)
    expect(ITEMS.filter((item) => item.seriesId === 3890)).toHaveLength(1)
    expect(betrayed).toMatchObject({ kind: 'overdue', anchor: { id: 2, volume: 'Vol. 2' }, day: new Date(2025, 6, 29) })
    expect(betrayed.releases.map((release) => release.volume)).toEqual(['Vol. 2', 'Vol. 3', 'Vol. 6', 'Vol. 7'])
  })

  it('moves the card to the next volume once the oldest is gone', () => {
    const after = buildUpcomingItems([{ ...BETRAYED, releases: BETRAYED.releases.filter((release) => release.id !== 2 && release.id !== 3) }], NOW)[0]
    expect(after).toMatchObject({ kind: 'scheduled', anchor: { volume: 'Vol. 6' }, day: new Date(2027, 0, 12) })
  })

  it('reads No date, Up to date and Check due for series with nothing dated, and leaves finished ones out', () => {
    expect(byId(5).kind).toBe('undated')
    expect(byId(7)).toMatchObject({ kind: 'caughtUp', checkInDays: 28 })
    expect(byId(8).kind).toBe('check')
    expect(ITEMS.some((item) => item.seriesId === 9)).toBe(false)
  })

  it('follows the check interval it is given', () => {
    const items = buildUpcomingItems([series({ seriesId: 7, checkedAt: '2026-12-10' })], NOW, 2)
    expect(items[0].kind).toBe('check')
  })
})

describe('tabs, chips and narrowing', () => {
  it('puts each card in one tab: dated and Check due in Upcoming', () => {
    expect(ITEMS.map((item) => [item.seriesId, tabOf(item)])).toEqual([
      [3890, 'upcoming'],
      [2, 'upcoming'],
      [4, 'upcoming'],
      [5, 'nodate'],
      [6, 'nodate'],
      [7, 'uptodate'],
      [8, 'upcoming'],
    ])
    expect(countByTab(ITEMS)).toEqual({ upcoming: 4, nodate: 2, uptodate: 1, options: 0 })
  })

  it('counts the status chips over the Upcoming tab only', () => {
    expect(countByFilter(ITEMS)).toEqual({ all: 4, out: 1, soon: 1, scheduled: 1, check: 1, cover: 0 })
  })

  it('narrows by library and by series or volume name', () => {
    expect(narrowItems(ITEMS, { q: '', libraryId: 2 }).map((item) => item.seriesId)).toEqual([5])
    expect(narrowItems(ITEMS, { q: 'omnibus 2', libraryId: null }).map((item) => item.seriesId)).toEqual([2])
    expect(narrowItems(ITEMS, { q: 'ARIA', libraryId: null }).map((item) => item.seriesId)).toEqual([4])
  })
})

describe('cover checks', () => {
  it('lists the volumes due for a cover check, without touching the status', () => {
    const covered = {
      id: 31,
      volume: 'Vol. 3',
      releaseDate: '2027-01-12',
      note: null,
      coverVersion: 5,
      coverCheckDays: 7,
      coverCheckedAt: '2026-01-01',
    }
    const due = {
      id: 32,
      volume: 'Vol. 4',
      releaseDate: '2027-02-12',
      note: null,
      coverVersion: null,
      coverCheckDays: 7,
      coverCheckedAt: '2026-12-05',
    }
    const waiting = {
      id: 33,
      volume: 'Vol. 5',
      releaseDate: '2027-03-12',
      note: null,
      coverVersion: null,
      coverCheckDays: 30,
      coverCheckedAt: '2026-12-05',
    }
    const none = { id: 34, volume: 'Vol. 6', releaseDate: '2027-04-12', note: null, coverVersion: null, coverCheckDays: null, coverCheckedAt: null }
    const [card] = buildUpcomingItems([series({ seriesId: 30, name: 'Covers', releases: [covered, due, waiting, none] })], NOW)

    expect(card.coverChecks).toEqual([32])
    expect(card.kind).toBe('scheduled')
    expect(countByFilter([card])).toMatchObject({ cover: 1, scheduled: 1 })
    expect(countByFilter(ITEMS).cover).toBe(0)
  })
})

describe('sorting and grouping', () => {
  const upcoming = ITEMS.filter((item) => tabOf(item) === 'upcoming')
  const names = (items: UpcomingItem[]) => items.map((item) => item.seriesName)

  it('puts Check due first, then the months oldest first, either way the months run', () => {
    expect(names(sortItems(upcoming, 'upcoming', 'date', 'asc'))).toEqual(['Ayako', 'Betrayed by the Hero', 'Aria', 'Asobi Asobase'])
    expect(names(sortItems(upcoming, 'upcoming', 'date', 'desc'))).toEqual(['Ayako', 'Asobi Asobase', 'Aria', 'Betrayed by the Hero'])
  })

  it('sorts A to Z inside each month by release date, and as one list by series name', () => {
    const cards = buildUpcomingItems(
      [
        series({ seriesId: 11, name: 'Zeta', releases: [volume(1, '1', '2026-12-14')] }),
        series({ seriesId: 12, name: 'Alpha', releases: [volume(2, '1', '2026-12-30')] }),
        series({ seriesId: 13, name: 'Beta', releases: [volume(3, '1', '2027-01-02')] }),
        series({ seriesId: 14, name: 'Mid', checkedAt: '2026-01-01' }),
      ],
      NOW,
    )
    expect(names(sortItems(cards, 'upcoming', 'date', 'asc'))).toEqual(['Mid', 'Alpha', 'Zeta', 'Beta'])
    // Newest months first; still A to Z inside each.
    expect(names(sortItems(cards, 'upcoming', 'date', 'desc'))).toEqual(['Mid', 'Beta', 'Alpha', 'Zeta'])
    // By name, Check due stays on top and the rest is one list.
    expect(names(sortItems(cards, 'upcoming', 'name', 'asc'))).toEqual(['Mid', 'Alpha', 'Beta', 'Zeta'])
    expect(names(sortItems(cards, 'upcoming', 'name', 'desc'))).toEqual(['Mid', 'Zeta', 'Beta', 'Alpha'])
    expect(groupItems(sortItems(cards, 'upcoming', 'name', 'asc'), 'upcoming', 'name').map((group) => [group.type, group.items.length])).toEqual([
      ['check', 1],
      ['all', 3],
    ])
  })

  it('sorts No date by the day tracking started, newest first, and Up to date by the next check', () => {
    const nodate = ITEMS.filter((item) => tabOf(item) === 'nodate')
    expect(names(sortItems(nodate, 'nodate', 'added', 'desc'))).toEqual(['Zom 100', 'Akane-banashi'])
    expect(names(sortItems(nodate, 'nodate', 'name', 'asc'))).toEqual(['Akane-banashi', 'Zom 100'])
    const later = buildUpcomingItems(
      [series({ seriesId: 20, name: 'Later', checkedAt: '2026-12-11' }), series({ seriesId: 21, name: 'Sooner', checkedAt: '2026-11-20' })],
      NOW,
    )
    expect(names(sortItems(later, 'uptodate', 'check', 'asc'))).toEqual(['Sooner', 'Later'])
  })

  it('groups the Upcoming tab into a Check due row and months, and other tabs into one run', () => {
    const groups = groupItems(sortItems(upcoming, 'upcoming', 'date', 'asc'), 'upcoming')
    expect(groups.map((group) => [group.key, group.type, group.items.length])).toEqual([
      ['check', 'check', 1],
      ['month-2025-6', 'month', 1],
      ['month-2026-11', 'month', 1],
      ['month-2027-0', 'month', 1],
    ])
    expect(groups[1].day).toEqual(new Date(2025, 6, 1))
    expect(
      groupItems(
        ITEMS.filter((item) => tabOf(item) === 'nodate'),
        'nodate',
      ).map((group) => group.type),
    ).toEqual(['all'])
    expect(groupItems([], 'upcoming')).toEqual([])
  })
})

describe('the address', () => {
  it('round-trips a page state and leaves defaults out', () => {
    const state = parseUpcomingQuery({ tab: 'nodate', sort: 'name', order: 'desc', view: 'list', libraryId: '4', q: 'aki' })
    expect(state).toEqual({ tab: 'nodate', filter: 'all', sort: 'name', order: 'desc', view: 'list', libraryId: 4, q: 'aki' })
    expect(toUpcomingQuery(state)).toEqual({ tab: 'nodate', sort: 'name', order: 'desc', view: 'list', libraryId: '4', q: 'aki' })
    expect(toUpcomingQuery(parseUpcomingQuery({}))).toEqual({})
    expect(parseUpcomingQuery({ tab: 'nodate' })).toMatchObject({ sort: 'added', order: 'desc' })
    expect(toUpcomingQuery(parseUpcomingQuery({ tab: 'nodate' }))).toEqual({ tab: 'nodate' })
  })

  it('ignores values it does not know, and a status chip outside the Upcoming tab', () => {
    expect(parseUpcomingQuery({ tab: 'nope', state: 'nope', sort: 'added', order: 'sideways', libraryId: '-1' })).toEqual({
      tab: 'upcoming',
      filter: 'all',
      sort: 'date',
      order: 'asc',
      view: 'grid',
      libraryId: null,
      q: '',
    })
    expect(parseUpcomingQuery({ tab: 'uptodate', state: 'out' }).filter).toBe('all')
    expect(parseUpcomingQuery({ state: 'check' }).filter).toBe('check')
  })
})

describe('releaseCoverUrl', () => {
  it('points at the release cover with its version, or nothing', () => {
    expect(releaseCoverUrl({ id: 5, volume: '1', releaseDate: null, note: null, coverVersion: 12 })).toBe('/api/v1/series-releases/5/cover?v=12')
    expect(releaseCoverUrl({ id: 5, volume: '1', releaseDate: null, note: null, coverVersion: null })).toBeNull()
    expect(releaseCoverUrl(null)).toBeNull()
  })
})
