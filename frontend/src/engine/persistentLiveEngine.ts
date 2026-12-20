import type {
  CheckpointSnapshot,
  PersistentEvent,
  PersistentFaultType,
  PersistentRunConfig,
  PersistentSubtask,
  PersistentWsCommand,
} from '@/contracts'
import { deepClone } from './clone'
import type { PersistentEngineInterface } from './persistentMockEngine'

export interface PersistentLiveEngineOptions {
  baseUrl: string
  onConnectionLost?: (reason: string) => void
}

function toPersistentWsUrl(httpBaseUrl: string): string {
  const clean = httpBaseUrl.trim().replace(/\/+$/, '')
  if (clean.startsWith('https://')) {
    return `wss://${clean.slice('https://'.length)}/ws/persistent`
  }
  if (clean.startsWith('http://')) {
    return `ws://${clean.slice('http://'.length)}/ws/persistent`
  }
  return `ws://${clean}/ws/persistent`
}

function normalizePersistentEvent(raw: unknown): PersistentEvent | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.type !== 'string' || typeof obj.seq !== 'number') return null

  return {
    seq: obj.seq,
    run_id: typeof obj.run_id === 'string' ? obj.run_id : 'prun_live',
    ts: typeof obj.ts === 'number' ? obj.ts : Date.now() / 1000,
    type: obj.type as PersistentEvent['type'],
    stage: (typeof obj.stage === 'string' ? obj.stage : 'goal') as PersistentEvent['stage'],
    role: (typeof obj.role === 'string'
      ? obj.role
      : 'loop_controller') as PersistentEvent['role'],
    iteration: typeof obj.iteration === 'number' ? obj.iteration : 0,
    payload:
      obj.payload && typeof obj.payload === 'object'
        ? ({ ...(obj.payload as Record<string, unknown>) } as Record<string, unknown>)
        : {},
  }
}

export class PersistentLiveEngine implements PersistentEngineInterface {
  readonly kind = 'live-backend' as const

  private readonly wsUrl: string
  private readonly onConnectionLost?: (reason: string) => void
  private listeners = new Set<(event: PersistentEvent) => void>()
  private ws: WebSocket | null = null
  private pendingCommands: Array<Record<string, unknown>> = []
  private disposed = false
  private intentionalClose = false

  constructor(options: PersistentLiveEngineOptions) {
    this.wsUrl = toPersistentWsUrl(options.baseUrl)
    this.onConnectionLost = options.onConnectionLost
  }

  onEvent(cb: (event: PersistentEvent) => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  start(config: PersistentRunConfig, initialPlan?: PersistentSubtask[]): void {
    const cmd: Record<string, unknown> = {
      cmd: 'start',
      config: deepClone(config),
    }
    if (initialPlan && initialPlan.length > 0) {
      cmd.plan = deepClone(initialPlan)
    }
    this.sendRawCommand(cmd)
  }

  pause(): void {
    this.sendCommand({ cmd: 'pause' })
  }

  resume(): void {
    this.sendCommand({ cmd: 'resume' })
  }

  terminate(reason?: string): void {
    this.sendCommand({ cmd: 'terminate', reason })
  }

  approve(comment?: string): void {
    this.sendCommand({ cmd: 'approve', comment: comment ?? '' })
  }

  reject(comment?: string): void {
    this.sendCommand({ cmd: 'reject', comment: comment ?? '' })
  }

  updatePlan(plan: PersistentSubtask[]): void {
    this.sendCommand({ cmd: 'update_plan', plan: deepClone(plan) })
  }

  injectGuidance(content: string): void {
    this.sendCommand({ cmd: 'inject_guidance', content })
  }

  triggerFault(faultType: PersistentFaultType, detail?: string): void {
    this.sendCommand({ cmd: 'inject_fault', fault_type: faultType, detail: detail ?? '' })
  }

  restoreCheckpoint(checkpointId: string, _snapshot?: CheckpointSnapshot): void {
    this.sendCommand({ cmd: 'restore_checkpoint', checkpoint_id: checkpointId })
  }

  reset(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendCommand({ cmd: 'reset' })
    } else {
      this.pendingCommands = []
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
  // WebSocket Lifecycle
  // -------------------------------------------------------------------------

  private sendCommand(command: PersistentWsCommand): void {
    this.sendRawCommand(command as unknown as Record<string, unknown>)
  }

  private sendRawCommand(command: Record<string, unknown>): void {
    if (this.disposed) return

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(command))
        return
      } catch {
        this.handleSocketFailure('持续执行 WebSocket 发送失败，已自动平滑回退至浏览器 Mock Engine。')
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
      this.handleSocketFailure('无法建立 /ws/persistent WebSocket 连接，已平滑回退至 Mock Engine。')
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
          this.handleSocketFailure('持续执行 WebSocket 队列发送失败，已回退至 Mock Engine。')
          return
        }
      }
    }

    socket.onmessage = (msgEvent) => {
      if (this.disposed || this.ws !== socket) return
      try {
        const parsed = JSON.parse(String(msgEvent.data))
        const normalized = normalizePersistentEvent(parsed)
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
      this.handleSocketFailure('持续执行 WebSocket 连接异常，已自动平滑回退至 Mock Engine。')
    }

    socket.onclose = () => {
      if (this.disposed || this.intentionalClose || this.ws !== socket) return
      this.ws = null
      this.handleSocketFailure('持续执行 WebSocket 会话已断开，已平滑回退至 Mock Engine。')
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
