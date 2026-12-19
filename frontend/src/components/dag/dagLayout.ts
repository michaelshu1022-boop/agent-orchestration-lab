import type { CycleError, DagNodePosition, TaskNode } from '@/contracts'

export const NODE_WIDTH = 216
export const NODE_HEIGHT = 84
export const COL_GAP = 104
export const ROW_GAP = 32
export const PADDING_X = 48
export const PADDING_Y = 64

export interface DagLaneInfo {
  depth: number
  x: number
  width: number
  taskIds: string[]
  parallelCount: number
}

export interface DagLayoutResult {
  positions: Record<string, DagNodePosition>
  depths: Record<string, number>
  lanes: DagLaneInfo[]
  bounds: {
    width: number
    height: number
  }
}

export interface EdgeGeometry {
  d: string
  sx: number
  sy: number
  tx: number
  ty: number
  midX: number
  midY: number
}

/**
 * Builds downstream adjacency map (upstreamId -> downstreamTaskIds[]) from tasks[].depends_on.
 */
function buildDownstreamAdjacency(tasks: TaskNode[]): Map<string, string[]> {
  const validIds = new Set(tasks.map((t) => t.id))
  const adj = new Map<string, string[]>()
  for (const t of tasks) {
    adj.set(t.id, [])
  }
  for (const t of tasks) {
    for (const dep of t.depends_on) {
      if (validIds.has(dep)) {
        const list = adj.get(dep)
        if (list && !list.includes(t.id)) {
          list.push(t.id)
        }
      }
    }
  }
  return adj
}

/**
 * Runs 3-color DFS over the dependency graph (edge: dep -> task.id) to detect any cycle.
 * Returns the exact cycle path such as ['t3', 't1', 't2', 't3'], or null if acyclic.
 */
export function detectCycleInTasks(tasks: TaskNode[]): string[] | null {
  const adj = buildDownstreamAdjacency(tasks)
  // 0 = unvisited, 1 = visiting (on current recursion stack), 2 = visited
  const color = new Map<string, 0 | 1 | 2>()
  const stack: string[] = []
  const stackIndex = new Map<string, number>()

  for (const t of tasks) {
    color.set(t.id, 0)
  }

  const dfs = (u: string): string[] | null => {
    color.set(u, 1)
    stackIndex.set(u, stack.length)
    stack.push(u)

    const neighbors = adj.get(u) ?? []
    for (const v of neighbors) {
      const state = color.get(v) ?? 0
      if (state === 1) {
        const startIdx = stackIndex.get(v) ?? 0
        return [...stack.slice(startIdx), v]
      }
      if (state === 0) {
        const found = dfs(v)
        if (found) return found
      }
    }

    stack.pop()
    stackIndex.delete(u)
    color.set(u, 2)
    return null
  }

  for (const t of tasks) {
    if ((color.get(t.id) ?? 0) === 0) {
      const found = dfs(t.id)
      if (found) return found
    }
  }

  return null
}

/**
 * Checks whether adding edge `from -> to` (meaning `to` depends on `from`) creates a cycle.
 * Returns a CycleError with the exact cycle path (e.g. ['t3', 't1', 't2', 't3']) or null if valid.
 */
export function wouldCreateCycle(
  tasks: TaskNode[],
  from: string,
  to: string
): CycleError | null {
  if (from === to) {
    const path = [from, to]
    return {
      from,
      to,
      path,
      message: `拒绝成环：不能将节点自身相连（${path.join(' → ')}）`,
    }
  }

  const adj = buildDownstreamAdjacency(tasks)
  // A cycle occurs iff there is already a directed path from `to` to `from`.
  // Use BFS to find the shortest directed path from `to` to `from`.
  const visited = new Set<string>([to])
  const parent = new Map<string, string>()
  const queue: string[] = [to]

  while (queue.length > 0) {
    const current = queue.shift()!
    if (current === from) {
      const forward: string[] = []
      let cursor: string | undefined = from
      while (cursor !== undefined) {
        forward.push(cursor)
        cursor = parent.get(cursor)
      }
      forward.reverse() // [to, ..., from]
      const cyclePath = [from, ...forward] // [from, to, ..., from]
      return {
        from,
        to,
        path: cyclePath,
        message: `拒绝成环：${cyclePath.join(' → ')}`,
      }
    }

    const neighbors = adj.get(current) ?? []
    for (const next of neighbors) {
      if (!visited.has(next)) {
        visited.add(next)
        parent.set(next, current)
        queue.push(next)
      }
    }
  }

  return null
}

/**
 * Computes a clean left-to-right topological layered layout for a DAG of tasks.
 * Minimizes edge crossings within layers using upstream barycenter sorting and vertically centers columns.
 */
