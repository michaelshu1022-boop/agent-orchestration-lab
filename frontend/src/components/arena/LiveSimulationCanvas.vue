<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { gsap } from 'gsap'
import { Activity, Radio, GitFork, RotateCcw, History } from 'lucide-vue-next'
import {
  usePlaygroundStore,
  type AgentExecutionEvent,
  type AgentLiveNodeState,
  type AgentLiveStatus,
  type AgentRoleArchetype,
  type ArenaTimelineSnapshot,
  type CustomAgentProfile,
  type TelegraphedCrisis,
} from '@/contracts'
import LabButton from '@/components/ui/LabButton.vue'

const pStore = usePlaygroundStore()

const rootRef = ref<HTMLElement | null>(null)
const svgRef = ref<SVGSVGElement | null>(null)
const forkTweak = ref<'none' | 'strong_model' | 'cost_directive'>('none')

const NODE_W = 166
const NODE_H = 74

const uid = `arena-${Math.random().toString(36).slice(2, 7)}`
const gridId = `${uid}-grid`
const arrowIdleId = `${uid}-arrow-idle`
const arrowActiveId = `${uid}-arrow-active`

const ROLE_COLOR_VAR: Record<AgentRoleArchetype, string> = {
  researcher: 'var(--agent-researcher)',
  strategist: 'var(--agent-strategist)',
  executor: 'var(--agent-executor)',
  critic: 'var(--agent-critic)',
  judge: 'var(--agent-judge)',
  coordinator: 'var(--agent-coordinator)',
}

const ROLE_SOFT_VAR: Record<AgentRoleArchetype, string> = {
  researcher: 'var(--agent-researcher-soft)',
  strategist: 'var(--agent-strategist-soft)',
  executor: 'var(--agent-executor-soft)',
  critic: 'var(--agent-critic-soft)',
  judge: 'var(--agent-judge-soft)',
  coordinator: 'var(--agent-coordinator-soft)',
}

const STATUS_META: Record<
  AgentLiveStatus,
  { label: string; color: string; tint: string }
