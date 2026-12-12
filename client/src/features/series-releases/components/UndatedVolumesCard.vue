<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { toast } from 'vue-sonner'
import { CalendarX2, Trash2 } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import { apiSend, errorMessage } from '@/lib/api-json'
import { useReleaseOverview } from '../composables/useReleaseOverview'

/**
 * Volumes saved before release dates were required (most were opened by an old Got it as "the
 * next one, no date yet"). They no longer count for any status; each can get a date or go.
 */
const emit = defineEmits<{ edit: [target: { seriesId: number; releaseId: number }] }>()

const { t } = useI18n()
const { overview, reload } = useReleaseOverview()

const rows = computed(() =>
  (overview.value?.series ?? [])
    .flatMap((series) =>
      series.releases
        .filter((release) => release.releaseDate === null)
        .map((release) => ({ seriesId: series.seriesId, seriesName: series.name, releaseId: release.id, volume: release.volume })),
    )
    .sort((a, b) => a.seriesName.localeCompare(b.seriesName)),
)

const PAGE = 25
const shown = ref(PAGE)
const working = ref(false)
const confirmAll = ref(false)

async function removeOne(seriesId: number, releaseId: number): Promise<void> {
  await apiSend(`/api/v1/series/${seriesId}/releases/${releaseId}`, { method: 'DELETE' }, 'seriesReleases.errors.remove')
}

async function handleRemove(row: { seriesId: number; releaseId: number }): Promise<void> {
  working.value = true
  try {
    await removeOne(row.seriesId, row.releaseId)
    await reload()
  } catch (reason) {
    toast.error(errorMessage(reason, 'seriesReleases.errors.remove'))
  } finally {
    working.value = false
  }
}

async function handleRemoveAll(): Promise<void> {
  working.value = true
  let failed = 0
  for (const row of rows.value) {
    try {
      await removeOne(row.seriesId, row.releaseId)
    } catch {
      failed++
    }
  }
  await reload()
  working.value = false
  confirmAll.value = false
  if (failed > 0) toast.error(t('seriesReleases.undated.someFailed', { count: failed }))
  else toast.success(t('seriesReleases.undated.removedAll'))
}
</script>

<template>
  <section v-if="rows.length > 0" class="rounded-lg border border-border bg-muted/30 p-3" data-testid="undated-volumes-card">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <div class="flex items-center gap-1.5">
          <CalendarX2 :size="14" class="text-muted-foreground" aria-hidden="true" />
          <h2 class="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            {{ t('seriesReleases.undated.title', { count: rows.length }) }}
          </h2>
        </div>
        <p class="mt-0.5 text-xs text-muted-foreground">{{ t('seriesReleases.undated.subtitle') }}</p>
      </div>
      <Button type="button" variant="outline" size="sm" :disabled="working" data-testid="undated-remove-all" @click="confirmAll = true">
        <Trash2 :size="14" aria-hidden="true" />
        {{ t('seriesReleases.undated.removeAll') }}
      </Button>
    </div>

    <ul class="mt-2 divide-y divide-border">
      <li v-for="row in rows.slice(0, shown)" :key="row.releaseId" class="flex items-center gap-2 py-1.5" data-testid="undated-volume-row">
        <RouterLink
          :to="{ name: 'series-detail', params: { seriesId: row.seriesId } }"
          class="min-w-0 flex-1 truncate text-sm text-foreground hover:underline"
        >
          {{ row.seriesName }} <span class="text-muted-foreground">&middot; {{ row.volume }}</span>
        </RouterLink>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="h-7 px-2"
          :disabled="working"
          @click="emit('edit', { seriesId: row.seriesId, releaseId: row.releaseId })"
        >
          {{ t('seriesReleases.undated.addDate') }}
        </Button>
        <Button type="button" variant="destructive-ghost" size="sm" class="h-7 px-2" :disabled="working" @click="handleRemove(row)">
          {{ t('seriesReleases.dialog.delete') }}
        </Button>
      </li>
    </ul>
    <button v-if="rows.length > shown" type="button" class="mt-2 text-xs font-medium text-primary hover:underline" @click="shown += PAGE">
      {{ t('seriesReleases.upcoming.showMore', { count: Math.min(PAGE, rows.length - shown) }) }}
    </button>

    <ConfirmDialog
      :open="confirmAll"
      :title="t('seriesReleases.undated.confirmTitle', { count: rows.length })"
      :description="t('seriesReleases.undated.confirmDescription')"
      :confirm-label="t('seriesReleases.undated.removeAll')"
      :busy="working"
      @confirm="handleRemoveAll"
      @cancel="confirmAll = false"
    />
  </section>
</template>
