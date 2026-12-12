<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { useIntersectionObserver } from '@vueuse/core'
import { CalendarClock, CalendarPlus, Download, X } from '@lucide/vue'
import type { SeriesReleaseCalendarInfo, SeriesReleaseOverviewRelease } from '@bookorbit/types'
import BrowseHeader from '@/components/browse-header/BrowseHeader.vue'
import BrowseInlineGroup from '@/components/browse-header/BrowseInlineGroup.vue'
import BrowseLibraryPicker from '@/components/browse-header/BrowseLibraryPicker.vue'
import BrowseSearchField from '@/components/browse-header/BrowseSearchField.vue'
import BrowseSortControl from '@/components/browse-header/BrowseSortControl.vue'
import BrowseViewControls from '@/components/browse-header/BrowseViewControls.vue'
import { barDivider } from '@/components/browse-header/browse-header'
import { Button } from '@/components/ui/button'
import type { BookViewMode } from '@/composables/useDisplaySettings'
import { usePermissions } from '@/features/auth/composables/usePermissions'
import { useLibraries } from '@/features/library/composables/useLibraries'
import { formatDate, formatNumber } from '@/i18n/formatters'
import { apiJson } from '@/lib/api-json'
import { copyToClipboard } from '@/lib/clipboard'
import UpcomingOptions from '../components/UpcomingOptions.vue'
import UpcomingSeriesCard from '../components/UpcomingSeriesCard.vue'
import UpcomingSeriesRow from '../components/UpcomingSeriesRow.vue'
import UpcomingStatusTabs from '../components/UpcomingStatusTabs.vue'
import UpcomingTabs from '../components/UpcomingTabs.vue'
import UpcomingVolumeEditor from '../components/UpcomingVolumeEditor.vue'
import { useReleaseOverview } from '../composables/useReleaseOverview'
import { useUpcomingActions } from '../composables/useUpcomingActions'
import {
  UPCOMING_SORTS,
  buildUpcomingItems,
  countByFilter,
  countByTab,
  defaultOrder,
  groupItems,
  matchesFilter,
  narrowItems,
  parseUpcomingQuery,
  sortItems,
  tabOf,
  toUpcomingQuery,
  type UpcomingFilter,
  type UpcomingGroup,
  type UpcomingItem,
  type UpcomingQuery,
  type UpcomingSort,
  type UpcomingTab,
} from '../lib/upcoming-items'

defineOptions({ name: 'ReleaseAgendaView' })

/** Cards drawn at a time; more come in as the end of the page scrolls into view. */
const PAGE_SIZE = 60

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { overview, loaded, failed, refresh, reload } = useReleaseOverview()
const { libraries, fetchLibraries } = useLibraries()
const { isSuperuser } = usePermissions()

const mainRef = ref<HTMLElement | null>(null)
const calendarPath = ref<string | null>(null)

onMounted(() => {
  void refresh()
  void fetchLibraries()
  void apiJson<SeriesReleaseCalendarInfo>('/api/v1/series-releases/calendar-token', undefined, 'seriesReleases.errors.load')
    .then((info) => {
      calendarPath.value = info.path
    })
    .catch(() => {
      // Without the link the page still works; the calendar buttons just stay away.
    })
})

/* ---- Page state lives in the address, so any view can be bookmarked or shared. ---- */

const state = computed(() => parseUpcomingQuery(route.query))

function update(patch: Partial<UpcomingQuery>) {
  void router.replace({ query: toUpcomingQuery({ ...state.value, ...patch }) })
}

/** The search box types locally and writes the address as it goes. */
const q = ref(state.value.q)
watch(
  () => state.value.q,
  (value) => {
    if (value !== q.value) q.value = value
  },
)
watch(q, (value) => {
  if (value !== state.value.q) update({ q: value })
})

const isFiltered = computed(() => state.value.filter !== 'all' || state.value.libraryId !== null || state.value.q.trim() !== '')

function clearFilters() {
  q.value = ''
  update({ filter: 'all', libraryId: null, q: '' })
}

