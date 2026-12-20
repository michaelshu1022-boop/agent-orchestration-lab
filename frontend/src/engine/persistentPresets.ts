import type {
  PersistentPreset,
  PersistentSubtask,
  PersistentVerificationCheck,
  ToolCallRecord,
} from '@/contracts'
import { deepClone } from './clone'

export interface RoundApprovalSpec {
  action_title: string
  action_detail: string
  risk_level: 'medium' | 'high'
}

export interface PersistentRoundScript {
  action_summary: string
  tool_calls: Array<{
    tool_name: string
    arguments: Record<string, unknown>
    output: string
    duration_ms: number
  }>
  verification_passed: boolean
  verification_score: number
  verification_checks: PersistentVerificationCheck[]
  reflection: string
  replan_summary: string
  tokens_delta: number
  approval_gate?: RoundApprovalSpec
  subtask_updates: Array<{
    id: string
    status: PersistentSubtask['status']
    notes: string
  }>
  added_subtask?: PersistentSubtask
}

export interface PersistentScenarioBundle {
  preset: PersistentPreset
  initial_plan: PersistentSubtask[]
  rounds: PersistentRoundScript[]
}

const VUE_AUTO_DEV_BUNDLE: PersistentScenarioBundle = {
  preset: {
    id: 'vue-auto-dev',
    title: '自动开发一个 Vue 项目，持续运行测试并修复错误',
    category: '软件工程闭环',
    description:
      '4 轮持续开发循环：脚手架生成与初测失败 → 工具崩溃后检查点恢复与响应式缺陷修复 → 关键补丁人工审批 → 全部测试通过。',
    goal: '自动开发一个 Vue 3 任务看板组件，持续运行 Vitest 单元测试并修复发现的边界错误直至全部通过',
    recommended_config: {
      goal: '自动开发一个 Vue 3 任务看板组件，持续运行 Vitest 单元测试并修复发现的边界错误直至全部通过',
      preset_id: 'vue-auto-dev',
      max_duration_sec: 120,
      max_iterations: 6,
      token_budget: 12000,
      speed: 2,
      require_approval: true,
      inject_faults: [
        {
          iteration: 2,
          fault_type: 'tool_failure',
          detail: 'Vitest 测试进程在执行异步状态断言时异常退出 (exit code 137)',
        },
      ],
      mode: 'mock',
    },
  },
  initial_plan: [
    {
      id: 'st1',
      title: '搭建 Vue 3 看板组件骨架与状态模型',
      status: 'pending',
      notes: '定义 TaskBoard.vue 与组合式拖拽状态',
    },
    {
      id: 'st2',
      title: '编写 Vitest 单元测试与边界用例',
      status: 'pending',
      notes: '覆盖新增、列迁移、空列与异步持久化断言',
    },
    {
      id: 'st3',
      title: '修复响应式状态竞争与异常退出问题',
      status: 'pending',
      notes: '定位 Proxy 深拷贝与微任务队列刷新时序',
    },
    {
      id: 'st4',
      title: '应用最终补丁并执行全量测试与生产构建',
      status: 'pending',
      notes: '确保 typecheck、Vitest 与 vite build 全部通过',
    },
  ],
  rounds: [
    {
      action_summary: '初始化 Vue 3 看板组件与首版 Vitest 套件并执行初次测试',
      tool_calls: [
        {
          tool_name: 'workspace_write',
          arguments: { path: 'src/components/TaskBoard.vue', lines: 184 },
          output: '已生成 TaskBoard.vue 与 useBoardState.ts 初始实现',
          duration_ms: 420,
        },
        {
          tool_name: 'run_vitest',
          arguments: { target: 'tests/TaskBoard.spec.ts', reporter: 'json' },
          output: '6 passed, 2 failed (drag-reorder async flush & empty-column guard)',
          duration_ms: 680,
        },
      ],
      verification_passed: false,
      verification_score: 62,
      verification_checks: [
        { name: '组件渲染与基础交互', passed: true, detail: '6/8 基础渲染与创建任务用例通过。' },
        { name: '跨列拖拽异步状态断言', passed: false, detail: 'nextTick 前读取 DOM 导致列计数断言失配。' },
        { name: '空列边界保护', passed: false, detail: '清空最后一张卡片后未重置 activeCardId。' },
      ],
      reflection:
        '首轮测试暴露出两处明确缺陷：跨列拖拽后未等待响应式批量更新完成，且删除最后一项后残留悬空选中引用。',
      replan_summary: '调整第 2 轮计划：补充空列清理守卫，并在测试执行前隔离异步微任务刷新的边界条件。',
      tokens_delta: 1950,
      subtask_updates: [
        { id: 'st1', status: 'completed', notes: '组件骨架与列模型已生成' },
        { id: 'st2', status: 'in_progress', notes: '6/8 用例通过，定位 2 项边界失败' },
      ],
    },
    {
      action_summary: '修复响应式边界缺陷，从测试工具故障检查点恢复后重跑定向用例',
      tool_calls: [
        {
          tool_name: 'patch_source',
          arguments: { file: 'src/composables/useBoardState.ts', hunks: 2 },
          output: '已修复空列 activeCardId 重置逻辑并改用不可变数组替换触发视图更新',
          duration_ms: 390,
        },
        {
          tool_name: 'run_vitest',
          arguments: { target: 'tests/TaskBoard.spec.ts', filter: 'boundary', isolate: true },
          output: '8 passed, 0 failed (coverage: 88.4%)',
          duration_ms: 540,
        },
      ],
      verification_passed: false,
      verification_score: 81,
      verification_checks: [
        { name: '边界用例修复验证', passed: true, detail: '8/8 单元测试全部通过，异步刷新竞争消除。' },
        { name: '工具故障自动恢复', passed: true, detail: '已从检查点恢复并启用 isolate 模式重跑测试。' },
        { name: '全量构建与类型检查', passed: false, detail: '尚未应用生产补丁与运行 vue-tsc 全量校验。' },
      ],
      reflection:
        '在遭遇测试进程 OOM/退出故障后，通过 Checkpoint 保留了已修改补丁并切换隔离运行模式成功复测；下轮需在合并最终补丁前请求人工确认。',
      replan_summary: '将最终构建脚本与类型校验合并至第 3 轮，并在写入发布补丁前设置人工审批门控。',
      tokens_delta: 2380,
      subtask_updates: [
        { id: 'st2', status: 'completed', notes: '8/8 单元测试通过' },
        { id: 'st3', status: 'completed', notes: '响应式缺陷已修复并通过隔离测试' },
        { id: 'st4', status: 'in_progress', notes: '准备提交最终补丁与类型校验' },
      ],
    },
    {
      action_summary: '提交最终组件补丁与构建配置更新，准备执行全量回归验证',
      approval_gate: {
        action_title: '审批应用最终组件补丁并执行全量构建',
        action_detail:
          '将修改写入 src/components/TaskBoard.vue 与 package.json 测试脚本，随后执行 vue-tsc 与全量 Vitest 套件。',
        risk_level: 'medium',
      },
      tool_calls: [
        {
          tool_name: 'apply_final_patch',
          arguments: { files: ['src/components/TaskBoard.vue', 'tests/TaskBoard.spec.ts'] },
          output: '最终补丁已写入，diff 校验无冲突',
          duration_ms: 310,
        },
        {
          tool_name: 'run_typecheck',
          arguments: { command: 'vue-tsc --noEmit' },
          output: 'TypeScript 严格模式校验 0 错误',
          duration_ms: 460,
        },
      ],
      verification_passed: false,
      verification_score: 91,
      verification_checks: [
        { name: '人工审批与补丁应用', passed: true, detail: '补丁已落地且无语法冲突。' },
        { name: 'TypeScript 静态检查', passed: true, detail: 'vue-tsc --noEmit 返回 0 错误。' },
        { name: '生产构建产物体检', passed: false, detail: '待执行最终 vite build 与回归验证闭环。' },
      ],
      reflection:
        '补丁应用与类型校验全部绿灯，只需最后一轮执行完整 Vitest 回归与生产构建即可满足所有完成标准。',
      replan_summary: '第 4 轮执行全量测试与生产构建，完成后收敛退出循环。',
      tokens_delta: 1860,
      subtask_updates: [
        { id: 'st4', status: 'in_progress', notes: '补丁与类型检查通过，进入终验构建' },
      ],
    },
    {
      action_summary: '执行全量 Vitest 回归套件与生产构建验证并归档报告',
      tool_calls: [
        {
          tool_name: 'run_vitest',
          arguments: { scope: 'all', coverage: true },
          output: '12 passed, 0 failed · statement coverage 94.2%',
          duration_ms: 510,
        },
        {
          tool_name: 'run_vite_build',
          arguments: { mode: 'production' },
          output: 'dist/ built cleanly in 1.18s (0 warnings)',
          duration_ms: 490,
        },
      ],
      verification_passed: true,
      verification_score: 98,
      verification_checks: [
        { name: '全量单元测试', passed: true, detail: '12/12 用例全部通过，语句覆盖率 94.2%。' },
        { name: 'TypeScript 与构建产物', passed: true, detail: 'vue-tsc 与 vite build 均零报错通过。' },
        { name: '长期目标闭环验收', passed: true, detail: '看板组件功能、边界保护与回归验证均达标。' },
      ],
      reflection: '经过 4 轮规划、故障恢复、审批与持续验证，Vue 任务看板组件已达到交付标准。',
      replan_summary: '所有子任务与验收条件已满足，Loop Controller 正常结束长期任务。',
      tokens_delta: 1620,
      subtask_updates: [
        { id: 'st4', status: 'completed', notes: '12/12 测试通过，生产构建绿灯' },
      ],
    },
  ],
}

