<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue'
import { gsap } from 'gsap'
import { X } from 'lucide-vue-next'

const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    subtitle?: string
    width?: string
  }>(),
  {
    subtitle: '',
    width: '540px',
  }
)

const emit = defineEmits<{
  (e: 'close'): void
}>()

const visible = ref(props.open)
const rootRef = ref<HTMLElement | null>(null)
const scrimRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)

let mm: gsap.MatchMedia | null = null

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) {
    emit('close')
  }
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      visible.value = true
      window.addEventListener('keydown', onKeydown)
      await nextTick()
      animateIn()
    } else {
      window.removeEventListener('keydown', onKeydown)
      animateOut()
    }
  },
  { immediate: true }
)

function animateIn() {
  if (!rootRef.value || !scrimRef.value || !panelRef.value) return
  mm?.revert()
  mm = gsap.matchMedia()
  mm.add(
    {
      reduce: '(prefers-reduced-motion: reduce)',
      normal: '(prefers-reduced-motion: no-preference)',
    },
    (context) => {
      const reduce = context.conditions?.reduce ?? false
      const duration = reduce ? 0 : 0.22
      gsap.fromTo(
        scrimRef.value,
        { autoAlpha: 0 },
        { autoAlpha: 1, duration, ease: 'power2.out' }
      )
      gsap.fromTo(
        panelRef.value,
        { x: reduce ? 0 : 32, autoAlpha: 0 },
        { x: 0, autoAlpha: 1, duration, ease: 'power2.out' }
      )
    },
    rootRef.value
  )
}

function animateOut() {
  if (!scrimRef.value || !panelRef.value) {
    visible.value = false
    return
  }
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduce) {
    visible.value = false
    return
  }
  gsap.to(scrimRef.value, { autoAlpha: 0, duration: 0.16, ease: 'power2.in' })
  gsap.to(panelRef.value, {
    x: 24,
    autoAlpha: 0,
    duration: 0.16,
    ease: 'power2.in',
    onComplete: () => {
      visible.value = false
    },
  })
}

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  mm?.revert()
})
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" ref="rootRef" class="drawer-layer" role="dialog" aria-modal="true" :aria-label="title">
      <div ref="scrimRef" class="drawer-scrim" @click="emit('close')" />
      <aside ref="panelRef" class="drawer-panel" :style="{ '--drawer-width': width }">
        <header class="drawer-header">
          <div class="drawer-header__text">
            <h2 class="drawer-title">{{ title }}</h2>
            <p v-if="subtitle" class="drawer-subtitle">{{ subtitle }}</p>
          </div>
          <button
            type="button"
            class="drawer-close"
            aria-label="关闭抽屉"
            @click="emit('close')"
          >
            <X :size="16" />
          </button>
        </header>
        <div class="drawer-body">
          <slot />
        </div>
      </aside>
    </div>
  </Teleport>
</template>

<style scoped>
.drawer-layer {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  justify-content: flex-end;
}

.drawer-scrim {
  position: absolute;
  inset: 0;
  background-color: var(--bg-scrim);
}

.drawer-panel {
  position: relative;
  z-index: 1;
  width: min(var(--drawer-width), 100vw);
  height: 100vh;
  background-color: var(--bg-panel);
  border-left: 1px solid var(--border-active);
  box-shadow: var(--shadow-drawer);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.drawer-header__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.drawer-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
}

.drawer-subtitle {
  font-size: 12px;
  color: var(--ink-secondary);
}

.drawer-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  transition:
    background-color var(--transition-fast),
    color var(--transition-fast);
  flex-shrink: 0;
}

.drawer-close:hover {
  background-color: var(--bg-active);
  color: var(--ink-primary);
}

.drawer-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
</style>