function selectTab(tab: UpcomingTab) {
  const sort = UPCOMING_SORTS[tab][0]
  update({ tab, filter: 'all', sort, order: defaultOrder(sort) })
}

/* ---- Items ---- */

const allItems = computed(() => buildUpcomingItems(overview.value?.series ?? [], new Date(), overview.value?.checkEveryDays))
const narrowed = computed(() => narrowItems(allItems.value, state.value))
const tabCounts = computed(() => countByTab(narrowed.value))
const filterCounts = computed(() => countByFilter(narrowed.value))
const inTab = computed(() => narrowed.value.filter((item) => tabOf(item) === state.value.tab && matchesFilter(item, state.value.filter)))
const ordered = computed(() => sortItems(inTab.value, state.value.tab, state.value.sort, state.value.order))

/** Per group, how many cards it holds in all, so a heading counts right while the page is still filling in. */
const groupTotals = computed(
  () => new Map(groupItems(ordered.value, state.value.tab, state.value.sort).map((group) => [group.key, group.items.length])),
)

const shownCount = ref(PAGE_SIZE)
watch(
  () => [state.value.tab, state.value.filter, state.value.sort, state.value.order, state.value.libraryId, state.value.q],
  () => {
    shownCount.value = PAGE_SIZE
  },
)
const groups = computed(() => groupItems(ordered.value.slice(0, shownCount.value), state.value.tab, state.value.sort))
const hasMore = computed(() => ordered.value.length > shownCount.value)

const sentinel = ref<HTMLElement | null>(null)
useIntersectionObserver(
  sentinel,
  ([entry]) => {
    if (entry?.isIntersecting && hasMore.value) shownCount.value += PAGE_SIZE
  },
  { root: mainRef, rootMargin: '600px 0px' },
)

const trackedCount = computed(() => allItems.value.length)
const waitingVolumes = computed(() => allItems.value.reduce((sum, item) => sum + item.releases.length, 0))
const nothingTracked = computed(() => loaded.value && (overview.value?.series.length ?? 0) === 0)

/** Only libraries that actually hold a tracked series are worth offering. */
const libraryOptions = computed(() => {
  const present = new Set(allItems.value.flatMap((item) => item.libraryIds))
  return libraries.value.filter((library) => present.has(library.id)).map((library) => ({ id: library.id, name: library.name }))
})

/** Libraries where the caller may change releases: the quick actions show only for series in one of them. */
const editableLibraries = computed(
  () =>
    new Set(libraries.value.filter((library) => library.accessLevel === 'editor' || library.accessLevel === 'owner').map((library) => library.id)),
)
function editable(item: UpcomingItem): boolean {
  return isSuperuser.value || item.libraryIds.some((id) => editableLibraries.value.has(id))
}

const sortLabels = computed<Record<UpcomingSort, string>>(() => ({
  date: t('seriesReleases.upcoming.sort.date'),
  name: t('seriesReleases.upcoming.sort.name'),
  added: t('seriesReleases.upcoming.sort.added'),
  check: t('seriesReleases.upcoming.sort.check'),
}))
const sortOptions = computed<readonly UpcomingSort[]>(() => UPCOMING_SORTS[state.value.tab])

const headerViewMode = computed<BookViewMode>(() => (state.value.view === 'list' ? 'list' : 'grid'))

function handleViewMode(mode: BookViewMode) {
  update({ view: mode === 'list' ? 'list' : 'grid' })
}

function setSort(sort: UpcomingSort) {
  update({ sort, order: sort === state.value.sort ? state.value.order : defaultOrder(sort) })
}

function selectFilter(filter: UpcomingFilter) {
  update({ filter })
}

function groupLabel(group: UpcomingGroup): string | null {
  if (group.type === 'check') return t('seriesReleases.upcoming.filters.check')
  if (group.type === 'month' && group.day) return formatDate(group.day, { month: 'long', year: 'numeric' })
  return null
}

/* ---- Actions ---- */

const { busy, collect, checkedToday } = useUpcomingActions(reload)
const editing = ref<{ seriesId: number; releaseId: number } | null>(null)

