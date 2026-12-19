<script setup lang="ts">
import LabButton from './LabButton.vue'

defineProps<{
  title: string
  description: string
  actionLabel?: string
}>()

const emit = defineEmits<{
  (e: 'action'): void
}>()
</script>

<template>
  <div class="empty-state">
    <svg
      class="empty-state__schematic"
      viewBox="0 0 64 40"
      width="64"
      height="40"
      fill="none"
      aria-hidden="true"
    >
      <rect x="2" y="12" width="16" height="16" rx="3" stroke="#364054" stroke-width="1.4" />
      <rect x="46" y="4" width="16" height="12" rx="3" stroke="#364054" stroke-width="1.4" />
      <rect x="46" y="24" width="16" height="12" rx="3" stroke="#364054" stroke-width="1.4" />
      <path d="M18 20H32V10H46M32 20V30H46" stroke="#242A36" stroke-width="1.4" />
      <circle cx="32" cy="20" r="2.2" fill="#3B82A6" />
    </svg>
    <h3 class="empty-state__title">{{ title }}</h3>
    <p class="empty-state__desc">{{ description }}</p>
    <LabButton v-if="actionLabel" variant="secondary" size="sm" @click="emit('action')">
      {{ actionLabel }}
    </LabButton>
  </div>
</template>

<style scoped>
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
  padding: 28px 20px;
  border: 1px dashed var(--border-subtle);
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
}

.empty-state__schematic {
  opacity: 0.9;
}

.empty-state__title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.empty-state__desc {
  font-size: 12.5px;
  color: var(--ink-secondary);
  max-width: 36ch;
  line-height: 1.5;
}
</style>
