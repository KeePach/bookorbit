<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { SeriesReleaseOverviewRelease } from '@bookorbit/types'
import { cn } from '@/lib/utils'
import { useReleaseColors } from '../composables/useReleaseColors'
import { chipStyle, dotStyle } from '../lib/release-style'
import { ImageOff } from '@lucide/vue'
import { isCoverCheckDue, overviewCoverCheck } from '../lib/release-state'
import { chipState, volumeLine } from '../lib/upcoming-labels'

/**
 * The volumes a series waits on, under its card: one segment per volume in its own status color (red
 * when out, pink when far off, as the status colors say), then a chip for each volume after the one
 * the card shows. A chip opens that volume's editor.
 */
const props = withDefaults(
  defineProps<{
    releases: readonly SeriesReleaseOverviewRelease[]
    /** The volume the card is about; it gets a segment but no chip. */
    anchorId?: number | null
    /** Chips shown before "+N more". */
    maxChips?: number
    /** Segments only, for a narrow place. */
    segmentsOnly?: boolean
    /** Chips only, inline in a list row. */
    chipsOnly?: boolean
    /** Whether a chip opens the editor. */
    editable?: boolean
    now?: Date
  }>(),
  { anchorId: null, maxChips: 2, segmentsOnly: false, chipsOnly: false, editable: true },
)

const emit = defineEmits<{ select: [release: SeriesReleaseOverviewRelease] }>()

const { t } = useI18n()
const { looks } = useReleaseColors()

const segments = computed(() =>
  props.releases.map((release) => {
    const state = chipState(release, props.now)
    return { id: release.id, style: dotStyle(looks.value[state]), title: volumeLine(release) }
  }),
)

const others = computed(() => props.releases.filter((release) => release.id !== props.anchorId))
const chips = computed(() =>
  others.value.slice(0, props.maxChips).map((release) => {
    const state = chipState(release, props.now)
    return {
      release,
      label: volumeLine(release, false),
      style: chipStyle(state, looks.value[state]),
      coverDue: isCoverCheckDue(overviewCoverCheck(release), props.now),
    }
  }),
)
const hidden = computed(() => Math.max(others.value.length - props.maxChips, 0))
const hiddenTitle = computed(() =>
  others.value
    .slice(props.maxChips)
    .map((release) => volumeLine(release))
    .join(', '),
)
</script>

<template>
  <div v-if="releases.length > 0" class="min-w-0" data-testid="upcoming-volume-chips">
    <div
      v-if="!chipsOnly && (releases.length > 1 || segmentsOnly)"
      class="flex h-1.5 w-full min-w-0 items-stretch gap-0.5"
      role="img"
      :aria-label="segments.map((segment) => segment.title).join(', ')"
    >
      <span
        v-for="segment in segments"
        :key="segment.id"
        class="min-w-0.5 max-w-10 flex-1 rounded-[2px]"
        :style="segment.style"
        :title="segment.title"
        data-testid="upcoming-volume-segment"
      />
    </div>
    <div v-if="!segmentsOnly && others.length > 0" class="flex min-w-0 flex-wrap items-center gap-1" :class="!chipsOnly && 'mt-1.5'">
      <component
        :is="editable ? 'button' : 'span'"
        v-for="chip in chips"
        :key="chip.release.id"
        :type="editable ? 'button' : undefined"
        :class="
          cn(
            'inline-flex h-[19px] max-w-full items-center truncate rounded-md px-1.5 text-[11px] font-semibold',
            editable && 'transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-ring',
            chip.style.class,
          )
        "
        :style="chip.style.style"
        :title="t('seriesReleases.card.edit', { volume: chip.release.volume })"
        data-testid="upcoming-volume-chip"
        @click="editable && emit('select', chip.release)"
      >
        <span class="truncate">{{ chip.label }}</span>
        <ImageOff
          v-if="chip.coverDue"
          :size="10"
          class="ml-1 shrink-0"
          :aria-label="t('seriesReleases.cover.due')"
          data-testid="upcoming-volume-chip-cover"
        />
      </component>
      <span v-if="hidden > 0" class="text-[11px] font-medium text-muted-foreground" :title="hiddenTitle">
        {{ t('seriesReleases.upcoming.moreVolumes', { count: hidden }) }}
      </span>
    </div>
  </div>
</template>
