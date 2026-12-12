<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { CalendarCheck, ImageOff, PackageCheck } from '@lucide/vue'
import type { SeriesReleaseOverviewRelease } from '@bookorbit/types'
import BookCoverArtwork from '@/features/book/components/BookCoverArtwork.vue'
import { useCoverVersions } from '@/features/book/composables/useCoverVersions'
import { coverStackLayout, orderForStack } from '@/features/series/lib/cover-stack-layout'
import { useReleaseColors } from '../composables/useReleaseColors'
import { frameStyle, overlayTextStyle } from '../lib/release-style'
import { releaseCoverUrl, type UpcomingItem } from '../lib/upcoming-items'
import { statusPill, volumeLine } from '../lib/upcoming-labels'
import UpcomingVolumeChips from './UpcomingVolumeChips.vue'

/**
 * One tracked series on the Upcoming page. The covers are the volumes it waits on (its own covers,
 * else the series' latest volume, faded), the frame and pill wear the status of the oldest one, and
 * the volumes after it follow as colored chips. Got it (for a volume that is out) and Checked today
 * (for a series due for a look, or one nobody has worked on) are one click here.
 */
const props = withDefaults(
  defineProps<{
    item: UpcomingItem
    /** Whether the quick actions and chips are offered. */
    editable?: boolean
    /** A quick action for this card is running. */
    busy?: boolean
    /** Today, for tests; the real clock otherwise. */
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
const { coverUrl } = useCoverVersions()
const { looks } = useReleaseColors()

const frame = computed(() => frameStyle(props.item.kind, looks.value[props.item.kind]))
const pillColor = computed(() => overlayTextStyle(props.item.kind, looks.value[props.item.kind]))
const pill = computed(() => statusPill(t, props.item.kind, props.item.anchor, props.item.checkInDays, props.now))

const fallback = computed(() => (props.item.coverBookId !== null ? coverUrl(props.item.coverBookId, 'thumbnail') : null))

interface CoverSlot {
  key: string
  src: string | null
  standIn: boolean
  title: string
}

/**
 * The anchor in front (its own cover, else the series' latest volume, faded), then up to two later
 * volumes that have a cover of their own; the same stand-in is never repeated across the fan.
 */
const slots = computed<CoverSlot[]>(() => {
  const [anchor, ...later] = props.item.releases
  if (!anchor) return [{ key: 'series', src: fallback.value, standIn: false, title: props.item.seriesName }]
  const anchorCover = releaseCoverUrl(anchor)
  const front: CoverSlot = { key: `r${anchor.id}`, src: anchorCover ?? fallback.value, standIn: anchorCover === null, title: anchor.volume }
  const behind = later
    .filter((release) => releaseCoverUrl(release) !== null)
    .slice(0, 2)
    .map((release) => ({ key: `r${release.id}`, src: releaseCoverUrl(release), standIn: false, title: release.volume }))
  return orderForStack([front, ...behind])
})
const layout = computed(() => coverStackLayout(slots.value.length))

const detail = computed(() => {
  const { anchor, kind, checkInDays } = props.item
  if (anchor) return volumeLine(anchor)
  if (kind === 'undated') return t('seriesReleases.upcoming.nothingTracked')
  if (kind === 'check') return t('seriesReleases.upcoming.lookForNext')
  if (kind === 'caughtUp' && checkInDays !== null) return t('seriesReleases.badge.titleUpToDate', { count: Math.max(checkInDays, 0) })
  return t('seriesReleases.agenda.noVolume')
})

const canCollect = computed(() => props.editable && props.item.anchor !== null && (props.item.kind === 'overdue' || props.item.kind === 'today'))
const canCheck = computed(() => props.editable && (props.item.kind === 'check' || props.item.kind === 'undated'))
const location = computed(() => ({ name: 'series-detail', params: { seriesId: props.item.seriesId } }))
</script>

<template>
  <div
    class="upcoming-card group flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card transition-[border-color,box-shadow] duration-150 hover:border-ring hover:shadow-lg"
    data-testid="upcoming-card"
    :data-kind="item.kind"
  >
    <RouterLink
      :to="location"
      class="relative block bg-linear-to-b from-surface-2 to-card px-2.5 pt-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      :aria-label="item.seriesName"
    >
      <div class="cover-stack relative isolate w-full" style="aspect-ratio: 5 / 4">
        <span class="absolute inset-x-[22%] bottom-[3%] h-3 rounded-full bg-black/25 blur-xl" aria-hidden="true" />
        <div
          v-for="(slot, i) in slots"
          :key="slot.key"
          class="stack-cover absolute overflow-hidden rounded-[3px] bg-surface-3"
          :class="slot.standIn && 'opacity-60 grayscale-[40%]'"
          :style="layout[i]"
        >
          <BookCoverArtwork
            :src="slot.src"
            :has-cover="slot.src !== null"
            :title="slot.title"
            :seed="`${item.seriesName}-${slot.key}`"
            alt=""
            mode="fill-crop"
            loading="lazy"
            decoding="async"
          />
        </div>
        <span
          class="absolute right-1 top-1 z-20 rounded-full bg-black/65 px-1.5 py-0.5 text-[10px] font-bold leading-none"
          :class="pillColor.class"
          :style="pillColor.style"
          data-testid="upcoming-card-pill"
        >
          {{ pill }}
        </span>
        <span
          v-if="item.coverChecks.length > 0"
          class="absolute left-1 top-1 z-20 inline-flex items-center gap-0.5 rounded-full bg-black/65 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white"
          :title="t('seriesReleases.cover.dueTitle', { count: item.coverChecks.length })"
          data-testid="upcoming-card-cover-check"
        >
          <ImageOff :size="10" aria-hidden="true" />
          {{ t('seriesReleases.cover.badge') }}
        </span>
        <div class="pointer-events-none absolute inset-0 z-30 rounded-md border-2" :class="frame.class" :style="frame.style" aria-hidden="true" />
      </div>
    </RouterLink>

    <div class="flex min-w-0 flex-1 flex-col gap-1 px-3 pb-2.5 pt-2">
      <UpcomingVolumeChips
        :releases="item.releases"
        :anchor-id="item.anchor?.id ?? null"
        :editable="editable"
        :now="now"
        @select="emit('edit', item, $event)"
      />
      <RouterLink
        :to="location"
        class="line-clamp-2 break-words text-[13.5px] font-semibold leading-snug text-foreground hover:underline"
        :title="item.seriesName"
      >
        {{ item.seriesName }}
      </RouterLink>
      <component
        :is="editable && item.anchor ? 'button' : 'p'"
        :type="editable && item.anchor ? 'button' : undefined"
        class="truncate text-left text-xs text-muted-foreground"
        :class="editable && item.anchor && 'hover:text-foreground hover:underline'"
        data-testid="upcoming-card-detail"
        @click="editable && item.anchor && emit('edit', item, item.anchor)"
      >
        {{ detail }}
        <ImageOff
          v-if="item.anchor && item.coverChecks.includes(item.anchor.id)"
          :size="11"
          class="ml-0.5 inline align-[-1px]"
          :aria-label="t('seriesReleases.cover.due')"
        />
      </component>
      <div v-if="canCollect || canCheck" class="mt-auto flex flex-wrap gap-1.5 pt-1">
        <button
          v-if="canCollect"
          type="button"
          class="inline-flex h-6 items-center gap-1 rounded-md border border-input px-2 text-[11.5px] font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
          :disabled="busy"
          data-testid="upcoming-card-collect"
          @click="emit('collect', item, item.anchor!)"
        >
          <PackageCheck :size="12" aria-hidden="true" />
          {{ t('seriesReleases.dialog.collect') }}
        </button>
        <button
          v-if="canCheck"
          type="button"
          class="inline-flex h-6 items-center gap-1 rounded-md border border-input px-2 text-[11.5px] font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
          :disabled="busy"
          data-testid="upcoming-card-checked"
          @click="emit('checked', item)"
        >
          <CalendarCheck :size="12" aria-hidden="true" />
          {{ t('seriesReleases.actions.checkedToday') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* The same fan as the Series cards: it spreads a little on hover, in CSS alone. */
.stack-cover {
  aspect-ratio: 2 / 3;
  transform-origin: bottom center;
  transform: translateX(calc(var(--stack-spread, 0px) * var(--offset))) rotate(calc(var(--stack-tilt, 0deg) * var(--offset))) scale(var(--scale, 1));
  transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.upcoming-card:hover .cover-stack {
  --stack-spread: 7px;
  --stack-tilt: 2.4deg;
}

@media (prefers-reduced-motion: reduce) {
  .stack-cover {
    transition: none;
  }

  .upcoming-card:hover .cover-stack {
    --stack-spread: 0px;
    --stack-tilt: 0deg;
  }
}
</style>
