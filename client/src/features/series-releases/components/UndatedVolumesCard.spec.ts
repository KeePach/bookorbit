import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { SeriesReleasesOverviewResponse } from '@bookorbit/types'

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>() }))

vi.mock('@/lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/api')>()), api: apiMock }))

import { resetReleaseOverviewForTests, useReleaseOverview } from '../composables/useReleaseOverview'
import UndatedVolumesCard from './UndatedVolumesCard.vue'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const OVERVIEW: SeriesReleasesOverviewResponse = {
  series: [
    {
      seriesId: 3,
      name: 'Beta',
      finished: false,
      checkedAt: '2026-11-10',
      releases: [
        { id: 1, volume: '6', releaseDate: '2026-12-19', note: null },
        { id: 2, volume: '7', releaseDate: null, note: null },
      ],
    },
    { seriesId: 4, name: 'Alpha', finished: false, checkedAt: '2026-11-10', releases: [{ id: 5, volume: '2', releaseDate: null, note: null }] },
  ],
}

async function mountCard() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/series/:seriesId', name: 'series-detail', component: { template: '<div />' } }],
  })
  apiMock.mockImplementation((input, init) => Promise.resolve(init?.method === 'DELETE' ? new Response(null, { status: 204 }) : json(OVERVIEW)))
  await useReleaseOverview().ensure()
  const wrapper = mount(UndatedVolumesCard, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

// The overview is shared module state: a card left mounted would redraw when the next test loads it.
enableAutoUnmount(afterEach)

describe('UndatedVolumesCard', () => {
  beforeEach(() => {
    apiMock.mockReset()
    resetReleaseOverviewForTests()
  })

  it('lists only the volumes without a date, by series', async () => {
    const wrapper = await mountCard()

    expect(wrapper.findAll('[data-testid="undated-volume-row"]').map((row) => row.text())).toEqual([
      expect.stringContaining('Alpha'),
      expect.stringContaining('Beta'),
    ])
    expect(wrapper.text()).toContain('2 volumes without a date')
  })

  it('opens one in the editor and deletes one', async () => {
    const wrapper = await mountCard()
    const [first] = wrapper.findAll('[data-testid="undated-volume-row"]')

    await first
      .findAll('button')
      .find((button) => button.text() === 'Add date')!
      .trigger('click')
    expect(wrapper.emitted('edit')?.[0]).toEqual([{ seriesId: 4, releaseId: 5 }])

    await first
      .findAll('button')
      .find((button) => button.text() === 'Delete')!
      .trigger('click')
    await flushPromises()
    expect(apiMock).toHaveBeenCalledWith('/api/v1/series/4/releases/5', expect.objectContaining({ method: 'DELETE' }))
  })

  it('shows nothing when every volume has a date', async () => {
    apiMock.mockResolvedValue(json({ series: [{ ...OVERVIEW.series[0], releases: [OVERVIEW.series[0].releases[0]] }] }))
    await useReleaseOverview().ensure()
    const wrapper = mount(UndatedVolumesCard, {
      global: { plugins: [createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] })] },
    })
    await flushPromises()

    expect(wrapper.find('[data-testid="undated-volumes-card"]').exists()).toBe(false)
  })
})
