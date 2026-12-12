<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { CalendarCheck, CalendarClock, ExternalLink, ImageOff, PackageCheck } from '@lucide/vue'
import type { SeriesReleaseOverviewRelease } from '@bookorbit/types'
import { formatDate } from '@/i18n/formatters'
import { cn } from '@/lib/utils'
import { useReleaseColors } from '../composables/useReleaseColors'
import { chipStyle } from '../lib/release-style'
import type { UpcomingItem } from '../lib/upcoming-items'
import { statusPill, volumeLine } from '../lib/upcoming-labels'
import UpcomingVolumeChips from './UpcomingVolumeChips.vue'

/** One tracked series as a list row: its volume's day, the series, every waiting volume as a chip, the status pill. */
const props = withDefaults(
  defineProps<{
    item: UpcomingItem
    editable?: boolean
    busy?: boolean
    now?: Date
  }>(),
  { editable: true, busy: false },
)

const emit = defineEmits<{
  collect: [item: UpcomingItem, release: SeriesReleaseOverviewRelease]
  checked: [item: UpcomingItem]
  edit: [item: UpcomingItem, release: SeriesReleaseOverviewRelease]
}>()

const { t } = useI18n()
const { looks } = useReleaseColors()

const chip = computed(() => chipStyle(props.item.kind, looks.value[props.item.kind]))
const pill = computed(() => statusPill(t, props.item.kind, props.item.anchor, props.item.checkInDays, props.now))
const detail = computed(() => {
  const { anchor, kind } = props.item
  if (anchor) return volumeLine(anchor)
  if (kind === 'undated') return t('seriesReleases.upcoming.nothingTracked')
  if (kind === 'check') return t('seriesReleases.upcoming.lookForNext')
  return t('seriesReleases.agenda.noVolume')
})
const canCollect = computed(() => props.editable && props.item.anchor !== null && (props.item.kind === 'overdue' || props.item.kind === 'today'))
const canCheck = computed(() => props.editable && (props.item.kind === 'check' || props.item.kind === 'undated'))
</script>

<template>
  <li class="flex items-center gap-3 px-3.5 py-2.5" data-testid="upcoming-row" :data-kind="item.kind">
    <div class="w-10 shrink-0 text-center">
      <template v-if="item.day">
        <p class="text-lg font-semibold leading-none tabular-nums text-foreground">{{ item.day.getDate() }}</p>
        <p class="mt-0.5 text-[10px] uppercase text-muted-foreground">{{ formatDate(item.day, { month: 'short' }) }}</p>
      </template>
      <CalendarClock v-else :size="16" class="mx-auto text-muted-foreground" aria-hidden="true" />
    </div>
    <div class="min-w-0 flex-1">
      <RouterLink
        :to="{ name: 'series-detail', params: { seriesId: item.seriesId } }"
        class="block truncate text-sm font-medium text-foreground hover:underline"
      >
        {{ item.seriesName }}
      </RouterLink>
      <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <component
          :is="editable && item.anchor ? 'button' : 'span'"
          :type="editable && item.anchor ? 'button' : undefined"
          class="truncate text-left text-xs text-muted-foreground"
          :class="editable && item.anchor && 'hover:text-foreground hover:underline'"
          @click="editable && item.anchor && emit('edit', item, item.anchor)"
        >
          {{ detail }}<template v-if="item.anchor?.note"> &middot; {{ item.anchor.note }}</template>
          <ImageOff
            v-if="item.anchor && item.coverChecks.includes(item.anchor.id)"
            :size="11"
            class="ml-0.5 inline align-[-1px]"
            :aria-label="t('seriesReleases.cover.due')"
          />
        </component>
        <UpcomingVolumeChips
          v-if="item.releases.length > 1"
          chips-only
          :releases="item.releases"
          :anchor-id="item.anchor?.id ?? null"
          :max-chips="4"
          :editable="editable"
          :now="now"
          @select="emit('edit', item, $event)"
        />
      </div>
    </div>
    <button
      v-if="canCollect"
      type="button"
      class="hidden h-6 shrink-0 items-center gap-1 rounded-md border border-input px-2 text-[11.5px] font-medium text-foreground hover:bg-muted disabled:opacity-50 sm:inline-flex"
      :disabled="busy"
      data-testid="upcoming-row-collect"
      @click="emit('collect', item, item.anchor!)"
    >
      <PackageCheck :size="12" aria-hidden="true" />
      {{ t('seriesReleases.dialog.collect') }}
    </button>
    <button
      v-if="canCheck"
      type="button"
      class="hidden h-6 shrink-0 items-center gap-1 rounded-md border border-input px-2 text-[11.5px] font-medium text-foreground hover:bg-muted disabled:opacity-50 sm:inline-flex"
      :disabled="busy"
      data-testid="upcoming-row-checked"
      @click="emit('checked', item)"
    >
      <CalendarCheck :size="12" aria-hidden="true" />
      {{ t('seriesReleases.actions.checkedToday') }}
    </button>
    <a
      v-if="item.storeUrl"
      :href="item.storeUrl"
      target="_blank"
      rel="noopener noreferrer"
      class="shrink-0 text-muted-foreground hover:text-foreground"
      :aria-label="t('seriesReleases.card.store')"
    >
      <ExternalLink :size="14" aria-hidden="true" />
    </a>
    <span :class="cn('inline-flex h-[21px] shrink-0 items-center rounded-md px-1.5 text-[11.5px] font-semibold', chip.class)" :style="chip.style">
      {{ pill }}
    </span>
  </li>
</template>
