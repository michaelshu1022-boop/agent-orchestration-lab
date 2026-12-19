<script setup lang="ts">
defineProps<{
  title: string
  meta?: string
}>()
</script>

<template>
  <header class="panel-header">
    <div class="panel-header__left">
      <h3 class="panel-header__title">{{ title }}</h3>
      <span v-if="meta" class="panel-header__meta mono-num">{{ meta }}</span>
    </div>
    <div v-if="$slots.actions" class="panel-header__actions">
      <slot name="actions" />
    </div>
  </header>
</template>

<style scoped>
.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  height: var(--panel-header-height);
  min-height: var(--panel-header-height);
  padding: 0 14px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.panel-header__left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.panel-header__title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.panel-header__meta {
  font-size: 11.5px;
  color: var(--ink-muted);
  white-space: nowrap;
}

.panel-header__actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
</style>
