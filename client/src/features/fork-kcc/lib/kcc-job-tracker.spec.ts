import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { KccConvertJob } from '@bookorbit/types'
import type { kccApi } from './kcc-api'

const api = vi.hoisted(() => ({ jobs: vi.fn<typeof kccApi.jobs>() }))
vi.mock('./kcc-api', () => ({ kccApi: api }))

import { dismissKccProgress, kccSession, resetKccJobTracker, resumeKccJobs, trackKccJobs } from './kcc-job-tracker'

function list(jobs: KccConvertJob[], serverTime = '2026-11-26T00:00:10.000Z', bootId = 'b1') {
  return { jobs, serverTime, bootId }
}

function job(id: string, state: KccConvertJob['state'], extra: Partial<KccConvertJob> = {}): KccConvertJob {
  return {
    id,
    bookId: 1,
    title: `Book ${id}`,
    mode: 'keep',
    state,
    error: null,
    outputName: null,
    warning: null,
    removedPages: 0,
    ignoredOptions: [],
    createdAt: '2026-11-26T00:00:00.000Z',
    finishedAt: null,
    updatedAt: '2026-11-26T00:00:00.000Z',
    ...extra,
  }
}

describe('kcc job tracker', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
  })

  afterEach(() => {
    resetKccJobTracker()
    vi.useRealTimers()
  })

  it('follows a batch with one request per round and counts it down', async () => {
    trackKccJobs([job('a', 'running'), job('b', 'queued'), job('c', 'queued')])
    expect(kccSession.value).toMatchObject({ total: 3, remaining: 3, visible: true })
    expect(kccSession.value.current?.id).toBe('a')

    api.jobs.mockResolvedValueOnce(list([job('a', 'done', { outputName: 'a_kcc.cbz' }), job('b', 'running')], 'T1'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(api.jobs).toHaveBeenCalledTimes(1)
    expect(api.jobs).toHaveBeenLastCalledWith(undefined)
    expect(kccSession.value).toMatchObject({ done: 1, remaining: 2 })
    expect(kccSession.value.current?.id).toBe('b')

    api.jobs.mockResolvedValueOnce(list([job('b', 'failed', { error: 'bad archive' }), job('c', 'done')], 'T2'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(api.jobs).toHaveBeenLastCalledWith('T1')
    expect(kccSession.value).toMatchObject({ done: 2, failed: 1, remaining: 0, visible: true })

    // Finished: no more requests, and a failure keeps the card up.
    await vi.advanceTimersByTimeAsync(30000)
    expect(api.jobs).toHaveBeenCalledTimes(2)
    expect(kccSession.value.visible).toBe(true)
  })

  it('hides a clean finish by itself, and dismissing clears the session', async () => {
    trackKccJobs([job('a', 'running')])
    api.jobs.mockResolvedValue(list([job('a', 'done')]))
    await vi.advanceTimersByTimeAsync(3000)
    expect(kccSession.value.visible).toBe(true)
    await vi.advanceTimersByTimeAsync(20000)
    expect(kccSession.value).toMatchObject({ visible: false, total: 0 })
  })

  it('keeps counting after the card is hidden, and shows it again for a new conversion', async () => {
    trackKccJobs([job('a', 'running')])
    dismissKccProgress()
    expect(kccSession.value.visible).toBe(false)
    trackKccJobs([job('b', 'queued')])
    expect(kccSession.value).toMatchObject({ visible: true, total: 2 })
  })

  it('marks conversions BookOrbit forgot (a restart) as failed instead of waiting forever', async () => {
    trackKccJobs([job('a', 'running')])
    api.jobs.mockResolvedValueOnce(list([job('a', 'running')], 'T1', 'boot-1'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(kccSession.value.remaining).toBe(1)
    api.jobs.mockResolvedValueOnce(list([], 'T2', 'boot-2'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(kccSession.value.jobs[0]).toMatchObject({ state: 'failed', error: expect.stringContaining('restarted') })
    expect(kccSession.value.remaining).toBe(0)
  })

  it("shows a KOReader device's conversion started while the page was open, and follows it", async () => {
    api.jobs.mockResolvedValueOnce(list([], 'T0'))
    await resumeKccJobs()
    expect(kccSession.value.visible).toBe(false)

    // nothing new: one small look every 15 s, nothing shown
    api.jobs.mockResolvedValueOnce(list([], 'T1'))
    await vi.advanceTimersByTimeAsync(15000)
    expect(api.jobs).toHaveBeenLastCalledWith('T0')
    expect(kccSession.value.visible).toBe(false)

    // OrbitShelf started one: shown, then followed every 3 s until it's done
    api.jobs.mockResolvedValueOnce(list([job('k', 'running', { forDevice: true })], 'T2'))
    await vi.advanceTimersByTimeAsync(15000)
    expect(kccSession.value).toMatchObject({ visible: true, remaining: 1 })
    expect(kccSession.value.current).toMatchObject({ id: 'k', forDevice: true })

    api.jobs.mockResolvedValueOnce(list([job('k', 'done', { forDevice: true })], 'T3'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(api.jobs).toHaveBeenLastCalledWith('T2')
    expect(kccSession.value).toMatchObject({ remaining: 0, done: 1 })
  })

  it('counts a conversion started elsewhere while a batch is followed', async () => {
    trackKccJobs([job('a', 'running')])
    api.jobs.mockResolvedValueOnce(list([job('a', 'running'), job('k', 'queued', { forDevice: true })], 'T1'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(kccSession.value).toMatchObject({ total: 2, remaining: 2 })
  })

  it('does not look while the page is hidden', async () => {
    api.jobs.mockResolvedValueOnce(list([], 'T0'))
    await resumeKccJobs()
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await vi.advanceTimersByTimeAsync(45000)
    expect(api.jobs).toHaveBeenCalledTimes(1)
    hidden.mockRestore()
  })
})
