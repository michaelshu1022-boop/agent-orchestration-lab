<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { gsap } from 'gsap'
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  LayoutGrid,
  Plus,
  Trash2,
  Unlink,
  AlertTriangle,
  X,
} from 'lucide-vue-next'
import type {
  CycleError,
  DagEdgeRef,
  DagNodePosition,
  DagPacket,
  TaskNode,
  TaskRuntimeState,
  TaskStatus,
} from '@/contracts'
import LabButton from '@/components/ui/LabButton.vue'
import {
  NODE_HEIGHT,
  NODE_WIDTH,
  buildEdgePath,
  buildPortCurve,
  computeDagLayout,
  wouldCreateCycle,
} from './dagLayout'

const props = withDefaults(
  defineProps<{
    tasks: TaskNode[]
    readonly?: boolean
    selectedTaskId?: string | null
    selectedEdge?: DagEdgeRef | null
    taskStates?: Record<string, TaskRuntimeState>
    activePackets?: DagPacket[]
    isPaused?: boolean
    speed?: number
    cycleError?: CycleError | null
    showParallelLanes?: boolean
  }>(),
  {
    readonly: false,
    selectedTaskId: null,
    selectedEdge: null,
    taskStates: undefined,
    activePackets: () => [],
    isPaused: false,
    speed: 1,
    cycleError: null,
    showParallelLanes: false,
  }
)

const emit = defineEmits<{
  (e: 'select-task', taskId: string | null): void
  (e: 'select-edge', edge: DagEdgeRef | null): void
  (e: 'add-edge', payload: { from: string; to: string }): void
  (e: 'delete-edge', payload: { from: string; to: string }): void
  (e: 'add-task'): void
  (e: 'delete-task', taskId: string): void
  (e: 'move-node', payload: { taskId: string; x: number; y: number }): void
  (e: 'cycle-rejected', payload: CycleError): void
}>()

// Unique SVG defs prefix so multiple canvas instances never collide
const instanceUid = `dag-${Math.random().toString(36).slice(2, 8)}`
const gridPatternId = `${instanceUid}-grid`
const arrowIdleId = `${instanceUid}-arrow-idle`
const arrowActiveId = `${instanceUid}-arrow-active`
const arrowCompletedId = `${instanceUid}-arrow-completed`
const arrowWaitingId = `${instanceUid}-arrow-waiting`
const arrowDangerId = `${instanceUid}-arrow-danger`

const MIN_SCALE = 0.45
const MAX_SCALE = 1.85

const rootRef = ref<HTMLElement | null>(null)
const svgRef = ref<SVGSVGElement | null>(null)

const viewport = reactive({
  x: 24,
  y: 20,
  scale: 1,
})

const manualPositions = reactive<Record<string, DagNodePosition>>({})
const internalCycleError = ref<CycleError | null>(null)
const dismissedPropCycleError = ref<CycleError | null>(null)
const hoveredNodeId = ref<string | null>(null)

const activeCycleError = computed<CycleError | null>(() => {
  if (props.cycleError && props.cycleError !== dismissedPropCycleError.value) {
    return props.cycleError
  }
  return internalCycleError.value
})

const autoLayout = computed(() => computeDagLayout(props.tasks))

const nodePositions = computed<Record<string, DagNodePosition>>(() => {
  const result: Record<string, DagNodePosition> = {}
  for (const task of props.tasks) {
    const manual = manualPositions[task.id]
    const auto = autoLayout.value.positions[task.id]
    result[task.id] = manual ?? auto ?? { x: 48, y: 64 }
  }
  return result
})

const taskMap = computed(() => {
  const map = new Map<string, TaskNode>()
  for (const t of props.tasks) map.set(t.id, t)
  return map
})

const cycleNodeSet = computed(() => {
  const set = new Set<string>()
  const err = activeCycleError.value
  if (err) {
    for (const id of err.path) set.add(id)
  }
  return set
})

const cycleEdgeSet = computed(() => {
  const set = new Set<string>()
  const err = activeCycleError.value
  if (err && err.path.length >= 2) {
    for (let i = 0; i < err.path.length - 1; i++) {
      set.add(`${err.path[i]}->${err.path[i + 1]}`)
    }
  }
  return set
})

const activePacketEdgeSet = computed(() => {
  const set = new Set<string>()
  for (const pkt of props.activePackets) {
    set.add(`${pkt.fromTaskId}->${pkt.toTaskId}`)
  }
  return set
})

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

const COMPLEXITY_LABELS: Record<string, string> = {
  low: '低',
  medium: '中',
  high: '高',
}

const TASK_TYPE_LABELS: Record<string, string> = {
  research: '调研',
  code: '编码',
  analysis: '分析',
  writing: '撰写',
  review: '审校',
  planning: '规划',
}

function getTaskRuntime(taskId: string): TaskRuntimeState | undefined {
  return props.taskStates?.[taskId]
}

function getTaskStatus(taskId: string): TaskStatus {
  return props.taskStates?.[taskId]?.status ?? 'pending'
}

function getStatusMeta(taskId: string) {
  return STATUS_META[getTaskStatus(taskId)] ?? STATUS_META.pending
}

function hasRuntimeOverlay(): boolean {
  return Boolean(props.taskStates && Object.keys(props.taskStates).length > 0)
}

interface RenderedEdge {
  key: string
  from: string
  to: string
  d: string
  midX: number
  midY: number
  selected: boolean
  inCycle: boolean
  visualState: 'idle' | 'active' | 'completed' | 'waiting' | 'selected' | 'cycle'
  stroke: string
  markerId: string
  dashed: boolean
}

