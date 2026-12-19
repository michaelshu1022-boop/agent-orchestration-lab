import workflowSource from '../../../../backend/app/graph/workflow.py?raw'
import schemasSource from '../../../../backend/app/schemas.py?raw'
import routerSource from '../../../../backend/app/providers/router.py?raw'
import schedulerSource from '../../../../backend/app/graph/scheduler.py?raw'

export interface SourceFileEntry {
  id: 'workflow' | 'schemas' | 'router' | 'scheduler'
  label: string
  filePath: string
  summary: string
  code: string
}

export const INSPECTOR_SOURCE_FILES: SourceFileEntry[] = [
  {
    id: 'workflow',
    label: 'LangGraph 图定义',
    filePath: 'backend/app/graph/workflow.py',
    summary: '编排主状态图：连接 planner → router → scheduler ⇄ worker → aggregator → evaluator 及评估回退重规划边。',
    code: workflowSource,
  },
  {
    id: 'schemas',
    label: 'Pydantic Schema',
    filePath: 'backend/app/schemas.py',
    summary: '统一前后端协议模型：Plan、TaskNode、AgentSpec、ModelSpec、RunConfig、RunEvent 与 WebSocket 控制命令。',
    code: schemasSource,
  },
  {
    id: 'router',
    label: '路由逻辑',
    filePath: 'backend/app/providers/router.py',
    summary: '基于任务类型、复杂度与策略偏好（balanced / quality / cost / speed）选择 Agent 与模型并生成路由理由。',
    code: routerSource,
  },
  {
    id: 'scheduler',
    label: '调度循环',
    filePath: 'backend/app/graph/scheduler.py',
    summary: '依赖拓扑检测、并发批次派发、暂停 / 单步闸门、失败重试与动态插入任务的核心调度实现。',
    code: schedulerSource,
  },
]