const MACRO_ECON_BUNDLE: PersistentScenarioBundle = {
  preset: {
    id: 'macro-econ-research',
    title: '搜集全球宏观经济数据，持续补充资料并生成报告',
    category: '研究与情报闭环',
    description:
      '3 轮持续情报循环：首轮抓取 IMF/CPI 基准数据 → 校验检出亚太 PMI 与收益率曲线缺口 → 超时检查点恢复并补齐数据 → 生成结构化宏观报告。',
    goal: '搜集美国、欧元区、中国与日本最新 GDP、CPI 与 PMI 宏观经济数据，持续补充缺口指标并生成结构化分析报告',
    recommended_config: {
      goal: '搜集美国、欧元区、中国与日本最新 GDP、CPI 与 PMI 宏观经济数据，持续补充缺口指标并生成结构化分析报告',
      preset_id: 'macro-econ-research',
      max_duration_sec: 120,
      max_iterations: 6,
      token_budget: 14000,
      speed: 2,
      require_approval: false,
      inject_faults: [
        {
          iteration: 2,
          fault_type: 'model_timeout',
          detail: '跨境宏观数据检索接口请求超过 8000ms 超时阈值',
        },
      ],
      mode: 'mock',
    },
  },
  initial_plan: [
    {
      id: 'st1',
      title: '抓取美欧中最新季度 GDP 与 CPI 基线数据',
      status: 'pending',
      notes: '对齐同比/环比统计口径与发布日期',
    },
    {
      id: 'st2',
      title: '补充亚太制造业 PMI 与主要国债收益率曲线',
      status: 'pending',
      notes: '填补日本与欧元区景气前瞻指标缺口',
    },
    {
      id: 'st3',
      title: '交叉校验宏观口径并生成结构化分析报告',
      status: 'pending',
      notes: '输出分区域对比表、通胀粘性与政策路径研判',
    },
  ],
  rounds: [
    {
      action_summary: '抓取美国、欧元区与中国最新 GDP 及核心 CPI 基线序列',
      tool_calls: [
        {
          tool_name: 'macro_data_fetch',
          arguments: { regions: ['US', 'EU', 'CN'], indicators: ['GDP_YoY', 'CPI_YoY'] },
          output: '成功拉取 18 条主指标记录，时间口径对齐至最新季度公报',
          duration_ms: 480,
        },
        {
          tool_name: 'schema_normalize',
          arguments: { unit: 'percent_yoy', dedupe: true },
          output: '完成口径标准化，检测到 JP 序列与 PMI 指标尚缺',
          duration_ms: 260,
        },
      ],
      verification_passed: false,
      verification_score: 66,
      verification_checks: [
        { name: '美欧中基础指标采集', passed: true, detail: 'GDP 与 CPI 同比口径已统一。' },
        { name: '亚太 PMI 完整性', passed: false, detail: '缺少日本与欧元区制造业/服务业 PMI 分项数据。' },
        { name: '利差与政策锚点覆盖', passed: false, detail: '缺少 10Y-2Y 国债利差与央行利率预期对比。' },
      ],
      reflection:
        '首轮覆盖了主要经济体 GDP/CPI，但评估器指出日本数据、PMI 先行指标与国债收益率曲线仍存在明显缺口。',
      replan_summary: '第 2 轮定向补充日本与欧元区 PMI 及主权债收益率曲线，并在检索层开启超时退避重试。',
      tokens_delta: 2240,
      subtask_updates: [
        { id: 'st1', status: 'completed', notes: '美欧中 GDP/CPI 基线入库' },
        { id: 'st2', status: 'in_progress', notes: '待补齐日本与 PMI/利差指标' },
      ],
    },
    {
      action_summary: '从模型超时检查点恢复后补齐日本及欧元区 PMI 与收益率曲线数据',
      tool_calls: [
        {
          tool_name: 'macro_data_fetch',
          arguments: { regions: ['JP', 'EU', 'CN', 'US'], indicators: ['PMI_MFG', 'YIELD_10Y_2Y'] },
          output: '重试成功：补齐 4 大经济体 PMI 与 10Y-2Y 收益率曲线快照',
          duration_ms: 610,
        },
        {
          tool_name: 'cross_check_series',
          arguments: { tolerance_bps: 5 },
          output: '跨来源交叉校验一致率 99.2%，无异常离群点',
          duration_ms: 340,
        },
      ],
      verification_passed: false,
      verification_score: 86,
      verification_checks: [
        { name: '四大经济体指标全覆盖', passed: true, detail: '美欧中日 GDP、CPI、PMI 与利差全部补齐。' },
        { name: '超时故障检查点恢复', passed: true, detail: '超时后保留第 1 轮记忆与上下文，退避重试成功。' },
        { name: '最终结构化报告交付', passed: false, detail: '尚未汇总生成可执行宏观研究报告。' },
      ],
      reflection:
        '数据缺口已全部补齐并通过交叉校验；第 3 轮可直接进入综合分析与结构化报告成文阶段。',
      replan_summary: '第 3 轮将全部已校验序列整合为结构化宏观研报并执行最终一致性审查。',
      tokens_delta: 2510,
      subtask_updates: [
        { id: 'st2', status: 'completed', notes: 'PMI 与国债利差缺口已全部补齐' },
        { id: 'st3', status: 'in_progress', notes: '进入结构化宏观报告整合阶段' },
      ],
    },
    {
      action_summary: '整合四大经济体宏观面板数据，生成结构化分析报告并完成终审',
      tool_calls: [
        {
          tool_name: 'synthesize_report',
          arguments: { sections: ['执行摘要', '分区域指标矩阵', '通胀与政策分化', '风险提示'] },
          output: '已生成 4 章节结构化全球宏观分析报告（含统一口径对比表）',
          duration_ms: 520,
        },
        {
          tool_name: 'audit_citations',
          arguments: { strict: true },
          output: '全部 24 处数据引用均与已校验记忆条目一一对应',
          duration_ms: 290,
        },
      ],
      verification_passed: true,
      verification_score: 96,
      verification_checks: [
        { name: '数据覆盖完整性', passed: true, detail: '美欧中日四区 GDP/CPI/PMI 指标无遗漏。' },
        { name: '引用与口径一致性', passed: true, detail: '24 处引用全部可回溯至 Memory 观测条目。' },
        { name: '报告结构与可读性', passed: true, detail: '包含摘要、横向矩阵、政策研判与下行风险。' },
      ],
      reflection: '全部宏观数据缺口与超时重试均已闭环，结构化分析报告满足高标准交付要求。',
      replan_summary: '研究目标已达成，Loop Controller 正常结束任务。',
      tokens_delta: 2180,
      subtask_updates: [
        { id: 'st3', status: 'completed', notes: '结构化宏观分析报告生成并通过终审' },
      ],
    },
  ],
}

