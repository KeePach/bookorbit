<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { SeriesLicensingProgress } from '@bookorbit/types'
import { formatNumber } from '@/i18n/formatters'
import { formatBytes } from '@/lib/formatting'

/**
 * A running licensing check as two bars. Download: MangaBaka's newest list coming in (a percentage
 * when MangaBaka says the size, else a moving bar with what came in so far); it is read as it
 * arrives. Check: the verdicts being saved for your series, then licensed series being tracked.
 */
const props = defineProps<{ progress: SeriesLicensingProgress }>()

const { t } = useI18n()

function percent(done: number, total: number | null): number | null {
  if (!total || total <= 0) return null
  return Math.min(100, Math.round((done / total) * 100))
}

const downloading = computed(() => props.progress.phase === 'download')

const downloadPercent = computed(() => (downloading.value ? percent(props.progress.downloadedBytes, props.progress.totalBytes) : 100))
const downloadLabel = computed(() => {
  const { downloadedBytes, totalBytes, linesRead } = props.progress
  const read = t('seriesReleases.licensing.progress.read', { count: linesRead, entries: formatNumber(linesRead) })
  if (!downloading.value) return `${t('seriesReleases.licensing.progress.downloaded')} · ${read}`
  const size = totalBytes
    ? t('seriesReleases.licensing.progress.ofSize', { done: formatBytes(downloadedBytes), total: formatBytes(totalBytes) })
    : formatBytes(downloadedBytes)
  return `${size} · ${read}`
})

const checkPercent = computed(() => (downloading.value ? 0 : (percent(props.progress.checked, props.progress.checkTotal) ?? 100)))
const checkLabel = computed(() => {
  const { phase, checked, checkTotal } = props.progress
  if (phase === 'download') return t('seriesReleases.licensing.progress.waiting')
  const key = phase === 'save' ? 'saving' : 'tracking'
  return t(`seriesReleases.licensing.progress.${key}`, { done: formatNumber(checked), total: formatNumber(checkTotal ?? 0) })
})

const bars = computed(() => [
  { key: 'download', title: t('seriesReleases.licensing.progress.download'), percent: downloadPercent.value, label: downloadLabel.value },
  { key: 'check', title: t('seriesReleases.licensing.progress.check'), percent: checkPercent.value, label: checkLabel.value },
])
</script>

<template>
  <div class="mt-2 space-y-2" data-testid="licensing-progress">
    <div v-for="bar in bars" :key="bar.key" :data-testid="`licensing-progress-${bar.key}`">
      <div class="flex items-baseline justify-between gap-2 text-xs">
        <span class="font-medium text-foreground">{{ bar.title }}</span>
        <span class="tabular-nums text-muted-foreground">{{ bar.percent === null ? '' : `${bar.percent}%` }}</span>
      </div>
      <div
        class="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        :aria-label="bar.title"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="bar.percent ?? undefined"
      >
        <div
          v-if="bar.percent !== null"
          class="h-full rounded-full bg-primary transition-[width] duration-500"
          :style="{ width: `${bar.percent}%` }"
        />
        <div v-else class="licensing-indeterminate h-full w-1/3 rounded-full bg-primary" />
      </div>
      <p class="mt-0.5 text-[11px] text-muted-foreground">{{ bar.label }}</p>
    </div>
  </div>
</template>

<style scoped>
/* No size from MangaBaka: the bar moves to show the download is alive. */
.licensing-indeterminate {
  animation: licensing-slide 1.4s ease-in-out infinite;
}

@keyframes licensing-slide {
  from {
    transform: translateX(-100%);
  }

  to {
    transform: translateX(300%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .licensing-indeterminate {
    animation: none;
  }
}
</style>