function handleCollect(item: UpcomingItem, release: SeriesReleaseOverviewRelease) {
  void collect(item.seriesId, release)
}

function handleChecked(item: UpcomingItem) {
  void checkedToday(item.seriesId)
}

function handleEdit(item: UpcomingItem, release: SeriesReleaseOverviewRelease) {
  editing.value = { seriesId: item.seriesId, releaseId: release.id }
}

/* ---- Calendar ---- */

const calendarUrl = computed(() => (calendarPath.value ? new URL(calendarPath.value, window.location.origin).toString() : null))

async function copyCalendarLink() {
  if (!calendarUrl.value) return
  if (await copyToClipboard(calendarUrl.value)) toast.success(t('seriesReleases.agenda.linkCopied'))
  else toast.error(t('seriesReleases.agenda.copyFailed'))
}

const emptyText = computed(() => (isFiltered.value ? t('seriesReleases.upcoming.noMatch') : t(`seriesReleases.tabs.empty.${state.value.tab}`)))
</script>

<template>
  <section class="flex h-full flex-col">
    <BrowseHeader
      :eyebrow="t('components.browseHeader.eyebrow.browse')"
      :title="t('seriesReleases.agenda.title')"
      icon="CalendarClock"
      fallback-icon="Calendar"
      :folded-count="String(trackedCount)"
      :scroll-container="mainRef"
    >
      <template #facts>
        <span class="truncate">{{ t('seriesReleases.upcoming.facts', { series: trackedCount, volumes: waitingVolumes }) }}</span>
      </template>

      <template v-if="calendarUrl" #actions>
        <Button type="button" variant="outline" size="sm" @click="copyCalendarLink">
          <CalendarPlus :size="14" aria-hidden="true" />
          {{ t('seriesReleases.agenda.copyLink') }}
        </Button>
        <Button as="a" :href="calendarUrl" download="bookorbit-releases.ics" variant="outline" size="sm">
          <Download :size="14" aria-hidden="true" />
          {{ t('seriesReleases.agenda.download') }}
        </Button>
      </template>

      <template #bar>
        <template v-if="state.tab !== 'options'">
          <BrowseSearchField v-model="q" :placeholder="t('seriesReleases.upcoming.searchPlaceholder')" :active="isFiltered" @clear="clearFilters" />
          <span :class="barDivider" aria-hidden="true" />
          <BrowseSortControl
            :label="sortLabels[state.sort]"
            :direction="state.order"
            :changed="state.sort !== sortOptions[0] || state.order !== defaultOrder(state.sort)"
            popover-class="w-48 p-2"
            @toggle-direction="update({ order: state.order === 'asc' ? 'desc' : 'asc' })"
          >
            <div class="mb-2 px-1 text-xs font-medium text-muted-foreground">{{ t('seriesReleases.upcoming.sort.label') }}</div>
            <div class="flex flex-col gap-0.5">
              <button
                v-for="field in sortOptions"
                :key="field"
                type="button"
                class="flex items-center justify-between rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted"
                :class="state.sort === field ? 'font-medium text-foreground' : 'text-muted-foreground'"
                @click="setSort(field)"
              >
                {{ sortLabels[field] }}
                <span v-if="state.sort === field" class="text-xs text-primary" aria-hidden="true">{{ state.order === 'asc' ? '↑' : '↓' }}</span>
              </button>
            </div>
          </BrowseSortControl>
        </template>
        <template v-if="state.tab === 'upcoming'">
          <span :class="barDivider" aria-hidden="true" />
          <BrowseInlineGroup
            :label="t('seriesReleases.upcoming.filters.label')"
            :value="state.filter === 'all' ? null : t(`seriesReleases.upcoming.filters.${state.filter}`)"
            :active="state.filter !== 'all'"
            :show-label="false"
          >
            <UpcomingStatusTabs :filter="state.filter" :counts="filterCounts" @select="selectFilter" />
          </BrowseInlineGroup>
        </template>
        <BrowseLibraryPicker
          v-if="libraryOptions.length > 1 && state.tab !== 'options'"
          hide-on-phone
          :libraries="libraryOptions"
          :model-value="state.libraryId"
          @update:model-value="update({ libraryId: $event })"
        />
        <template v-if="state.tab !== 'options'">
          <span :class="barDivider" aria-hidden="true" />
          <BrowseViewControls
            :view-mode="headerViewMode"
            :allowed-view-modes="['grid', 'list']"
            :show-selection="false"
            :show-display="false"
            @update:view-mode="handleViewMode"
          />
        </template>
      </template>
    </BrowseHeader>

    <main ref="mainRef" class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pr-2 pb-10">
      <div class="sticky top-0 z-40 mb-3 bg-background/95 backdrop-blur-sm">
        <UpcomingTabs :tab="state.tab" :counts="tabCounts" @select="selectTab" />
      </div>

      <p v-if="failed" role="alert" class="mt-6 text-sm text-destructive">{{ t('seriesReleases.errors.load') }}</p>

      <UpcomingOptions v-else-if="state.tab === 'options'" @edit="editing = $event" />

      <div v-else-if="nothingTracked" class="flex flex-col items-center px-5 py-14 text-center">
        <div class="mb-3 grid size-11 place-items-center rounded-xl bg-surface-3 text-muted-foreground">
          <CalendarClock :size="20" aria-hidden="true" />
        </div>
        <p class="max-w-sm text-[13px] text-muted-foreground">{{ t('seriesReleases.agenda.empty') }}</p>
      </div>

      <div v-else-if="loaded && ordered.length === 0" class="flex flex-col items-center px-5 py-14 text-center" data-testid="upcoming-empty">
        <p class="max-w-sm text-[14px] font-medium text-foreground">{{ emptyText }}</p>
        <button
          v-if="isFiltered"
          type="button"
          class="mt-3 flex h-8 items-center gap-1.5 rounded-lg border border-input px-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          @click="clearFilters"
        >
          <X :size="13" aria-hidden="true" />
          {{ t('seriesReleases.upcoming.clear') }}
        </button>
      </div>

      <template v-else>
        <p v-if="state.tab !== 'upcoming'" class="mb-3 text-xs text-muted-foreground">{{ t(`seriesReleases.tabs.hint.${state.tab}`) }}</p>
        <section v-for="group in groups" :key="group.key" class="pb-5" :data-testid="`upcoming-group-${group.key}`">
          <h2 v-if="groupLabel(group)" class="flex items-center gap-2.5 pb-2 text-[12.5px] font-bold tracking-[0.03em] text-foreground">
            <span>{{ groupLabel(group) }}</span>
            <span class="font-medium tabular-nums text-muted-foreground">{{ formatNumber(groupTotals.get(group.key) ?? group.items.length) }}</span>
            <span class="h-px flex-1 bg-border" />
          </h2>

          <div v-if="state.view === 'grid'" class="upcoming-grid grid gap-3">
            <UpcomingSeriesCard
              v-for="item in group.items"
              :key="item.key"
              :item="item"
              :editable="editable(item)"
              :busy="busy.has(item.seriesId)"
              @collect="handleCollect"
              @checked="handleChecked"
              @edit="handleEdit"
            />
          </div>

          <ul v-else class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            <UpcomingSeriesRow
              v-for="item in group.items"
              :key="item.key"
              :item="item"
              :editable="editable(item)"
              :busy="busy.has(item.seriesId)"
              @collect="handleCollect"
              @checked="handleChecked"
              @edit="handleEdit"
            />
          </ul>
        </section>
        <div v-if="hasMore" ref="sentinel" class="flex justify-center py-6" data-testid="upcoming-more">
          <button type="button" class="text-xs font-medium text-primary hover:underline" @click="shownCount += PAGE_SIZE">
            {{ t('seriesReleases.upcoming.showMore', { count: Math.min(PAGE_SIZE, ordered.length - shownCount) }) }}
          </button>
        </div>
      </template>
    </main>

    <UpcomingVolumeEditor :target="editing" @close="editing = null" @changed="reload" />
  </section>
</template>

<style scoped>
.upcoming-grid {
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
}
</style>