const renderedEdges = computed<RenderedEdge[]>(() => {
  const edges: RenderedEdge[] = []
  const posMap = nodePositions.value
  const tMap = taskMap.value

  for (const task of props.tasks) {
    const toPos = posMap[task.id]
    if (!toPos) continue

    for (const dep of task.depends_on) {
      if (!tMap.has(dep)) continue
      const fromPos = posMap[dep]
      if (!fromPos) continue

      const key = `${dep}->${task.id}`
      const geom = buildEdgePath(fromPos, toPos)
      const selected =
        props.selectedEdge?.from === dep && props.selectedEdge?.to === task.id
      const inCycle = cycleEdgeSet.value.has(key)

      const fromStatus = getTaskStatus(dep)
      const toStatus = getTaskStatus(task.id)
      const toWaiting = getTaskRuntime(task.id)?.waiting_on ?? []
      const hasPacket = activePacketEdgeSet.value.has(key)

      let visualState: RenderedEdge['visualState'] = 'idle'
      let stroke = 'var(--border-active)'
      let markerId = arrowIdleId
      let dashed = false

      if (inCycle) {
        visualState = 'cycle'
        stroke = 'var(--status-failed)'
        markerId = arrowDangerId
      } else if (selected) {
        visualState = 'selected'
        stroke = 'var(--status-failed)'
        markerId = arrowDangerId
      } else if (
        hasPacket ||
        (fromStatus === 'completed' &&
          (toStatus === 'running' || toStatus === 'ready' || toStatus === 'retrying'))
      ) {
        visualState = 'active'
        stroke = 'var(--accent-highlight)'
        markerId = arrowActiveId
      } else if (fromStatus === 'completed' && toStatus === 'completed') {
        visualState = 'completed'
        stroke = 'var(--status-completed)'
        markerId = arrowCompletedId
      } else if (toStatus === 'waiting' && toWaiting.includes(dep)) {
        visualState = 'waiting'
        stroke = 'var(--status-waiting)'
        markerId = arrowWaitingId
        dashed = true
      }

      edges.push({
        key,
        from: dep,
        to: task.id,
        d: geom.d,
        midX: geom.midX,
        midY: geom.midY,
        selected,
        inCycle,
        visualState,
        stroke,
        markerId,
        dashed,
      })
    }
  }

  return edges
})

