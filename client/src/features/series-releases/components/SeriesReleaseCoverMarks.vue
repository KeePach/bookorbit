<script setup lang="ts">
import { computed } from 'vue'
import type { BookCard } from '@bookorbit/types'
import { useDisplaySettings } from '@/composables/useDisplaySettings'
import SeriesReleaseBadge from './SeriesReleaseBadge.vue'
import SeriesReleaseFrame from './SeriesReleaseFrame.vue'

const props = defineProps<{
  book: Pick<BookCard, 'status' | 'rating' | 'seriesId' | 'seriesMemberships'>
  /** The card's own fade classes, so the pill gives way to the hover panel like the card's other badges. */
  fadeClass?: string
}>()

const { cardOverlays } = useDisplaySettings()

const isMissing = computed(() => props.book.status === 'missing')
/** The pill shares the bottom-left corner with the card's rating pill, so it sits above it when that shows. */
const aboveRating = computed(() => cardOverlays.value.includes('rating') && props.book.rating != null)
</script>

<template>
  <SeriesReleaseFrame v-if="!isMissing" :book="book" />
  <div
    class="pointer-events-none absolute left-1.5 z-10 flex transition-opacity duration-150"
    :class="[aboveRating ? 'bottom-6.5' : 'bottom-1.5', fadeClass]"
    data-testid="series-release-cover-pill"
  >
    <SeriesReleaseBadge :book="book" variant="overlay" />
  </div>
</template>
