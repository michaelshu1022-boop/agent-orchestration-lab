import type {
  HealthResponse,
  ModelSpec,
  OrchestrationEngine,
  Plan,
  PresetScenario,
  RoutingPolicy,
  RunConfig,
  RunEvent,
  TaskNode,
  WsCommand,
} from '@/contracts'

export interface LiveBackendOptions {
  baseUrl: string
  onConnectionLost?: (reason: string) => void
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

function toWebSocketUrl(httpBaseUrl: string): string {
  const clean = normalizeBaseUrl(httpBaseUrl)
  if (clean.startsWith('https://')) {
    return `wss://${clean.slice('https://'.length)}/ws/run`
  }
  if (clean.startsWith('http://')) {
    return `ws://${clean.slice('http://'.length)}/ws/run`
  }
  return `ws://${clean}/ws/run`
}

function mapBackendModel(raw: Record<string, unknown>): ModelSpec {
  const speedScore = typeof raw.speed_score === 'number' ? raw.speed_score : 78
  const qualityScore = typeof raw.quality_score === 'number' ? raw.quality_score : 85
  const speedTier: ModelSpec['speed_tier'] =
    raw.speed_tier === 'fast' || raw.speed_tier === 'medium' || raw.speed_tier === 'slow'
      ? raw.speed_tier
      : speedScore >= 88
        ? 'fast'
        : speedScore <= 65
          ? 'slow'
          : 'medium'

  const qualityTier: ModelSpec['quality_tier'] =
    raw.quality_tier === 'standard' ||
    raw.quality_tier === 'high' ||
    raw.quality_tier === 'frontier'
      ? raw.quality_tier
      : qualityScore >= 93
        ? 'frontier'
        : qualityScore <= 76
          ? 'standard'
          : 'high'

  const inputPer1m =
    typeof raw.input_cost_per_1m_usd === 'number'
      ? raw.input_cost_per_1m_usd
      : typeof raw.input_cost_per_1k_usd === 'number'
        ? Number((raw.input_cost_per_1k_usd * 1000).toFixed(4))
        : 0.8

  const outputPer1m =
    typeof raw.output_cost_per_1m_usd === 'number'
      ? raw.output_cost_per_1m_usd
      : typeof raw.output_cost_per_1k_usd === 'number'
        ? Number((raw.output_cost_per_1k_usd * 1000).toFixed(4))
        : 2.4

  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? raw.id ?? ''),
    provider: String(raw.provider ?? 'mock'),
    base_url: typeof raw.base_url === 'string' ? raw.base_url : undefined,
    requires_api_key: Boolean(raw.requires_api_key ?? raw.requires_key ?? false),
    configured: Boolean(raw.configured ?? true),
    speed_tier: speedTier,
    quality_tier: qualityTier,
    input_cost_per_1m_usd: inputPer1m,
    output_cost_per_1m_usd: outputPer1m,
    context_window: typeof raw.context_window === 'number' ? raw.context_window : 128000,
    pricing_note: String(raw.pricing_note ?? raw.price_note ?? '示例配置，可修改'),
    enabled: raw.enabled === undefined ? true : Boolean(raw.enabled),
  }
}

function normalizeIncomingEvent(raw: unknown): RunEvent | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.type !== 'string' || typeof obj.seq !== 'number') return null

  const payload =
    obj.payload && typeof obj.payload === 'object'
      ? ({ ...(obj.payload as Record<string, unknown>) } as Record<string, unknown>)
      : {}

  // Normalize evaluation round -> iteration if needed
  if (
    (obj.type === 'evaluation_completed' || obj.type === 'evaluation_failed') &&
    payload.iteration === undefined &&
    typeof payload.round === 'number'
  ) {
    payload.iteration = payload.round
  }

  // Normalize replan / task_inserted updated_plan alias
  if (
    (obj.type === 'replan' || obj.type === 'task_inserted') &&
    !payload.updated_plan &&
    payload.plan
  ) {
    payload.updated_plan = payload.plan
  }

  return {
    seq: obj.seq,
    run_id: typeof obj.run_id === 'string' ? obj.run_id : 'run_live',
    ts: typeof obj.ts === 'number' ? obj.ts : Date.now() / 1000,
    type: obj.type as RunEvent['type'],
    task_id: typeof obj.task_id === 'string' ? obj.task_id : null,
    agent_id: typeof obj.agent_id === 'string' ? obj.agent_id : null,
    model_id: typeof obj.model_id === 'string' ? obj.model_id : null,
    payload,
  }
}

export class LiveBackendEngine implements OrchestrationEngine {
  readonly kind = 'live-backend' as const

  private readonly baseUrl: string
  private readonly wsUrl: string
  private readonly onConnectionLost?: (reason: string) => void

  private listeners = new Set<(event: RunEvent) => void>()
  private ws: WebSocket | null = null
  private pendingCommands: WsCommand[] = []
  private disposed = false
  private intentionalClose = false
  private defaultSeed = 42
  private defaultPolicy: RoutingPolicy = 'balanced'

