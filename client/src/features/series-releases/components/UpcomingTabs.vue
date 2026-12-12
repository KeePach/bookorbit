<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { CalendarClock, CalendarOff, CircleCheck, Settings2 } from '@lucide/vue'
import { formatNumber } from '@/i18n/formatters'
import { cn } from '@/lib/utils'
import { useReleaseColors } from '../composables/useReleaseColors'
import { dotStyle } from '../lib/release-style'
import type { UpcomingTab } from '../lib/upcoming-items'

/** The page's main tabs: dated series by month, the ones nobody has worked on yet, the caught-up ones, and the options. */
const props = defineProps<{
  tab: UpcomingTab
  counts: Record<UpcomingTab, number>
}>()

const emit = defineEmits<{ select: [tab: UpcomingTab] }>()

const { t } = useI18n()
const { looks } = useReleaseColors()

const tabs = computed(() => [
  { value: 'upcoming' as const, icon: CalendarClock, dot: null, count: props.counts.upcoming },
  { value: 'nodate' as const, icon: CalendarOff, dot: dotStyle(looks.value.undated), count: props.counts.nodate },
  { value: 'uptodate' as const, icon: CircleCheck, dot: dotStyle(looks.value.caughtUp), count: props.counts.uptodate },
  { value: 'options' as const, icon: Settings2, dot: null, count: null },
])
</script>

<template>
  <div
    class="flex min-w-0 gap-1 overflow-x-auto border-b border-border"
    role="tablist"
    :aria-label="t('seriesReleases.tabs.label')"
    data-testid="upcoming-tabs"
  >
    <button
      v-for="entry in tabs"
      :key="entry.value"
      type="button"
      role="tab"
      :aria-selected="props.tab === entry.value"
      :class="
        cn(
          '-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors',
          props.tab === entry.value ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
        )
      "
      :data-testid="`upcoming-tab-${entry.value}`"
      @click="emit('select', entry.value)"
    >
      <component :is="entry.icon" :size="14" aria-hidden="true" />
      {{ t(`seriesReleases.tabs.${entry.value}`) }}
      <span v-if="entry.dot" class="size-2 shrink-0 rounded-full" :style="entry.dot" aria-hidden="true" />
      <span
        v-if="entry.count !== null"
        class="text-[11.5px] tabular-nums"
        :class="props.tab === entry.value ? 'text-primary' : 'text-muted-foreground'"
      >
        {{ formatNumber(entry.count) }}
      </span>
    </button>
  </div>
</template>
