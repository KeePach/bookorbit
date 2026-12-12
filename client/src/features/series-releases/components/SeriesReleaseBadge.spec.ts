import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { SeriesReleasesOverviewResponse } from '@bookorbit/types'

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>() }))

vi.mock('@/lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/api')>()), api: apiMock }))

import { resetReleaseOverviewForTests } from '../composables/useReleaseOverview'
import SeriesReleaseBadge from './SeriesReleaseBadge.vue'

const NOW = new Date(2026, 10, 14, 12)

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

function overview(releaseDate: string | null, checkedAt = '2026-11-10'): SeriesReleasesOverviewResponse {
  return {
    series: [{ seriesId: 3, name: 'Aki Sora', finished: false, checkedAt, releases: [{ id: 1, volume: '6', releaseDate, note: null }] }],
  }
}

async function mountBadge(body: SeriesReleasesOverviewResponse, seriesId = 3) {
  apiMock.mockResolvedValue(json(body))
  const wrapper = mount(SeriesReleaseBadge, { props: { seriesId, now: NOW } })
  await flushPromises()
  return wrapper
}

describe('SeriesReleaseBadge', () => {
  beforeEach(() => {
    apiMock.mockReset()
    resetReleaseOverviewForTests()
  })

  it('shows how close the nearest volume is', async () => {
    expect((await mountBadge(overview('2026-11-14'))).text()).toContain('Today')
    resetReleaseOverviewForTests()
    expect((await mountBadge(overview('2026-11-20'))).text()).toContain('6d')
    resetReleaseOverviewForTests()
    expect((await mountBadge(overview('2026-11-01'))).text()).toContain('Out')
    resetReleaseOverviewForTests()
    expect((await mountBadge(overview('2026-12-19'))).text()).toContain('Dec 19')
  })

  it('asks for a check once an Up to date series waited the whole interval', async () => {
    expect((await mountBadge(overview(null, '2026-01-01'))).text()).toContain('Check')
    resetReleaseOverviewForTests()
    expect((await mountBadge(overview(null, '2026-11-10'))).text()).toContain('Up to date')
  })

  it('shows No date for a tracked series nobody has worked on yet', async () => {
    const body = overview(null, '2026-01-01')
    body.series[0].started = false
    body.series[0].releases = []
    expect((await mountBadge(body)).text()).toContain('No date')
  })

  it('follows the check interval the server sends', async () => {
    const body = { ...overview(null, '2026-11-10'), checkEveryDays: 3 }
    expect((await mountBadge(body)).text()).toContain('Check')
  })

  it('renders nothing for a series that is not tracked, or for no series at all', async () => {
    const wrapper = await mountBadge(overview('2026-12-19'), 999)
    expect(wrapper.find('[data-testid="series-release-badge"]').exists()).toBe(false)

    apiMock.mockResolvedValue(json(overview('2026-12-19')))
    const none = mount(SeriesReleaseBadge, { props: { seriesId: null, now: NOW } })
    await flushPromises()
    expect(none.find('[data-testid="series-release-badge"]').exists()).toBe(false)
  })

  it('finds the series through memberships when the legacy series id is empty', async () => {
    apiMock.mockResolvedValue(json(overview('2026-12-19')))
    const wrapper = mount(SeriesReleaseBadge, { props: { seriesIds: [null, 3], now: NOW } })
    await flushPromises()

    expect(wrapper.text()).toContain('Dec 19')
  })

  it('shows the tracked series with the nearest date when a book sits in several', async () => {
    const body = overview('2026-12-19')
    body.series.push({
      seriesId: 4,
      name: 'Other',
      finished: false,
      checkedAt: '2026-11-10',
      releases: [{ id: 9, volume: '2', releaseDate: '2026-11-20', note: null }],
    })
    apiMock.mockResolvedValue(json(body))
    const wrapper = mount(SeriesReleaseBadge, { props: { seriesIds: [3, 4], now: NOW } })
    await flushPromises()

    expect(wrapper.text()).toContain('6d')
  })

  it('draws the overlay variant as a dark cover pill', async () => {
    apiMock.mockResolvedValue(json(overview('2026-11-14')))
    const wrapper = mount(SeriesReleaseBadge, { props: { seriesId: 3, now: NOW, variant: 'overlay' } })
    await flushPromises()

    expect(wrapper.find('[data-testid="series-release-badge"]').classes()).toContain('bg-black/60')
    expect(wrapper.text()).toContain('Today')
  })

  it('asks the server once for a whole page of badges', async () => {
    apiMock.mockResolvedValue(json(overview('2026-12-19')))
    mount(SeriesReleaseBadge, { props: { seriesId: 3, now: NOW } })
    mount(SeriesReleaseBadge, { props: { seriesId: 4, now: NOW } })
    mount(SeriesReleaseBadge, { props: { seriesId: 5, now: NOW } })
    await flushPromises()

    expect(apiMock).toHaveBeenCalledTimes(1)
  })
})