const lanesWithRuntime = computed(() => {
  if (!props.showParallelLanes) return []
  return autoLayout.value.lanes.map((lane) => {
    const runningCount = lane.taskIds.filter(
      (id) => getTaskStatus(id) === 'running'
    ).length
    const completedCount = lane.taskIds.filter(
      (id) => getTaskStatus(id) === 'completed'
    ).length
    return {
      ...lane,
      runningCount,
      completedCount,
      isParallelRunning: runningCount >= 2,
      height: Math.max(240, autoLayout.value.bounds.height - 44),
    }
  })
})

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars - 1)}…`
}

// ---------------------------------------------------------------------------
// Pointer Interactions: Pan, Node Drag, Port-to-Port Connection
// ---------------------------------------------------------------------------

type InteractionState =
  | { kind: 'idle' }
  | {
      kind: 'pan'
      pointerId: number
      startClientX: number
      startClientY: number
      startViewX: number
      startViewY: number
      moved: boolean
    }
  | {
      kind: 'drag-node'
      pointerId: number
      taskId: string
      startClientX: number
      startClientY: number
      startNodeX: number
      startNodeY: number
      moved: boolean
    }
  | {
      kind: 'connect'
      pointerId: number
      fromTaskId: string
      curX: number
      curY: number
      hoverTargetId: string | null
      wouldCycle: boolean
    }

const interaction = ref<InteractionState>({ kind: 'idle' })

const connectingPreview = computed(() => {
  const st = interaction.value
  if (st.kind !== 'connect') return null
  const fromPos = nodePositions.value[st.fromTaskId]
  if (!fromPos) return null
  const sx = fromPos.x + NODE_WIDTH
  const sy = fromPos.y + NODE_HEIGHT / 2

  let tx = st.curX
  let ty = st.curY
  if (st.hoverTargetId) {
    const targetPos = nodePositions.value[st.hoverTargetId]
    if (targetPos) {
      tx = targetPos.x
      ty = targetPos.y + NODE_HEIGHT / 2
    }
  }

  const geom = buildPortCurve(sx, sy, tx, ty)
  return {
    d: geom.d,
    wouldCycle: st.wouldCycle,
    hoverTargetId: st.hoverTargetId,
  }
})

function clientToGraph(clientX: number, clientY: number): { x: number; y: number } {
  const svg = svgRef.value
  if (!svg) return { x: 0, y: 0 }
  const rect = svg.getBoundingClientRect()
  const sx = clientX - rect.left
  const sy = clientY - rect.top
  return {
    x: (sx - viewport.x) / viewport.scale,
    y: (sy - viewport.y) / viewport.scale,
  }
}

function findDropTargetTask(
  clientX: number,
  clientY: number,
  graphX: number,
  graphY: number,
  fromTaskId: string
): string | null {
  // 1. Check DOM elements under pointer for explicit data-port-in attribute
  if (typeof document !== 'undefined' && document.elementsFromPoint) {
    const els = document.elementsFromPoint(clientX, clientY)
    for (const el of els) {
      const portIn = el.getAttribute?.('data-port-in')
      if (portIn) return portIn
    }
  }

  // 2. Check proximity to any node's input port
  let bestId: string | null = null
  let bestDist = 28
  for (const task of props.tasks) {
    const pos = nodePositions.value[task.id]
    if (!pos) continue
    const ix = pos.x
    const iy = pos.y + NODE_HEIGHT / 2
    const dist = Math.hypot(graphX - ix, graphY - iy)
    const threshold = task.id === fromTaskId ? 18 : 28
    if (dist <= threshold && dist < bestDist) {
      bestDist = dist
      bestId = task.id
    }
  }
  if (bestId) return bestId

  // 3. Fallback: check if cursor is inside another node's body rect
  for (const task of props.tasks) {
    if (task.id === fromTaskId) continue
    const pos = nodePositions.value[task.id]
    if (!pos) continue
    if (
      graphX >= pos.x - 10 &&
      graphX <= pos.x + NODE_WIDTH + 10 &&
      graphY >= pos.y - 6 &&
      graphY <= pos.y + NODE_HEIGHT + 6
    ) {
      return task.id
    }
  }

  return null
}

function attachWindowPointerListeners() {
  window.addEventListener('pointermove', onWindowPointerMove)
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('pointercancel', onWindowPointerUp)
}

function detachWindowPointerListeners() {
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerUp)
}

function safeSetCapture(pointerId: number) {
  try {
    svgRef.value?.setPointerCapture(pointerId)
  } catch {
    // Ignore when pointer events are synthetically dispatched
  }
}

function safeReleaseCapture(pointerId: number) {
  try {
    if (svgRef.value?.hasPointerCapture(pointerId)) {
      svgRef.value.releasePointerCapture(pointerId)
    }
  } catch {
    // Ignore
  }
}

function onCanvasPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  if ((e.target as Element | null)?.closest?.('.dag-edge-group')) return
  rootRef.value?.focus({ preventScroll: true })
  interaction.value = {
    kind: 'pan',
    pointerId: e.pointerId,
    startClientX: e.clientX,
    startClientY: e.clientY,
    startViewX: viewport.x,
    startViewY: viewport.y,
    moved: false,
  }
  safeSetCapture(e.pointerId)
  attachWindowPointerListeners()
}

function onNodePointerDown(taskId: string, e: PointerEvent) {
  if (e.button !== 0) return
  e.stopPropagation()
  rootRef.value?.focus({ preventScroll: true })

  emit('select-task', taskId)
  emit('select-edge', null)

  if (props.readonly) return

  const pos = nodePositions.value[taskId] ?? { x: 48, y: 64 }
  interaction.value = {
    kind: 'drag-node',
    pointerId: e.pointerId,
    taskId,
    startClientX: e.clientX,
    startClientY: e.clientY,
    startNodeX: pos.x,
    startNodeY: pos.y,
    moved: false,
  }
  safeSetCapture(e.pointerId)
  attachWindowPointerListeners()
}

function onPortOutPointerDown(taskId: string, e: PointerEvent) {
  if (props.readonly || e.button !== 0) return
  e.stopPropagation()
  rootRef.value?.focus({ preventScroll: true })
  internalCycleError.value = null

  const pt = clientToGraph(e.clientX, e.clientY)
  interaction.value = {
    kind: 'connect',
    pointerId: e.pointerId,
    fromTaskId: taskId,
    curX: pt.x,
    curY: pt.y,
    hoverTargetId: null,
    wouldCycle: false,
  }
  safeSetCapture(e.pointerId)
  attachWindowPointerListeners()
}

function selectEdgeFromEvent(edge: RenderedEdge) {
  rootRef.value?.focus({ preventScroll: true })
  emit('select-task', null)
  emit('select-edge', { from: edge.from, to: edge.to })
}

function onEdgePointerDown(edge: RenderedEdge, e: PointerEvent) {
  if (e.button !== 0) return
  e.stopPropagation()
  selectEdgeFromEvent(edge)
}

function onEdgeClick(edge: RenderedEdge, e: MouseEvent) {
  e.stopPropagation()
  selectEdgeFromEvent(edge)
}

function onWindowPointerMove(e: PointerEvent) {
  const st = interaction.value
  if (st.kind === 'idle') return

  if (st.kind === 'pan') {
    const dx = e.clientX - st.startClientX
    const dy = e.clientY - st.startClientY
    if (Math.hypot(dx, dy) > 3) st.moved = true
    viewport.x = Math.round(st.startViewX + dx)
    viewport.y = Math.round(st.startViewY + dy)
    return
  }

  if (st.kind === 'drag-node') {
    const dx = (e.clientX - st.startClientX) / viewport.scale
    const dy = (e.clientY - st.startClientY) / viewport.scale
    if (Math.hypot(dx, dy) > 2) st.moved = true
    manualPositions[st.taskId] = {
      x: Math.round(st.startNodeX + dx),
      y: Math.round(st.startNodeY + dy),
    }
    return
  }

  if (st.kind === 'connect') {
    const pt = clientToGraph(e.clientX, e.clientY)
    st.curX = pt.x
    st.curY = pt.y
    const targetId = findDropTargetTask(
      e.clientX,
      e.clientY,
      pt.x,
      pt.y,
      st.fromTaskId
    )
    st.hoverTargetId = targetId
    if (targetId) {
      st.wouldCycle = Boolean(
        wouldCreateCycle(props.tasks, st.fromTaskId, targetId)
      )
    } else {
      st.wouldCycle = false
    }
  }
}

function onWindowPointerUp(e: PointerEvent) {
  const st = interaction.value
  if (st.kind === 'idle') return

  safeReleaseCapture(st.pointerId)
  detachWindowPointerListeners()

  if (st.kind === 'pan') {
    if (!st.moved) {
      emit('select-task', null)
      emit('select-edge', null)
    }
  } else if (st.kind === 'drag-node') {
    if (st.moved) {
      const finalPos = manualPositions[st.taskId]
      if (finalPos) {
        emit('move-node', {
          taskId: st.taskId,
          x: finalPos.x,
          y: finalPos.y,
        })
      }
    }
  } else if (st.kind === 'connect') {
    const pt = clientToGraph(e.clientX, e.clientY)
    const targetId =
      findDropTargetTask(e.clientX, e.clientY, pt.x, pt.y, st.fromTaskId) ??
      st.hoverTargetId

    if (targetId) {
      const targetTask = taskMap.value.get(targetId)
      const alreadyExists = targetTask?.depends_on.includes(st.fromTaskId)

      if (alreadyExists) {
        emit('select-edge', { from: st.fromTaskId, to: targetId })
      } else {
        const cycleErr = wouldCreateCycle(props.tasks, st.fromTaskId, targetId)
        if (cycleErr) {
          internalCycleError.value = cycleErr
          emit('cycle-rejected', cycleErr)
        } else {
          internalCycleError.value = null
          emit('add-edge', { from: st.fromTaskId, to: targetId })
        }
      }
    }
  }

  interaction.value = { kind: 'idle' }
}

function onWheel(e: WheelEvent) {
  const svg = svgRef.value
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  const pointerX = e.clientX - rect.left
  const pointerY = e.clientY - rect.top

  const zoomFactor = e.deltaY < 0 ? 1.1 : 0.91
  const nextScale = Math.min(
    MAX_SCALE,
    Math.max(MIN_SCALE, Number((viewport.scale * zoomFactor).toFixed(3)))
  )
  if (nextScale === viewport.scale) return

  const graphX = (pointerX - viewport.x) / viewport.scale
  const graphY = (pointerY - viewport.y) / viewport.scale

  viewport.scale = nextScale
  viewport.x = Math.round(pointerX - graphX * nextScale)
  viewport.y = Math.round(pointerY - graphY * nextScale)
}

function zoomBy(factor: number) {
  const svg = svgRef.value
  const cx = svg ? svg.clientWidth / 2 : 360
  const cy = svg ? svg.clientHeight / 2 : 240
  const nextScale = Math.min(
    MAX_SCALE,
    Math.max(MIN_SCALE, Number((viewport.scale * factor).toFixed(2)))
  )
  const graphX = (cx - viewport.x) / viewport.scale
  const graphY = (cy - viewport.y) / viewport.scale
  viewport.scale = nextScale
  viewport.x = Math.round(cx - graphX * nextScale)
  viewport.y = Math.round(cy - graphY * nextScale)
}

function fitToView() {
  const svg = svgRef.value
  if (!svg || props.tasks.length === 0) {
    viewport.x = 24
    viewport.y = 20
    viewport.scale = 1
    return
  }

  const width = svg.clientWidth || 720
  const height = svg.clientHeight || 420

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const task of props.tasks) {
    const pos = nodePositions.value[task.id]
    if (!pos) continue
    if (pos.x < minX) minX = pos.x
    if (pos.y < minY) minY = pos.y
    if (pos.x + NODE_WIDTH > maxX) maxX = pos.x + NODE_WIDTH
    if (pos.y + NODE_HEIGHT > maxY) maxY = pos.y + NODE_HEIGHT
  }

  if (!Number.isFinite(minX)) return

  const padTop = props.showParallelLanes ? 56 : 36
  const padX = 40
  const padBottom = 36

  const contentW = Math.max(120, maxX - minX + padX * 2)
  const contentH = Math.max(100, maxY - minY + padTop + padBottom)

  const scaleX = width / contentW
  const scaleY = height / contentH
  const targetScale = Math.min(1.08, Math.max(MIN_SCALE, Math.min(scaleX, scaleY)))

  const roundedScale = Number(targetScale.toFixed(2))
  const renderedW = (maxX - minX) * roundedScale
  const renderedH = (maxY - minY) * roundedScale

  viewport.scale = roundedScale
  viewport.x = Math.round((width - renderedW) / 2 - minX * roundedScale)
  viewport.y = Math.round(
    (height - renderedH) / 2 - minY * roundedScale + (props.showParallelLanes ? 12 : 0)
  )
}

function resetAutoLayout() {
  for (const key of Object.keys(manualPositions)) {
    delete manualPositions[key]
  }
  nextTick(() => {
    fitToView()
  })
}

function onWindowKeyDown(e: KeyboardEvent) {
  if (props.readonly || e.defaultPrevented) return
  const target = e.target as HTMLElement | null
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  ) {
    return
  }

  if ((e.key === 'Delete' || e.key === 'Backspace') && props.selectedEdge) {
    e.preventDefault()
    emit('delete-edge', {
      from: props.selectedEdge.from,
      to: props.selectedEdge.to,
    })
  } else if (e.key === 'Escape' && (props.selectedTaskId || props.selectedEdge || internalCycleError.value)) {
    emit('select-task', null)
    emit('select-edge', null)
    internalCycleError.value = null
  }
}

function dismissCycleBanner() {
  internalCycleError.value = null
  if (props.cycleError) {
    dismissedPropCycleError.value = props.cycleError
  }
}

watch(
  () => props.cycleError,
  (nextErr) => {
    if (nextErr !== dismissedPropCycleError.value) {
      dismissedPropCycleError.value = null
    }
  }
)

defineExpose({
  fitToView,
  resetAutoLayout,
})

// ---------------------------------------------------------------------------
// GSAP Animations: Packet Flow Along Edges & Running Node Stroke Pulse
// ---------------------------------------------------------------------------

let gsapCtx: gsap.Context | null = null
let gsapMm: gsap.MatchMedia | null = null
const prefersReducedMotion = ref(false)
const packetTweens = new Map<string, gsap.core.Tween>()
let runningPulseTween: gsap.core.Tween | null = null

function syncPacketAnimations() {
  const svg = svgRef.value
  if (!svg || !gsapCtx) return

  const currentIds = new Set(props.activePackets.map((p) => p.id))

  // Remove stale packet tweens
  for (const [id, tween] of packetTweens.entries()) {
    if (!currentIds.has(id)) {
      tween.kill()
      packetTweens.delete(id)
    }
  }

  // Create or update tweens for active packets
  for (const pkt of props.activePackets) {
    const edgeKey = `${pkt.fromTaskId}->${pkt.toTaskId}`
    const pathEl = svg.querySelector<SVGPathElement>(
      `path[data-edge-key="${CSS.escape(edgeKey)}"]`
    )
    const circleEl = svg.querySelector<SVGCircleElement>(
      `circle[data-packet-id="${CSS.escape(pkt.id)}"]`
    )
    if (!pathEl || !circleEl) continue

    const totalLen = pathEl.getTotalLength()
    if (totalLen <= 0) continue

    if (prefersReducedMotion.value) {
      const mid = pathEl.getPointAtLength(totalLen * 0.5)
      circleEl.setAttribute('cx', mid.x.toFixed(1))
      circleEl.setAttribute('cy', mid.y.toFixed(1))
      const existing = packetTweens.get(pkt.id)
      if (existing) {
        existing.kill()
        packetTweens.delete(pkt.id)
      }
      continue
    }

    if (packetTweens.has(pkt.id)) continue

    gsapCtx.add(() => {
      const progressState = { p: 0 }
      const tween = gsap.to(progressState, {
        p: 1,
        duration: 1.15,
        ease: 'power1.inOut',
        repeat: -1,
        onUpdate: () => {
          const len = pathEl.getTotalLength()
          const pt = pathEl.getPointAtLength(progressState.p * len)
          circleEl.setAttribute('cx', pt.x.toFixed(1))
          circleEl.setAttribute('cy', pt.y.toFixed(1))
        },
      })
      tween.timeScale(Math.max(0.25, props.speed || 1))
      if (props.isPaused) {
        tween.pause()
      }
      packetTweens.set(pkt.id, tween)
    })
  }
}

function syncRunningAnimations() {
  const svg = svgRef.value
  if (!svg || !gsapCtx) return

  if (runningPulseTween) {
    runningPulseTween.kill()
    runningPulseTween = null
  }

  if (prefersReducedMotion.value) return

  const runningOutlines = svg.querySelectorAll<SVGRectElement>(
    '.dag-node-running-dash'
  )
  if (runningOutlines.length === 0) return

  gsapCtx.add(() => {
    runningPulseTween = gsap.to(runningOutlines, {
      strokeDashoffset: -32,
      duration: 1.4,
      ease: 'none',
      repeat: -1,
    })
    runningPulseTween.timeScale(Math.max(0.25, props.speed || 1))
    if (props.isPaused) {
      runningPulseTween.pause()
    }
  })
}

function syncPlaybackControls() {
  const scale = Math.max(0.25, props.speed || 1)
  for (const tween of packetTweens.values()) {
    tween.timeScale(scale)
    if (props.isPaused) tween.pause()
    else tween.resume()
  }
  if (runningPulseTween) {
    runningPulseTween.timeScale(scale)
    if (props.isPaused) runningPulseTween.pause()
    else runningPulseTween.resume()
  }
}

// Keep manualPositions clean and re-fit when task set changes significantly
let lastTaskIdsKey = ''

watch(
  () => props.tasks.map((t) => t.id).join(','),
  (nextKey) => {
    const validIds = new Set(props.tasks.map((t) => t.id))
    for (const key of Object.keys(manualPositions)) {
      if (!validIds.has(key)) {
        delete manualPositions[key]
      }
    }
    if (lastTaskIdsKey === '' && nextKey !== '') {
      nextTick(() => fitToView())
    }
    lastTaskIdsKey = nextKey
  },
  { immediate: true }
)

watch(
  () => [props.activePackets, props.tasks, nodePositions.value],
  () => {
    nextTick(() => syncPacketAnimations())
  },
  { deep: true }
)

watch(
  () => props.taskStates,
  () => {
    nextTick(() => syncRunningAnimations())
  },
  { deep: true }
)

watch(
  () => [props.isPaused, props.speed],
  () => {
    syncPlaybackControls()
  }
)

let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  window.addEventListener('keydown', onWindowKeyDown)
  gsapMm = gsap.matchMedia()
  gsapMm.add(
    { reduceMotion: '(prefers-reduced-motion: reduce)' },
    (context) => {
      prefersReducedMotion.value = Boolean(context.conditions?.reduceMotion)
      nextTick(() => {
        syncPacketAnimations()
        syncRunningAnimations()
      })
    }
  )

  if (svgRef.value) {
    gsapCtx = gsap.context(() => {}, svgRef.value)
    nextTick(() => {
      fitToView()
      syncPacketAnimations()
      syncRunningAnimations()
    })

    if (typeof ResizeObserver !== 'undefined') {
      let initialized = false
      resizeObserver = new ResizeObserver(() => {
        if (!initialized && props.tasks.length > 0) {
          initialized = true
          fitToView()
        }
      })
      resizeObserver.observe(svgRef.value)
    }
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', onWindowKeyDown)
  detachWindowPointerListeners()
  resizeObserver?.disconnect()
  for (const tween of packetTweens.values()) tween.kill()
  packetTweens.clear()
  runningPulseTween?.kill()
  runningPulseTween = null
  gsapCtx?.revert()
  gsapMm?.revert()
})

const zoomPercent = computed(() => Math.round(viewport.scale * 100))

function getPacketFill(status?: DagPacket['status']): string {
  if (status === 'retry') return 'var(--status-retrying)'
  if (status === 'complete') return 'var(--status-completed)'
  return 'var(--accent-highlight)'
}
</script>

<template>
  <div
    ref="rootRef"
    class="dag-canvas-shell"
    tabindex="0"
  >
    <!-- Canvas Floating Toolbar -->
    <div class="dag-toolbar">
      <div class="dag-toolbar__group">
        <LabButton
          size="sm"
          variant="secondary"
          title="缩小视图"
          aria-label="缩小视图"
          @click="zoomBy(0.88)"
        >
          <ZoomOut :size="14" />
        </LabButton>
        <span class="dag-zoom-readout mono-num">{{ zoomPercent }}%</span>
        <LabButton
          size="sm"
          variant="secondary"
          title="放大视图"
          aria-label="放大视图"
          @click="zoomBy(1.14)"
        >
          <ZoomIn :size="14" />
        </LabButton>
        <LabButton
          size="sm"
          variant="secondary"
          title="适应画布"
          @click="fitToView"
        >
          <Maximize2 :size="13" />
          <span>适应画布</span>
        </LabButton>
        <LabButton
          size="sm"
          variant="secondary"
          title="自动整理布局并重置视图"
          @click="resetAutoLayout"
        >
          <LayoutGrid :size="13" />
          <span>自动整理布局</span>
        </LabButton>
      </div>

      <div v-if="!readonly" class="dag-toolbar__group">
        <LabButton
          size="sm"
          variant="secondary"
          @click="emit('add-task')"
        >
          <Plus :size="14" />
          <span>新增节点</span>
        </LabButton>
        <LabButton
          v-if="selectedEdge"
          size="sm"
          variant="danger"
          @click="emit('delete-edge', { from: selectedEdge.from, to: selectedEdge.to })"
        >
          <Unlink :size="13" />
          <span>删除选中边 ({{ selectedEdge.from }}→{{ selectedEdge.to }})</span>
        </LabButton>
        <LabButton
          v-if="selectedTaskId"
          size="sm"
          variant="danger"
          @click="emit('delete-task', selectedTaskId)"
        >
          <Trash2 :size="13" />
          <span>删除节点 ({{ selectedTaskId }})</span>
        </LabButton>
      </div>
    </div>

    <!-- Cycle Detection Inline Alert Banner -->
    <div
      v-if="activeCycleError"
      class="dag-cycle-banner"
      role="alert"
    >
      <AlertTriangle :size="15" class="dag-cycle-banner__icon" />
      <span class="dag-cycle-banner__text mono">{{ activeCycleError.message }}</span>
      <button
        type="button"
        class="dag-cycle-banner__close"
        aria-label="关闭环检测提示"
        @click="dismissCycleBanner"
      >
        <X :size="14" />
      </button>
    </div>

    <!-- Pure SVG Schematic Canvas -->
    <svg
      ref="svgRef"
      class="dag-svg"
      :class="{
        'is-panning': interaction.kind === 'pan',
        'is-connecting': interaction.kind === 'connect',
      }"
      @pointerdown="onCanvasPointerDown"
      @wheel.prevent="onWheel"
    >
      <defs>
        <!-- Subtle 24px schematic dot grid -->
        <pattern
          :id="gridPatternId"
          width="24"
          height="24"
          patternUnits="userSpaceOnUse"
          :patternTransform="`translate(${viewport.x} ${viewport.y}) scale(${viewport.scale})`"
        >
          <circle cx="12" cy="12" r="1" fill="var(--grid-dot)" />
        </pattern>

        <!-- Clean triangular arrowheads -->
        <marker
          :id="arrowIdleId"
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto"
        >
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--border-active)" />
        </marker>
        <marker
          :id="arrowActiveId"
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto"
        >
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--accent-highlight)" />
        </marker>
        <marker
          :id="arrowCompletedId"
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto"
        >
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--status-completed)" />
        </marker>
        <marker
          :id="arrowWaitingId"
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto"
        >
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--status-waiting)" />
        </marker>
        <marker
          :id="arrowDangerId"
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
        >
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--status-failed)" />
        </marker>
      </defs>

      <!-- Recessed Canvas Background with Dot Grid -->
      <rect width="100%" height="100%" fill="var(--bg-canvas)" />
      <rect width="100%" height="100%" :fill="`url(#${gridPatternId})`" />

      <!-- Pan & Zoom Viewport Group -->
      <g
        class="dag-viewport"
        :transform="`translate(${viewport.x}, ${viewport.y}) scale(${viewport.scale})`"
      >
        <!-- Optional Parallel Wave / Stage Lanes -->
        <g v-if="showParallelLanes" class="dag-lanes-layer">
          <g
            v-for="lane in lanesWithRuntime"
            :key="lane.depth"
            :transform="`translate(${lane.x}, 14)`"
          >
            <rect
              x="0"
              y="0"
              :width="lane.width"
              :height="lane.height"
              rx="6"
              :fill="lane.isParallelRunning ? 'var(--accent-tint)' : 'var(--bg-panel)'"
              :fill-opacity="lane.isParallelRunning ? 0.65 : 0.6"
              :stroke="lane.isParallelRunning ? 'var(--accent-border)' : 'var(--border-subtle)'"
              stroke-width="1"
              stroke-dasharray="4 4"
            />
            <text
              x="12"
              y="22"
              fill="var(--ink-secondary)"
              font-size="11"
              font-weight="600"
              font-family="var(--font-mono)"
            >
              STAGE {{ lane.depth }}
            </text>
            <rect
              :x="lane.width - (lane.isParallelRunning ? 84 : lane.parallelCount > 1 ? 66 : 44)"
              y="9"
              :width="lane.isParallelRunning ? 74 : lane.parallelCount > 1 ? 56 : 34"
              height="18"
              rx="3"
              :fill="
                lane.isParallelRunning
                  ? 'var(--status-running-tint)'
                  : lane.parallelCount > 1
                    ? 'var(--status-ready-tint)'
                    : 'var(--status-pending-tint)'
              "
            />
            <text
              :x="lane.width - 14"
              y="21"
              text-anchor="end"
              :fill="
                lane.isParallelRunning
                  ? 'var(--status-running)'
                  : lane.parallelCount > 1
                    ? 'var(--status-ready)'
                    : 'var(--status-pending)'
              "
              font-size="10.5"
              font-weight="500"
              font-family="var(--font-sans)"
            >
              {{
                lane.isParallelRunning
                  ? `并行运行 ×${lane.runningCount}`
                  : lane.parallelCount > 1
                    ? `并行 ×${lane.parallelCount}`
                    : '串行'
              }}
            </text>
          </g>
        </g>

        <!-- Edges Layer -->
        <g class="dag-edges-layer">
          <g
            v-for="edge in renderedEdges"
            :key="edge.key"
            class="dag-edge-group"
            :class="{ 'is-selected': edge.selected }"
            :data-edge-group="edge.key"
            @pointerdown.stop="onEdgePointerDown(edge, $event)"
            @click.stop="onEdgeClick(edge, $event)"
          >
            <!-- Wide transparent hit area for reliable selection -->
            <path
              class="dag-edge-hit"
              :d="edge.d"
              fill="none"
              stroke="transparent"
              stroke-width="14"
            />
            <!-- Visible Bezier curve -->
            <path
              class="dag-edge-line"
              :data-edge-key="edge.key"
              :d="edge.d"
              fill="none"
              :stroke="edge.stroke"
              :stroke-width="edge.selected || edge.inCycle ? 2.2 : edge.visualState === 'active' ? 2 : 1.5"
              :stroke-dasharray="edge.dashed ? '5 4' : undefined"
              :marker-end="`url(#${edge.markerId})`"
              :opacity="edge.visualState === 'completed' ? 0.85 : 1"
            />
          </g>

          <!-- Live dashed Bezier preview while dragging from output port -->
          <path
            v-if="connectingPreview"
            class="dag-edge-preview"
            :d="connectingPreview.d"
            fill="none"
            :stroke="connectingPreview.wouldCycle ? 'var(--status-failed)' : 'var(--accent-highlight)'"
            stroke-width="2"
            stroke-dasharray="6 4"
            :marker-end="`url(#${connectingPreview.wouldCycle ? arrowDangerId : arrowActiveId})`"
          />
        </g>

        <!-- Animated Task Packets Layer (GSAP-driven along edge paths) -->
        <g class="dag-packets-layer" pointer-events="none">
          <circle
            v-for="pkt in activePackets"
            :key="pkt.id"
            class="dag-packet"
            :data-packet-id="pkt.id"
            cx="-999"
            cy="-999"
            r="4.5"
            :fill="getPacketFill(pkt.status)"
            stroke="var(--bg-surface)"
            stroke-width="1.5"
          />
        </g>

        <!-- Task Nodes Layer -->
        <g class="dag-nodes-layer">
          <g
            v-for="task in tasks"
            :key="task.id"
            class="dag-node"
            :class="{
              'is-selected': selectedTaskId === task.id,
              'is-readonly': readonly,
              'is-cycle-node': cycleNodeSet.has(task.id),
              'is-connect-target':
                interaction.kind === 'connect' &&
                interaction.hoverTargetId === task.id,
            }"
            :data-task-id="task.id"
            :transform="`translate(${nodePositions[task.id]?.x ?? 48}, ${nodePositions[task.id]?.y ?? 64})`"
            role="button"
            tabindex="0"
            :aria-label="`任务 ${task.id} ${task.title}`"
            @pointerdown="onNodePointerDown(task.id, $event)"
            @mouseenter="hoveredNodeId = task.id"
            @mouseleave="hoveredNodeId = null"
            @keydown.enter.prevent="emit('select-task', task.id)"
            @keydown.space.prevent="emit('select-task', task.id)"
          >
            <!-- Inner visual group (never apply clearProps:transform on outer positioned <g>) -->
            <g class="node-visual">
              <!-- Node Card Body -->
              <rect
                class="dag-node__body"
                x="0"
                y="0"
                :width="NODE_WIDTH"
                :height="NODE_HEIGHT"
                rx="6"
                :fill="
                  cycleNodeSet.has(task.id)
                    ? 'var(--danger-bg)'
                    : selectedTaskId === task.id
                      ? 'var(--bg-active)'
                      : 'var(--bg-surface)'
                "
                :stroke="
                  cycleNodeSet.has(task.id)
                    ? 'var(--status-failed)'
                    : selectedTaskId === task.id
                      ? 'var(--accent-highlight)'
                      : hasRuntimeOverlay()
                        ? getStatusMeta(task.id).color
                        : hoveredNodeId === task.id
                          ? 'var(--border-active)'
                          : 'var(--border-subtle)'
                "
                :stroke-width="
                  selectedTaskId === task.id || cycleNodeSet.has(task.id)
                    ? 1.75
                    : 1.25
                "
              />

              <!-- Active Running Animated Dashed Overlay -->
              <rect
                v-if="getTaskStatus(task.id) === 'running'"
                class="dag-node-running-dash"
                x="-1"
                y="-1"
                :width="NODE_WIDTH + 2"
                :height="NODE_HEIGHT + 2"
                rx="6.5"
                fill="none"
                stroke="var(--accent-highlight)"
                stroke-width="1.5"
                stroke-dasharray="8 8"
                pointer-events="none"
              />

              <!-- Left 3px Status Strip -->
              <rect
                x="1"
                y="2"
                width="3.5"
                :height="NODE_HEIGHT - 4"
                rx="2"
                :fill="
                  cycleNodeSet.has(task.id)
                    ? 'var(--status-failed)'
                    : hasRuntimeOverlay()
                      ? getStatusMeta(task.id).color
                      : 'var(--accent-primary)'
                "
              />

              <!-- Top Row: Monospace Task ID + Type + Geometric Status / Complexity -->
              <text
                x="12"
                y="20"
                fill="var(--ink-primary)"
                font-size="11.5"
                font-weight="600"
                font-family="var(--font-mono)"
              >
                {{ task.id }}
              </text>

              <text
                x="44"
                y="20"
                fill="var(--ink-muted)"
                font-size="10.5"
                font-weight="500"
                font-family="var(--font-sans)"
              >
                {{ TASK_TYPE_LABELS[task.task_type] ?? task.task_type }}
              </text>

              <!-- Runtime Status Indicator (Geometric Icon + Text Label) -->
              <g v-if="hasRuntimeOverlay()" transform="translate(132, 8)">
                <rect
                  x="0"
                  y="0"
                  width="74"
                  height="18"
                  rx="3"
                  :fill="getStatusMeta(task.id).tint"
                />
                <g
                  transform="translate(5, 3)"
                  :style="{ color: getStatusMeta(task.id).color }"
                >
                  <!-- pending: hollow circle -->
                  <circle
                    v-if="getTaskStatus(task.id) === 'pending'"
                    cx="6"
                    cy="6"
                    r="3.8"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.3"
                  />
                  <!-- waiting: clock mark -->
                  <g v-else-if="getTaskStatus(task.id) === 'waiting'">
                    <circle
                      cx="6"
                      cy="6"
                      r="4"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.2"
                    />
                    <path
                      d="M6 3.8V6L7.6 7"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    />
                  </g>
                  <!-- ready: hollow triangle -->
                  <polygon
                    v-else-if="getTaskStatus(task.id) === 'ready'"
                    points="3.8,2.8 9.6,6 3.8,9.2"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.25"
                    stroke-linejoin="round"
                  />
                  <!-- running: segmented ring -->
                  <g v-else-if="getTaskStatus(task.id) === 'running'">
                    <path
                      d="M6 2A4 4 0 0 1 10 6"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                    />
                    <path
                      d="M6 10A4 4 0 0 1 2 6"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      opacity="0.45"
                    />
                    <circle cx="6" cy="6" r="1.4" fill="currentColor" />
                  </g>
                  <!-- completed: checkmark -->
                  <path
                    v-else-if="getTaskStatus(task.id) === 'completed'"
                    d="M2.6 6.2L5 8.6L9.4 3.6"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <!-- failed: cross -->
                  <path
                    v-else-if="getTaskStatus(task.id) === 'failed'"
                    d="M3.5 3.5L8.5 8.5M8.5 3.5L3.5 8.5"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                  />
                  <!-- retrying: return arc -->
                  <g v-else-if="getTaskStatus(task.id) === 'retrying'">
                    <path
                      d="M9 4.5A3.6 3.6 0 1 0 9.4 7"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.3"
                      stroke-linecap="round"
                    />
                    <path
                      d="M7.2 4.6H9.3V2.5"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    />
                  </g>
                  <!-- skipped: slashed circle -->
                  <g v-else>
                    <circle
                      cx="6"
                      cy="6"
                      r="3.8"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.2"
                    />
                    <path
                      d="M3.5 8.5L8.5 3.5"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    />
                  </g>
                </g>
                <text
                  x="21"
                  y="12.5"
                  :fill="getStatusMeta(task.id).color"
                  font-size="10.2"
                  font-weight="500"
                  font-family="var(--font-sans)"
                >
                  {{ getStatusMeta(task.id).label }}
                </text>
              </g>

              <!-- Design Mode Complexity Pill -->
              <g v-else transform="translate(154, 8)">
                <rect
                  x="0"
                  y="0"
                  width="52"
                  height="18"
                  rx="3"
                  fill="var(--bg-well)"
                  stroke="var(--border-subtle)"
                  stroke-width="1"
                />
                <text
                  x="26"
                  y="12.5"
                  text-anchor="middle"
                  fill="var(--ink-secondary)"
                  font-size="10"
                  font-family="var(--font-sans)"
                >
                  复杂度 {{ COMPLEXITY_LABELS[task.complexity] ?? task.complexity }}
                </text>
              </g>

              <!-- Middle Row: Task Title -->
              <text
                x="12"
                y="45"
                fill="var(--ink-primary)"
                font-size="12.5"
                font-weight="500"
                font-family="var(--font-sans)"
              >
                {{ truncateText(task.title, 15) }}
              </text>

              <!-- Bottom Row: Waiting Dependencies OR Assigned Agent + Model -->
              <g
                v-if="(getTaskRuntime(task.id)?.waiting_on?.length ?? 0) > 0"
                transform="translate(12, 57)"
              >
                <rect
                  x="0"
                  y="0"
                  width="192"
                  height="19"
                  rx="3"
                  fill="var(--status-waiting-tint)"
                  stroke="var(--status-waiting)"
                  stroke-opacity="0.45"
                  stroke-width="0.9"
                />
                <text
                  x="6"
                  y="13"
                  fill="var(--status-waiting)"
                  font-size="10.5"
                  font-family="var(--font-mono)"
                >
                  等待: {{ truncateText((getTaskRuntime(task.id)?.waiting_on ?? []).join(', '), 20) }}
                </text>
              </g>

              <g v-else transform="translate(12, 57)">
                <rect
                  x="0"
                  y="0"
                  width="74"
                  height="18"
                  rx="3"
                  fill="var(--bg-panel)"
                  stroke="var(--border-subtle)"
                  stroke-width="0.9"
                />
                <text
                  x="6"
                  y="12.5"
                  fill="var(--ink-secondary)"
                  font-size="10"
                  font-family="var(--font-mono)"
                >
                  {{ truncateText(getTaskRuntime(task.id)?.agent_id || task.agent_id, 9) }}
                </text>

                <rect
                  x="80"
                  y="0"
                  width="112"
                  height="18"
                  rx="3"
                  fill="var(--bg-well)"
                  stroke="var(--border-subtle)"
                  stroke-width="0.9"
                />
                <text
                  x="86"
                  y="12.5"
                  fill="var(--accent-highlight)"
                  font-size="10"
                  font-family="var(--font-mono)"
                >
                  {{ truncateText(getTaskRuntime(task.id)?.model_id || task.model_id, 14) }}
                </text>
              </g>
            </g>

            <!-- Input Port (Left Center) -->
            <g class="dag-port-group">
              <circle
                v-if="!readonly"
                :cx="0"
                :cy="NODE_HEIGHT / 2"
                r="13"
                fill="transparent"
                class="dag-port-hit"
              />
              <circle
                class="dag-port dag-port--in"
                :class="{
                  'is-active-target':
                    interaction.kind === 'connect' &&
                    interaction.hoverTargetId === task.id,
                  'is-cycle-target':
                    interaction.kind === 'connect' &&
                    interaction.hoverTargetId === task.id &&
                    interaction.wouldCycle,
                }"
                :data-port-in="task.id"
                :cx="0"
                :cy="NODE_HEIGHT / 2"
                r="5"
              />
            </g>

            <!-- Output Port (Right Center) -->
            <g
              class="dag-port-group"
              @pointerdown.stop="onPortOutPointerDown(task.id, $event)"
            >
              <circle
                v-if="!readonly"
                :cx="NODE_WIDTH"
                :cy="NODE_HEIGHT / 2"
                r="13"
                fill="transparent"
                class="dag-port-hit"
              />
              <circle
                class="dag-port dag-port--out"
                :class="{
                  'is-editable': !readonly,
                  'is-dragging-source':
                    interaction.kind === 'connect' &&
                    interaction.fromTaskId === task.id,
                }"
                :data-port-out="task.id"
                :cx="NODE_WIDTH"
                :cy="NODE_HEIGHT / 2"
                r="5"
              />
            </g>
          </g>
        </g>
      </g>
    </svg>

    <!-- Empty Canvas Hint -->
    <div v-if="tasks.length === 0" class="dag-empty-overlay">
      <p class="dag-empty-overlay__text">当前计划暂无任务节点</p>
      <LabButton
        v-if="!readonly"
        size="sm"
        variant="secondary"
        @click="emit('add-task')"
      >
        <Plus :size="14" />
        <span>添加首个任务节点</span>
      </LabButton>
    </div>
  </div>
