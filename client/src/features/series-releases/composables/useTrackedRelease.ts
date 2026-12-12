import { computed, onMounted } from 'vue'
import type { SeriesReleaseOverviewSeries } from '@bookorbit/types'
import { CHECK_EVERY_DAYS, seriesStatus, type TrackedReleaseKind } from '../lib/release-state'
import { useReleaseOverview } from './useReleaseOverview'
import { useReleaseColors } from './useReleaseColors'

export type { TrackedReleaseKind } from '../lib/release-state'

/**
 * Shared state for the cover indicators (pill badge and cover frame): among the
 * series a card belongs to, picks the tracked one with the nearest upcoming date
 * and derives the display kind from it. Plain getters keep it reactive to props.
 * A kind hidden in the status colors shows nothing.
 */
export function useTrackedRelease(ids: () => (number | null | undefined)[], now?: () => Date | undefined) {
  const { overview, bySeries, ensure } = useReleaseOverview()
  const { looks } = useReleaseColors()

  onMounted(() => void ensure())

  const tracked = computed(() => {
    const unique = [...new Set(ids())].filter((id): id is number => id != null)
    const entries = unique.flatMap((id) => bySeries.value.get(id) ?? [])
    if (entries.length === 0) return undefined
    const nearest = (entry: SeriesReleaseOverviewSeries) => entry.releases[0]?.releaseDate ?? '9999-99-99'
    return entries.reduce((best, entry) => (nearest(entry) < nearest(best) ? entry : best))
  })

  /** The status of that series: which volume it waits on, how many, when the next check is due. */
  const status = computed(() => (tracked.value ? seriesStatus(tracked.value, now?.(), overview.value?.checkEveryDays ?? CHECK_EVERY_DAYS) : null))

  const kind = computed<TrackedReleaseKind | null>(() => {
    const value = status.value?.kind
    return value && looks.value[value].visible ? value : null
  })

  return { tracked, status, kind }
}