export function computeDagLayout(tasks: TaskNode[]): DagLayoutResult {
  if (tasks.length === 0) {
    return {
      positions: {},
      depths: {},
      lanes: [],
      bounds: { width: 640, height: 360 },
    }
  }

  const taskMap = new Map<string, TaskNode>()
  const taskOrder = new Map<string, number>()
  tasks.forEach((t, idx) => {
    taskMap.set(t.id, t)
    taskOrder.set(t.id, idx)
  })

  // Compute longest-path depth safely with recursion guard
  const depths: Record<string, number> = {}
  const visiting = new Set<string>()

  const getDepth = (id: string): number => {
    if (depths[id] !== undefined) return depths[id]
    if (visiting.has(id)) return 0
    visiting.add(id)

    const task = taskMap.get(id)
    let maxParentDepth = -1
    if (task) {
      for (const dep of task.depends_on) {
        if (taskMap.has(dep) && dep !== id) {
          const d = getDepth(dep)
          if (d > maxParentDepth) maxParentDepth = d
        }
      }
    }

    visiting.delete(id)
    const result = maxParentDepth + 1
    depths[id] = result
    return result
  }

  for (const t of tasks) {
    getDepth(t.id)
  }

  const maxDepth = Math.max(0, ...Object.values(depths))
  const columns: string[][] = Array.from({ length: maxDepth + 1 }, () => [])

  for (const t of tasks) {
    const col = depths[t.id] ?? 0
    columns[col]?.push(t.id)
  }

  // Order each column by upstream barycenter to reduce edge crossings
  const rowIndex = new Map<string, number>()
  columns[0]?.forEach((id, idx) => rowIndex.set(id, idx))

  for (let col = 1; col < columns.length; col++) {
    const colIds = columns[col]
    if (!colIds) continue
    colIds.sort((a, b) => {
      const taskA = taskMap.get(a)
      const taskB = taskMap.get(b)
      const score = (task: TaskNode | undefined): number => {
        if (!task) return 0
        const validDeps = task.depends_on.filter((dep) => rowIndex.has(dep))
        if (validDeps.length === 0) return taskOrder.get(task.id) ?? 0
        const sum = validDeps.reduce((acc, dep) => acc + (rowIndex.get(dep) ?? 0), 0)
        return sum / validDeps.length
      }
      const diff = score(taskA) - score(taskB)
      if (Math.abs(diff) > 0.001) return diff
      return (taskOrder.get(a) ?? 0) - (taskOrder.get(b) ?? 0)
    })
    colIds.forEach((id, idx) => rowIndex.set(id, idx))
  }

  const maxRows = Math.max(1, ...columns.map((c) => c.length))
  const totalContentHeight = maxRows * NODE_HEIGHT + (maxRows - 1) * ROW_GAP

  const positions: Record<string, DagNodePosition> = {}
  const lanes: DagLaneInfo[] = []

  for (let col = 0; col < columns.length; col++) {
    const colIds = columns[col] ?? []
    const colX = PADDING_X + col * (NODE_WIDTH + COL_GAP)
    const colHeight =
      colIds.length > 0
        ? colIds.length * NODE_HEIGHT + (colIds.length - 1) * ROW_GAP
        : NODE_HEIGHT
    const startY = PADDING_Y + Math.round((totalContentHeight - colHeight) / 2)

    colIds.forEach((id, row) => {
      positions[id] = {
        x: colX,
        y: startY + row * (NODE_HEIGHT + ROW_GAP),
      }
    })

    lanes.push({
      depth: col,
      x: colX - 18,
      width: NODE_WIDTH + 36,
      taskIds: colIds,
      parallelCount: colIds.length,
    })
  }

  const boundsWidth =
    PADDING_X * 2 + (maxDepth + 1) * NODE_WIDTH + maxDepth * COL_GAP
  const boundsHeight = PADDING_Y * 2 + totalContentHeight

  return {
    positions,
    depths,
    lanes,
    bounds: {
      width: Math.max(640, boundsWidth),
      height: Math.max(360, boundsHeight),
    },
  }
}

/**
 * Builds a smooth cubic Bezier curve from the right output port of `fromPos`
 * to the left input port of `toPos`.
 */
export function buildEdgePath(
  fromPos: DagNodePosition,
  toPos: DagNodePosition
): EdgeGeometry {
  const sx = fromPos.x + NODE_WIDTH
  const sy = fromPos.y + NODE_HEIGHT / 2
  const tx = toPos.x
  const ty = toPos.y + NODE_HEIGHT / 2

  return buildPortCurve(sx, sy, tx, ty)
}

/**
 * Builds a cubic Bezier curve between arbitrary start and target port coordinates.
 */
export function buildPortCurve(
  sx: number,
  sy: number,
  tx: number,
  ty: number
): EdgeGeometry {
  const dx = tx - sx
  let c1x: number
  let c1y: number
  let c2x: number
  let c2y: number

  if (dx >= 24) {
    const offset = Math.max(44, Math.min(156, dx * 0.45))
    c1x = sx + offset
    c1y = sy
    c2x = tx - offset
    c2y = ty
  } else {
    // Graceful loop-around curve when user drags a downstream node left of its upstream node
    const loopX = Math.max(68, Math.min(130, Math.abs(dx) * 0.35 + 64))
    const verticalOffset = ty >= sy ? 68 : -68
    c1x = sx + loopX
    c1y = sy + verticalOffset
    c2x = tx - loopX
    c2y = ty - verticalOffset
  }

  const d = `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`
  // Cubic Bezier midpoint at t = 0.5
  const midX = 0.125 * sx + 0.375 * c1x + 0.375 * c2x + 0.125 * tx
  const midY = 0.125 * sy + 0.375 * c1y + 0.375 * c2y + 0.125 * ty

  return { d, sx, sy, tx, ty, midX, midY }
}