> = {
  idle: {
    label: '空闲',
    color: 'var(--status-pending)',
    tint: 'var(--status-pending-tint)',
  },
  thinking: {
    label: '思考中',
    color: 'var(--accent-primary)',
    tint: 'var(--accent-tint)',
  },
  working: {
    label: '执行中',
    color: 'var(--status-running)',
    tint: 'var(--status-running-tint)',
  },
  communicating: {
    label: '通信中',
    color: 'var(--status-ready)',
    tint: 'var(--status-ready-tint)',
  },
  waiting: {
    label: '等待中',
    color: 'var(--status-waiting)',
    tint: 'var(--status-waiting-tint)',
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
}

const activeTeam = computed(
  () =>
    pStore.teams.find((t) => t.id === pStore.activeTeamId) ?? pStore.teams[0] ?? null
)

const teamMembers = computed<CustomAgentProfile[]>(() => {
  if (!activeTeam.value) return []
  const byId = new Map(pStore.agents.map((a) => [a.id, a]))
  return activeTeam.value.member_ids
    .map((id) => byId.get(id))
    .filter((a): a is CustomAgentProfile => Boolean(a))
})

const agentById = computed(() => {
  const map = new Map<string, CustomAgentProfile>()
  for (const a of pStore.agents) map.set(a.id, a)
  return map
})

const crisisByAgentId = computed(() => {
  const map = new Map<string, TelegraphedCrisis>()
  for (const c of pStore.arenaTelegraphedCrises) {
    map.set(c.agent_id, c)
  }
  return map
})

const activeTelegraphedCount = computed(
  () =>
    pStore.arenaTelegraphedCrises.filter((c) => c.status === 'telegraphed')
      .length
)

function crisisBadgeText(crisis: TelegraphedCrisis): string {
  if (crisis.status === 'mitigated') {
    return truncateName(`已化解: ${crisis.chosen_action_label ?? '已应对'}`, 16)
  }
  if (crisis.status === 'sacrificed') {
    return truncateName(`战略放弃 · ${crisis.title}`, 16)
  }
  if (crisis.status === 'hit') {
    return truncateName(`危机命中 · ${crisis.title}`, 16)
  }
  return truncateName(`${crisis.title} (${crisis.predicted_impact.summary})`, 18)
}

// ---------------------------------------------------------------------------
// Timeline Scrubbing & Snapshot Lookup
// ---------------------------------------------------------------------------

const minSnapshotSeq = computed(() => pStore.arenaSnapshots[0]?.seq ?? 1)

const maxSnapshotSeq = computed(
  () =>
    pStore.arenaSnapshots[pStore.arenaSnapshots.length - 1]?.seq ??
    Math.max(1, pStore.arenaEvents.length)
)

const activeSnapshot = computed<ArenaTimelineSnapshot | null>(() => {
  if (pStore.arenaScrubSeq === null || pStore.arenaSnapshots.length === 0) {
    return null
  }
  const target = pStore.arenaScrubSeq
  let best = pStore.arenaSnapshots[0]!
  for (const snap of pStore.arenaSnapshots) {
    if (snap.seq <= target) {
      best = snap
    } else {
      break
    }
  }
  return best
})

const sliderSeq = computed(() =>
  pStore.arenaScrubSeq !== null ? pStore.arenaScrubSeq : maxSnapshotSeq.value
)

const displayedNodeStates = computed<Record<string, AgentLiveNodeState>>(() => {
  if (activeSnapshot.value) {
    return activeSnapshot.value.node_states
  }
  return pStore.arenaNodeStates
})

function onScrubInput(event: Event) {
  const raw = Number.parseInt((event.target as HTMLInputElement).value, 10)
  if (!Number.isFinite(raw)) return
  if (raw >= maxSnapshotSeq.value && pStore.arenaStatus === 'running') {
    pStore.scrubArenaTimeline(null)
  } else {
    pStore.scrubArenaTimeline(raw)
  }
}

function handleForkReplay() {
  if (pStore.arenaSnapshots.length === 0) return
  const targetSeq = sliderSeq.value
  const options =
    forkTweak.value === 'strong_model'
      ? { modelOverride: 'mock-strong' }
      : forkTweak.value === 'cost_directive'
        ? {
            modelOverride: 'mock-fast',
            directive: '严格控制 Token 预算，精简推理输出并保持核心结论完整',
          }
        : undefined
  pStore.forkAndReplayFromSeq(targetSeq, options)
}

interface PositionedNode {
  agent: CustomAgentProfile
  x: number
  y: number
  isLeader: boolean
}

const positionedNodes = computed<PositionedNode[]>(() => {
  const members = teamMembers.value
  const n = members.length
  if (n === 0) return []
  const leaderId = activeTeam.value?.leader_id ?? members[0]?.id ?? ''
  const mode = pStore.arenaMode

  if (mode === 'hierarchical') {
    const leader = members.find((m) => m.id === leaderId) ?? members[0]!
    const subs = members.filter((m) => m.id !== leader.id)
    const nodes: PositionedNode[] = [
      {
        agent: leader,
        x: Math.round((660 - NODE_W) / 2),
        y: 22,
        isLeader: true,
      },
    ]
    const subCount = subs.length
    if (subCount > 0) {
      const gap = subCount > 3 ? 12 : 26
      const totalW = subCount * NODE_W + (subCount - 1) * gap
      const scaleStart = Math.max(16, Math.round((660 - totalW) / 2))
      const step =
        totalW > 628
          ? Math.floor((628 - NODE_W) / Math.max(1, subCount - 1))
          : NODE_W + gap
      subs.forEach((agent, idx) => {
        nodes.push({
          agent,
          x: scaleStart + idx * step,
          y: 162,
          isLeader: false,
        })
      })
    }
    return nodes
  }

  if (mode === 'competitive') {
    const judge =
      members.find((m) => m.id === leaderId || m.role === 'judge') ??
      members[n - 1]!
    const contenders = members.filter((m) => m.id !== judge.id)
    const nodes: PositionedNode[] = []
    const colGap = 24
    const totalH =
      contenders.length * NODE_H + Math.max(0, contenders.length - 1) * 14
    const startY = Math.max(14, Math.round((256 - totalH) / 2))
    contenders.forEach((agent, idx) => {
      const col = idx % 2
      const row = Math.floor(idx / 2)
      if (contenders.length <= 3) {
        nodes.push({
          agent,
          x: 42,
          y: startY + idx * (NODE_H + 12),
          isLeader: agent.id === leaderId,
        })
      } else {
        nodes.push({
          agent,
          x: 24 + col * (NODE_W + colGap),
          y: 26 + row * (NODE_H + 22),
          isLeader: agent.id === leaderId,
        })
      }
    })
    nodes.push({
      agent: judge,
      x: 454,
      y: Math.round((256 - NODE_H) / 2),
      isLeader: judge.id === leaderId,
    })
    return nodes
  }

  if (mode === 'debate') {
    const coords: Array<[number, number]> = [
      [28, 92],
      [246, 22],
      [246, 164],
      [464, 92],
      [28, 178],
      [464, 178],
    ]
    return members.map((agent, idx) => {
      const pair = coords[idx] ?? [28 + (idx % 3) * 212, idx < 3 ? 22 : 164]
      return {
        agent,
        x: pair[0],
        y: pair[1],
        isLeader: agent.id === leaderId,
      }
    })
  }

  if (n <= 3) {
    const gap = 36
    const totalW = n * NODE_W + (n - 1) * gap
    const startX = Math.max(24, Math.round((660 - totalW) / 2))
    return members.map((agent, idx) => ({
      agent,
      x: startX + idx * (NODE_W + gap),
      y: 92,
      isLeader: agent.id === leaderId,
    }))
  }

  const topCount = Math.ceil(n / 2)
  const bottomCount = n - topCount
  const result: PositionedNode[] = []
  const topGap = 36
  const topW = topCount * NODE_W + (topCount - 1) * topGap
  const topStartX = Math.max(24, Math.round((660 - topW) / 2))
  for (let i = 0; i < topCount; i++) {
    const agent = members[i]!
    result.push({
      agent,
      x: topStartX + i * (NODE_W + topGap),
      y: 26,
      isLeader: agent.id === leaderId,
    })
  }
  const botGap = 36
  const botW = bottomCount * NODE_W + Math.max(0, bottomCount - 1) * botGap
  const botStartX = Math.max(24, Math.round((660 - botW) / 2))
  for (let j = 0; j < bottomCount; j++) {
    const agent = members[topCount + j]!
    result.push({
      agent,
      x: botStartX + j * (NODE_W + botGap),
      y: 158,
      isLeader: agent.id === leaderId,
    })
  }
  return result
})

const nodePosMap = computed(() => {
  const map = new Map<string, PositionedNode>()
  for (const n of positionedNodes.value) map.set(n.agent.id, n)
  return map
})

interface SimEdge {
  key: string
  from: string
  to: string
  d: string
  active: boolean
}

function makeEdgeCurve(a: PositionedNode, b: PositionedNode): string {
  const ax = a.x + NODE_W / 2
  const ay = a.y + NODE_H / 2
  const bx = b.x + NODE_W / 2
  const by = b.y + NODE_H / 2

  let sx = ax
  let sy = ay
  let tx = bx
  let ty = by

  const dx = bx - ax
  const dy = by - ay

  if (Math.abs(dx) >= Math.abs(dy)) {
    if (dx >= 0) {
      sx = a.x + NODE_W
      tx = b.x
    } else {
      sx = a.x
      tx = b.x + NODE_W
    }
    const cOff = Math.max(36, Math.min(110, Math.abs(tx - sx) * 0.45))
    const c1x = dx >= 0 ? sx + cOff : sx - cOff
    const c2x = dx >= 0 ? tx - cOff : tx + cOff
    return `M ${sx} ${sy} C ${c1x} ${sy}, ${c2x} ${ty}, ${tx} ${ty}`
  }

  if (dy >= 0) {
    sy = a.y + NODE_H
    ty = b.y
  } else {
    sy = a.y
    ty = b.y + NODE_H
  }
  const cOff = Math.max(28, Math.min(86, Math.abs(ty - sy) * 0.5))
  const c1y = dy >= 0 ? sy + cOff : sy - cOff
  const c2y = dy >= 0 ? ty - cOff : ty + cOff
  return `M ${sx} ${sy} C ${sx} ${c1y}, ${tx} ${c2y}, ${tx} ${ty}`
}

const activeMessageEdgeKeys = computed(() => {
  const set = new Set<string>()
  const recent = pStore.arenaMessages.slice(-2)
  for (const msg of recent) {
    set.add(`${msg.from_agent_id}->${msg.to_agent_id}`)
  }
  return set
})

const renderedEdges = computed<SimEdge[]>(() => {
  const nodes = positionedNodes.value
  if (nodes.length < 2) return []

  const pairs: Array<{ from: string; to: string }> = []
  const seen = new Set<string>()
  const pushPair = (from: string, to: string) => {
    if (from === to) return
    const key = `${from}->${to}`
    if (seen.has(key)) return
    seen.add(key)
    pairs.push({ from, to })
  }

  const mode = pStore.arenaMode
  const leaderId = activeTeam.value?.leader_id ?? nodes[0]!.agent.id

  if (mode === 'hierarchical') {
    for (const n of nodes) {
      if (n.agent.id !== leaderId) {
        pushPair(leaderId, n.agent.id)
        pushPair(n.agent.id, leaderId)
      }
    }
  } else if (mode === 'competitive') {
    const judge =
      nodes.find((n) => n.agent.id === leaderId || n.agent.role === 'judge') ??
      nodes[nodes.length - 1]!
    for (const n of nodes) {
      if (n.agent.id !== judge.agent.id) {
        pushPair(n.agent.id, judge.agent.id)
      }
    }
  } else if (mode === 'debate') {
    const ids = nodes.map((n) => n.agent.id)
    if (ids.length >= 4) {
      pushPair(ids[0]!, ids[1]!)
      pushPair(ids[0]!, ids[2]!)
      pushPair(ids[1]!, ids[2]!)
      pushPair(ids[2]!, ids[1]!)
      pushPair(ids[1]!, ids[3]!)
      pushPair(ids[2]!, ids[3]!)
    } else {
      for (let i = 0; i < ids.length - 1; i++) {
        pushPair(ids[i]!, ids[i + 1]!)
      }
    }
  } else {
    for (let i = 0; i < nodes.length - 1; i++) {
      pushPair(nodes[i]!.agent.id, nodes[i + 1]!.agent.id)
    }
    if (nodes.length >= 3) {
      pushPair(nodes[nodes.length - 1]!.agent.id, nodes[1]!.agent.id)
    }
  }

  for (const msg of pStore.arenaMessages) {
    if (
      nodePosMap.value.has(msg.from_agent_id) &&
      nodePosMap.value.has(msg.to_agent_id)
    ) {
      pushPair(msg.from_agent_id, msg.to_agent_id)
    }
  }

  return pairs
    .map((p) => {
      const a = nodePosMap.value.get(p.from)
      const b = nodePosMap.value.get(p.to)
      if (!a || !b) return null
      const key = `${p.from}->${p.to}`
      return {
        key,
        from: p.from,
        to: p.to,
        d: makeEdgeCurve(a, b),
        active: activeMessageEdgeKeys.value.has(key),
      }
    })
    .filter((e): e is SimEdge => Boolean(e))
})

function getNodeStatus(agentId: string): AgentLiveStatus {
  return displayedNodeStates.value[agentId]?.status ?? 'idle'
}

function getNodeStatusMeta(agentId: string) {
  return STATUS_META[getNodeStatus(agentId)] ?? STATUS_META.idle
}

function getNodeTokens(agentId: string): number {
  return displayedNodeStates.value[agentId]?.tokens ?? 0
}

function getNodeTask(agentId: string): string {
  const task = displayedNodeStates.value[agentId]?.current_task
  if (!task) return '等待任务分派'
  return task.length > 16 ? `${task.slice(0, 15)}…` : task
}

function truncateName(name: string, maxLen = 11): string {
  return name.length > maxLen ? `${name.slice(0, maxLen - 1)}…` : name
}

// ---------------------------------------------------------------------------
// Event-Driven GSAP Animations: Signal Pulses, Tool Pulse, Chaos Shockwave
// ---------------------------------------------------------------------------

interface LivePacket {
  id: string
  edgeKey: string
  color: string
}

const livePackets = ref<LivePacket[]>([])
let gsapCtx: gsap.Context | null = null
let gsapMm: gsap.MatchMedia | null = null
const prefersReducedMotion = ref(false)
const packetTweens = new Map<string, gsap.core.Tween>()
let ambientTweens: gsap.core.Tween[] = []
let lastMessageSeq = 0
let lastEventSeq = 0
let lastChaosCount = 0

function launchPacketForMessage(id: string, fromId: string, toId: string) {
  const fromAgent = agentById.value.get(fromId)
  const color = fromAgent
    ? ROLE_COLOR_VAR[fromAgent.role]
    : 'var(--accent-primary)'
  const edgeKey = `${fromId}->${toId}`

  livePackets.value = [...livePackets.value.slice(-5), { id, edgeKey, color }]

  nextTick(() => {
    const svg = svgRef.value
    if (!svg || !gsapCtx) return
    const pathEl = svg.querySelector<SVGPathElement>(
      `path[data-arena-edge="${CSS.escape(edgeKey)}"]`
    )
    const coreEl = svg.querySelector<SVGCircleElement>(
      `circle[data-arena-packet="${CSS.escape(id)}"]`
    )
    const haloEl = svg.querySelector<SVGCircleElement>(
      `circle[data-arena-halo="${CSS.escape(id)}"]`
    )
    if (!pathEl || !coreEl) return

    const totalLen = pathEl.getTotalLength()
    if (totalLen <= 0) return

    if (prefersReducedMotion.value) {
      const mid = pathEl.getPointAtLength(totalLen * 0.5)
      coreEl.setAttribute('cx', mid.x.toFixed(1))
      coreEl.setAttribute('cy', mid.y.toFixed(1))
      coreEl.setAttribute('opacity', '1')
      if (haloEl) {
        haloEl.setAttribute('cx', mid.x.toFixed(1))
        haloEl.setAttribute('cy', mid.y.toFixed(1))
        haloEl.setAttribute('opacity', '0.28')
      }
      return
    }

    const speedScale = Math.max(0.5, pStore.arenaSpeed || 1)
    gsapCtx.add(() => {
      const state = { p: 0 }
      const tween = gsap.to(state, {
        p: 1,
        duration: 0.9,
        ease: 'power2.inOut',
        onStart: () => {
          coreEl.setAttribute('opacity', '1')
          haloEl?.setAttribute('opacity', '0.32')
        },
        onUpdate: () => {
          const len = pathEl.getTotalLength()
          const pt = pathEl.getPointAtLength(state.p * len)
          const px = pt.x.toFixed(1)
          const py = pt.y.toFixed(1)
          coreEl.setAttribute('cx', px)
          coreEl.setAttribute('cy', py)
          if (haloEl) {
            haloEl.setAttribute('cx', px)
            haloEl.setAttribute('cy', py)
          }
        },
        onComplete: () => {
          coreEl.setAttribute('opacity', '0')
          haloEl?.setAttribute('opacity', '0')
          packetTweens.delete(id)
          livePackets.value = livePackets.value.filter((p) => p.id !== id)
        },
      })
      tween.timeScale(speedScale)
      if (
        pStore.arenaStatus === 'paused' ||
        pStore.arenaStatus === 'awaiting_approval'
      ) {
        tween.pause()
      }
      packetTweens.set(id, tween)
    })
  })
}

function triggerNodeRingPulse(agentId: string, kind: 'tool' | 'chaos') {
  const svg = svgRef.value
  if (!svg || !gsapCtx || prefersReducedMotion.value) return
  const selector =
    kind === 'chaos'
      ? `rect[data-chaos-ring="${CSS.escape(agentId)}"]`
      : `rect[data-tool-ring="${CSS.escape(agentId)}"]`
  const ringEl = svg.querySelector<SVGRectElement>(selector)
  if (!ringEl) return

  gsapCtx.add(() => {
    gsap.fromTo(
      ringEl,
      { opacity: 0.95, strokeWidth: kind === 'chaos' ? 3.2 : 2.2 },
      {
        opacity: 0,
        strokeWidth: 1,
        duration: kind === 'chaos' ? 0.95 : 0.65,
        ease: 'power2.out',
      }
    )
  })
}

function syncNodeStateAnimations() {
  const svg = svgRef.value
  if (!svg || !gsapCtx) return

  for (const t of ambientTweens) t.kill()
  ambientTweens = []

  if (prefersReducedMotion.value || pStore.arenaScrubSeq !== null) return

  const isPaused =
    pStore.arenaStatus === 'paused' ||
    pStore.arenaStatus === 'awaiting_approval'
  const speedScale = Math.max(0.5, pStore.arenaSpeed || 1)

  const workingDashes = svg.querySelectorAll<SVGRectElement>('.arena-working-dash')
  const thinkingRings = svg.querySelectorAll<SVGRectElement>('.arena-thinking-ring')

  gsapCtx.add(() => {
    if (workingDashes.length > 0) {
      const tw = gsap.to(workingDashes, {
        strokeDashoffset: -32,
        duration: 1.3,
        ease: 'none',
        repeat: -1,
      })
      tw.timeScale(speedScale)
      if (isPaused) tw.pause()
      ambientTweens.push(tw)
    }

    if (thinkingRings.length > 0) {
      const tw = gsap.fromTo(
        thinkingRings,
        { opacity: 0.35 },
        {
          opacity: 0.95,
          duration: 0.85,
          ease: 'sine.inOut',
          yoyo: true,
          repeat: -1,
        }
      )
      tw.timeScale(speedScale)
      if (isPaused) tw.pause()
      ambientTweens.push(tw)
    }
  })
}

watch(
  () => pStore.arenaMessages.length,
  (len) => {
    if (len === 0) {
      lastMessageSeq = 0
      livePackets.value = []
      return
    }
    const newMsgs = pStore.arenaMessages.filter((m) => m.seq > lastMessageSeq)
    for (const msg of newMsgs) {
      lastMessageSeq = Math.max(lastMessageSeq, msg.seq)
      launchPacketForMessage(msg.id, msg.from_agent_id, msg.to_agent_id)
    }
  }
)

watch(
  () => pStore.arenaEvents.length,
  (len) => {
    if (len === 0) {
      lastEventSeq = 0
      return
    }
    const fresh = pStore.arenaEvents.filter((e) => e.seq > lastEventSeq)
    for (const ev of fresh) {
      lastEventSeq = Math.max(lastEventSeq, ev.seq)
      if (ev.agent_id && ev.type === 'agent.tool.started') {
        nextTick(() => triggerNodeRingPulse(ev.agent_id!, 'tool'))
      } else if (ev.agent_id && ev.type === 'agent.failed') {
        nextTick(() => triggerNodeRingPulse(ev.agent_id!, 'chaos'))
      }
    }
  }
)

watch(
  () => pStore.arenaChaosLog.length,
  (len) => {
    if (len === 0) {
      lastChaosCount = 0
      return
    }
    if (len > lastChaosCount) {
      const latest = pStore.arenaChaosLog[len - 1]
      lastChaosCount = len
      if (latest?.agent_id) {
        nextTick(() => triggerNodeRingPulse(latest.agent_id, 'chaos'))
      }
    }
  }
)

watch(
  () => [
    displayedNodeStates.value,
    pStore.arenaStatus,
    pStore.arenaSpeed,
    pStore.arenaScrubSeq,
  ],
  () => {
    const isPaused =
      pStore.arenaStatus === 'paused' ||
      pStore.arenaStatus === 'awaiting_approval'
    const speedScale = Math.max(0.5, pStore.arenaSpeed || 1)
    for (const tw of packetTweens.values()) {
      tw.timeScale(speedScale)
      if (isPaused) tw.pause()
      else tw.resume()
    }
    nextTick(() => syncNodeStateAnimations())
  },
  { deep: true }
)

onMounted(() => {
  gsapMm = gsap.matchMedia()
  gsapMm.add(
    { reduceMotion: '(prefers-reduced-motion: reduce)' },
    (context) => {
      prefersReducedMotion.value = Boolean(context.conditions?.reduceMotion)
      nextTick(() => syncNodeStateAnimations())
    }
  )
  if (rootRef.value) {
    gsapCtx = gsap.context(() => {}, rootRef.value)
    nextTick(() => syncNodeStateAnimations())
  }
})

onUnmounted(() => {
  for (const tw of packetTweens.values()) tw.kill()
  packetTweens.clear()
  for (const tw of ambientTweens) tw.kill()
  ambientTweens = []
  gsapCtx?.revert()
  gsapMm?.revert()
})

// ---------------------------------------------------------------------------
// Execution Timeline Formatting
// ---------------------------------------------------------------------------

const reversedEvents = computed(() => [...pStore.arenaEvents].reverse())

function formatEventTime(ts: number): string {
  const d = new Date(ts > 1e12 ? ts : ts * 1000)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}

function summarizeEvent(ev: AgentExecutionEvent): string {
  const p = ev.payload
  if (typeof p.summary === 'string' && p.summary) return p.summary
  if (typeof p.message === 'string' && p.message) return p.message
  if (typeof p.title === 'string' && p.title) return p.title
  if (typeof p.task === 'string' && p.task) return p.task
  if (typeof p.tool_name === 'string') return `工具调用: ${p.tool_name}`
  if (typeof p.reason === 'string' && p.reason) return p.reason
  return ev.type
}

function eventTone(type: AgentExecutionEvent['type']): string {
  if (type === 'execution.completed' || type === 'agent.completed') return 'ok'
  if (type === 'execution.failed' || type === 'agent.failed') return 'err'
  if (type === 'approval.required' || type === 'agent.waiting') return 'warn'
  if (type === 'agent.message') return 'msg'
  return 'info'
}

function agentHandle(agentId?: string | null): string {
  if (!agentId) return 'system'
  const found = agentById.value.get(agentId)
  return found ? found.handle : agentId
}

function handleEventRowClick(ev: AgentExecutionEvent) {
  if (ev.agent_id) {
    pStore.selectArenaAgent(ev.agent_id)
  }
  if (pStore.arenaSnapshots.length > 0) {
    pStore.scrubArenaTimeline(ev.seq)
  }
}
</script>

<template>
  <div ref="rootRef" class="sim-shell">
    <!-- SVG Live Collaboration Canvas -->
    <div class="sim-stage">
      <div class="sim-stage__header">
        <div class="sim-stage__title-group">
          <Radio :size="13" class="sim-icon" />
          <span class="sim-stage__title">实时多 Agent 协作图谱</span>
          <span class="sim-mode-tag mono">{{ pStore.arenaMode }}</span>

          <span
            v-if="activeTelegraphedCount >= 2"
            class="dual-crisis-pill"
            data-testid="canvas-dual-crisis-pill"
          >
            Critic 席位仅 1 个，请在上方决策台取舍
          </span>

          <div v-if="activeSnapshot" class="scrub-preview-pill">
            <History :size="11" />
            <span class="mono-num">历史回放预览 · Event #{{ activeSnapshot.seq }}</span>
            <button
              type="button"
              class="scrub-live-btn"
              @click="pStore.scrubArenaTimeline(null)"
            >
              回到实时
            </button>
          </div>
        </div>

        <div class="sim-legend">
          <span class="legend-item">
            <span class="legend-dot legend-dot--thinking" />
            <span>思考</span>
          </span>
          <span class="legend-item">
            <span class="legend-dot legend-dot--working" />
            <span>执行</span>
          </span>
          <span class="legend-item">
            <span class="legend-dot legend-dot--comm" />
            <span>通信</span>
          </span>
          <span class="legend-item">
            <span class="legend-dot legend-dot--done" />
            <span>完成</span>
          </span>
        </div>
      </div>

      <div class="sim-svg-wrap">
        <svg
          ref="svgRef"
          class="sim-svg"
          viewBox="0 -26 660 290"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="多 Agent 实时协作状态图"
        >
          <defs>
            <pattern
              :id="gridId"
              width="20"
              height="20"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="10" cy="10" r="1" fill="var(--grid-dot)" />
            </pattern>
            <marker
              :id="arrowIdleId"
              viewBox="0 0 10 10"
              refX="8.5"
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
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--accent-primary)" />
            </marker>
          </defs>

          <rect x="0" y="-26" width="660" height="290" fill="var(--bg-canvas)" />
          <rect x="0" y="-26" width="660" height="290" :fill="`url(#${gridId})`" />

          <!-- Collaboration Edges -->
          <g class="sim-edges">
            <path
              v-for="edge in renderedEdges"
              :key="edge.key"
              :data-arena-edge="edge.key"
              :d="edge.d"
              fill="none"
              :stroke="
                edge.active ? 'var(--accent-primary)' : 'var(--border-active)'
              "
              :stroke-width="edge.active ? 2 : 1.35"
              :stroke-dasharray="pStore.arenaMode === 'debate' ? '5 3' : undefined"
              :opacity="edge.active ? 1 : 0.72"
              :marker-end="`url(#${edge.active ? arrowActiveId : arrowIdleId})`"
            />
          </g>

          <!-- Event-Driven GSAP Message Signal Pulses & Halos -->
          <g class="sim-packets" pointer-events="none">
            <g v-for="pkt in livePackets" :key="pkt.id">
              <circle
                :data-arena-halo="pkt.id"
                cx="-20"
                cy="-20"
                r="9.5"
                :fill="pkt.color"
                opacity="0"
              />
              <circle
                :data-arena-packet="pkt.id"
                cx="-20"
                cy="-20"
                r="4.8"
                :fill="pkt.color"
                stroke="var(--bg-surface)"
                stroke-width="1.8"
                opacity="0"
              />
            </g>
          </g>

          <!-- Agent Nodes -->
          <g class="sim-nodes">
            <g
              v-for="node in positionedNodes"
              :key="node.agent.id"
              class="sim-node"
              :data-arena-agent="node.agent.id"
              :transform="`translate(${node.x}, ${node.y})`"
              role="button"
              tabindex="0"
              :aria-label="`${node.agent.name} (${getNodeStatusMeta(node.agent.id).label})`"
              @click="pStore.selectArenaAgent(node.agent.id)"
              @keydown.enter.prevent="pStore.selectArenaAgent(node.agent.id)"
              @keydown.space.prevent="pStore.selectArenaAgent(node.agent.id)"
            >
              <g class="node-visual">
                <!-- Telegraphed / Mitigated Crisis Capsule Above Node -->
                <g
                  v-if="crisisByAgentId.get(node.agent.id)"
                  transform="translate(0, -22)"
                  pointer-events="none"
                >
                  <rect
                    x="0"
                    y="0"
                    :width="NODE_W"
                    height="18"
                    rx="5"
                    :fill="
                      crisisByAgentId.get(node.agent.id)!.status === 'mitigated'
                        ? 'var(--status-completed-tint)'
                        : crisisByAgentId.get(node.agent.id)!.status === 'telegraphed'
                          ? 'var(--status-retrying-tint)'
                          : 'var(--status-failed-tint)'
                    "
                    :stroke="
                      crisisByAgentId.get(node.agent.id)!.status === 'mitigated'
                        ? 'var(--status-completed)'
                        : crisisByAgentId.get(node.agent.id)!.status === 'telegraphed'
                          ? 'var(--status-retrying)'
                          : 'var(--status-failed)'
                    "
                    stroke-width="1.2"
                    :stroke-dasharray="
                      crisisByAgentId.get(node.agent.id)!.status === 'telegraphed'
                        ? '4 2'
                        : undefined
                    "
                  />
                  <text
                    :x="NODE_W / 2"
                    y="12"
                    text-anchor="middle"
                    :fill="
                      crisisByAgentId.get(node.agent.id)!.status === 'mitigated'
                        ? 'var(--status-completed)'
                        : crisisByAgentId.get(node.agent.id)!.status === 'telegraphed'
                          ? 'var(--status-retrying)'
                          : 'var(--status-failed)'
                    "
                    font-size="8.8"
                    font-weight="600"
                    font-family="var(--font-sans)"
                  >
                    {{ crisisBadgeText(crisisByAgentId.get(node.agent.id)!) }}
                  </text>
                </g>

                <!-- Event-driven Chaos Shockwave Ring -->
                <rect
                  :data-chaos-ring="node.agent.id"
                  x="-5"
                  y="-5"
                  :width="NODE_W + 10"
                  :height="NODE_H + 10"
                  rx="12"
                  fill="none"
                  stroke="var(--status-failed)"
                  stroke-width="2"
                  opacity="0"
                  pointer-events="none"
                />

                <!-- Event-driven Tool Activity Ring -->
                <rect
                  :data-tool-ring="node.agent.id"
                  x="-3"
                  y="-3"
                  :width="NODE_W + 6"
                  :height="NODE_H + 6"
                  rx="11"
                  fill="none"
                  stroke="var(--status-ready)"
                  stroke-width="1.6"
                  opacity="0"
                  pointer-events="none"
                />

                <!-- Thinking gentle halo ring -->
                <rect
                  v-if="getNodeStatus(node.agent.id) === 'thinking'"
                  class="arena-thinking-ring"
                  x="-3"
                  y="-3"
                  :width="NODE_W + 6"
                  :height="NODE_H + 6"
                  rx="11"
                  fill="none"
                  :stroke="ROLE_COLOR_VAR[node.agent.role]"
                  stroke-width="1.6"
                  opacity="0.55"
                  pointer-events="none"
                />

                <!-- Card Surface -->
                <rect
                  x="0"
                  y="0"
                  :width="NODE_W"
                  :height="NODE_H"
                  rx="9"
                  fill="var(--bg-surface)"
                  :stroke="
                    pStore.selectedArenaAgentId === node.agent.id
                      ? 'var(--accent-primary)'
                      : getNodeStatus(node.agent.id) === 'communicating' ||
                          getNodeStatus(node.agent.id) === 'working'
                        ? ROLE_COLOR_VAR[node.agent.role]
                        : getNodeStatus(node.agent.id) === 'failed'
                          ? 'var(--status-failed)'
                          : 'var(--border-subtle)'
                  "
                  :stroke-width="
                    pStore.selectedArenaAgentId === node.agent.id ? 2 : 1.35
                  "
                />

                <!-- Working animated dashed outline -->
                <rect
                  v-if="getNodeStatus(node.agent.id) === 'working'"
                  class="arena-working-dash"
                  x="-1"
                  y="-1"
                  :width="NODE_W + 2"
                  :height="NODE_H + 2"
                  rx="9.5"
                  fill="none"
                  :stroke="ROLE_COLOR_VAR[node.agent.role]"
                  stroke-width="1.6"
                  stroke-dasharray="8 8"
                  pointer-events="none"
                />

                <!-- Role Identity Color Accent Bar -->
                <rect
                  x="1"
                  y="3"
                  width="3.5"
                  :height="NODE_H - 6"
                  rx="2"
                  :fill="ROLE_COLOR_VAR[node.agent.role]"
                />

                <!-- Geometric Role Avatar Chip -->
                <rect
                  x="11"
                  y="10"
                  width="24"
                  height="24"
                  rx="6"
                  :fill="ROLE_SOFT_VAR[node.agent.role]"
                />
                <g
                  transform="translate(15, 14)"
                  :style="{ color: ROLE_COLOR_VAR[node.agent.role] }"
                >
                  <circle
                    v-if="node.agent.role === 'researcher'"
                    cx="8"
                    cy="8"
                    r="5"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.6"
                  />
                  <polygon
                    v-else-if="node.agent.role === 'strategist'"
                    points="8,2 14,8 8,14 2,8"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.6"
                  />
                  <polygon
                    v-else-if="node.agent.role === 'executor'"
                    points="9,2 4,9 8,9 7,14 12,7 8,7"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linejoin="round"
                  />
                  <path
                    v-else-if="node.agent.role === 'critic'"
                    d="M8 2.5L13 5V8.5C13 11.4 10.8 13.3 8 14C5.2 13.3 3 11.4 3 8.5V5L8 2.5Z"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                  />
                  <path
                    v-else-if="node.agent.role === 'judge'"
                    d="M3 13H13M8 3V13M4 6H12"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                  />
                  <g v-else>
                    <circle cx="8" cy="4" r="2" fill="currentColor" />
                    <circle cx="4" cy="11.5" r="2" fill="currentColor" />
                    <circle cx="12" cy="11.5" r="2" fill="currentColor" />
                    <path
                      d="M8 6L4.8 9.8M8 6L11.2 9.8"
                      stroke="currentColor"
                      stroke-width="1.3"
                    />
                  </g>
                </g>

                <!-- Agent Name & Leader Tag -->
                <text
                  x="41"
                  y="21"
                  fill="var(--ink-primary)"
                  font-size="11.5"
                  font-weight="600"
                  font-family="var(--font-sans)"
                >
                  {{ truncateName(node.agent.name, 10) }}
                </text>

                <g v-if="node.isLeader" transform="translate(122, 9)">
                  <rect
                    x="0"
                    y="0"
                    width="36"
                    height="15"
                    rx="7.5"
                    fill="var(--accent-tint)"
                  />
                  <text
                    x="18"
                    y="10.5"
                    text-anchor="middle"
                    fill="var(--accent-primary)"
                    font-size="8.5"
                    font-weight="600"
                    font-family="var(--font-mono)"
                  >
                    LEAD
                  </text>
                </g>

                <!-- Status Pill -->
                <g transform="translate(41, 26)">
                  <rect
                    x="0"
                    y="0"
                    width="58"
                    height="16"
                    rx="8"
                    :fill="getNodeStatusMeta(node.agent.id).tint"
                  />
                  <circle
                    cx="8"
                    cy="8"
                    r="2.6"
                    :fill="getNodeStatusMeta(node.agent.id).color"
                  />
                  <text
                    x="14"
                    y="11"
                    :fill="getNodeStatusMeta(node.agent.id).color"
                    font-size="9.5"
                    font-weight="600"
                    font-family="var(--font-sans)"
                  >
                    {{ getNodeStatusMeta(node.agent.id).label }}
                  </text>
                </g>

                <!-- Token Count -->
                <text
                  v-if="getNodeTokens(node.agent.id) > 0"
                  x="157"
                  y="37"
                  text-anchor="end"
                  fill="var(--ink-muted)"
                  font-size="9.5"
                  font-family="var(--font-mono)"
                >
                  {{ getNodeTokens(node.agent.id) }}t
                </text>

                <!-- Current Task Line -->
                <text
                  x="12"
                  y="60"
                  fill="var(--ink-secondary)"
                  font-size="10"
                  font-family="var(--font-sans)"
                >
                  {{
                    pStore.arenaResourceBudget.critic_assigned_agent_id === node.agent.id
                      ? truncateName(getNodeTask(node.agent.id), 9)
                      : getNodeTask(node.agent.id)
                  }}
                </text>

                <!-- Critic Assigned Corner Badge -->
                <g
                  v-if="
                    pStore.arenaResourceBudget.critic_assigned_agent_id ===
                    node.agent.id
                  "
                  transform="translate(103, 52)"
                  pointer-events="none"
                >
                  <rect
                    x="0"
                    y="0"
                    width="57"
                    height="16"
                    rx="8"
                    fill="var(--agent-critic-soft)"
                    stroke="var(--agent-critic)"
                    stroke-width="0.9"
                  />
                  <text
                    x="28.5"
                    y="11"
                    text-anchor="middle"
                    fill="var(--agent-critic)"
                    font-size="8.5"
                    font-weight="600"
                    font-family="var(--font-sans)"
                  >
                    Critic 驻守
                  </text>
                </g>
              </g>
            </g>
          </g>
        </svg>
      </div>
    </div>

    <!-- Interactive Timeline Scrubber + Fork & Replay Bar -->
    <div class="scrubber-bar">
      <div class="scrubber-bar__slider-group">
        <span class="scrubber-label mono-num">
          {{
            pStore.arenaSnapshots.length === 0
              ? '等待时间线快照'
              : activeSnapshot
                ? `回放 #${activeSnapshot.seq} / #${maxSnapshotSeq}`
                : `实时 #${maxSnapshotSeq}`
          }}
        </span>
        <input
          type="range"
          class="scrubber-range"
          aria-label="拖动回放历史事件快照"
          :min="minSnapshotSeq"
          :max="Math.max(minSnapshotSeq, maxSnapshotSeq)"
          :value="sliderSeq"
          :disabled="pStore.arenaSnapshots.length === 0"
          @input="onScrubInput"
        />
        <button
          v-if="pStore.arenaScrubSeq !== null"
          type="button"
          class="scrubber-reset-btn"
          title="回到实时状态"
          @click="pStore.scrubArenaTimeline(null)"
        >
          <RotateCcw :size="11" />
          <span>实时</span>
        </button>
      </div>

      <div class="scrubber-bar__fork-group">
        <select
          v-model="forkTweak"
          class="fork-select"
          aria-label="分叉重演参数调整"
          :disabled="pStore.arenaSnapshots.length === 0"
        >
          <option value="none">不改参数</option>
          <option value="strong_model">切换强模型 mock-strong</option>
          <option value="cost_directive">注入降本指令</option>
        </select>

        <LabButton
          size="sm"
          variant="secondary"
          data-testid="fork-replay-btn"
          :disabled="pStore.arenaSnapshots.length === 0"
          @click="handleForkReplay"
        >
          <GitFork :size="12" />
          <span>从此分叉重演 (Fork &amp; Replay)</span>
        </LabButton>
      </div>
    </div>

    <!-- Bottom Event-Driven Execution Timeline -->
    <div class="sim-timeline">
      <div class="sim-timeline__header">
        <div class="sim-timeline__left">
          <Activity :size="13" class="sim-icon" />
          <span class="sim-timeline__title">Execution Timeline (真实事件流)</span>
          <span class="sim-timeline__count mono-num">
            {{ pStore.arenaEvents.length }} events
          </span>
        </div>
        <span class="sim-timeline__hint">点击事件回看快照并定位 Agent</span>
      </div>

      <div class="sim-timeline__list pane-scroll">
        <button
          v-for="ev in reversedEvents"
          :key="ev.seq"
          type="button"
          class="event-row mono"
          :class="{ 'is-scrubbed': pStore.arenaScrubSeq === ev.seq }"
          @click="handleEventRowClick(ev)"
        >
          <span class="ev-seq mono-num">#{{ ev.seq }}</span>
          <span class="ev-time mono-num">{{ formatEventTime(ev.ts) }}</span>
          <span class="ev-pill" :class="`ev-pill--${eventTone(ev.type)}`">
            {{ ev.type }}
          </span>
          <span class="ev-agent">{{ agentHandle(ev.agent_id) }}</span>
          <span class="ev-summary">{{ summarizeEvent(ev) }}</span>
        </button>

        <p v-if="reversedEvents.length === 0" class="timeline-empty-msg">
          点击「运行协作」或「30s Live Chaos Demo」启动事件驱动的多 Agent 仿真；每个思考、工具调用、消息传递、故障恢复与审批事件将实时显示在此。
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sim-shell {
  display: flex;
  flex-direction: column;
  flex: 1 0 330px;
  min-height: 330px;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.dual-crisis-pill {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background-color: var(--status-retrying-tint);
  border: 1px solid color-mix(in srgb, var(--status-retrying) 42%, transparent);
  color: var(--status-retrying);
  white-space: nowrap;
}

.sim-stage {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 200px;
  overflow: hidden;
}

.sim-stage__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 14px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.sim-stage__title-group {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex-wrap: wrap;
}

.sim-icon {
  color: var(--accent-primary);
  flex-shrink: 0;
}

.sim-stage__title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
}

