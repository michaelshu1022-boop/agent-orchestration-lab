<script setup lang="ts">
import { defineAsyncComponent, provide, ref, watch } from 'vue'
import { LAB_STORE_KEY, PERSISTENT_STORE_KEY } from '@/contracts'
import { createLabStore } from '@/stores/labStore'
import { createPersistentStore } from '@/stores/persistentStore'
import AppHeader from '@/components/shell/AppHeader.vue'

const ArchitectureStudio = defineAsyncComponent(
  () => import('@/components/architecture/ArchitectureStudio.vue')
)
const DecompositionLab = defineAsyncComponent(
  () => import('@/components/decomposition/DecompositionLab.vue')
)
const SchedulerLab = defineAsyncComponent(
  () => import('@/components/scheduler/SchedulerLab.vue')
)
const ExecutionVisualizer = defineAsyncComponent(
  () => import('@/components/execution/ExecutionVisualizer.vue')
)
const EvaluationLab = defineAsyncComponent(
  () => import('@/components/evaluation/EvaluationLab.vue')
)
const PersistentExecutionLab = defineAsyncComponent(
  () => import('@/components/persistent/PersistentExecutionLab.vue')
)
const LearningMode = defineAsyncComponent(
  () => import('@/components/learning/LearningMode.vue')
)
const InspectorDrawer = defineAsyncComponent(
  () => import('@/components/inspector/InspectorDrawer.vue')
)
const SettingsDrawer = defineAsyncComponent(
  () => import('@/components/shell/SettingsDrawer.vue')
)

const store = createLabStore()
const persistentStore = createPersistentStore(store)
provide(LAB_STORE_KEY, store)
provide(PERSISTENT_STORE_KEY, persistentStore)

const inspectorLoaded = ref(false)
const settingsLoaded = ref(false)

watch(
  () => store.inspectorOpen,
  (isOpen) => {
    if (isOpen) inspectorLoaded.value = true
  },
  { immediate: true }
)

watch(
  () => store.settingsOpen,
  (isOpen) => {
    if (isOpen) settingsLoaded.value = true
  },
  { immediate: true }
)
</script>

<template>
  <div class="lab-shell">
    <AppHeader />

    <main class="lab-workspace">
      <ArchitectureStudio v-if="store.activeModule === 'architecture'" />
      <DecompositionLab v-else-if="store.activeModule === 'decomposition'" />
      <SchedulerLab v-else-if="store.activeModule === 'scheduler'" />
      <ExecutionVisualizer v-else-if="store.activeModule === 'execution'" />
      <EvaluationLab v-else-if="store.activeModule === 'evaluation'" />
      <PersistentExecutionLab v-else-if="store.activeModule === 'persistent'" />
      <LearningMode v-else-if="store.activeModule === 'learning'" />
    </main>

    <InspectorDrawer v-if="inspectorLoaded" />
    <SettingsDrawer v-if="settingsLoaded" />
  </div>
</template>

<style scoped>
.lab-shell {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.lab-workspace {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

@media (max-width: 960px) {
  .lab-shell,
  .lab-workspace {
    height: auto;
    overflow: visible;
  }
}
</style>
