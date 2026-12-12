import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>() }))

vi.mock('@/lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/api')>()), api: apiMock }))

import { resetReleaseOverviewForTests } from '../composables/useReleaseOverview'
import ReleaseCheckIntervalCard from './ReleaseCheckIntervalCard.vue'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function licensing(checkEveryDays: number) {
  return {
    settings: { libraryIds: [2], checkEveryDays },
    status: { running: false, progressLines: null, lastRunAt: null, lastRunSeries: null, lastRunLicensed: null, lastRunError: null },
  }
}

describe('ReleaseCheckIntervalCard', () => {
  beforeEach(() => {
    apiMock.mockReset()
    resetReleaseOverviewForTests()
  })

  it('shows the saved interval and saves a new one', async () => {
    apiMock.mockImplementation((input, init) => {
      if (String(input).endsWith('/overview')) return Promise.resolve(json({ series: [], checkEveryDays: 14 }))
      return Promise.resolve(json(licensing(init?.method === 'PATCH' ? 14 : 30)))
    })
    const wrapper = mount(ReleaseCheckIntervalCard)
    await flushPromises()

    const input = wrapper.get<HTMLInputElement>('[data-testid="release-check-interval-input"]')
    expect(input.element.value).toBe('30')
    expect(wrapper.find('button[type="submit"]').exists()).toBe(false)

    await input.setValue('14')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(apiMock).toHaveBeenCalledWith(
      '/api/v1/series-releases/licensing',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ checkEveryDays: 14 }) }),
    )
    expect(apiMock).toHaveBeenCalledWith('/api/v1/series-releases/overview', undefined)
  })

  it('does not save a value out of range', async () => {
    apiMock.mockResolvedValue(json(licensing(30)))
    const wrapper = mount(ReleaseCheckIntervalCard)
    await flushPromises()

    await wrapper.get('[data-testid="release-check-interval-input"]').setValue('0')

    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
  })
})
