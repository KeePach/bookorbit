<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { toast } from 'vue-sonner'
import { ArrowLeftRight, Loader2, RefreshCw, Search } from '@lucide/vue'
import type { MangabakaSyncSeriesSummary } from '@bookorbit/types'
import { Button } from '@/components/ui/button'
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
import { formatDateTime } from '@/i18n/formatters'
import { errorMessage } from '@/lib/api-json'
import { useMangabakaSyncSettings } from '../composables/useMangabakaSync'
import MangabakaSyncResultLine from './MangabakaSyncResultLine.vue'

const ERROR_KEY = 'seriesReleases.errors.mangabakaSync'
const { settings, saving, error, load, save, syncAll } = useMangabakaSyncSettings()

const tokenInput = ref('')
const editingToken = ref(false)
const showTokenForm = computed(() => editingToken.value || (settings.value !== null && !settings.value.configured))
const running = computed(() => settings.value?.running ?? false)

function startReplacingToken(): void {
  editingToken.value = true
}

function cancelReplacingToken(): void {
  editingToken.value = false
  tokenInput.value = ''
}

async function saveToken(): Promise<void> {
  const token = tokenInput.value.trim()
  if (!token) return
  try {
    await save({ apiToken: token })
    tokenInput.value = ''
    editingToken.value = false
    toast.success('MangaBaka token saved.')
  } catch (reason) {
    toast.error(errorMessage(reason, ERROR_KEY))
  }
}

async function removeToken(): Promise<void> {
  try {
    await save({ apiToken: '' })
    editingToken.value = false
    toast.success('MangaBaka token removed.')
  } catch (reason) {
    toast.error(errorMessage(reason, ERROR_KEY))
  }
}

async function setEnabled(enabled: boolean): Promise<void> {
  try {
    await save({ enabled })
  } catch (reason) {
    toast.error(errorMessage(reason, ERROR_KEY))
  }
}

async function runAll(): Promise<void> {
  try {
    await syncAll()
    toast.success('Syncing every selected series to MangaBaka.')
  } catch (reason) {
    toast.error(errorMessage(reason, ERROR_KEY))
  }
}

/*
 * A large library can have hundreds of picked series, and each one's result is on its own series
 * page too. So the card sums them up, lists only the ones that failed, and keeps the full list
 * behind "Show all", searchable and shown a page at a time.
 */
const PAGE = 25
const showAll = ref(false)
const query = ref('')
const shown = ref(PAGE)
watch(query, () => {
  shown.value = PAGE
})

const picked = computed<MangabakaSyncSeriesSummary[]>(() => settings.value?.series ?? [])
const summary = computed(() => {
  const counts = { synced: 0, nothing: 0, failed: 0, never: 0 }
  for (const series of picked.value) {
    const outcome = series.last?.outcome
    if (!outcome) counts.never++
    else if (outcome === 'error') counts.failed++
    else if (outcome === 'skipped') counts.nothing++
    else counts.synced++
  }
  return counts
})
const lastRun = computed(() => {
  const times = picked.value.map((series) => series.last?.syncedAt).filter((value): value is string => Boolean(value))
  if (times.length === 0) return null
  return new Date(times.reduce((latest, value) => (value > latest ? value : latest)))
})
const failed = computed(() => picked.value.filter((series) => series.last?.outcome === 'error'))
const matching = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase()
  return needle ? picked.value.filter((series) => series.seriesName.toLocaleLowerCase().includes(needle)) : picked.value
})
const listed = computed(() => (showAll.value ? matching.value.slice(0, shown.value) : failed.value))

onMounted(() => void load())
</script>

