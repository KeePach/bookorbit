<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import type { SeriesReleaseInput } from '@bookorbit/types'
import { ApiError, errorMessage } from '@/lib/api-json'
import { useSeriesReleases } from '../composables/useSeriesReleases'
import SeriesReleaseDialog from './SeriesReleaseDialog.vue'

/**
 * The series page's volume editor, opened from a card or chip on the Upcoming page: it loads that
 * series' volumes (the overview has no covers), opens the one asked for, and says when something
 * changed so the page can move the card.
 */
const props = defineProps<{
  /** The volume to edit; null keeps the editor closed. */
  target: { seriesId: number; releaseId: number } | null
}>()

const emit = defineEmits<{ close: []; changed: [] }>()

const { t } = useI18n()
const seriesId = computed(() => props.target?.seriesId ?? null)
const { data, saving, load, update, remove, collect } = useSeriesReleases(seriesId)

const open = ref(false)
const error = ref<string | null>(null)
const release = computed(() => data.value?.releases.find((entry) => entry.id === props.target?.releaseId) ?? null)

watch(
  () => props.target,
  async (target) => {
    error.value = null
    if (!target) {
      open.value = false
      return
    }
    await load()
    if (release.value) open.value = true
    else {
      toast.error(t('seriesReleases.errors.load'))
      emit('close')
    }
  },
)

function close(): void {
  if (saving.value) return
  open.value = false
  emit('close')
}

async function run(action: () => Promise<unknown>, fallbackKey: string, done?: () => void, volume = release.value?.volume ?? ''): Promise<void> {
  error.value = null
  try {
    await action()
    done?.()
    open.value = false
    emit('changed')
    emit('close')
  } catch (reason) {
    error.value =
      reason instanceof ApiError && reason.status === 409 ? t('seriesReleases.errors.duplicate', { volume }) : errorMessage(reason, fallbackKey)
  }
}

function handleSubmit(input: SeriesReleaseInput): Promise<void> {
  return run(() => update(props.target!.releaseId, input), 'seriesReleases.errors.save', undefined, input.volume)
}

function handleCollect(): Promise<void> {
  const volume = release.value?.volume ?? ''
  return run(
    () => collect(props.target!.releaseId),
    'seriesReleases.errors.collect',
    () => toast.success(t('seriesReleases.toast.collected', { volume })),
  )
}

/** "Checked, no cover yet": the volume's cover reminder starts over with the same number of days. */
function handleCoverChecked(): Promise<void> {
  const volume = release.value?.volume ?? ''
  const days = release.value?.coverCheckDays ?? 0
  return run(
    () => update(props.target!.releaseId, { coverCheckedToday: true }),
    'seriesReleases.errors.save',
    () => toast.success(t('seriesReleases.cover.restarted', { volume, count: days })),
  )
}

function handleRemove(): Promise<void> {
  return run(() => remove(props.target!.releaseId), 'seriesReleases.errors.remove')
}
</script>

<template>
  <SeriesReleaseDialog
    :open="open"
    :release="release"
    :busy="saving"
    :error="error"
    @submit="handleSubmit"
    @collect="handleCollect"
    @cover-checked="handleCoverChecked"
    @remove="handleRemove"
    @cancel="close"
  />
</template>
