<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useReleaseOverview } from '../composables/useReleaseOverview'
import MangabakaSyncCard from './MangabakaSyncCard.vue'
import ReleaseCheckIntervalCard from './ReleaseCheckIntervalCard.vue'
import ReleaseColorsCard from './ReleaseColorsCard.vue'
import SeriesLicensingCard from './SeriesLicensingCard.vue'
import UndatedVolumesCard from './UndatedVolumesCard.vue'

/** Everything that sets the Upcoming page up, in its own tab, with a jump list on top. */
const emit = defineEmits<{ edit: [target: { seriesId: number; releaseId: number }] }>()

const { t } = useI18n()
const { overview } = useReleaseOverview()

const hasUndated = computed(() => (overview.value?.series ?? []).some((series) => series.releases.some((release) => release.releaseDate === null)))

const sections = computed(() => [
  { id: 'upcoming-options-checks', label: t('seriesReleases.checkInterval.title') },
  { id: 'upcoming-options-licensing', label: t('seriesReleases.licensing.title') },
  { id: 'upcoming-options-mangabaka', label: t('seriesReleases.options.mangabaka') },
  { id: 'upcoming-options-colors', label: t('seriesReleases.colors.title') },
  ...(hasUndated.value ? [{ id: 'upcoming-options-undated', label: t('seriesReleases.options.undated') }] : []),
])

function jump(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <div class="mx-auto flex max-w-3xl flex-col gap-4 pt-2" data-testid="upcoming-options">
    <nav class="flex flex-wrap gap-1.5" :aria-label="t('seriesReleases.options.jump')">
      <button
        v-for="section in sections"
        :key="section.id"
        type="button"
        class="rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        @click="jump(section.id)"
      >
        {{ section.label }}
      </button>
    </nav>
    <ReleaseCheckIntervalCard id="upcoming-options-checks" class="scroll-mt-4" />
    <SeriesLicensingCard id="upcoming-options-licensing" class="scroll-mt-4" />
    <MangabakaSyncCard id="upcoming-options-mangabaka" class="scroll-mt-4" />
    <ReleaseColorsCard id="upcoming-options-colors" class="scroll-mt-4" />
    <UndatedVolumesCard id="upcoming-options-undated" class="scroll-mt-4" @edit="emit('edit', $event)" />
  </div>
</template>