<template>
  <section class="rounded-lg border border-border bg-muted/30 p-3" data-testid="mangabaka-sync-card">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <div class="flex items-center gap-1.5">
          <ArrowLeftRight :size="14" class="text-muted-foreground" aria-hidden="true" />
          <h2 class="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">MangaBaka reading sync</h2>
        </div>
        <p class="mt-0.5 text-xs text-muted-foreground">
          Sends the reading status, chapter and volume of the series you pick to your MangaBaka library. One way only, and never lowers MangaBaka's
          numbers. Pick a series with the switch on its page.
        </p>
      </div>
      <div v-if="settings?.configured" class="flex items-center gap-2">
        <label class="flex items-center gap-1.5 text-xs text-foreground">
          <ToggleSwitch :model-value="settings.enabled" :disabled="saving" aria-label="Sync to MangaBaka" @update:model-value="setEnabled" />
          {{ settings.enabled ? 'On' : 'Off' }}
        </label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          :disabled="saving || running || !settings.enabled || settings.series.length === 0"
          data-testid="mangabaka-sync-all"
          @click="runAll"
        >
          <Loader2 v-if="running" :size="14" class="animate-spin" aria-hidden="true" />
          <RefreshCw v-else :size="14" aria-hidden="true" />
          {{ running ? 'Syncing…' : 'Sync all now' }}
        </Button>
      </div>
    </div>

    <p v-if="error" role="alert" class="mt-2 text-xs text-destructive">{{ error }}</p>

    <template v-else-if="settings">
      <form v-if="showTokenForm" class="mt-2 flex flex-wrap items-center gap-2" data-testid="mangabaka-token-form" @submit.prevent="saveToken">
        <input
          v-model="tokenInput"
          type="password"
          autocomplete="off"
          spellcheck="false"
          placeholder="mb-…"
          aria-label="MangaBaka personal access token"
          class="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-sm text-foreground"
        />
        <Button type="submit" size="sm" :disabled="saving || tokenInput.trim() === ''">Save token</Button>
        <Button v-if="editingToken" type="button" variant="ghost" size="sm" :disabled="saving" @click="cancelReplacingToken">Cancel</Button>
        <p class="basis-full text-[11px] text-muted-foreground">
          Create one on mangabaka.org under your account settings, API and apps, Personal access tokens. It is checked before it is saved, and stays
          on this server.
        </p>
      </form>
      <div v-else class="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>Token saved (…{{ settings.tokenHint }}).</span>
        <button type="button" class="font-medium text-primary hover:underline" :disabled="saving" @click="startReplacingToken">Replace</button>
        <button type="button" class="font-medium text-destructive hover:underline" :disabled="saving" @click="removeToken">Remove</button>
      </div>

      <template v-if="settings.configured && picked.length > 0">
        <p class="mt-3 text-xs text-muted-foreground" data-testid="mangabaka-sync-summary">
          {{ summary.synced }} synced · {{ summary.nothing }} with nothing to send<template v-if="summary.failed > 0">
            · <span class="font-medium text-destructive">{{ summary.failed }} failed</span></template
          ><template v-if="summary.never > 0"> · {{ summary.never }} not synced yet</template
          ><template v-if="lastRun"> · last run {{ formatDateTime(lastRun) }}</template>
        </p>

        <div v-if="showAll" class="mt-2 flex items-center gap-2">
          <label class="relative min-w-0 flex-1">
            <Search :size="13" class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              v-model="query"
              type="search"
              autocomplete="off"
              placeholder="Search picked series"
              aria-label="Search picked series"
              class="h-8 w-full rounded-md border border-border bg-background pl-7 pr-2 text-sm text-foreground"
              data-testid="mangabaka-sync-search"
            />
          </label>
        </div>

        <ul v-if="listed.length > 0" class="mt-2 space-y-2" data-testid="mangabaka-sync-series">
          <li v-for="series in listed" :key="series.seriesId" class="min-w-0">
            <div class="flex flex-wrap items-center gap-x-2">
              <RouterLink
                :to="{ name: 'series-detail', params: { seriesId: series.seriesId } }"
                class="truncate text-sm font-medium text-foreground hover:underline"
              >
                {{ series.seriesName }}
              </RouterLink>
              <a
                v-if="series.last?.url"
                :href="series.last.url"
                target="_blank"
                rel="noopener noreferrer"
                class="text-[11px] text-primary hover:underline"
              >
                MangaBaka
              </a>
            </div>
            <MangabakaSyncResultLine :result="series.last" />
          </li>
        </ul>
        <p v-else-if="showAll" class="mt-2 text-xs text-muted-foreground">No picked series matches.</p>

        <div class="mt-2 flex flex-wrap items-center gap-3 text-xs">
          <button v-if="showAll && matching.length > shown" type="button" class="font-medium text-primary hover:underline" @click="shown += PAGE">
            Show {{ Math.min(PAGE, matching.length - shown) }} more
          </button>
          <button type="button" class="font-medium text-primary hover:underline" data-testid="mangabaka-sync-show-all" @click="showAll = !showAll">
            {{ showAll ? 'Show only problems' : `Show all ${picked.length} picked series` }}
          </button>
        </div>
      </template>
      <p v-else-if="settings.configured" class="mt-2 text-xs text-muted-foreground">
        No series picked yet. Open a series and turn on "Sync to MangaBaka".
      </p>
    </template>
  </section>
</template>
