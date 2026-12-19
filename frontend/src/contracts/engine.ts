import type { Plan, RunConfig, RunEvent, TaskNode } from './protocol'

export type EngineKind = 'mock-browser' | 'live-backend'

export interface OrchestrationEngine {
  kind: EngineKind
  decompose(goal: string): Promise<Plan>
  start(plan: Plan, config: RunConfig): void
  pause(): void
  resume(): void
  step(): void
  retry(taskId: string): void
  insertTask(task: TaskNode, dependsOn: string[]): void
  reset(): void
  onEvent(cb: (event: RunEvent) => void): () => void
  dispose(): void
}
