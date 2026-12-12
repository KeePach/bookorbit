import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { SeriesReleaseOverviewSeries, SeriesReleasesOverviewResponse } from '@bookorbit/types'

const { apiMock, copyMock } = vi.hoisted(() => ({
  apiMock: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(),
  copyMock: vi.fn<(text: string) => Promise<boolean>>(),
}))

vi.mock('@/lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/api')>()), api: apiMock }))
vi.mock('@/lib/clipboard', () => ({ copyToClipboard: copyMock }))
vi.mock('@/features/library/composables/useLibraries', async () => {
  const { ref } = await import('vue')
  return {
    useLibraries: () => ({
      libraries: ref([
        { id: 1, name: 'Manga', accessLevel: 'owner' },
        { id: 2, name: 'Comics', accessLevel: 'viewer' },
      ]),
      fetchLibraries: vi.fn<() => Promise<void>>(),
    }),
  }
})

import { resetReleaseOverviewForTests } from '../composables/useReleaseOverview'
import ReleaseAgendaView from './ReleaseAgendaView.vue'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function series(overrides: Partial<SeriesReleaseOverviewSeries>): SeriesReleaseOverviewSeries {
  return {
    seriesId: 1,
    name: 'Series',
    finished: false,
    checkedAt: '2026-11-10',
    started: true,
    trackedSince: '2026-11-01',
    libraryIds: [1],
    licensed: true,
    coverBookId: null,
    releases: [],
    ...overrides,
  }
}

function overview(): SeriesReleasesOverviewResponse {
  return {
    checkEveryDays: 30,
    series: [
      series({
        seriesId: 3,
        name: 'Aki Sora',
        coverBookId: 30,
        storeUrl: 'https://store.example/aki-sora',
        releases: [
          { id: 1, volume: '6', releaseDate: '2026-11-10', note: 'Pre-order', coverVersion: 77 },
          { id: 2, volume: '7', releaseDate: '2027-01-10', note: null, coverVersion: null },
        ],
      }),
      series({ seriesId: 5, name: 'Check Series', checkedAt: '2026-01-01', libraryIds: [2] }),
      series({ seriesId: 6, name: 'New Series', started: false, releases: [{ id: 4, volume: '2', releaseDate: null, note: null }] }),
      series({ seriesId: 7, name: 'Caught Up' }),
      series({ seriesId: 9, name: 'All Done', finished: true }),
    ],
  }
}

const LICENSING = {
  settings: { libraryIds: [], checkEveryDays: 30 },
  status: { running: false, progressLines: null, lastRunAt: null, lastRunSeries: null, lastRunLicensed: null, lastRunError: null },
}

/** The server: `current` is what the overview answers, so a test can change it after an action. */
let current: SeriesReleasesOverviewResponse

function route(body: SeriesReleasesOverviewResponse) {
  current = body
  apiMock.mockImplementation((input) => {
    const url = String(input)
    if (url.endsWith('/overview')) return Promise.resolve(json(current))
    if (url.includes('/licensing')) return Promise.resolve(json(LICENSING))
    if (url.includes('/mangabaka-sync/settings'))
      return Promise.resolve(json({ configured: false, tokenHint: null, enabled: false, running: false, series: [] }))
    if (url.includes('/collect')) return Promise.resolve(json({ collected: { volume: '6', status: 'collected' }, next: null }))
    if (url.includes('/release-tracking'))
      return Promise.resolve(json({ seriesId: 5, tracking: true, finished: false, checkedAt: '2026-11-15', storeUrl: null, started: true }))
    return Promise.resolve(json({ path: '/api/v1/series-releases/calendar.ics?token=7.abc' }))
  })
}

async function mountView(body: SeriesReleasesOverviewResponse = overview(), query: Record<string, string> = {}) {
  route(body)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/releases', name: 'series-releases', component: ReleaseAgendaView },
      { path: '/series/:seriesId', name: 'series-detail', component: { template: '<div />' } },
    ],
  })
  await router.push({ path: '/releases', query })
  await router.isReady()
  const wrapper = mount(ReleaseAgendaView, {
    global: {
      plugins: [router],
      stubs: {
        BrowseHeader: { template: '<div><slot name="facts" /><slot name="actions" /><slot name="bar" /></div>' },
        BrowseInlineGroup: { template: '<div><slot /></div>' },
        BrowseSortControl: { template: '<div><slot /></div>' },
        BrowseViewControls: { template: '<div />' },
        BrowseLibraryPicker: { template: '<div data-testid="library-picker" />' },
      },
    },
  })
  await flushPromises()
  return { wrapper, router }
}

