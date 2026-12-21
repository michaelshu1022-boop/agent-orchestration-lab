<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { gsap } from 'gsap'
import {
  usePersistentStore,
  type PersistentRole,
  type PersistentStage,
} from '@/contracts'

const pStore = usePersistentStore()

const rootRef = ref<HTMLElement | null>(null)
const svgRef = ref<SVGSVGElement | null>(null)

interface StageNodeDef {
  id: PersistentStage
  label: string
  enLabel: string
  role: PersistentRole
  roleLabel: string
  x: number
  y: number
  w: number
  h: number
}

interface RoleChipDef {
  id: PersistentRole
  label: string
  cnLabel: string
  x: number
  y: number
  w: number
}

// ViewBox 680 x 238 — fits cleanly in center column at both 1440x900 and 1280x800
const STAGE_NODES: StageNodeDef[] = [
  {
    id: 'goal',
    label: '长期目标',
    enLabel: 'Goal',
    role: 'loop_controller',
    roleLabel: 'Loop Controller',
    x: 16,
    y: 22,
    w: 112,
    h: 56,
  },
  {
    id: 'planning',
    label: '任务规划',
    enLabel: 'Planning',
    role: 'planner',
    roleLabel: 'Planner',
    x: 170,
    y: 22,
    w: 116,
    h: 56,
  },
  {
    id: 'execution',
    label: '持续执行',
    enLabel: 'Execution',
    role: 'executor',
    roleLabel: 'Executor',
    x: 332,
    y: 22,
    w: 120,
    h: 56,
  },
  {
    id: 'verification',
    label: '结果验证',
    enLabel: 'Verification',
    role: 'evaluator',
    roleLabel: 'Evaluator',
    x: 500,
    y: 22,
    w: 124,
    h: 56,
  },
  {
    id: 'reflection',
    label: '反思归因',
    enLabel: 'Reflection',
    role: 'memory',
    roleLabel: 'Memory',
    x: 432,
    y: 122,
    w: 126,
    h: 56,
  },
  {
    id: 'replanning',
    label: '动态重规划',
    enLabel: 'Replanning',
    role: 'planner',
    roleLabel: 'Planner',
    x: 228,
    y: 122,
    w: 132,
    h: 56,
  },
]

const ROLE_CHIPS: RoleChipDef[] = [
  { id: 'planner', label: 'Planner', cnLabel: '规划', x: 16, y: 208, w: 100 },
  { id: 'executor', label: 'Executor', cnLabel: '执行', x: 122, y: 208, w: 104 },
  { id: 'evaluator', label: 'Evaluator', cnLabel: '评估', x: 232, y: 208, w: 106 },
  { id: 'memory', label: 'Memory', cnLabel: '记忆', x: 344, y: 208, w: 100 },
  { id: 'checkpoint', label: 'Checkpoint', cnLabel: '检查点', x: 450, y: 208, w: 110 },
  {
    id: 'loop_controller',
    label: 'Loop Ctrl',
    cnLabel: '循环守卫',
    x: 566,
    y: 208,
    w: 98,
  },
]

interface StageEdgeDef {
  id: string
  from: PersistentStage
  to: PersistentStage
  d: string
  isLoopReturn?: boolean
}

const STAGE_EDGES: StageEdgeDef[] = [
  {
    id: 'goal->planning',
    from: 'goal',
    to: 'planning',
    d: 'M 128 50 L 166 50',
  },
  {
    id: 'planning->execution',
    from: 'planning',
    to: 'execution',
    d: 'M 286 50 L 328 50',
  },
  {
    id: 'execution->verification',
    from: 'execution',
    to: 'verification',
    d: 'M 452 50 L 496 50',
  },
  {
    id: 'verification->reflection',
    from: 'verification',
    to: 'reflection',
    d: 'M 562 78 C 562 104, 530 112, 514 118',
  },
  {
    id: 'reflection->replanning',
    from: 'reflection',
    to: 'replanning',
    d: 'M 432 150 L 364 150',
  },
  {
    id: 'replanning->execution',
    from: 'replanning',
    to: 'execution',
    d: 'M 294 122 C 294 94, 376 102, 392 82',
    isLoopReturn: true,
  },
]