</template>

<style scoped>
.dag-canvas-shell {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 320px;
  background-color: var(--bg-canvas);
  overflow: hidden;
  user-select: none;
  outline: none;
}

.dag-toolbar {
  position: absolute;
  top: 10px;
  left: 12px;
  right: 12px;
  z-index: 6;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  pointer-events: none;
}

.dag-toolbar__group {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  pointer-events: auto;
}

.dag-zoom-readout {
  min-width: 44px;
  text-align: center;
  font-size: 12px;
  color: var(--ink-secondary);
}

.dag-cycle-banner {
  position: absolute;
  bottom: 12px;
  left: 12px;
  right: 12px;
  z-index: 8;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-surface);
  border: 1px solid var(--danger-border);
  box-shadow: var(--shadow-float);
  color: var(--danger-ink);
  font-size: 12.5px;
}

.dag-cycle-banner__icon {
  flex-shrink: 0;
  color: var(--status-failed);
}

.dag-cycle-banner__text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.dag-cycle-banner__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--danger-ink);
}

.dag-cycle-banner__close:hover {
  background-color: rgba(194, 88, 93, 0.22);
}

.dag-svg {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
}

.dag-svg.is-panning {
  cursor: grabbing;
}

.dag-svg.is-connecting {
  cursor: crosshair;
}