type Wrapper = Awaited<ReturnType<typeof mountView>>['wrapper']

function cardNames(wrapper: Wrapper): string[] {
  return wrapper.findAll('[data-testid="upcoming-card"]').map((card) => card.get('a[title]').text())
}

function headings(wrapper: Wrapper): string[] {
  return wrapper.findAll('[data-testid^="upcoming-group-"] h2').map((heading) => heading.find('span').text())
}

async function openTab(wrapper: Wrapper, tab: string) {
  await wrapper.get(`[data-testid="upcoming-tab-${tab}"]`).trigger('click')
  await flushPromises()
}

describe('ReleaseAgendaView', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 15, 12))
    apiMock.mockReset()
    copyMock.mockReset()
    resetReleaseOverviewForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows each series once, in the month of its oldest waiting volume, with Check due on top', async () => {
    const { wrapper } = await mountView()

    expect(headings(wrapper)).toEqual(['Check due', 'November 2026'])
    expect(cardNames(wrapper)).toEqual(['Check Series', 'Aki Sora'])
    const aki = wrapper.findAll('[data-testid="upcoming-card"]')[1]
    expect(aki.attributes('data-kind')).toBe('overdue')
    expect(aki.findAll('[data-testid="upcoming-volume-segment"]')).toHaveLength(2)
    expect(aki.get('[data-testid="upcoming-volume-chip"]').text()).toBe('7 · Jan 10')
    expect(aki.get('[data-testid="upcoming-card-detail"]').text()).toBe('6 · Nov 10, 2026')
    const images = aki.findAll('img').map((img) => img.attributes('src'))
    expect(images).toContain('/api/v1/series-releases/1/cover?v=77')
    // Vol. 7 has no cover of its own, so it shows as a chip, not in the fan.
    expect(images).toHaveLength(1)
    expect(wrapper.text()).toContain('4 tracked series · 2 volumes waiting')
  })

  it('drops the months when sorted by series name, keeping Check due on top', async () => {
    const body = overview()
    body.series.push(series({ seriesId: 11, name: 'Zeta', releases: [{ id: 9, volume: '1', releaseDate: '2026-11-20', note: null }] }))
    body.series.push(series({ seriesId: 12, name: 'Beta', releases: [{ id: 10, volume: '1', releaseDate: '2027-03-01', note: null }] }))

    const byDate = await mountView(body)
    expect(headings(byDate.wrapper)).toEqual(['Check due', 'November 2026', 'March 2027'])
    expect(cardNames(byDate.wrapper)).toEqual(['Check Series', 'Aki Sora', 'Zeta', 'Beta'])

    resetReleaseOverviewForTests()
    const byName = await mountView(body, { sort: 'name' })
    expect(headings(byName.wrapper)).toEqual(['Check due'])
    expect(cardNames(byName.wrapper)).toEqual(['Check Series', 'Aki Sora', 'Beta', 'Zeta'])
  })

  it('counts series per tab and keeps No date and Up to date in their own tabs', async () => {
    const { wrapper, router } = await mountView()

    expect(wrapper.get('[data-testid="upcoming-tab-upcoming"]').text()).toContain('2')
    expect(wrapper.get('[data-testid="upcoming-tab-nodate"]').text()).toContain('1')
    expect(wrapper.get('[data-testid="upcoming-tab-uptodate"]').text()).toContain('1')

    await openTab(wrapper, 'nodate')
    expect(router.currentRoute.value.query).toEqual({ tab: 'nodate' })
    expect(cardNames(wrapper)).toEqual(['New Series'])
    expect(wrapper.text()).toContain('No volume tracked yet')

    await openTab(wrapper, 'uptodate')
    expect(cardNames(wrapper)).toEqual(['Caught Up'])
    expect(wrapper.get('[data-testid="upcoming-card-pill"]').text()).toBe('Check in 25d')
  })

  it('narrows the Upcoming tab with a status chip and writes it into the address', async () => {
    const { wrapper, router } = await mountView()

    const check = wrapper.findAll('[role="tab"]').find((tab) => tab.text().startsWith('Check due'))!
    expect(check.text()).toContain('1')
    await check.trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.query).toEqual({ state: 'check' })
    expect(cardNames(wrapper)).toEqual(['Check Series'])
  })

  it('reads the list view back from the address, one row per series with its chips and store link', async () => {
    const { wrapper } = await mountView(overview(), { view: 'list' })

    expect(wrapper.findAll('[data-testid="upcoming-card"]')).toHaveLength(0)
    const rows = wrapper.findAll('[data-testid="upcoming-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[1].text()).toContain('Pre-order')
    expect(rows[1].text()).toContain('7 · Jan 10')
    expect(wrapper.find('a[href="https://store.example/aki-sora"]').attributes('rel')).toContain('noopener')
  })

  it('marks a volume as got from its card, and the card moves to the next one', async () => {
    const { wrapper } = await mountView()
    const after = overview()
    after.series[0].releases = after.series[0].releases.slice(1)
    current = after

    await wrapper.get('[data-testid="upcoming-card-collect"]').trigger('click')
    await flushPromises()

    expect(apiMock).toHaveBeenCalledWith('/api/v1/series/3/releases/1/collect', expect.objectContaining({ method: 'POST' }))
    expect(headings(wrapper)).toEqual(['Check due', 'January 2027'])
    expect(wrapper.find('[data-testid="upcoming-card-collect"]').exists()).toBe(false)
  })

  it('marks a series checked from its card, only where the caller may edit it', async () => {
    const editable = overview()
    editable.series[1].libraryIds = [1]
    const { wrapper } = await mountView(editable)

    await wrapper.get('[data-testid="upcoming-card-checked"]').trigger('click')
    await flushPromises()

    expect(apiMock).toHaveBeenCalledWith(
      '/api/v1/series/5/release-tracking',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ checkedToday: true }) }),
    )

    resetReleaseOverviewForTests()
    const readOnly = await mountView()
    expect(readOnly.wrapper.find('[data-testid="upcoming-card-checked"]').exists()).toBe(false)
  })

  it('draws a page of cards at a time', async () => {
    const many = {
      checkEveryDays: 30,
      series: Array.from({ length: 70 }, (_, i) => series({ seriesId: 100 + i, name: `New ${String(i).padStart(2, '0')}`, started: false })),
    }
    const { wrapper } = await mountView(many, { tab: 'nodate' })

    expect(wrapper.findAll('[data-testid="upcoming-card"]')).toHaveLength(60)
    await wrapper.get('[data-testid="upcoming-more"] button').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('[data-testid="upcoming-card"]')).toHaveLength(70)
    expect(wrapper.find('[data-testid="upcoming-more"]').exists()).toBe(false)
  })

  it('keeps the options in their own tab, with the volumes saved without a date', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('[data-testid="upcoming-options"]').exists()).toBe(false)

    await openTab(wrapper, 'options')

    expect(wrapper.find('[data-testid="upcoming-options"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="release-check-interval-card"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="series-licensing-card"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="mangabaka-sync-card"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="release-colors-card"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="undated-volume-row"]').text()).toContain('New Series')
    expect(wrapper.findAll('[data-testid="upcoming-card"]')).toHaveLength(0)
  })

  it('offers to clear filters that match nothing', async () => {
    const { wrapper, router } = await mountView(overview(), { q: 'zzz' })

    expect(wrapper.text()).toContain('Nothing upcoming matches these filters.')
    await wrapper
      .findAll('button')
      .find((button) => button.text().includes('Clear filters'))!
      .trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.query).toEqual({})
    expect(cardNames(wrapper)).toHaveLength(2)
  })

  it('offers the calendar link and copies it as an absolute address', async () => {
    copyMock.mockResolvedValue(true)
    const { wrapper } = await mountView()

    const download = wrapper.find('a[download]')
    expect(download.attributes('href')).toContain('/api/v1/series-releases/calendar.ics?token=')

    await wrapper
      .findAll('button')
      .find((button) => button.text().includes('Copy calendar link'))!
      .trigger('click')
    await flushPromises()
    expect(copyMock).toHaveBeenCalledWith(expect.stringMatching(/^http.*\/api\/v1\/series-releases\/calendar\.ics\?token=7\.abc$/))
  })

  it('explains itself when nothing is tracked', async () => {
    const { wrapper } = await mountView({ series: [] })

    expect(wrapper.text()).toContain('No upcoming volumes yet')
  })
})