const FAILURE_RECOVERY_BUNDLE: PersistentScenarioBundle = {
  preset: {
    id: 'failure-recovery-replan',
    title: '复杂任务执行失败后，自动分析原因、调整计划并恢复',
    category: '故障恢复与重规划',
    description:
      '4 轮高韧性闭环：第 1 轮写入锁冲突触发检查点保存与根因重规划（改分片幂等写入）→ 第 2 轮任务中断从检查点续跑 → 第 3 轮割接前人工审批 → 第 4 轮一致性 100% 校验通过。',
    goal: '执行多数据源 ETL 迁移与一致性校验任务，在遇到工具失败、超时与任务中断后自动分析根因、调整计划并从检查点恢复完成',
    recommended_config: {
      goal: '执行多数据源 ETL 迁移与一致性校验任务，在遇到工具失败、超时与任务中断后自动分析根因、调整计划并从检查点恢复完成',
      preset_id: 'failure-recovery-replan',
      max_duration_sec: 120,
      max_iterations: 6,
      token_budget: 12000,
      speed: 2,
      require_approval: true,
      inject_faults: [
        {
          iteration: 1,
          fault_type: 'tool_failure',
          detail: '目标表索引锁冲突导致批量写入失败',
        },
        {
          iteration: 2,
          fault_type: 'task_interrupted',
          detail: '工作节点心跳中断，触发检查点落盘与会话恢复',
        },
      ],
      mode: 'mock',
    },
  },
  initial_plan: [
    {
      id: 'st1',
      title: '拉取源库增量分片并执行首批写入',
      status: 'pending',
      notes: '验证写入吞吐与目标表锁竞争情况',
    },
    {
      id: 'st2',
      title: '切换为分片幂等写入并完成断点续传',
      status: 'pending',
      notes: '按主键区间切分批次，支持 Checkpoint 幂等重放',
    },
    {
      id: 'st3',
      title: '执行生产流量割接前风险审批',
      status: 'pending',
      notes: '核对双写延迟与回退开关后申请人工确认',
    },
    {
      id: 'st4',
      title: '全量行级哈希一致性比对与收尾',
      status: 'pending',
      notes: '确认源表与目标表零差异并归档迁移报告',
    },
  ],
  rounds: [
    {
      action_summary: '尝试首批全表批量写入，遭遇索引锁冲突后落盘检查点并分析根因',
      tool_calls: [
        {
          tool_name: 'etl_batch_write',
          arguments: { batch_size: 50000, mode: 'bulk_upsert' },
          output: '重试采用小批次提交完成前 35% 增量同步，锁等待耗时显著下降',
          duration_ms: 560,
        },
      ],
      verification_passed: false,
      verification_score: 58,
      verification_checks: [
        { name: '故障检查点落盘与恢复', passed: true, detail: '写入锁冲突时成功保存检查点并定位锁竞争根因。' },
        { name: '全量分片迁移进度', passed: false, detail: '仅完成 35% 数据同步，剩余 65% 需改用分片幂等策略。' },
        { name: '源目标一致性校验', passed: false, detail: '尚未完成剩余分片同步。' },
      ],
      reflection:
        '根因分析表明 50,000 行大事务触发了二级索引间隙锁冲突；必须将计划调整为 5,000 行主键分片幂等写入并记录每片游标。',
      replan_summary: '重规划第 2 轮：引入分片幂等游标写入，并追加断点续传校验步骤防止工作节点中断丢数据。',
      tokens_delta: 2040,
      subtask_updates: [
        { id: 'st1', status: 'completed', notes: '已完成根因定位与前 35% 同步' },
        { id: 'st2', status: 'in_progress', notes: '已重规划为 5k 分片幂等写入' },
      ],
      added_subtask: {
        id: 'st2b',
        title: '验证分片幂等游标与断点续传状态',
        status: 'pending',
        notes: '因第 1 轮锁冲突自动追加的韧性保障子任务',
      },
    },
    {
      action_summary: '工作节点中断后自动从检查点恢复游标，完成剩余 65% 分片幂等迁移',
      tool_calls: [
        {
          tool_name: 'etl_chunked_sync',
          arguments: { chunk_size: 5000, resume_cursor: 'pk_350000', idempotent: true },
          output: '断点续传成功：剩余 65% 分片全部写入完成，重复键冲突 0 次',
          duration_ms: 630,
        },
        {
          tool_name: 'verify_cursor_state',
          arguments: { expected_total: 1000000 },
          output: '总行数 1,000,000 对齐，幂等游标完整闭合',
          duration_ms: 310,
        },
      ],
      verification_passed: false,
      verification_score: 84,
      verification_checks: [
        { name: '任务中断检查点恢复', passed: true, detail: '心跳中断后从 Checkpoint 精确续传，无重复与丢失。' },
        { name: '全量分片迁移完成', passed: true, detail: '1,000,000 行记录已全部写入目标库。' },
        { name: '割接前人工审批与终检', passed: false, detail: '高风险生产流量切换前需通过人工审批。' },
      ],
      reflection:
        '检查点恢复机制验证有效，分片幂等策略完全消除了锁冲突与中断重放风险；下一轮在切流前触发高风险人工审批。',
      replan_summary: '第 3 轮提交双写延迟核查并触发高风险割接审批，获批后立即执行行级哈希终验。',
      tokens_delta: 2290,
      subtask_updates: [
        { id: 'st2', status: 'completed', notes: '剩余 65% 分片幂等写入完成' },
        { id: 'st2b', status: 'completed', notes: '断点续传游标验证通过' },
        { id: 'st3', status: 'in_progress', notes: '准备提交高风险割接审批' },
      ],
    },
    {
      action_summary: '核验双写延迟并申请生产读写流量割接审批',
      approval_gate: {
        action_title: '高风险审批：切换生产读写流量至新集群',
        action_detail:
          '当前双写复制延迟 < 18ms，已保留一键回滚开关。批准后将切换只读与主写流量并进入最终一致性核验。',
        risk_level: 'high',
      },
      tool_calls: [
        {
          tool_name: 'switch_traffic_route',
          arguments: { target: 'cluster_v2', rollback_guard: true },
          output: '生产流量切换完成，错误率 0.00%，P99 延迟 14ms',
          duration_ms: 410,
        },
      ],
      verification_passed: false,
      verification_score: 92,
      verification_checks: [
        { name: '人工高风险审批', passed: true, detail: '操作已获批准并留存审批审计记录。' },
        { name: '流量割接稳定性', passed: true, detail: '切流后核心接口错误率 0.00%。' },
        { name: '行级哈希终验报告', passed: false, detail: '待第 4 轮完成全表行级哈希校验收口。' },
      ],
      reflection: '生产割接平稳无异常，最后执行一次全量行级校验即可闭环交付。',
      replan_summary: '第 4 轮运行全表哈希一致性校验并输出迁移验收结论。',
      tokens_delta: 1740,
      subtask_updates: [
        { id: 'st3', status: 'completed', notes: '人工审批通过并完成平稳割接' },
        { id: 'st4', status: 'in_progress', notes: '进入全表行级哈希校验' },
      ],
    },
    {
      action_summary: '执行源库与目标库全量行级哈希一致性校验并归档收尾',
      tool_calls: [
        {
          tool_name: 'row_hash_audit',
          arguments: { partitions: 16, algorithm: 'sha256' },
          output: '16/16 分区哈希完全一致，差异行数 0',
          duration_ms: 470,
        },
      ],
      verification_passed: true,
      verification_score: 99,
      verification_checks: [
        { name: '全量行级哈希一致性', passed: true, detail: '16/16 分区 SHA-256 摘要 100% 匹配。' },
        { name: '故障与中断韧性闭环', passed: true, detail: '2 次故障均通过 Checkpoint 自动恢复并留痕。' },
        { name: '业务割接健康度', passed: true, detail: '延迟与错误率均优于基线 SLA。' },
      ],
      reflection: '复杂 ETL 迁移在历经锁冲突、节点中断与高风险审批后实现零差错闭环恢复。',
      replan_summary: '全部验收项 100% 达标，Loop Controller 正常结束任务。',
      tokens_delta: 1580,
      subtask_updates: [
        { id: 'st4', status: 'completed', notes: '16/16 分区一致性 100% 通过' },
      ],
    },
  ],
}

