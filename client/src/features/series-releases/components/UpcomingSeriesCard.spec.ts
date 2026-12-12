import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { SeriesReleaseOverviewSeries } from '@bookorbit/types'
import { buildUpcomingItems, type UpcomingItem } from '../lib/upcoming-items'
import UpcomingSeriesCard from './UpcomingSeriesCard.vue'

const NOW = new Date(2026, 11, 12, 12)

function item(overrides: Partial<SeriesReleaseOverviewSeries>) {
  return buildUpcomingItems(
    [
      {
        seriesId: 3,
        name: 'Betrayed',
        finished: false,
        checkedAt: '2026-12-01',
        started: true,
        releases: [],
        libraryIds: [1],
        coverBookId: 30,
        ...overrides,
      },
    ],
    NOW,
  )[0]
}

const volume = (id: number, releaseDate: string) => ({ id, volume: `Vol. ${id}`, releaseDate, note: null, coverVersion: null })

function mountCard(props: { item: UpcomingItem; editable?: boolean }) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/series/:seriesId', name: 'series-detail', component: { template: '<div />' } }],
  })
  return mount(UpcomingSeriesCard, { props: { now: NOW, ...props }, global: { plugins: [router] } })
}

describe('UpcomingSeriesCard', () => {
  it('wears the status of its oldest volume and shows the later ones as chips, then a count', () => {
    const wrapper = mountCard({
      item: item({ releases: [volume(2, '2025-07-29'), volume(3, '2025-10-07'), volume(6, '2027-01-12'), volume(7, '2027-06-15')] }),
    })

    expect(wrapper.get('[data-testid="upcoming-card-pill"]').text()).toBe('Out')
    expect(wrapper.get('[data-testid="upcoming-card-detail"]').text()).toBe('Vol. 2 · Jul 29, 2025')
    expect(wrapper.findAll('[data-testid="upcoming-volume-segment"]')).toHaveLength(4)
    expect(wrapper.findAll('[data-testid="upcoming-volume-chip"]').map((chip) => chip.text())).toEqual(['Vol. 3 · Oct 7', 'Vol. 6 · Jan 12'])
    expect(wrapper.text()).toContain('+1 more')
    // Later volumes without a cover of their own stay out of the fan.
    expect(wrapper.findAll('.stack-cover')).toHaveLength(1)
  })

  it('fans out the later volumes that have a cover of their own', () => {
    const covered = (id: number, releaseDate: string) => ({ ...volume(id, releaseDate), coverVersion: id })
    const wrapper = mountCard({
      item: item({ releases: [volume(2, '2025-07-29'), covered(6, '2027-01-12'), volume(7, '2027-06-15'), covered(8, '2027-09-01')] }),
    })

    const sources = wrapper.findAll('.stack-cover img').map((img) => img.attributes('src'))
    expect(wrapper.findAll('.stack-cover')).toHaveLength(3)
    expect(sources).toContain('/api/v1/series-releases/6/cover?v=6')
    expect(sources).toContain('/api/v1/series-releases/8/cover?v=8')
  })

  it('offers Got it for a volume that is out, and opens a chip in the editor', async () => {
    const card = item({ releases: [volume(2, '2025-07-29'), volume(6, '2027-01-12')] })
    const wrapper = mountCard({ item: card })

    await wrapper.get('[data-testid="upcoming-card-collect"]').trigger('click')
    await wrapper.get('[data-testid="upcoming-volume-chip"]').trigger('click')

    expect(wrapper.emitted('collect')?.[0]).toEqual([card, card.releases[0]])
    expect(wrapper.emitted('edit')?.[0]).toEqual([card, card.releases[1]])
    expect(wrapper.find('[data-testid="upcoming-card-checked"]').exists()).toBe(false)
  })

  it('offers Checked today to a new series and to one due for a check, and nothing to a reader', async () => {
    const fresh = mountCard({ item: item({ started: false }) })
    expect(fresh.get('[data-testid="upcoming-card-pill"]').text()).toBe('No date')
    expect(fresh.get('[data-testid="upcoming-card-detail"]').text()).toBe('No volume tracked yet')
    await fresh.get('[data-testid="upcoming-card-checked"]').trigger('click')
    expect(fresh.emitted('checked')).toHaveLength(1)

    const due = mountCard({ item: item({ checkedAt: '2026-01-01' }) })
    expect(due.get('[data-testid="upcoming-card-pill"]').text()).toBe('Check')
    expect(due.find('[data-testid="upcoming-card-checked"]').exists()).toBe(true)

    const reader = mountCard({ item: item({ checkedAt: '2026-01-01' }), editable: false })
    expect(reader.find('[data-testid="upcoming-card-checked"]').exists()).toBe(false)
  })

  it('marks a volume due for a cover check without changing the status', () => {
    const due = { ...volume(2, '2027-01-12'), coverCheckDays: 7, coverCheckedAt: '2026-11-01' }
    const later = { ...volume(3, '2027-02-12'), coverCheckDays: 7, coverCheckedAt: '2026-11-01' }
    const wrapper = mountCard({ item: item({ releases: [due, later] }) })

    expect(wrapper.get('[data-testid="upcoming-card-cover-check"]').text()).toBe('Cover')
    expect(wrapper.get('[data-testid="upcoming-card-pill"]').text()).toBe('Jan 12')
    expect(wrapper.find('[data-testid="upcoming-volume-chip-cover"]').exists()).toBe(true)

    const quiet = mountCard({ item: item({ releases: [volume(2, '2027-01-12')] }) })
    expect(quiet.find('[data-testid="upcoming-card-cover-check"]').exists()).toBe(false)
  })

  it('counts down to the next check while Up to date', () => {
    const wrapper = mountCard({ item: item({ checkedAt: '2026-12-10' }) })

    expect(wrapper.get('[data-testid="upcoming-card-pill"]').text()).toBe('Check in 28d')
    expect(wrapper.get('[data-testid="upcoming-card-detail"]').text()).toBe('Next check in 28 days')
    expect(wrapper.find('button').exists()).toBe(false)
  })
})
