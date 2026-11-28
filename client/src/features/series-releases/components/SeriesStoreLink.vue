<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ExternalLink, Pencil, Plus } from '@lucide/vue'
import { SERIES_RELEASE_URL_MAX_LENGTH } from '@bookorbit/types'
import { Button } from '@/components/ui/button'

const props = defineProps<{
  storeUrl: string | null
  editable: boolean
  busy: boolean
}>()

const emit = defineEmits<{ save: [storeUrl: string | null] }>()

const { t } = useI18n()

/** The link is shown only when it is plainly a web address, whatever the server stored. */
const href = computed(() => (props.storeUrl && /^https?:\/\//i.test(props.storeUrl) ? props.storeUrl : null))
const host = computed(() => {
  if (!href.value) return ''
  try {
    return new URL(href.value).host.replace(/^www\./, '')
  } catch {
    return href.value
  }
})

const editing = ref(false)
const draft = ref('')
const input = ref<HTMLInputElement | null>(null)

async function startEdit() {
  draft.value = props.storeUrl ?? ''
  editing.value = true
  await nextTick()
  input.value?.focus()
}

function cancelEdit() {
  editing.value = false
}

function submit() {
  emit('save', draft.value.trim() || null)
  editing.value = false
}
</script>

<template>
  <div class="mt-2 flex flex-wrap items-center gap-1.5 text-xs" data-testid="series-store-link">
    <form v-if="editing" class="flex w-full flex-wrap items-center gap-1.5 sm:w-auto" @submit.prevent="submit" @keydown.esc="cancelEdit">
      <label for="series-store-url" class="sr-only">{{ t('seriesReleases.seriesStore.label') }}</label>
      <input
        id="series-store-url"
        ref="input"
        v-model="draft"
        type="url"
        autocomplete="off"
        :maxlength="SERIES_RELEASE_URL_MAX_LENGTH"
        placeholder="https://"
        class="input-field h-7 min-w-0 flex-1 text-xs sm:w-80 sm:flex-none"
      />
      <Button type="submit" size="sm" :disabled="busy">{{ t('seriesReleases.seriesStore.save') }}</Button>
      <Button type="button" variant="ghost" size="sm" :disabled="busy" @click="cancelEdit">{{ t('seriesReleases.seriesStore.cancel') }}</Button>
    </form>

    <template v-else>
      <template v-if="href">
        <span class="text-muted-foreground">{{ t('seriesReleases.seriesStore.label') }}:</span>
        <a
          :href="href"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex min-w-0 items-center gap-1 text-primary hover:underline"
          :title="href"
        >
          <ExternalLink :size="12" class="shrink-0" aria-hidden="true" />
          <span class="truncate">{{ host }}</span>
        </a>
      </template>
      <span v-else-if="editable" class="text-muted-foreground">{{ t('seriesReleases.seriesStore.none') }}</span>
      <Button v-if="editable" type="button" variant="ghost" size="sm" class="h-6 px-1.5 text-xs" :disabled="busy" @click="startEdit">
        <component :is="href ? Pencil : Plus" :size="12" aria-hidden="true" />
        {{ href ? t('seriesReleases.seriesStore.edit') : t('seriesReleases.seriesStore.add') }}
      </Button>
    </template>
  </div>
</template>
