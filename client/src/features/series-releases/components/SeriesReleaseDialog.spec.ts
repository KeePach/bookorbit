import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { SeriesRelease } from '@bookorbit/types'
import SeriesReleaseDialog from './SeriesReleaseDialog.vue'

const mounted: VueWrapper[] = []

function release(overrides: Partial<SeriesRelease> = {}): SeriesRelease {
  return {
    id: 1,
    seriesId: 3,
    volume: '6',
    releaseDate: '2026-12-19',
    note: 'Pre-order',
    cover: null,
    coverCheckDays: null,
    coverCheckedAt: null,
    status: 'upcoming',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  }
}

/** The dialog renders into a portal a tick after mounting, so wait for it before anything looks inside. */
async function mountDialog(props: Record<string, unknown> = {}) {
  const wrapper = mount(SeriesReleaseDialog, { props: { open: true, release: null, ...props }, attachTo: document.body })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

function dialog(): HTMLElement {
  return document.body.querySelector<HTMLElement>('[role="dialog"]')!
}

function field(selector: string): HTMLInputElement {
  return dialog().querySelector<HTMLInputElement>(selector)!
}

async function type(selector: string, value: string) {
  const input = field(selector)
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flushPromises()
}

async function submit() {
  dialog().querySelector('form')!.dispatchEvent(new Event('submit'))
  await flushPromises()
}

describe('SeriesReleaseDialog', () => {
  afterEach(() => {
    while (mounted.length > 0) mounted.pop()!.unmount()
    document.body.innerHTML = ''
  })

  it('adds a volume with its volume and date filled in', async () => {
    const wrapper = await mountDialog()
    await type('input[type="text"]', '  Vol. 7 ')
    await type('input[type="date"]', '2027-01-12')

    await submit()

    expect(wrapper.emitted('submit')?.[0]).toEqual([{ volume: 'Vol. 7', releaseDate: '2027-01-12', note: null, cover: null, coverCheckDays: null }])
    expect(dialog().textContent).not.toContain('Got it')
  })

  it('sets a cover reminder for a volume without a cover, and hides it once a cover is set', async () => {
    const wrapper = await mountDialog()
    await type('input[type="text"]', 'Vol. 7')
    await type('input[type="date"]', '2027-01-12')
    await type('[data-testid="cover-reminder-days"]', '14')

    await submit()

    expect(wrapper.emitted('submit')?.[0]?.[0]).toMatchObject({ coverCheckDays: 14 })
    expect(dialog().querySelector('[data-testid="cover-checked"]')).toBeNull()

    await type('input[type="url"]', 'https://img.example/7.jpg')
    expect(dialog().querySelector('[data-testid="cover-reminder"]')).toBeNull()
  })

  it('does not submit a reminder that is not a whole number of days', async () => {
    const wrapper = await mountDialog()
    await type('input[type="text"]', 'Vol. 7')
    await type('input[type="date"]', '2027-01-12')
    await type('[data-testid="cover-reminder-days"]', '0')

    await submit()

    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('offers "Checked, no cover yet" for a saved reminder and says when it is due', async () => {
    const wrapper = await mountDialog({ release: release({ coverCheckDays: 14, coverCheckedAt: '2020-01-01' }) })
    await flushPromises()

    expect(field('[data-testid="cover-reminder-days"]').value).toBe('14')
    expect(dialog().textContent).toContain("Time to look for this volume's cover.")
    dialog().querySelector<HTMLButtonElement>('[data-testid="cover-checked"]')!.click()
    await flushPromises()

    expect(wrapper.emitted('coverChecked')).toHaveLength(1)
  })

  it('does not submit without a date', async () => {
    const wrapper = await mountDialog()
    await type('input[type="text"]', 'Vol. 7')

    await submit()

    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('does not submit without a volume', async () => {
    const wrapper = await mountDialog()

    await submit()

    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('fills the form from the volume being edited and offers delete and collect', async () => {
    const wrapper = await mountDialog({ release: release() })
    await flushPromises()

    expect(field('input[type="text"]').value).toBe('6')
    expect(field('input[type="date"]').value).toBe('2026-12-19')
    expect(dialog().textContent).not.toContain('Store link')
    expect(dialog().textContent).toContain('Got it')
    expect(dialog().textContent).toContain('Delete')

    await submit()
    expect(wrapper.emitted('submit')?.[0]).toEqual([{ volume: '6', releaseDate: '2026-12-19', note: 'Pre-order', cover: null, coverCheckDays: null }])
  })

  it('does not save a volume whose date was emptied', async () => {
    const wrapper = await mountDialog({ release: release() })
    await flushPromises()
    await type('input[type="date"]', '')

    await submit()

    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('reports collect, delete and cancel', async () => {
    const wrapper = await mountDialog({ release: release() })
    await flushPromises()
    const buttons = [...dialog().querySelectorAll<HTMLButtonElement>('button')]

    buttons.find((button) => button.textContent?.includes('Got it'))!.click()
    buttons.find((button) => button.textContent?.includes('Delete'))!.click()
    buttons.find((button) => button.textContent?.includes('Cancel'))!.click()

    expect(wrapper.emitted('collect')).toHaveLength(1)
    expect(wrapper.emitted('remove')).toHaveLength(1)
    expect(wrapper.emitted('cancel')).toHaveLength(1)
  })

  it('shows the server error', async () => {
    await mountDialog({ error: 'This volume is already listed as upcoming.' })
    await flushPromises()

    expect(dialog().querySelector('[role="alert"]')?.textContent).toContain('already listed')
  })
})
