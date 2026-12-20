<script setup lang="ts">
import { provide } from 'vue'
import { LAB_STORE_KEY, PERSISTENT_STORE_KEY } from '@/contracts'
import { createLabStore } from '@/stores/labStore'
import { createPersistentStore } from '@/stores/persistentStore'
import AppHeader from '@/components/shell/AppHeader.vue'
import SettingsDrawer from '@/components/shell/SettingsDrawer.vue'
import ArchitectureStudio from '@/components/architecture/ArchitectureStudio.vue'
import DecompositionLab from '@/components/decomposition/DecompositionLab.vue'
import SchedulerLab from '@/components/scheduler/SchedulerLab.vue'
import ExecutionVisualizer from '@/components/execution/ExecutionVisualizer.vue'
import EvaluationLab from '@/components/evaluation/EvaluationLab.vue'
import PersistentExecutionLab from '@/components/persistent/PersistentExecutionLab.vue'
import LearningMode from '@/components/learning/LearningMode.vue'
import InspectorDrawer from '@/components/inspector/InspectorDrawer.vue'

const store = createLabStore()
const persistentStore = createPersistentStore(store)
provide(LAB_STORE_KEY, store)
provide(PERSISTENT_STORE_KEY, persistentStore)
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

    <InspectorDrawer />
    <SettingsDrawer />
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
