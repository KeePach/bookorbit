import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import type { SeriesReleaseCollectResult, SeriesReleaseOverviewRelease, SeriesReleaseTracking } from '@bookorbit/types'
import { apiJson, errorMessage, jsonBody } from '@/lib/api-json'

/**
 * The one-click actions of the Upcoming page. Got it closes the volume (and can be undone from its
 * toast); Checked today marks the series as looked at. Either way the page reloads its overview, so a
 * card moves to its new month or tab.
 */
export function useUpcomingActions(onChanged: () => Promise<void>) {
  const { t } = useI18n()
  /** Series with an action under way. */
  const busy = ref<ReadonlySet<number>>(new Set())

  function mark(seriesId: number, on: boolean): void {
    const next = new Set(busy.value)
    if (on) next.add(seriesId)
    else next.delete(seriesId)
    busy.value = next
  }

  async function undoCollect(seriesId: number, releaseId: number): Promise<void> {
    try {
      await apiJson(`/api/v1/series/${seriesId}/releases/${releaseId}`, jsonBody('PATCH', { status: 'upcoming' }), 'seriesReleases.errors.save')
      await onChanged()
    } catch (reason) {
      toast.error(errorMessage(reason, 'seriesReleases.errors.save'))
    }
  }

  async function collect(seriesId: number, release: SeriesReleaseOverviewRelease): Promise<void> {
    mark(seriesId, true)
    try {
      const result = await apiJson<SeriesReleaseCollectResult>(
        `/api/v1/series/${seriesId}/releases/${release.id}/collect`,
        { method: 'POST' },
        'seriesReleases.errors.collect',
      )
      toast.success(t('seriesReleases.toast.collected', { volume: result.collected.volume }), {
        action: { label: t('seriesReleases.upcoming.undo'), onClick: () => void undoCollect(seriesId, release.id) },
      })
      await onChanged()
    } catch (reason) {
      toast.error(errorMessage(reason, 'seriesReleases.errors.collect'))
    } finally {
      mark(seriesId, false)
    }
  }

  async function checkedToday(seriesId: number): Promise<void> {
    mark(seriesId, true)
    try {
      await apiJson<SeriesReleaseTracking>(
        `/api/v1/series/${seriesId}/release-tracking`,
        jsonBody('PATCH', { checkedToday: true }),
        'seriesReleases.errors.tracking',
      )
      toast.success(t('seriesReleases.toast.checked'))
      await onChanged()
    } catch (reason) {
      toast.error(errorMessage(reason, 'seriesReleases.errors.tracking'))
    } finally {
      mark(seriesId, false)
    }
  }

  return { busy, collect, checkedToday }
}
