<script setup lang="ts">
import { Wand2 } from '@lucide/vue'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'

const emit = defineEmits<{ select: [] }>()

function handleSelect(): void {
  emit('select')
}
</script>

<template>
  <DropdownMenuItem data-testid="action-kcc-convert" @click="handleSelect">
    <Wand2 :size="14" />
    <span>Convert with KCC</span>
  </DropdownMenuItem>
</template>