const STAGE_TO_EDGE_ID: Record<PersistentStage, string> = {
  goal: 'goal->planning',
  planning: 'planning->execution',
  execution: 'execution->verification',
  verification: 'verification->reflection',
  reflection: 'reflection->replanning',
  replanning: 'replanning->execution',
}

const isAnimActive = computed(
  () => pStore.status === 'running' || pStore.status === 'recovering'
)

const isAnimPaused = computed(
  () => pStore.status === 'paused' || pStore.status === 'awaiting_approval'
)

const activeEdgeId = computed(() => STAGE_TO_EDGE_ID[pStore.currentStage])

const activeRoleSet = computed(() => {
  const set = new Set<PersistentRole>([pStore.currentRole])
  if (pStore.status === 'recovering') {
    set.add('checkpoint')
  }
  if (pStore.status === 'running' || pStore.status === 'awaiting_approval') {
    set.add('loop_controller')
  }
  return set
})

const completedStagesInCurrentRound = computed(() => {
  const order: PersistentStage[] = [
    'goal',
    'planning',
    'execution',
    'verification',
    'reflection',
    'replanning',
  ]
  const currentIdx = order.indexOf(pStore.currentStage)
  const set = new Set<PersistentStage>()
  if (pStore.status === 'completed') {
    order.forEach((s) => set.add(s))
    return set
  }
  if (pStore.iteration > 0) {
    for (let i = 0; i < currentIdx; i++) {
      const st = order[i]
      if (st) set.add(st)
    }
  }
  return set
})

function stageStrokeColor(stage: PersistentStage): string {
  if (pStore.currentStage === stage) {
    if (pStore.status === 'recovering') return 'var(--status-retrying)'
    if (pStore.status === 'awaiting_approval') return 'var(--status-waiting)'
    if (pStore.status === 'completed') return 'var(--status-completed)'
    if (pStore.status === 'failed' || pStore.status === 'user_terminated') {
      return 'var(--status-failed)'
    }
    return 'var(--accent-highlight)'
  }
  if (pStore.selectedStage === stage) return 'var(--accent-highlight)'
  if (completedStagesInCurrentRound.value.has(stage)) return 'var(--status-completed)'
  return 'var(--border-active)'
}

function stageFillColor(stage: PersistentStage): string {
  if (pStore.currentStage === stage) {
    if (pStore.status === 'recovering') return 'var(--status-retrying-tint)'
    if (pStore.status === 'awaiting_approval') return 'var(--status-waiting-tint)'
    if (pStore.status === 'completed') return 'var(--status-completed-tint)'
    return 'var(--accent-tint)'
  }
  if (pStore.selectedStage === stage) return 'var(--bg-active)'
  return 'var(--bg-surface)'
}

function edgeStrokeColor(edge: StageEdgeDef): string {
  if (edge.id === activeEdgeId.value && (isAnimActive.value || isAnimPaused.value)) {
    return pStore.status === 'recovering'
      ? 'var(--status-retrying)'
      : 'var(--accent-highlight)'
  }
  if (pStore.status === 'completed' && !edge.isLoopReturn) {
    return 'var(--status-completed)'
  }
  return 'var(--border-active)'
}

// ---------------------------------------------------------------------------
// GSAP Loop Packet & Active Stage Pulse (Scoped + Reduced Motion Safe)
// ---------------------------------------------------------------------------

const uid = `psm-${Math.random().toString(36).slice(2, 7)}`
const arrowDefaultId = `${uid}-arrow`
const arrowActiveId = `${uid}-arrow-active`
const arrowWarnId = `${uid}-arrow-warn`
const arrowDoneId = `${uid}-arrow-done`