export const PERSISTENT_SCENARIO_BUNDLES: PersistentScenarioBundle[] = [
  VUE_AUTO_DEV_BUNDLE,
  MACRO_ECON_BUNDLE,
  FAILURE_RECOVERY_BUNDLE,
]

export const PERSISTENT_PRESETS: PersistentPreset[] = PERSISTENT_SCENARIO_BUNDLES.map((b) =>
  deepClone(b.preset)
)

export function getPersistentBundleById(presetId: string): PersistentScenarioBundle | undefined {
  const found = PERSISTENT_SCENARIO_BUNDLES.find((b) => b.preset.id === presetId)
  return found ? deepClone(found) : undefined
}

/**
 * Generates a realistic 3-round persistent execution bundle for arbitrary custom user goals.
 */
export function buildCustomGoalBundle(goal: string, requireApproval: boolean): PersistentScenarioBundle {
  const trimmed = goal.trim() || '围绕长期目标持续规划、执行、验证与修正'
  const shortGoal = trimmed.length > 26 ? `${trimmed.slice(0, 26)}…` : trimmed

  return {
    preset: {
      id: 'custom-goal',
      title: shortGoal,
      category: '自定义长期目标',
      description: '针对自定义长期目标动态生成的持续规划、验证与修正循环。',
      goal: trimmed,
      recommended_config: {
        goal: trimmed,
        preset_id: null,
        max_duration_sec: 120,
        max_iterations: 6,
        token_budget: 12000,
        speed: 2,
        require_approval: requireApproval,
        inject_faults: [],
        mode: 'mock',
      },
    },
    initial_plan: [
      {
        id: 'st1',
        title: `拆解「${shortGoal}」执行基线与首轮探索`,
        status: 'pending',
        notes: '建立阶段性可验证验收标准',
      },
      {
        id: 'st2',
        title: '针对首轮验证缺口执行定向修正与补全',
        status: 'pending',
        notes: '依据 Reflection 记忆持续迭代产出',
      },
      {
        id: 'st3',
        title: '最终交付质量审查与闭环归档',
        status: 'pending',
        notes: '确认覆盖全部长期目标约束',
      },
    ],
    rounds: [
      {
        action_summary: `启动首轮基线探索，围绕「${shortGoal}」产出初版方案并执行自检`,
        tool_calls: [
          {
            tool_name: 'goal_analyzer',
            arguments: { goal: trimmed },
            output: '已拆解关键里程碑与可观测验收指标 3 项',
            duration_ms: 410,
          },
          {
            tool_name: 'draft_executor',
            arguments: { stage: 'baseline' },
            output: '生成首版执行成果，检测到 1 处边界验证缺口待补齐',
            duration_ms: 520,
          },
        ],
        verification_passed: false,
        verification_score: 68,
        verification_checks: [
          { name: '主干方案生成', passed: true, detail: '首版执行成果已形成清晰结构。' },
          { name: '边界条件与风险核查', passed: false, detail: '缺少异常回退路径与量化验证依据。' },
        ],
        reflection: `首轮已建立「${shortGoal}」主干框架，但验证器指出边界异常与量化校验尚不完整。`,
        replan_summary: '第 2 轮聚焦补齐缺失的量化验证依据与异常恢复预案。',
        tokens_delta: 2050,
        subtask_updates: [
          { id: 'st1', status: 'completed', notes: '基线方案与缺口识别完成' },
          { id: 'st2', status: 'in_progress', notes: '进入定向修正阶段' },
        ],
      },
      {
        action_summary: `依据首轮反思补齐「${shortGoal}」关键缺口并执行二次校验`,
        approval_gate: requireApproval
          ? {
              action_title: '审批应用核心修正并进入终验阶段',
              action_detail: `确认采纳针对「${shortGoal}」的修正补丁并推进至最终质量验收。`,
              risk_level: 'medium',
            }
          : undefined,
        tool_calls: [
          {
            tool_name: 'iterative_refiner',
            arguments: { target: shortGoal, focus: 'edge_cases_and_metrics' },
            output: '已补齐量化验证指标与回退检查清单',
            duration_ms: 480,
          },
        ],
        verification_passed: false,
        verification_score: 88,
        verification_checks: [
          { name: '边界条件补齐', passed: true, detail: '异常回退与量化指标已完整补充。' },
          { name: '终验归档闭环', passed: false, detail: '待执行最终汇总核验与报告输出。' },
        ],
        reflection: '核心缺口已修复并通过中间验证，下轮执行最终验收闭环。',
        replan_summary: '第 3 轮执行最终验收核查并归档交付物。',
        tokens_delta: 1980,
        subtask_updates: [
          { id: 'st2', status: 'completed', notes: '定向修正完成' },
          { id: 'st3', status: 'in_progress', notes: '准备最终质量终审' },
        ],
      },
      {
        action_summary: `完成「${shortGoal}」最终质量验收与结构化成果归档`,
        tool_calls: [
          {
            tool_name: 'final_verifier',
            arguments: { goal: trimmed, strict: true },
            output: '全部验收项通过，成果满足长期目标交付要求',
            duration_ms: 440,
          },
        ],
        verification_passed: true,
        verification_score: 96,
        verification_checks: [
          { name: '长期目标覆盖度', passed: true, detail: `完整覆盖「${shortGoal}」核心诉求。` },
          { name: '一致性与韧性校验', passed: true, detail: '多轮反思与修正均已闭环收敛。' },
        ],
        reflection: `经过 3 轮持续规划、执行与修正，「${shortGoal}」已稳定达成验收标准。`,
        replan_summary: '所有子任务均已完成，Loop Controller 正常结束循环。',
        tokens_delta: 1720,
        subtask_updates: [
          { id: 'st3', status: 'completed', notes: '最终质量验收通过' },
        ],
      },
    ],
  }
}