  constructor(options: LiveBackendOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl)
    this.wsUrl = toWebSocketUrl(this.baseUrl)
    this.onConnectionLost = options.onConnectionLost
  }

  setDefaultContext(seed: number, policy: RoutingPolicy): void {
    this.defaultSeed = seed
    this.defaultPolicy = policy
  }

  async checkHealth(timeoutMs = 3500): Promise<HealthResponse> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(`${this.baseUrl}/api/health`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
      if (!response.ok) {
        throw new Error(`健康检查失败（HTTP ${response.status}）`)
      }
      const data = (await response.json()) as HealthResponse
      if (!data || data.status !== 'ok') {
        throw new Error('后端健康检查返回异常状态')
      }
      return data
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('连接后端超时，请确认服务地址可访问')
      }
      throw err instanceof Error ? err : new Error('无法连接到后端服务')
    } finally {
      clearTimeout(timer)
    }
  }

  async fetchModels(): Promise<ModelSpec[]> {
    const response = await fetch(`${this.baseUrl}/api/models`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) {
      throw new Error(`读取模型列表失败（HTTP ${response.status}）`)
    }
    const rawList = (await response.json()) as unknown
    if (!Array.isArray(rawList)) return []
    return rawList
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map(mapBackendModel)
  }

  async fetchPresets(): Promise<PresetScenario[]> {
    const response = await fetch(`${this.baseUrl}/api/presets`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) {
      throw new Error(`读取预设列表失败（HTTP ${response.status}）`)
    }
    const rawList = (await response.json()) as unknown
    return Array.isArray(rawList) ? (rawList as PresetScenario[]) : []
  }

  async decompose(goal: string, seed?: number): Promise<Plan> {
    const response = await fetch(`${this.baseUrl}/api/decompose`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        goal,
        mode: 'auto',
        seed: seed ?? this.defaultSeed,
        routing_policy: this.defaultPolicy,
      }),
    })
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      throw new Error(`后端任务拆解失败（HTTP ${response.status}）${text ? `: ${text}` : ''}`)
    }
    return (await response.json()) as Plan
  }

  start(plan: Plan, config: RunConfig): void {
    this.sendCommand({ cmd: 'start', plan, config })
  }

  pause(): void {
    this.sendCommand({ cmd: 'pause' })
  }

  resume(): void {
    this.sendCommand({ cmd: 'resume' })
  }

  step(): void {
    this.sendCommand({ cmd: 'step' })
  }

  retry(taskId: string): void {
    this.sendCommand({ cmd: 'retry', task_id: taskId })
  }

  insertTask(task: TaskNode, dependsOn: string[]): void {
    this.sendCommand({ cmd: 'insert_task', task, depends_on: dependsOn })
  }

  reset(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendCommand({ cmd: 'reset' })
    } else {
      this.pendingCommands = []
    }
  }

  onEvent(cb: (event: RunEvent) => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  dispose(): void {
    this.disposed = true
    this.intentionalClose = true
    this.pendingCommands = []
    if (this.ws) {
      try {
        this.ws.close()
      } catch {
        // Ignore close errors
      }
      this.ws = null
    }
    this.listeners.clear()
  }

  // -------------------------------------------------------------------------
  // WebSocket Management
  // -------------------------------------------------------------------------

  private sendCommand(command: WsCommand): void {
    if (this.disposed) return

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(command))
        return
      } catch {
        this.handleSocketFailure('WebSocket 发送指令失败，已自动切回 Mock Engine。')
        return
      }
    }

    this.pendingCommands.push(command)
    this.openSocketIfNeeded()
  }

  private openSocketIfNeeded(): void {
    if (this.disposed) return
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return
    }

    this.intentionalClose = false
    let socket: WebSocket
    try {
      socket = new WebSocket(this.wsUrl)
    } catch {
      this.handleSocketFailure('无法建立后端 WebSocket 连接，已平滑回退至 Mock Engine。')
      return
    }

    this.ws = socket

    socket.onopen = () => {
      if (this.disposed || this.ws !== socket) return
      const queued = [...this.pendingCommands]
      this.pendingCommands = []
      for (const cmd of queued) {
        try {
          socket.send(JSON.stringify(cmd))
        } catch {
          this.handleSocketFailure('WebSocket 队列发送失败，已平滑回退至 Mock Engine。')
          return
        }
      }
    }

    socket.onmessage = (msgEvent) => {
      if (this.disposed || this.ws !== socket) return
      try {
        const parsed = JSON.parse(String(msgEvent.data))
        const normalized = normalizeIncomingEvent(parsed)
        if (normalized) {
          for (const listener of this.listeners) {
            listener(normalized)
          }
        }
      } catch {
        // Ignore malformed frames cleanly
      }
    }

    socket.onerror = () => {
      if (this.disposed || this.intentionalClose || this.ws !== socket) return
      this.handleSocketFailure('后端 WebSocket 连接异常，已自动平滑回退至浏览器 Mock Engine。')
    }

    socket.onclose = () => {
      if (this.disposed || this.intentionalClose || this.ws !== socket) return
      this.ws = null
      this.handleSocketFailure('与后端 WebSocket 会话断开，已自动平滑回退至浏览器 Mock Engine。')
    }
  }

  private handleSocketFailure(reason: string): void {
    if (this.disposed) return
    this.pendingCommands = []
    if (this.ws) {
      this.intentionalClose = true
      try {
        this.ws.close()
      } catch {
        // Ignore
      }
      this.ws = null
    }
    this.onConnectionLost?.(reason)
  }
}
