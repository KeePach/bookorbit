import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { SeriesReleasesOverviewResponse } from '@bookorbit/types'

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>() }))

vi.mock('@/lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/api')>()), api: apiMock }))

import { useDisplaySettings } from '@/composables/useDisplaySettings'
import { RELEASE_COLORS_STORAGE_KEY, reloadReleaseColors } from '../composables/useReleaseColors'
import { resetReleaseOverviewForTests } from '../composables/useReleaseOverview'
import SeriesReleaseCoverMarks from './SeriesReleaseCoverMarks.vue'

const OVERVIEW: SeriesReleasesOverviewResponse = {
  series: [
    {
      seriesId: 3,
      name: 'Aki Sora',
      finished: false,
      checkedAt: '2099-01-01',
      releases: [{ id: 1, volume: '6', releaseDate: '2099-02-01', note: null }],
    },
  ],
}

type CoverBook = InstanceType<typeof SeriesReleaseCoverMarks>['$props']['book']

function book(overrides: Partial<CoverBook> = {}): CoverBook {
  return { status: 'present', rating: null, seriesId: null, seriesMemberships: [], ...overrides }
}

async function mountMarks(coverBook: CoverBook, fadeClass?: string) {
  apiMock.mockResolvedValue(new Response(JSON.stringify(OVERVIEW), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  const wrapper = mount(SeriesReleaseCoverMarks, { props: { book: coverBook, fadeClass } })
  await flushPromises()
  return wrapper
}

describe('SeriesReleaseCoverMarks', () => {
  beforeEach(() => {
    apiMock.mockReset()
    resetReleaseOverviewForTests()
    localStorage.removeItem(RELEASE_COLORS_STORAGE_KEY)
    reloadReleaseColors()
    useDisplaySettings().cardOverlays.value = ['rating']
  })

  it('frames the cover and shows the pill for a series the book is a member of', async () => {
    const wrapper = await mountMarks(
      book({
        seriesId: 9,
        seriesMemberships: [{ seriesId: 3, seriesName: 'Aki Sora', seriesIndex: null, displayOrder: 0, expectedBookCount: null }],
      }),
    )

    expect(wrapper.find('[data-testid="series-release-frame"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="series-release-badge"]').exists()).toBe(true)
  })

  it('shows nothing for a book outside tracked series', async () => {
    const wrapper = await mountMarks(book({ seriesId: 9 }))

    expect(wrapper.find('[data-testid="series-release-frame"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="series-release-badge"]').exists()).toBe(false)
  })

  it('leaves the frame to the missing-file border but keeps the pill', async () => {
    const wrapper = await mountMarks(book({ seriesId: 3, status: 'missing' }))

    expect(wrapper.find('[data-testid="series-release-frame"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="series-release-badge"]').exists()).toBe(true)
  })

  it('sits in the bottom-left corner, above the rating pill when the card shows one', async () => {
    const plain = await mountMarks(book({ seriesId: 3 }), 'group-hover:opacity-0')
    const pill = plain.find('[data-testid="series-release-cover-pill"]')
    expect(pill.classes()).toEqual(expect.arrayContaining(['left-1.5', 'bottom-1.5', 'group-hover:opacity-0']))

    resetReleaseOverviewForTests()
    const rated = await mountMarks(book({ seriesId: 3, rating: 4 }))
    expect(rated.find('[data-testid="series-release-cover-pill"]').classes()).toContain('bottom-6.5')

    resetReleaseOverviewForTests()
    useDisplaySettings().cardOverlays.value = []
    const ratingHidden = await mountMarks(book({ seriesId: 3, rating: 4 }))
    expect(ratingHidden.find('[data-testid="series-release-cover-pill"]').classes()).toContain('bottom-1.5')
  })
})
