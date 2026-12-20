"""Three built-in long-horizon experiments and scripted Mock execution blueprints."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.persistent.schemas import (
    PersistentFaultInjection,
    PersistentPreset,
    PersistentRunConfig,
    PersistentSubtask,
    VerificationCheck,
)


@dataclass(frozen=True)
class ToolStepBlueprint:
    tool_name: str
    arguments: dict[str, Any]
    output: str
    duration_ms: int
    tokens: int


@dataclass(frozen=True)
class IterationBlueprint:
    action_summary: str
    tools: tuple[ToolStepBlueprint, ...]
    checks: tuple[VerificationCheck, ...]
    verification_score: int
    verification_passed: bool
    reflection: str
    replan_summary: str
    completed_subtask_ids: tuple[str, ...]
    in_progress_subtask_ids: tuple[str, ...]
    approval_title: str | None = None
    approval_detail: str | None = None
    approval_risk: str = "medium"


@dataclass(frozen=True)
class ScenarioBlueprint:
    preset_id: str
    initial_plan: tuple[PersistentSubtask, ...]
    rounds: tuple[IterationBlueprint, ...]


def get_persistent_presets() -> list[PersistentPreset]:
    """Return the three built-in Persistent Execution Lab experiments."""
    return [
        PersistentPreset(
            id="vue-auto-dev",
            title="自动开发 Vue 项目并持续测试修复",
            category="软件工程闭环",
            description="模拟 Agent 从脚手架搭建、组件实现到持续运行 Vitest 单元测试并修复失败用例的完整多轮工程闭环。",
            goal="自动开发一个 Vue 项目，持续运行测试并修复错误",
            recommended_config=PersistentRunConfig(
                goal="自动开发一个 Vue 项目，持续运行测试并修复错误",
                preset_id="vue-auto-dev",
                max_duration_sec=120,
                max_iterations=5,
                token_budget=12000,
                speed=2.0,
                require_approval=True,
                inject_faults=[],
                mode="mock",
            ),
        ),
        PersistentPreset(
            id="macro-econ-research",
            title="全球宏观经济数据搜集与深度研报",
            category="持续调研与补全",
            description="持续检索多国通胀、利率与 PMI 数据，识别数据缺口并多轮补全，最终校验口径并生成结构化宏观研报。",
            goal="搜集全球宏观经济数据，持续补充资料并生成报告",
            recommended_config=PersistentRunConfig(
                goal="搜集全球宏观经济数据，持续补充资料并生成报告",
                preset_id="macro-econ-research",
                max_duration_sec=150,
                max_iterations=5,
                token_budget=12000,
                speed=2.0,
                require_approval=False,
                inject_faults=[],
                mode="mock",
            ),
        ),
        PersistentPreset(
            id="failure-recovery-replan",
            title="任务故障自动分析、重规划与 Checkpoint 恢复",
            category="故障恢复与韧性",
            description="在第 2 轮注入工具执行故障，演示保存 SQLite Checkpoint、分析根因、恢复检查点、调整执行计划并最终验证通过的全流程。",
            goal="复杂任务执行失败后，自动分析原因、调整计划并恢复",
            recommended_config=PersistentRunConfig(
                goal="复杂任务执行失败后，自动分析原因、调整计划并恢复",
                preset_id="failure-recovery-replan",
                max_duration_sec=120,
                max_iterations=6,
                token_budget=12000,
                speed=2.0,
                require_approval=True,
                inject_faults=[
                    PersistentFaultInjection(
                        iteration=2,
                        fault_type="tool_failure",
                        detail="批处理迁移工具返回退出码 137（内存峰值超限），触发熔断与检查点回滚",
                    )
                ],
                mode="mock",
            ),
        ),
    ]


SCENARIO_BLUEPRINTS: dict[str, ScenarioBlueprint] = {
    "vue-auto-dev": ScenarioBlueprint(
        preset_id="vue-auto-dev",
        initial_plan=(
            PersistentSubtask(
                id="p1",
                title="初始化 Vue 3 + TypeScript 工程与状态模块",
                status="pending",
                notes="建立目录结构与核心 composable",
            ),
            PersistentSubtask(
                id="p2",
                title="实现核心交互组件与表单校验逻辑",
                status="pending",
                notes="覆盖输入绑定、筛选与异常提示",
            ),
            PersistentSubtask(
                id="p3",
                title="运行 Vitest 单元测试并修复失败断言",
                status="pending",
                notes="定位响应式更新与边界条件缺陷",
            ),
            PersistentSubtask(
                id="p4",
                title="执行类型检查与生产构建回归验证",
                status="pending",
                notes="确保 vue-tsc 与 vite build 零报错",
            ),
        ),
        rounds=(
            IterationBlueprint(
                action_summary="搭建 Vue 3 工程骨架并实现初版任务列表组件，执行首轮 Vitest 套件",
                tools=(
                    ToolStepBlueprint(
                        tool_name="workspace.write_files",
                        arguments={"files": ["src/App.vue", "src/composables/useTasks.ts"]},
                        output="已生成 2 个核心模块文件（共 186 行 TypeScript/Vue 代码）",
                        duration_ms=260,
                        tokens=920,
                    ),
                    ToolStepBlueprint(
                        tool_name="terminal.run_tests",
                        arguments={"cmd": "npx vitest run"},
                        output="测试汇总：6/8 通过；2 项失败（空输入边界未拦截、异步筛选竞态）",
                        duration_ms=340,
                        tokens=780,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="工程脚手架与类型定义",
                        passed=True,
                        detail="Vue 3 + TS 入口与核心 composable 编译通过。",
                    ),
                    VerificationCheck(
                        name="单元测试通过率",
                        passed=False,
                        detail="6/8 通过，仍存在 2 个失败用例：empty_title_guard、async_filter_order。",
                    ),
                    VerificationCheck(
                        name="生产构建检查",
                        passed=False,
                        detail="尚未进入最终构建验证阶段。",
                    ),
                ),
                verification_score=58,
                verification_passed=False,
                reflection="首轮核心功能已就绪，但 useTasks 缺少空标题守卫且未取消过期异步筛选请求。",
                replan_summary="第 2 轮聚焦修复 2 个失败测试：补齐输入trim校验并引入请求序号防竞态。",
                completed_subtask_ids=("p1",),
                in_progress_subtask_ids=("p2", "p3"),
            ),
            IterationBlueprint(
                action_summary="修复输入守卫与筛选竞态缺陷，重跑 Vitest 并执行静态类型扫描",
                tools=(
                    ToolStepBlueprint(
                        tool_name="workspace.patch_file",
                        arguments={"file": "src/composables/useTasks.ts", "fix": "trim + requestToken"},
                        output="已修补空输入守卫并加入单调递增 requestId 消除异步乱序",
                        duration_ms=240,
                        tokens=980,
                    ),
                    ToolStepBlueprint(
                        tool_name="terminal.run_tests",
                        arguments={"cmd": "npx vitest run --coverage"},
                        output="测试汇总：8/8 全部通过（分支覆盖率 88.4%）；vue-tsc 发现 1 处严格空值告警",
                        duration_ms=320,
                        tokens=840,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="工程脚手架与类型定义",
                        passed=True,
                        detail="模块接口结构清晰。",
                    ),
                    VerificationCheck(
                        name="单元测试通过率",
                        passed=True,
                        detail="8/8 单元测试全部通过，2 个回归缺陷已闭环。",
                    ),
                    VerificationCheck(
                        name="生产构建检查",
                        passed=False,
                        detail="vue-tsc 存在 1 处可选属性空值收窄告警，需修补后再执行 build。",
                    ),
                ),
                verification_score=81,
                verification_passed=False,
                reflection="功能测试已全绿，但严格类型检查在 FilterBar.vue 报出未收窄的 undefined 访问。",
                replan_summary="第 3 轮修补类型收窄告警并运行完整 vue-tsc + vite build 终验。",
                completed_subtask_ids=("p1", "p2", "p3"),
                in_progress_subtask_ids=("p4",),
                approval_title="批准修改公共状态类型签名并覆盖测试基线",
                approval_detail="将收窄 TaskFilter 接口字段类型并更新 Vitest 快照，确认是否放行。",
                approval_risk="medium",
            ),
            IterationBlueprint(
                action_summary="修复 FilterBar 严格空值收窄，执行 vue-tsc 与 vite build 全量回归",
                tools=(
                    ToolStepBlueprint(
                        tool_name="workspace.patch_file",
                        arguments={"file": "src/components/FilterBar.vue", "fix": "nullish-guard"},
                        output="已补齐可选链与默认值收窄，消除 TypeScript 严格模式告警",
                        duration_ms=190,
                        tokens=720,
                    ),
                    ToolStepBlueprint(
                        tool_name="terminal.build_verify",
                        arguments={"cmd": "npm run typecheck && npm run build"},
                        output="vue-tsc exit 0；vite build 成功生成 dist/（零警告，8/8 测试持续通过）",
                        duration_ms=310,
                        tokens=790,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="工程脚手架与类型定义",
                        passed=True,
                        detail="vue-tsc --noEmit 退出码 0。",
                    ),
                    VerificationCheck(
                        name="单元测试通过率",
                        passed=True,
                        detail="8/8 测试全部通过，无回归。",
                    ),
                    VerificationCheck(
                        name="生产构建检查",
                        passed=True,
                        detail="vite build 构建产物完整，满足发布标准。",
                    ),
                ),
                verification_score=96,
                verification_passed=True,
                reflection="三轮迭代完成了开发、测试定位、缺陷修复与构建终验的完整闭环。",
                replan_summary="所有验收指标达标，标记目标完成并退出循环。",
                completed_subtask_ids=("p1", "p2", "p3", "p4"),
                in_progress_subtask_ids=(),
            ),
        ),
    ),
    "macro-econ-research": ScenarioBlueprint(
        preset_id="macro-econ-research",
        initial_plan=(
            PersistentSubtask(
                id="m1",
                title="检索美欧中核心通胀（CPI）与央行政策利率",
                status="pending",
                notes="建立主要经济体货币政策基线",
            ),
            PersistentSubtask(
                id="m2",
                title="补充新兴市场汇率、制造业 PMI 与贸易高频指标",
                status="pending",
                notes="填补跨区域联动缺口",
            ),
            PersistentSubtask(
                id="m3",
                title="交叉校验数据口径并识别周期分歧风险",
                status="pending",
                notes="统一季调同比与基准期",
            ),
            PersistentSubtask(
                id="m4",
                title="生成结构化全球宏观经济研报与情景展望",
                status="pending",
                notes="输出摘要、指标矩阵与策略结论",
            ),
        ),
        rounds=(
            IterationBlueprint(
                action_summary="检索美欧中日核心通胀与政策利率数据集，初步构建宏观对比基线",
                tools=(
                    ToolStepBlueprint(
                        tool_name="macro_api.fetch_series",
                        arguments={"regions": ["US", "EU", "CN", "JP"], "metrics": ["CPI", "POLICY_RATE"]},
                        output="已获取 4 大经济体近 8 个季度 CPI 与政策利率序列（32 条记录）",
                        duration_ms=280,
                        tokens=960,
                    ),
                    ToolStepBlueprint(
                        tool_name="data.check_coverage",
                        arguments={"required_regions": 6, "required_metrics": 4},
                        output="覆盖率检测：已完成 55%，缺少新兴市场汇率波动与制造业 PMI 领先指标",
                        duration_ms=210,
                        tokens=680,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="发达经济体基线数据",
                        passed=True,
                        detail="美欧中日 CPI 与基准利率序列已对齐。",
                    ),
                    VerificationCheck(
                        name="全球区域与指标覆盖度",
                        passed=False,
                        detail="缺少东盟/拉美新兴市场样本及制造业 PMI 领先指标。",
                    ),
                    VerificationCheck(
                        name="研报结构与口径一致性",
                        passed=False,
                        detail="尚未完成跨区域口径校验与正式报告合成。",
                    ),
                ),
                verification_score=54,
                verification_passed=False,
                reflection="现有数据偏重发达经济体，无法支撑全球供应链与资金流动的完整判断。",
                replan_summary="第 2 轮补充新兴市场外汇储备、制造业 PMI 及大宗商品价格因子并统一口径。",
                completed_subtask_ids=("m1",),
                in_progress_subtask_ids=("m2", "m3"),
            ),
            IterationBlueprint(
                action_summary="补充新兴市场 PMI 与汇率利差数据，执行季调口径与时间窗一致性核验",
                tools=(
                    ToolStepBlueprint(
                        tool_name="macro_api.fetch_emerging",
                        arguments={"regions": ["ASEAN", "IN", "BR", "MX"], "metrics": ["PMI", "FX_VOL"]},
                        output="已补齐 4 个新兴市场 PMI、汇率波动率与资本净流入高频数据",
                        duration_ms=300,
                        tokens=1040,
                    ),
                    ToolStepBlueprint(
                        tool_name="data.reconcile_schema",
                        arguments={"normalize": "YoY_SA", "window": "8Q"},
                        output="完成全部 8 区域季调同比统一，标出 2 处历史修正值差异待写入附注",
                        duration_ms=230,
                        tokens=820,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="发达经济体基线数据",
                        passed=True,
                        detail="时间窗与基准期校验一致。",
                    ),
                    VerificationCheck(
                        name="全球区域与指标覆盖度",
                        passed=True,
                        detail="已覆盖 8 个主要经济体及 4 类宏观领先/滞后指标。",
                    ),
                    VerificationCheck(
                        name="研报结构与口径一致性",
                        passed=False,
                        detail="尚需合成正式宏观研报与三种利率路径情景矩阵。",
                    ),
                ),
                verification_score=80,
                verification_passed=False,
                reflection="数据采集与口径清洗已达标，下一步应聚焦形成可读的宏观周期结论与情景分析。",
                replan_summary="第 3 轮撰写完整全球宏观研报、附注数据修正说明并进行终审校验。",
                completed_subtask_ids=("m1", "m2", "m3"),
                in_progress_subtask_ids=("m4",),
            ),
            IterationBlueprint(
                action_summary="合成结构化全球宏观经济研报，附带多情景假设与风险观察清单",
                tools=(
                    ToolStepBlueprint(
                        tool_name="report.synthesize_markdown",
                        arguments={"sections": ["执行摘要", "通胀与利率分化", "新兴市场韧性", "情景矩阵"]},
                        output="已生成 4 章节宏观研究报告（含 8 国对比表与基准/滞胀/软着陆三情景）",
                        duration_ms=290,
                        tokens=1120,
                    ),
                    ToolStepBlueprint(
                        tool_name="report.verify_citations",
                        arguments={"check_numeric_consistency": True},
                        output="全部 24 处数据引用与底层序列核对无误，口径附注完整",
                        duration_ms=180,
                        tokens=640,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="发达经济体基线数据",
                        passed=True,
                        detail="核心数据完整准确。",
                    ),
                    VerificationCheck(
                        name="全球区域与指标覆盖度",
                        passed=True,
                        detail="覆盖发达与新兴市场共 8 个区域。",
                    ),
                    VerificationCheck(
                        name="研报结构与口径一致性",
                        passed=True,
                        detail="研报结构完整、数值引用一致且含风险情景。",
                    ),
                ),
                verification_score=95,
                verification_passed=True,
                reflection="通过三轮『采集→发现缺口→补全校验→成稿』循环，高质量完成宏观研报。",
                replan_summary="研报验收通过，持久保存最终状态与检查点后正常退出。",
                completed_subtask_ids=("m1", "m2", "m3", "m4"),
                in_progress_subtask_ids=(),
            ),
        ),
    ),
    "failure-recovery-replan": ScenarioBlueprint(
        preset_id="failure-recovery-replan",
        initial_plan=(
            PersistentSubtask(
                id="r1",
                title="扫描存量分片拓扑并生成迁移前置快照",
                status="pending",
                notes="建立可回滚基线状态",
            ),
            PersistentSubtask(
                id="r2",
                title="执行大表批处理迁移（易触发内存峰值故障）",
                status="pending",
                notes="验证故障检测、检查点恢复与自动降批重规划",
            ),
            PersistentSubtask(
                id="r3",
                title="改用分片限流微批次策略重新执行迁移",
                status="pending",
                notes="根据反思调整 batch_size 与并发上限",
            ),
            PersistentSubtask(
                id="r4",
                title="核验行数校验和与回滚演练验收",
                status="pending",
                notes="确认零丢数、零脏读且检查点可追溯",
            ),
        ),
        rounds=(
            IterationBlueprint(
                action_summary="扫描分片元数据并生成预检快照，确认源/目标存储容量余量",
                tools=(
                    ToolStepBlueprint(
                        tool_name="infra.inspect_shards",
                        arguments={"cluster": "prod-eu-01", "tables": 12},
                        output="识别 12 张目标表（总计 4.8M 行），单表最大 1.9M 行，建议关注内存占用",
                        duration_ms=230,
                        tokens=820,
                    ),
                    ToolStepBlueprint(
                        tool_name="checkpoint.snapshot_schema",
                        arguments={"tag": "pre-migration-v1"},
                        output="基线元数据快照创建完成，校验和 sha256:9f4a...c21e",
                        duration_ms=190,
                        tokens=640,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="前置拓扑与快照就绪",
                        passed=True,
                        detail="12 张分片表结构与回滚基线已验证。",
                    ),
                    VerificationCheck(
                        name="迁移任务执行状态",
                        passed=False,
                        detail="尚未开始正式数据迁移。",
                    ),
                    VerificationCheck(
                        name="一致性校验和验证",
                        passed=False,
                        detail="待迁移完成后执行全量行数与哈希校验。",
                    ),
                ),
                verification_score=45,
                verification_passed=False,
                reflection="预检发现单表数据量偏斜明显，全量直迁存在内存峰值风险。",
                replan_summary="第 2 轮先尝试标准批处理迁移，并在关键节点开启故障监控与检查点保护。",
                completed_subtask_ids=("r1",),
                in_progress_subtask_ids=("r2",),
            ),
            IterationBlueprint(
                action_summary="执行批处理迁移；若命中故障则自动保存/恢复 Checkpoint 并降级为安全微批次重试",
                tools=(
                    ToolStepBlueprint(
                        tool_name="migration.run_batch",
                        arguments={"batch_size": 50000, "workers": 4, "dry_run": False},
                        output="降级为安全微批次（batch_size=5000, workers=2）重试成功，已完成前 65% 分片迁移",
                        duration_ms=340,
                        tokens=1050,
                    ),
                    ToolStepBlueprint(
                        tool_name="monitor.check_memory",
                        arguments={"limit_mb": 1024},
                        output="重试后内存峰值稳定在 412MB（低于 1024MB 阈值），无 OOM 告警",
                        duration_ms=180,
                        tokens=620,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="前置拓扑与快照就绪",
                        passed=True,
                        detail="检查点基线完整可用。",
                    ),
                    VerificationCheck(
                        name="迁移任务执行状态",
                        passed=False,
                        detail="通过检查点恢复后已完成 65% 分片，剩余 35% 大表需按微批次续跑。",
                    ),
                    VerificationCheck(
                        name="一致性校验和验证",
                        passed=False,
                        detail="需全部 100% 分片落盘后再核验全量校验和。",
                    ),
                ),
                verification_score=74,
                verification_passed=False,
                reflection="第 2 轮验证了故障捕获→SQLite Checkpoint 持久化→回滚恢复→降批限流重试的韧性链路。",
                replan_summary="第 3 轮沿用 batch_size=5000 的限流计划续跑剩余 35% 分片并执行最终一致性校验。",
                completed_subtask_ids=("r1", "r2"),
                in_progress_subtask_ids=("r3", "r4"),
                approval_title="批准切换到限流微批次策略续跑剩余生产分片",
                approval_detail="将在恢复后的检查点基础上以 batch_size=5000、并发 2 续跑剩余 35% 数据。",
                approval_risk="high",
            ),
            IterationBlueprint(
                action_summary="按重规划微批次策略完成剩余 35% 分片迁移，并核验全量校验和",
                tools=(
                    ToolStepBlueprint(
                        tool_name="migration.run_micro_batch",
                        arguments={"batch_size": 5000, "workers": 2, "resume_offset": "65%"},
                        output="剩余 35% 分片全部迁移完成，耗时平稳无重试",
                        duration_ms=280,
                        tokens=880,
                    ),
                    ToolStepBlueprint(
                        tool_name="verify.row_checksum",
                        arguments={"tables": 12, "strict": True},
                        output="12/12 张表行数（4,800,000 行）与区块校验和 100% 一致",
                        duration_ms=220,
                        tokens=690,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="前置拓扑与快照就绪",
                        passed=True,
                        detail="全部检查点链路完整可追溯。",
                    ),
                    VerificationCheck(
                        name="迁移任务执行状态",
                        passed=True,
                        detail="100% 分片通过重规划微批次策略完成，故障恢复无数据丢失。",
                    ),
                    VerificationCheck(
                        name="一致性校验和验证",
                        passed=True,
                        detail="12/12 张表行数与校验和严格一致。",
                    ),
                ),
                verification_score=97,
                verification_passed=True,
                reflection="故障注入后经由 Checkpoint 恢复与计划调整，成功避免重复全量迁移并零误差完成。",
                replan_summary="迁移验收通过，固化最终检查点并优雅退出持续循环。",
                completed_subtask_ids=("r1", "r2", "r3", "r4"),
                in_progress_subtask_ids=(),
            ),
        ),
    ),
}


def get_scenario_blueprint(goal: str, preset_id: str | None = None) -> ScenarioBlueprint:
    """Return a preset blueprint or synthesize a topic-relevant 3-round blueprint."""
    if preset_id and preset_id in SCENARIO_BLUEPRINTS:
        return SCENARIO_BLUEPRINTS[preset_id]
    for preset in get_persistent_presets():
        if preset.goal.strip() == goal.strip():
            return SCENARIO_BLUEPRINTS[preset.id]

    short_goal = goal.strip()[:26]
    return ScenarioBlueprint(
        preset_id="custom",
        initial_plan=(
            PersistentSubtask(
                id="c1",
                title=f"拆解「{short_goal}」关键子目标与验收标准",
                status="pending",
                notes="明确范围与量化评估指标",
            ),
            PersistentSubtask(
                id="c2",
                title=f"执行「{short_goal}」核心产研与工具验证",
                status="pending",
                notes="首轮产出初版结果并暴露缺口",
            ),
            PersistentSubtask(
                id="c3",
                title="基于反思修正缺陷并补齐边界条件",
                status="pending",
                notes="消化人工指导与记忆经验",
            ),
            PersistentSubtask(
                id="c4",
                title="执行端到端终验并沉淀最终交付物",
                status="pending",
                notes="确认全部验收项通过",
            ),
        ),
        rounds=(
            IterationBlueprint(
                action_summary=f"围绕「{short_goal}」完成需求拆解与首轮原型执行，运行基线校验",
                tools=(
                    ToolStepBlueprint(
                        tool_name="planner.analyze_scope",
                        arguments={"goal": short_goal},
                        output="已拆解 4 项阶段里程碑与 3 项量化验收指标",
                        duration_ms=220,
                        tokens=840,
                    ),
                    ToolStepBlueprint(
                        tool_name="executor.run_prototype",
                        arguments={"phase": "mvp"},
                        output="首轮产出核心框架，但有 1 项关键指标尚未达标",
                        duration_ms=260,
                        tokens=890,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="目标拆解清晰度",
                        passed=True,
                        detail="阶段计划与验收标准已明确。",
                    ),
                    VerificationCheck(
                        name="核心结果达标度",
                        passed=False,
                        detail="初版产出覆盖 60%，仍缺少边界条件验证。",
                    ),
                    VerificationCheck(
                        name="最终交付完整性",
                        passed=False,
                        detail="待补齐缺陷后进行终验。",
                    ),
                ),
                verification_score=56,
                verification_passed=False,
                reflection="首轮验证了可行性，但需要针对未通过指标补充细节与验证用例。",
                replan_summary="第 2 轮聚焦补齐核心缺口并执行增量校验。",
                completed_subtask_ids=("c1",),
                in_progress_subtask_ids=("c2", "c3"),
            ),
            IterationBlueprint(
                action_summary=f"依据首轮反思补强「{short_goal}」核心实现并执行专项核验",
                tools=(
                    ToolStepBlueprint(
                        tool_name="executor.refine_deliverable",
                        arguments={"focus": "edge-cases"},
                        output="已补齐边界场景处理与核心指标校验",
                        duration_ms=250,
                        tokens=940,
                    ),
                    ToolStepBlueprint(
                        tool_name="evaluator.run_checks",
                        arguments={"strict": True},
                        output="核心指标通过率提升至 88%，需整理最终总结报告",
                        duration_ms=210,
                        tokens=760,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="目标拆解清晰度",
                        passed=True,
                        detail="计划执行与调整记录完整。",
                    ),
                    VerificationCheck(
                        name="核心结果达标度",
                        passed=True,
                        detail="关键功能与边界验证全部通过。",
                    ),
                    VerificationCheck(
                        name="最终交付完整性",
                        passed=False,
                        detail="尚需完成最终复核与成果归档。",
                    ),
                ),
                verification_score=82,
                verification_passed=False,
                reflection="主要缺陷已修复，仅剩最终一致性复核与交付汇总。",
                replan_summary="第 3 轮执行终验回归并固化最终交付物。",
                completed_subtask_ids=("c1", "c2", "c3"),
                in_progress_subtask_ids=("c4",),
                approval_title=f"批准执行「{short_goal}」关键变更与终验发布",
                approval_detail="确认当前修正方案并放行进入最终交付阶段。",
                approval_risk="medium",
            ),
            IterationBlueprint(
                action_summary=f"完成「{short_goal}」全量终验并归档最终结果",
                tools=(
                    ToolStepBlueprint(
                        tool_name="evaluator.final_signoff",
                        arguments={"goal": short_goal},
                        output="全部 3 项验收检查通过，最终成果已归档",
                        duration_ms=220,
                        tokens=780,
                    ),
                ),
                checks=(
                    VerificationCheck(
                        name="目标拆解清晰度",
                        passed=True,
                        detail="全部子任务按计划闭环。",
                    ),
                    VerificationCheck(
                        name="核心结果达标度",
                        passed=True,
                        detail="所有核心指标与回归检查通过。",
                    ),
                    VerificationCheck(
                        name="最终交付完整性",
                        passed=True,
                        detail="交付物完整、可复现、可追溯。",
                    ),
                ),
                verification_score=95,
                verification_passed=True,
                reflection="长期目标经多轮规划、执行、验证与反思圆满完成。",
                replan_summary="所有目标达成，循环控制器正常退出。",
                completed_subtask_ids=("c1", "c2", "c3", "c4"),
                in_progress_subtask_ids=(),
            ),
        ),
    )
