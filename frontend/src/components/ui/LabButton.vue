<script setup lang="ts">
withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
    size?: 'sm' | 'md'
    type?: 'button' | 'submit' | 'reset'
    disabled?: boolean
    active?: boolean
  }>(),
  {
    variant: 'secondary',
    size: 'md',
    type: 'button',
    disabled: false,
    active: false,
  }
)
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    class="lab-btn"
    :class="[`lab-btn--${variant}`, `lab-btn--${size}`, { 'is-active': active }]"
  >
    <slot />
  </button>
</template>

<style scoped>
.lab-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: var(--radius-control);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  border: 1px solid transparent;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast),
    transform 80ms ease;
  user-select: none;
}

.lab-btn:active:not(:disabled) {
  transform: translateY(1px);
}

.lab-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.lab-btn--sm {
  height: 30px;
  padding: 0 10px;
  font-size: 12.5px;
}

.lab-btn--md {
  height: 34px;
  padding: 0 13px;
}

.lab-btn--primary {
  background-color: var(--accent-primary);
  color: var(--ink-on-accent);
  border-color: var(--accent-primary);
}

.lab-btn--primary:hover:not(:disabled) {
  background-color: var(--accent-primary-hover);
  border-color: var(--accent-primary-hover);
}

.lab-btn--secondary {
  background-color: var(--bg-surface);
  color: var(--ink-primary);
  border-color: var(--border-button);
}

.lab-btn--secondary:hover:not(:disabled),
.lab-btn--secondary.is-active {
  background-color: var(--bg-active);
  border-color: var(--border-active);
}

.lab-btn--ghost {
  background-color: transparent;
  color: var(--ink-secondary);
  border-color: transparent;
}

.lab-btn--ghost:hover:not(:disabled),
.lab-btn--ghost.is-active {
  background-color: var(--bg-surface);
  color: var(--ink-primary);
}

.lab-btn--danger {
  background-color: var(--danger-bg);
  color: var(--danger-ink);
  border-color: var(--danger-border);
}

.lab-btn--danger:hover:not(:disabled) {
  background-color: rgba(194, 88, 93, 0.22);
  border-color: rgba(194, 88, 93, 0.65);
}
</style>
