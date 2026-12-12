import { describe, expect, it } from 'vitest'

import {
  CHECK_EVERY_DAYS,
  coverCheckInDays,
  datedReleases,
  daysUntil,
  isCheckDue,
  isCoverCheckDue,
  parseLocalDay,
  releaseState,
  seriesStatus,
  trackedKind,
} from './release-state'

const NOW = new Date(2026, 10, 14, 15, 30)

describe('parseLocalDay', () => {
  it('reads a real day as local midnight and refuses anything else', () => {
    expect(parseLocalDay('2026-12-19')).toEqual(new Date(2026, 11, 19))
    expect(parseLocalDay('2026-02-30')).toBeNull()
    expect(parseLocalDay('12/19/2026')).toBeNull()
    expect(parseLocalDay('')).toBeNull()
  })
})

describe('daysUntil', () => {
  it('counts whole days from today whatever the time of day', () => {
    expect(daysUntil('2026-11-14', NOW)).toBe(0)
    expect(daysUntil('2026-11-15', NOW)).toBe(1)
    expect(daysUntil('2026-12-19', NOW)).toBe(35)
    expect(daysUntil('2026-11-13', NOW)).toBe(-1)
    expect(daysUntil('2026-11-14', new Date(2026, 10, 14, 0, 0, 1))).toBe(0)
  })

  it('is null without a usable date', () => {
    expect(daysUntil(null, NOW)).toBeNull()
    expect(daysUntil('soon', NOW)).toBeNull()
  })
})

describe('releaseState', () => {
  it('sorts a volume by how close its date is', () => {
    expect(releaseState({ releaseDate: null }, NOW)).toBe('undated')
    expect(releaseState({ releaseDate: '2026-11-01' }, NOW)).toBe('overdue')
    expect(releaseState({ releaseDate: '2026-11-14' }, NOW)).toBe('today')
    expect(releaseState({ releaseDate: '2026-11-28' }, NOW)).toBe('soon')
    expect(releaseState({ releaseDate: '2026-11-29' }, NOW)).toBe('scheduled')
    expect(releaseState({ releaseDate: '2026-11-29' }, NOW, 30)).toBe('soon')
  })
})

describe('seriesStatus', () => {
  const base = { finished: false, checkedAt: '2026-11-10', started: true }
  const volume = (id: number, releaseDate: string | null) => ({ id, volume: String(id), releaseDate, note: null })

  it('waits on the oldest dated volume, whatever else is listed', () => {
    const status = seriesStatus({ ...base, releases: [volume(7, '2027-01-12'), volume(3, '2026-10-07'), volume(9, null)] }, NOW)
    expect(status).toMatchObject({ kind: 'overdue', anchor: { id: 3 }, count: 2, checkInDays: null })
    expect(seriesStatus({ ...base, releases: [volume(6, '2026-11-20')] }, NOW).kind).toBe('soon')
    expect(seriesStatus({ ...base, releases: [volume(6, '2026-11-14')] }, NOW).kind).toBe('today')
    expect(seriesStatus({ ...base, releases: [volume(6, '2027-06-15')] }, NOW).kind).toBe('scheduled')
  })

  it('is No date while nobody has worked on the series, even with an old undated volume', () => {
    expect(seriesStatus({ ...base, started: false, checkedAt: '2026-01-01', releases: [] }, NOW).kind).toBe('undated')
    expect(seriesStatus({ ...base, started: false, releases: [volume(2, null)] }, NOW)).toMatchObject({ kind: 'undated', anchor: null, count: 0 })
  })

  it('is Up to date after a Got it or Checked today, then Check due once the interval has passed', () => {
    expect(seriesStatus({ ...base, releases: [] }, NOW)).toMatchObject({ kind: 'caughtUp', checkInDays: 26 })
    expect(seriesStatus({ ...base, checkedAt: '2026-10-16', releases: [] }, NOW)).toMatchObject({ kind: 'caughtUp', checkInDays: 1 })
    expect(seriesStatus({ ...base, checkedAt: '2026-10-15', releases: [] }, NOW)).toMatchObject({ kind: 'check', checkInDays: 0 })
    expect(seriesStatus({ ...base, checkedAt: '2026-01-01', releases: [volume(2, null)] }, NOW).kind).toBe('check')
  })

  it('follows the check interval it is given', () => {
    expect(seriesStatus({ ...base, releases: [] }, NOW, 4).kind).toBe('check')
    expect(seriesStatus({ ...base, releases: [] }, NOW, 5)).toMatchObject({ kind: 'caughtUp', checkInDays: 1 })
  })

  it('counts an answer from an older server, with no started flag, as started', () => {
    expect(seriesStatus({ finished: false, checkedAt: '2026-11-10', releases: [] }, NOW).kind).toBe('caughtUp')
  })

  it('is finished when no more volumes are expected and nothing dated waits', () => {
    expect(seriesStatus({ ...base, finished: true, releases: [] }, NOW).kind).toBe('finished')
    expect(seriesStatus({ ...base, finished: true, started: false, releases: [volume(2, null)] }, NOW).kind).toBe('finished')
    expect(seriesStatus({ ...base, finished: true, releases: [volume(2, '2026-12-19')] }, NOW).kind).toBe('scheduled')
  })
})

