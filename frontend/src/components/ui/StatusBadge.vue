<script setup lang="ts">
import { computed } from 'vue'
import type { TaskStatus } from '@/contracts'

const props = withDefaults(
  defineProps<{
    status: TaskStatus
    compact?: boolean
  }>(),
  {
    compact: false,
  }
)

const STATUS_META: Record<
  TaskStatus,
  { label: string; color: string; tint: string }
> = {
  pending: {
    label: '待调度',
    color: 'var(--status-pending)',
    tint: 'var(--status-pending-tint)',
  },
  waiting: {
    label: '等待依赖',
    color: 'var(--status-waiting)',
    tint: 'var(--status-waiting-tint)',
  },
  ready: {
    label: '已就绪',
    color: 'var(--status-ready)',
    tint: 'var(--status-ready-tint)',
  },
  running: {
    label: '执行中',
    color: 'var(--status-running)',
    tint: 'var(--status-running-tint)',
  },
  completed: {
    label: '已完成',
    color: 'var(--status-completed)',
    tint: 'var(--status-completed-tint)',
  },
  failed: {
    label: '已失败',
    color: 'var(--status-failed)',
    tint: 'var(--status-failed-tint)',
  },
  retrying: {
    label: '重试中',
    color: 'var(--status-retrying)',
    tint: 'var(--status-retrying-tint)',
  },
  skipped: {
    label: '已跳过',
    color: 'var(--status-skipped)',
    tint: 'var(--status-skipped-tint)',
  },
}

const meta = computed(() => STATUS_META[props.status] ?? STATUS_META.pending)
</script>

<template>
  <span
    class="status-badge"
    :class="{ 'is-compact': compact }"
    :style="{
      '--badge-color': meta.color,
      '--badge-tint': meta.tint,
    }"
  >
    <svg
      class="status-icon"
      viewBox="0 0 14 14"
      width="12"
      height="12"
      fill="none"
      aria-hidden="true"
    >
      <!-- pending: hollow circle -->
      <circle
        v-if="status === 'pending'"
        cx="7"
        cy="7"
        r="4.5"
        stroke="currentColor"
        stroke-width="1.4"
      />
      <!-- waiting: clock mark -->
      <g v-else-if="status === 'waiting'">
        <circle cx="7" cy="7" r="4.8" stroke="currentColor" stroke-width="1.3" />
        <path
          d="M7 4.4V7L8.9 8.2"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </g>
      <!-- ready: right-pointing hollow triangle -->
      <polygon
        v-else-if="status === 'ready'"
        points="4.2,3.2 11.2,7 4.2,10.8"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linejoin="round"
      />
      <!-- running: segmented activity ring -->
      <g v-else-if="status === 'running'" class="status-ring-active">
        <path
          d="M7 2.2A4.8 4.8 0 0 1 11.8 7"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
        />
        <path
          d="M7 11.8A4.8 4.8 0 0 1 2.2 7"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          opacity="0.45"
        />
        <circle cx="7" cy="7" r="1.5" fill="currentColor" />
      </g>
      <!-- completed: sharp checkmark -->
      <path
        v-else-if="status === 'completed'"
        d="M3 7.3L5.7 10L11 4.2"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <!-- failed: cross inside alert diamond -->
      <g v-else-if="status === 'failed'">
        <path
          d="M4.2 4.2L9.8 9.8M9.8 4.2L4.2 9.8"
          stroke="currentColor"
          stroke-width="1.55"
          stroke-linecap="round"
        />
      </g>
      <!-- retrying: return-arc arrow -->
      <g v-else-if="status === 'retrying'">
        <path
          d="M10.5 5.2A4.2 4.2 0 1 0 11 8.1"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
        />
        <path
          d="M8.4 5.3H10.9V2.8"
          stroke="currentColor"
          stroke-width="1.35"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </g>
      <!-- skipped: slashed circle -->
      <g v-else>
        <circle cx="7" cy="7" r="4.6" stroke="currentColor" stroke-width="1.3" />
        <path
          d="M4 10L10 4"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
        />
      </g>
    </svg>
    <span class="status-label">{{ meta.label }}</span>
  </span>
</template>

<style scoped>
.status-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  background-color: var(--badge-tint);
  border: 1px solid color-mix(in srgb, var(--badge-color) 38%, transparent);
  color: var(--badge-color);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}

.status-badge.is-compact {
  height: 20px;
  padding: 0 6px;
  font-size: 11px;
}

.status-icon {
  flex-shrink: 0;
}

.status-label {
  letter-spacing: 0.01em;
}
</style>