.sim-mode-tag {
  font-size: 10.5px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
  text-transform: capitalize;
}

.scrub-preview-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 4px 0 8px;
  border-radius: var(--radius-pill);
  background-color: var(--status-waiting-tint);
  color: var(--status-waiting);
  font-size: 11px;
  font-weight: 600;
}

.scrub-live-btn {
  height: 17px;
  padding: 0 7px;
  border: none;
  border-radius: var(--radius-pill);
  background-color: var(--bg-surface);
  color: var(--ink-primary);
  font-size: 10px;
  font-weight: 600;
}

.sim-legend {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  color: var(--ink-secondary);
  flex-shrink: 0;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.legend-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--radius-pill);
}

.legend-dot--thinking {
  background-color: var(--accent-primary);
}

.legend-dot--working {
  background-color: var(--status-running);
}

.legend-dot--comm {
  background-color: var(--status-ready);
}

.legend-dot--done {
  background-color: var(--status-completed);
}

.sim-svg-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px 12px;
  background-color: var(--bg-canvas);
}

.sim-svg {
  display: block;
  width: 100%;
  height: 100%;
  max-height: 276px;
}

.sim-node {
  cursor: pointer;
  outline: none;
}

.sim-node:focus-visible rect:first-of-type {
  stroke: var(--accent-primary);
  stroke-width: 2;
}