describe('datedReleases', () => {
  it('keeps the dated volumes, oldest first', () => {
    const list = [{ releaseDate: '2027-01-12' }, { releaseDate: null }, { releaseDate: '2026-10-07' }]
    expect(datedReleases(list).map((release) => release.releaseDate)).toEqual(['2026-10-07', '2027-01-12'])
  })
})

describe('isCheckDue', () => {
  const tracked = { tracking: true, finished: false, started: true }

  it('is due once an Up to date series has waited the whole interval', () => {
    expect(isCheckDue({ ...tracked, checkedAt: '2026-10-01' }, [], NOW)).toBe(true)
    const exactly = new Date(2026, 10, 14 - CHECK_EVERY_DAYS)
    const checkedAt = `${exactly.getFullYear()}-${String(exactly.getMonth() + 1).padStart(2, '0')}-${String(exactly.getDate()).padStart(2, '0')}`
    expect(isCheckDue({ ...tracked, checkedAt }, [], NOW)).toBe(true)
  })

  it('is not due right after a check, with a dated volume waiting, or before anything was done', () => {
    expect(isCheckDue({ ...tracked, checkedAt: '2026-11-10' }, [], NOW)).toBe(false)
    expect(isCheckDue({ ...tracked, checkedAt: '2026-01-01' }, [{ releaseDate: '2026-12-19' }], NOW)).toBe(false)
    expect(isCheckDue({ ...tracked, started: false, checkedAt: '2026-01-01' }, [], NOW)).toBe(false)
  })

  it('is never due for a series that is not followed or has no more volumes', () => {
    expect(isCheckDue({ ...tracked, tracking: false, checkedAt: '2026-01-01' }, [], NOW)).toBe(false)
    expect(isCheckDue({ ...tracked, finished: true, checkedAt: '2026-01-01' }, [], NOW)).toBe(false)
  })
})

describe('trackedKind', () => {
  it('is the kind of the series status', () => {
    expect(trackedKind({ finished: false, checkedAt: '2026-11-10', started: false, releases: [] }, NOW)).toBe('undated')
    expect(trackedKind({ finished: false, checkedAt: '2026-11-10', releases: [{ releaseDate: '2026-11-20' }] }, NOW)).toBe('soon')
  })
})

describe('cover checks', () => {
  it('counts the days from the last start over, for a volume without a cover', () => {
    expect(coverCheckInDays({ hasCover: false, coverCheckDays: 14, coverCheckedAt: '2026-11-10' }, NOW)).toBe(10)
    expect(isCoverCheckDue({ hasCover: false, coverCheckDays: 14, coverCheckedAt: '2026-11-10' }, NOW)).toBe(false)
    expect(isCoverCheckDue({ hasCover: false, coverCheckDays: 4, coverCheckedAt: '2026-11-10' }, NOW)).toBe(true)
  })

  it('has nothing to say once a cover is in, or without a reminder', () => {
    expect(coverCheckInDays({ hasCover: true, coverCheckDays: 4, coverCheckedAt: '2026-01-01' }, NOW)).toBeNull()
    expect(coverCheckInDays({ hasCover: false, coverCheckDays: null, coverCheckedAt: '2026-01-01' }, NOW)).toBeNull()
  })

  it('is due for a volume already out that still has no cover', () => {
    expect(isCoverCheckDue({ hasCover: false, coverCheckDays: 7, coverCheckedAt: '2025-07-01' }, NOW)).toBe(true)
  })
})
