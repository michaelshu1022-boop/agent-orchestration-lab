"""High-quality preset orchestration scenarios matching MVP_BRIEF §3.2 & §3.5."""

from __future__ import annotations

from app.providers.router import route_plan
from app.schemas import FailureInjection, Plan, PresetScenario, RoutingPolicy, TaskNode


def _make_routed_plan(
    plan_id: str,
    goal: str,
    tasks: list[TaskNode],
    policy: RoutingPolicy = "balanced",
) -> Plan:
    raw = Plan(plan_id=plan_id, goal=goal, source="mock", tasks=tasks)
    return route_plan(raw, policy=policy)


def get_presets() -> list[PresetScenario]:
    """Return 5 curated presets including a reproducible eval-fail replan scenario."""
    preset_product = PresetScenario(
        id="product-launch",
        title="新产品发布上线方案",
        category="产品与增长",
        description="包含市场调研与技术就绪并行分支、发布节奏规划、物料撰写与上线前风险评审。",
        goal="为新产品发布制定上线方案",
        seed=101,
        recommended_policy="balanced",
        plan=_make_routed_plan(
            plan_id="plan_preset_product_launch",
            goal="为新产品发布制定上线方案",
            tasks=[
                TaskNode(
                    id="t1",
                    title="竞品发布与用户画像调研",
                    description="梳理目标用户痛点、核心卖点与同类产品首发策略。",
                    task_type="research",
                    complexity="low",
                    depends_on=[],
                ),
                TaskNode(
                    id="t2",
                    title="技术上线检查与灰度方案",
                    description="确认压测指标、监控告警、回滚预案与灰度放量步骤。",
                    task_type="code",
                    complexity="high",
                    depends_on=[],
                ),
                TaskNode(
                    id="t3",
                    title="发布里程碑与渠道排期规划",
                    description="基于调研结论与技术窗口制定 T-7 至 T+7 发布节奏表。",
                    task_type="planning",
                    complexity="medium",
                    depends_on=["t1", "t2"],
                ),
                TaskNode(
                    id="t4",
                    title="转化漏斗与首发目标测算",
                    description="估算各渠道触达、注册转化与首周留存的关键指标基线。",
                    task_type="analysis",
                    complexity="medium",
                    depends_on=["t1", "t3"],
                ),
                TaskNode(
                    id="t5",
                    title="发布公告与操作指南撰写",
                    description="输出对外发布稿、更新日志与内部客服 FAQ 文档。",
                    task_type="writing",
                    complexity="medium",
                    depends_on=["t3"],
                ),
                TaskNode(
                    id="t6",
                    title="上线方案一致性与风险评审",
                    description="核对技术回滚点、指标口径与对外宣传承诺是否一致。",
                    task_type="review",
                    complexity="high",
                    depends_on=["t4", "t5"],
                ),
            ],
        ),
    )

    preset_earnings = PresetScenario(
        id="earnings-memo",
        title="季度财报分析与投资备忘录",
        category="金融研究",
        description="并行开展财务指标拆解与行业基准调研，汇聚形成风险模型与投资备忘录。",
        goal="分析一家公司的季度财报并写投资备忘录",
        seed=202,
        recommended_policy="quality",
        plan=_make_routed_plan(
            plan_id="plan_preset_earnings_memo",
            goal="分析一家公司的季度财报并写投资备忘录",
            policy="quality",
            tasks=[
                TaskNode(
                    id="t1",
                    title="行业景气度与可比公司调研",
                    description="收集同业本季度营收增速、毛利率中位数与估值倍数。",
                    task_type="research",
                    complexity="medium",
                    depends_on=[],
                ),
                TaskNode(
                    id="t2",
                    title="核心财务三表与现金流拆解",
                    description="计算营收同比/环比、营业利润率、自由现金流与指引偏差。",
                    task_type="analysis",
                    complexity="high",
                    depends_on=[],
                ),
                TaskNode(
                    id="t3",
                    title="盈利质量与下行风险建模",
                    description="交叉验证应收账款周转、存货变化及敏感性情景假设。",
                    task_type="analysis",
                    complexity="high",
                    depends_on=["t1", "t2"],
                ),
                TaskNode(
                    id="t4",
                    title="投资论点与估值区间规划",
                    description="提炼核心看多/看空逻辑与未来 4 季度关键跟踪指标。",
                    task_type="planning",
                    complexity="medium",
                    depends_on=["t3"],
                ),
                TaskNode(
                    id="t5",
                    title="撰写正式投资备忘录",
                    description="形成含执行摘要、财务亮点、风险与结论的结构化备忘录。",
                    task_type="writing",
                    complexity="medium",
                    depends_on=["t3", "t4"],
                ),
                TaskNode(
                    id="t6",
                    title="论据严谨性与数据口径复核",
                    description="检查结论与财务数据是否一一对应，剔除未经证实的推断。",
                    task_type="review",
                    complexity="high",
                    depends_on=["t5"],
                ),
            ],
        ),
    )

    preset_cache = PresetScenario(
        id="oss-cache-module",
        title="开源库缓存模块设计与实现",
        category="软件工程",
        description="覆盖算法调研、API 设计、LRU/TTL 核心实现与性能基准并行推进，最终完成代码审查。",
        goal="为一个开源库设计并实现缓存模块",
        seed=303,
        recommended_policy="balanced",
        plan=_make_routed_plan(
            plan_id="plan_preset_oss_cache_module",
            goal="为一个开源库设计并实现缓存模块",
            tasks=[
                TaskNode(
                    id="t1",
                    title="主流缓存淘汰策略与库对比调研",
                    description="比较 LRU、LFU、TinyLFU 与 TTL 过期机制的并发开销。",
                    task_type="research",
                    complexity="low",
                    depends_on=[],
                ),
                TaskNode(
                    id="t2",
                    title="缓存接口协议与架构规划",
                    description="定义泛型 Cache 接口、线程安全策略、容量上限与统计指标。",
                    task_type="planning",
                    complexity="medium",
                    depends_on=["t1"],
                ),
                TaskNode(
                    id="t3",
                    title="实现 LRU + TTL 核心缓存引擎",
                    description="编写双向链表 + 哈希表存储结构、惰性过期与锁粒度控制。",
                    task_type="code",
                    complexity="high",
                    depends_on=["t2"],
                ),
                TaskNode(
                    id="t4",
                    title="设计命中率与并发吞吐基准分析",
                    description="构造 Zipf 热点分布与多协程压测场景，分析 P99 延迟。",
                    task_type="analysis",
                    complexity="medium",
                    depends_on=["t2"],
                ),
                TaskNode(
                    id="t5",
                    title="编写 API 文档与迁移示例",
                    description="提供快速上手代码片段、配置参数表与常见陷阱说明。",
                    task_type="writing",
                    complexity="low",
                    depends_on=["t3"],
                ),
                TaskNode(
                    id="t6",
                    title="边界条件与并发安全代码评审",
                    description="审查死锁风险、时钟回拨、内存泄漏与单元测试覆盖率。",
                    task_type="review",
                    complexity="high",
                    depends_on=["t3", "t4", "t5"],
                ),
            ],
        ),
    )

    preset_travel = PresetScenario(
        id="cross-border-trip",
        title="跨境旅行计划制定",
        category="生活规划",
        description="并行调研目的地政策与预算交通，编排逐日行程并完成行前清单与可行性审查。",
        goal="制定一次跨境旅行计划",
        seed=404,
        recommended_policy="cost",
        plan=_make_routed_plan(
            plan_id="plan_preset_cross_border_trip",
            goal="制定一次跨境旅行计划",
            policy="cost",
            tasks=[
                TaskNode(
                    id="t1",
                    title="目的地签证、入境政策与气候调研",
                    description="核查护照有效期要求、电子签流程、当地季节天气与通讯方式。",
                    task_type="research",
                    complexity="low",
                    depends_on=[],
                ),
                TaskNode(
                    id="t2",
                    title="机酒交通与汇率预算测算",
                    description="拆分往返航班、城际交通、住宿与餐饮备用金预算区间。",
                    task_type="analysis",
                    complexity="medium",
                    depends_on=[],
                ),
                TaskNode(
                    id="t3",
                    title="按地理动线编排逐日行程",
                    description="结合景点开放时间与通勤耗时，规划松紧适度的每日路线。",
                    task_type="planning",
                    complexity="medium",
                    depends_on=["t1", "t2"],
                ),
                TaskNode(
                    id="t4",
                    title="生成行前准备清单与应急手册",
                    description="整理证件备份、保险理赔、离线地图与常用外语短句。",
                    task_type="writing",
                    complexity="low",
                    depends_on=["t3"],
                ),
                TaskNode(
                    id="t5",
                    title="行程可行性与缓冲时间复核",
                    description="检查转机衔接、体力负荷及恶劣天气替代方案是否合理。",
                    task_type="review",
                    complexity="medium",
                    depends_on=["t3", "t4"],
                ),
            ],
        ),
    )

    preset_replan = PresetScenario(
        id="eval-replan-demo",
        title="评估失败 → 自动重规划 → 复评通过（可复现）",
        category="容错与闭环实验",
        description="固定 seed 并启用首轮评估失败，完整演示 Evaluator 拒绝 → Replan 动态插入修正任务 → 再次聚合评估通过的闭环。",
        goal="制定高可用微服务灾备切换演练方案并验证合规性",
        seed=2025,
        recommended_policy="balanced",
        force_eval_fail_once=True,
        failure_injection=[
            FailureInjection(
                task_id="t2",
                fail_on_attempt=1,
                reason="模拟外部依赖超时，触发自动重试演示",
            )
        ],
        plan=_make_routed_plan(
            plan_id="plan_preset_eval_replan_demo",
            goal="制定高可用微服务灾备切换演练方案并验证合规性",
            tasks=[
                TaskNode(
                    id="t1",
                    title="核心链路依赖与 RTO/RPO 基线调研",
                    description="梳理支付、认证与主数据库跨区复制延迟与单点风险。",
                    task_type="research",
                    complexity="low",
                    depends_on=[],
                ),
                TaskNode(
                    id="t2",
                    title="流量切换脚本与熔断降级设计",
                    description="设计 DNS/网关切流脚本及只读降级开关。",
                    task_type="code",
                    complexity="high",
                    depends_on=[],
                ),
                TaskNode(
                    id="t3",
                    title="演练窗口与回切判定指标分析",
                    description="量化错误率阈值、数据一致性校验点与止损条件。",
                    task_type="analysis",
                    complexity="medium",
                    depends_on=["t1", "t2"],
                ),
                TaskNode(
                    id="t4",
                    title="编写灾备演练执行手册",
                    description="汇总角色分工、分步操作命令与应急通报模板。",
                    task_type="writing",
                    complexity="medium",
                    depends_on=["t3"],
                ),
                TaskNode(
                    id="t5",
                    title="首轮合规与演练覆盖度审查",
                    description="评估现有手册是否覆盖双活回切与审计留痕要求。",
                    task_type="review",
                    complexity="medium",
                    depends_on=["t4"],
                ),
            ],
        ),
    )

    return [
        preset_product,
        preset_earnings,
        preset_cache,
        preset_travel,
        preset_replan,
    ]