/* Interactive Scrubber + Fork Bar */
.scrubber-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 6px 12px;
  background-color: var(--bg-panel);
  border-top: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.scrubber-bar__slider-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 180px;
}

.scrubber-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-secondary);
  white-space: nowrap;
}

.scrubber-range {
  flex: 1;
  min-width: 80px;
  accent-color: var(--accent-primary);
}

.scrubber-reset-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-primary);
  font-size: 10.5px;
}

.scrubber-bar__fork-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.fork-select {
  height: 28px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-primary);
  font-size: 11px;
}

/* Bottom Event Timeline */
.sim-timeline {
  height: 146px;
  min-height: 118px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background-color: var(--bg-surface);
  border-top: 1px solid var(--border-subtle);
  overflow: hidden;
}

.sim-timeline__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 30px;
  padding: 0 12px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.sim-timeline__left {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sim-timeline__title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.sim-timeline__count {
  font-size: 10.5px;
  color: var(--ink-muted);
}

.sim-timeline__hint {
  font-size: 10.5px;
  color: var(--ink-muted);
}

.sim-timeline__list {
  flex: 1;
  min-height: 0;
  padding: 4px 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.event-row {
  width: 100%;
  text-align: left;
  display: grid;
  grid-template-columns: 34px 56px 128px 88px minmax(0, 1fr);
  gap: 6px;
  align-items: center;
  padding: 4px 6px;
  border: none;
  border-radius: var(--radius-control);
  background: transparent;
  font-size: 11px;
  color: var(--ink-primary);
  transition: background-color var(--transition-fast);
}

.event-row:hover {
  background-color: var(--bg-well);
}

.event-row.is-scrubbed {
  background-color: var(--accent-tint);
  box-shadow: inset 2px 0 0 var(--accent-primary);
}

.ev-seq,
.ev-time {
  color: var(--ink-muted);
}

.ev-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  padding: 0 6px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ev-pill--info {
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.ev-pill--msg {
  background-color: var(--status-ready-tint);
  color: var(--status-ready);
}

.ev-pill--ok {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.ev-pill--warn {
  background-color: var(--status-waiting-tint);
  color: var(--status-waiting);
}

.ev-pill--err {
  background-color: var(--status-failed-tint);
  color: var(--status-failed);
}

.ev-agent {
  color: var(--ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ev-summary {
  font-family: var(--font-sans);
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.timeline-empty-msg {
  padding: 10px 8px;
  font-size: 12px;
  color: var(--ink-muted);
  line-height: 1.5;
}

@media (max-height: 840px) {
  .sim-timeline {
    height: 120px;
    min-height: 104px;
  }
}
</style>