.dag-edge-group {
  cursor: pointer;
}

.dag-edge-group:hover .dag-edge-line {
  stroke: var(--accent-highlight);
  stroke-width: 2.2;
}

.dag-node {
  cursor: grab;
  outline: none;
}

.dag-node.is-readonly {
  cursor: pointer;
}

.dag-node:focus-visible .dag-node__body {
  stroke: var(--accent-highlight);
  stroke-width: 2;
}

.dag-port {
  fill: var(--bg-surface);
  stroke: var(--border-active);
  stroke-width: 1.5;
  transition:
    stroke 120ms ease,
    fill 120ms ease;
}

.dag-port--out.is-editable {
  cursor: crosshair;
}

.dag-port-group:hover .dag-port--out.is-editable,
.dag-port--out.is-dragging-source {
  stroke: var(--accent-highlight);
  fill: var(--accent-primary);
}

.dag-port--in.is-active-target {
  stroke: var(--accent-highlight);
  fill: var(--accent-highlight);
}

.dag-port--in.is-cycle-target {
  stroke: var(--status-failed);
  fill: var(--status-failed);
}

.dag-port-hit {
  cursor: crosshair;
}

.dag-empty-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  pointer-events: none;
}

.dag-empty-overlay > * {
  pointer-events: auto;
}

.dag-empty-overlay__text {
  font-size: 13px;
  color: var(--ink-secondary);
}

@media (max-width: 960px) {
  .dag-canvas-shell {
    min-height: 360px;
  }

  .dag-toolbar {
    top: 8px;
    left: 8px;
    right: 8px;
  }
}
</style>
