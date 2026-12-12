<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { CalendarSync } from '@lucide/vue'
import { SERIES_RELEASE_CHECK_EVERY_DAYS_MAX, SERIES_RELEASE_CHECK_EVERY_DAYS_MIN } from '@bookorbit/types'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/api-json'
import { useReleaseOverview } from '../composables/useReleaseOverview'
import { useSeriesLicensing } from '../composables/useSeriesLicensing'

/** How long a series stays Up to date after a Got it or Checked today before a check is due. */
const { t } = useI18n()
const { overview, saving, error, load, saveCheckEveryDays } = useSeriesLicensing()
const { reload } = useReleaseOverview()

const days = ref<number | null>(null)
const saved = computed(() => overview.value?.settings.checkEveryDays ?? null)
watch(saved, (value) => {
  days.value = value
})

const valid = computed(
  () =>
    days.value !== null &&
    Number.isInteger(days.value) &&
    days.value >= SERIES_RELEASE_CHECK_EVERY_DAYS_MIN &&
    days.value <= SERIES_RELEASE_CHECK_EVERY_DAYS_MAX,
)
const dirty = computed(() => days.value !== saved.value)

async function save(): Promise<void> {
  if (!valid.value || days.value === null) return
  try {
    await saveCheckEveryDays(days.value)
    await reload()
    toast.success(t('seriesReleases.checkInterval.saved'))
  } catch (reason) {
    toast.error(errorMessage(reason, 'seriesReleases.errors.licensing'))
  }
}

onMounted(() => void load())
</script>

<template>
  <section class="rounded-lg border border-border bg-muted/30 p-3" data-testid="release-check-interval-card">
    <div class="flex items-center gap-1.5">
      <CalendarSync :size="14" class="text-muted-foreground" aria-hidden="true" />
      <h2 class="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{{ t('seriesReleases.checkInterval.title') }}</h2>
    </div>
    <p class="mt-0.5 text-xs text-muted-foreground">{{ t('seriesReleases.checkInterval.subtitle') }}</p>
    <p v-if="error" role="alert" class="mt-2 text-xs text-destructive">{{ error }}</p>
    <form v-else class="mt-2 flex flex-wrap items-center gap-2" @submit.prevent="save">
      <label class="flex items-center gap-2 text-sm text-foreground">
        {{ t('seriesReleases.checkInterval.label') }}
        <input
          v-model.number="days"
          type="number"
          inputmode="numeric"
          :min="SERIES_RELEASE_CHECK_EVERY_DAYS_MIN"
          :max="SERIES_RELEASE_CHECK_EVERY_DAYS_MAX"
          step="1"
          class="input-field h-8 w-20"
          data-testid="release-check-interval-input"
        />
        {{ t('seriesReleases.checkInterval.unit') }}
      </label>
      <Button v-if="dirty" type="submit" size="sm" :disabled="saving || !valid">{{ t('common.save') }}</Button>
    </form>
  </section>
</template>