let gsapCtx: gsap.Context | null = null
let gsapMm: gsap.MatchMedia | null = null
const prefersReducedMotion = ref(false)
let packetTween: gsap.core.Tween | null = null
let dashTween: gsap.core.Tween | null = null

function syncAnimations() {
  const svg = svgRef.value
  if (!svg || !gsapCtx) return

  packetTween?.kill()
  packetTween = null
  dashTween?.kill()
  dashTween = null

  const packetEl = svg.querySelector<SVGCircleElement>('.psm-packet')
  const pathEl = svg.querySelector<SVGPathElement>(
    `path[data-stage-edge="${CSS.escape(activeEdgeId.value)}"]`
  )
  const activeRing = svg.querySelector<SVGRectElement>('.psm-active-dash')

  if (!packetEl || !pathEl) return

  const showPacket = isAnimActive.value || isAnimPaused.value
  if (!showPacket) {
    packetEl.setAttribute('opacity', '0')
    return
  }

  const totalLen = pathEl.getTotalLength()
  if (totalLen <= 0) {
    packetEl.setAttribute('opacity', '0')
    return
  }

  packetEl.setAttribute('opacity', '1')

  if (prefersReducedMotion.value) {
    const mid = pathEl.getPointAtLength(totalLen * 0.5)
    packetEl.setAttribute('cx', mid.x.toFixed(1))
    packetEl.setAttribute('cy', mid.y.toFixed(1))
    return
  }

  const speedScale = Math.max(0.5, pStore.config.speed || 1)

  gsapCtx.add(() => {
    const state = { p: 0 }
    packetTween = gsap.to(state, {
      p: 1,
      duration: 1.1,
      ease: 'power1.inOut',
      repeat: -1,
      onUpdate: () => {
        const len = pathEl.getTotalLength()
        const pt = pathEl.getPointAtLength(state.p * len)
        packetEl.setAttribute('cx', pt.x.toFixed(1))
        packetEl.setAttribute('cy', pt.y.toFixed(1))
      },
    })
    packetTween.timeScale(speedScale)
    if (isAnimPaused.value) {
      packetTween.pause()
    }

    if (activeRing) {
      dashTween = gsap.to(activeRing, {
        strokeDashoffset: -32,
        duration: 1.5,
        ease: 'none',
        repeat: -1,
      })
      dashTween.timeScale(speedScale)
      if (isAnimPaused.value) {
        dashTween.pause()
      }
    }
  })
}

watch(
  () => [
    pStore.currentStage,
    pStore.status,
    pStore.config.speed,
    pStore.iteration,
  ],
  () => {
    nextTick(() => syncAnimations())
  }
)

onMounted(() => {
  gsapMm = gsap.matchMedia()
  gsapMm.add(
    { reduceMotion: '(prefers-reduced-motion: reduce)' },
    (context) => {
      prefersReducedMotion.value = Boolean(context.conditions?.reduceMotion)
      nextTick(() => syncAnimations())
    }
  )

  if (rootRef.value) {
    gsapCtx = gsap.context(() => {}, rootRef.value)
    nextTick(() => syncAnimations())
  }
})

onUnmounted(() => {
  packetTween?.kill()
  dashTween?.kill()
  gsapCtx?.revert()
  gsapMm?.revert()
})
</script>

