export interface DagNodePosition {
  x: number
  y: number
}

export interface DagEdgeRef {
  from: string
  to: string
}

export interface DagPacket {
  id: string
  fromTaskId: string
  toTaskId: string
  status?: 'active' | 'retry' | 'complete'
}

export interface CycleError {
  from: string
  to: string
  path: string[]
  message: string
}
