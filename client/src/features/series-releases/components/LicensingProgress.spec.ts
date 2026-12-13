import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { SeriesLicensingProgress } from '@bookorbit/types'
import LicensingProgress from './LicensingProgress.vue'

const MB = 1024 * 1024

function mountBars(progress: Partial<SeriesLicensingProgress>) {
  return mount(LicensingProgress, {
    props: { progress: { phase: 'download', downloadedBytes: 0, totalBytes: null, linesRead: 0, checked: 0, checkTotal: null, ...progress } },
  })
}

const bar = (wrapper: ReturnType<typeof mountBars>, key: string) => wrapper.get(`[data-testid="licensing-progress-${key}"]`)

describe('LicensingProgress', () => {
  it('shows the download as a percentage of the size MangaBaka announced', () => {
    const wrapper = mountBars({ downloadedBytes: 30 * MB, totalBytes: 40 * MB, linesRead: 120000 })

    expect(bar(wrapper, 'download').text()).toContain('75%')
    expect(bar(wrapper, 'download').text()).toMatch(/30 MB of 40 MB/)
    expect(bar(wrapper, 'check').get('[role="progressbar"]').attributes('aria-valuenow')).toBe('0')
  })

  it('moves a bar without a percentage when the size is unknown', () => {
    const wrapper = mountBars({ downloadedBytes: 12 * MB, linesRead: 10 })

    expect(bar(wrapper, 'download').find('.licensing-indeterminate').exists()).toBe(true)
    expect(bar(wrapper, 'download').get('[role="progressbar"]').attributes('aria-valuenow')).toBeUndefined()
    expect(bar(wrapper, 'download').text()).toMatch(/12 MB · 10 entries read/)
  })

  it('fills the download and counts the series checked, then the ones tracked', () => {
    const saving = mountBars({ phase: 'save', downloadedBytes: 40 * MB, totalBytes: 40 * MB, linesRead: 160000, checked: 500, checkTotal: 1000 })
    expect(bar(saving, 'download').text()).toContain('100%')
    expect(bar(saving, 'download').text()).toContain('Newest list downloaded')
    expect(bar(saving, 'check').text()).toContain('50%')
    expect(bar(saving, 'check').text()).toContain('Saving the verdicts: 500 of 1,000 series')

    const tracking = mountBars({ phase: 'track', checked: 3, checkTotal: 4 })
    expect(bar(tracking, 'check').text()).toContain('75%')
    expect(bar(tracking, 'check').text()).toContain('Tracking newly licensed series: 3 of 4')

    const nothingNew = mountBars({ phase: 'track', checked: 0, checkTotal: 0 })
    expect(bar(nothingNew, 'check').text()).toContain('100%')
  })
})