<template>
  <div ref="rootRef" class="psm-container">
    <div class="psm-header">
      <div class="psm-header__left">
        <span class="psm-title">持续执行循环状态机</span>
        <span class="psm-subtitle">点击任意阶段可在右侧查看原理解释与源码</span>
      </div>
      <div class="psm-header__meta mono-num">
        <span>当前阶段: {{ pStore.currentStage }}</span>
        <span class="psm-dot-sep" aria-hidden="true">/</span>
        <span>活跃角色: {{ pStore.currentRole }}</span>
      </div>
    </div>

    <div class="psm-canvas-wrap">
      <svg
        ref="svgRef"
        class="psm-svg"
        viewBox="0 0 680 238"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="持续执行状态机：Goal 到 Planning、Execution、Verification、Reflection、Replanning 闭环"
      >
        <defs>
          <marker
            :id="arrowDefaultId"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--border-active)" />
          </marker>
          <marker
            :id="arrowActiveId"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto"
          >
            <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--accent-highlight)" />
          </marker>
          <marker
            :id="arrowWarnId"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto"
          >
            <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--status-retrying)" />
          </marker>
          <marker
            :id="arrowDoneId"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--status-completed)" />
          </marker>
        </defs>

        <!-- Closed Loop Backdrop Container -->
        <rect
          x="160"
          y="10"
          width="476"
          height="190"
          rx="6"
          fill="var(--bg-panel)"
          fill-opacity="0.65"
          stroke="var(--border-subtle)"
          stroke-width="1"
          stroke-dasharray="4 4"
        />
        <text
          x="172"
          y="194"
          fill="var(--ink-muted)"
          font-size="9.5"
          font-family="var(--font-mono)"
        >
          PERSISTENT LOOP (GUARDED)
        </text>

        <!-- Loop Edges -->
        <g class="psm-edges">
          <path
            v-for="edge in STAGE_EDGES"
            :key="edge.id"
            :data-stage-edge="edge.id"
            :d="edge.d"
            fill="none"
            :stroke="edgeStrokeColor(edge)"
            :stroke-width="
              edge.id === activeEdgeId && (isAnimActive || isAnimPaused) ? 2 : 1.5
            "
            :stroke-dasharray="edge.isLoopReturn ? '5 3' : undefined"
            :marker-end="`url(#${
              edge.id === activeEdgeId && (isAnimActive || isAnimPaused)
                ? pStore.status === 'recovering'
                  ? arrowWarnId
                  : arrowActiveId
                : pStore.status === 'completed' && !edge.isLoopReturn
                  ? arrowDoneId
                  : arrowDefaultId
            })`"
          />

          <!-- Verification pass exit indicator -->
          <path
            d="M 624 50 L 664 50"
            fill="none"
            :stroke="pStore.status === 'completed' ? 'var(--status-completed)' : 'var(--border-active)'"
            stroke-width="1.5"
            :marker-end="`url(#${pStore.status === 'completed' ? arrowDoneId : arrowDefaultId})`"
          />
          <text
            x="644"
            y="42"
            text-anchor="middle"
            :fill="pStore.status === 'completed' ? 'var(--status-completed)' : 'var(--ink-muted)'"
            font-size="9.5"
            font-family="var(--font-mono)"
          >
            PASS
          </text>
        </g>

        <!-- Animated GSAP Packet along Active Edge -->
        <circle
          class="psm-packet"
          cx="-20"
          cy="-20"
          r="4.2"
          :fill="pStore.status === 'recovering' ? 'var(--status-retrying)' : 'var(--accent-highlight)'"
          stroke="var(--bg-surface)"
          stroke-width="1.4"
          opacity="0"
          pointer-events="none"
        />

        <!-- 6 Stage Nodes -->
        <g class="psm-nodes">
          <g
            v-for="node in STAGE_NODES"
            :key="node.id"
            class="psm-node"
            :transform="`translate(${node.x}, ${node.y})`"
            role="button"
            tabindex="0"
            :aria-label="`阶段 ${node.enLabel} ${node.label}`"
            @click="pStore.selectStage(node.id)"
            @keydown.enter.prevent="pStore.selectStage(node.id)"
            @keydown.space.prevent="pStore.selectStage(node.id)"
          >
            <g class="node-visual">
              <rect
                x="0"
                y="0"
                :width="node.w"
                :height="node.h"
                rx="6"
                :fill="stageFillColor(node.id)"
                :stroke="stageStrokeColor(node.id)"
                :stroke-width="
                  pStore.currentStage === node.id ||
                  pStore.selectedStage === node.id
                    ? 1.75
                    : 1.2
                "
              />
              <rect
                v-if="pStore.currentStage === node.id && (isAnimActive || isAnimPaused)"
                class="psm-active-dash"
                x="-1"
                y="-1"
                :width="node.w + 2"
                :height="node.h + 2"
                rx="6.5"
                fill="none"
                :stroke="pStore.status === 'recovering' ? 'var(--status-retrying)' : 'var(--accent-highlight)'"
                stroke-width="1.5"
                stroke-dasharray="7 7"
                pointer-events="none"
              />
              <rect
                x="1"
                y="2"
                width="3"
                :height="node.h - 4"
                rx="1.5"
                :fill="stageStrokeColor(node.id)"
              />
              <text
                x="11"
                y="19"
                fill="var(--ink-secondary)"
                font-size="10"
                font-weight="600"
                font-family="var(--font-mono)"
              >
                {{ node.enLabel }}
              </text>
              <text
                x="11"
                y="36"
                fill="var(--ink-primary)"
                font-size="12"
                font-weight="600"
                font-family="var(--font-sans)"
              >
                {{ node.label }}
              </text>
              <text
                x="11"
                y="49"
                :fill="pStore.currentStage === node.id ? 'var(--accent-highlight)' : 'var(--ink-muted)'"
                font-size="9.5"
                font-family="var(--font-mono)"
              >
                {{ node.roleLabel }}
              </text>
            </g>
          </g>
        </g>

        <!-- 6 Core Roles Rail -->
        <g class="psm-roles">
          <g
            v-for="chip in ROLE_CHIPS"
            :key="chip.id"
            :transform="`translate(${chip.x}, ${chip.y})`"
          >
            <rect
              x="0"
              y="0"
              :width="chip.w"
              height="24"
              rx="4"
              :fill="
                activeRoleSet.has(chip.id)
                  ? chip.id === 'checkpoint' && pStore.status === 'recovering'
                    ? 'var(--status-retrying-tint)'
                    : 'var(--accent-tint)'
                  : 'var(--bg-surface)'
              "
              :stroke="
                activeRoleSet.has(chip.id)
                  ? chip.id === 'checkpoint' && pStore.status === 'recovering'
                    ? 'var(--status-retrying)'
                    : 'var(--accent-highlight)'
                  : 'var(--border-subtle)'
              "
              stroke-width="1"
            />
            <circle
              cx="10"
              cy="12"
              r="3"
              :fill="
                activeRoleSet.has(chip.id)
                  ? chip.id === 'checkpoint' && pStore.status === 'recovering'
                    ? 'var(--status-retrying)'
                    : 'var(--accent-highlight)'
                  : 'var(--ink-muted)'
              "
            />
            <text
              x="18"
              y="15.5"
              :fill="activeRoleSet.has(chip.id) ? 'var(--ink-primary)' : 'var(--ink-secondary)'"
              font-size="10"
              font-family="var(--font-mono)"
            >
              {{ chip.label }}
            </text>
          </g>
        </g>
      </svg>
    </div>
  </div>
</template>

<style scoped>
.psm-container {
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-canvas);
  flex-shrink: 0;
}

.psm-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 14px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
}

.psm-header__left {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.psm-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
}

.psm-subtitle {
  font-size: 11px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.psm-header__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--ink-secondary);
  flex-shrink: 0;
}

.psm-dot-sep {
  color: var(--border-active);
}

.psm-canvas-wrap {
  padding: 6px 10px 8px;
  background-color: var(--bg-canvas);
}

.psm-svg {
  display: block;
  width: 100%;
  height: 186px;
  max-height: 196px;
}

@media (max-height: 840px) {
  .psm-canvas-wrap {
    padding: 4px 8px 6px;
  }

  .psm-svg {
    height: 164px;
    max-height: 170px;
  }
}

.psm-node {
  cursor: pointer;
  outline: none;
}

.psm-node:hover rect:first-child {
  stroke: var(--accent-highlight);
}

.psm-node:focus-visible rect:first-child {
  stroke: var(--accent-highlight);
  stroke-width: 2;
}
</style>
