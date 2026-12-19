"""Deterministic seed-based Mock Planner with optional LLM decomposition.

Generates 4-8 topic-relevant tasks with realistic DAG dependencies so that:
- Different goals yield genuinely different task graphs & task types.
- Identical (goal, seed, routing_policy) always yields an identical Plan.
- Every returned Plan is validated acyclic by Pydantic ``Plan``.
"""

from __future__ import annotations

import hashlib
import json
import random
import re
from typing import Literal

from app.mock.presets import get_presets
from app.providers.llm_client import call_openai_compatible
from app.providers.registry import get_default_agents, get_default_models
from app.providers.router import route_plan
from app.schemas import AgentSpec, ModelSpec, Plan, RoutingPolicy, TaskNode

DomainKind = Literal[
    "engineering",
    "finance",
    "product",
    "travel",
    "research",
    "general",
]

DOMAIN_KEYWORDS: dict[DomainKind, tuple[str, ...]] = {
    "engineering": (
        "代码",
        "缓存",
        "开源",
        "系统",
        "架构",
        "接口",
        "api",
        "微服务",
        "算法",
        "数据库",
        "前端",
        "后端",
        "sdk",
        "开发",
        "实现",
        "模块",
        "性能",
        "部署",
        "python",
        "vue",
        "cache",
        "service",
        "code",
        "design",
        "cli",
    ),
    "finance": (
        "财报",
        "投资",
        "估值",
        "备忘录",
        "营收",
        "利润",
        "基金",
        "股票",
        "金融",
        "预算",
        "财务",
        "融资",
        "风控",
        "earnings",
        "finance",
        "valuation",
    ),
    "product": (
        "发布",
        "上线",
        "产品",
        "营销",
        "增长",
        "运营",
        "推广",
        "活动",
        "用户",
        "转化",
        "launch",
        "gtm",
        "campaign",
        "product",
    ),
    "travel": (
        "旅行",
        "旅游",
        "行程",
        "签证",
        "机票",
        "酒店",
        "攻略",
        "跨境",
        "出行",
        "路线",
        "trip",
        "travel",
        "itinerary",
    ),
    "research": (
        "调研",
        "论文",
        "综述",
        "评测",
        "实验",
        "报告",
        "学习",
        "课程",
        "对比",
        "研究",
        "benchmark",
        "survey",
        "research",
        "study",
    ),
}


def _stable_digest(goal: str, seed: int) -> str:
    raw = f"{goal.strip().lower()}::{seed}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _extract_topic(goal: str) -> str:
    cleaned = re.sub(r"\s+", " ", goal.strip())
    # Remove common leading verbs so task titles read naturally
    trimmed = re.sub(
        r"^(请|帮我|为|针对|制定|设计|实现|分析|撰写|规划|构建|准备|完成)(一个|一次|一份)?",
        "",
        cleaned,
    ).strip(" ：:，,。")
    topic = trimmed or cleaned
    if len(topic) > 18:
        topic = topic[:18].rstrip("的与和及 ") + "…"
    return topic


def _classify_domain(goal: str) -> DomainKind:
    lowered = goal.lower()
    scores: dict[DomainKind, int] = {
        "engineering": 0,
        "finance": 0,
        "product": 0,
        "travel": 0,
        "research": 0,
        "general": 0,
    }
    for domain, keywords in DOMAIN_KEYWORDS.items():
        for kw in keywords:
            if kw in lowered:
                scores[domain] += 1

    best_domain = max(scores, key=lambda k: scores[k])
    return best_domain if scores[best_domain] > 0 else "general"


def _build_domain_tasks(
    domain: DomainKind,
    topic: str,
    goal: str,
    rng: random.Random,
) -> list[TaskNode]:
    """Construct a topic-tailored 5-7 task DAG with parallel branches."""
    include_extra_branch = rng.random() >= 0.45
    include_polish_step = rng.random() >= 0.55

    if domain == "engineering":
        tasks = [
            TaskNode(
                id="t1",
                title=f"「{topic}」需求边界与现有方案调研",
                description=f"围绕目标「{goal}」，梳理功能边界、性能约束与成熟实践。",
                task_type="research",
                complexity="low",
                depends_on=[],
            ),
            TaskNode(
                id="t2",
                title=f"「{topic}」核心架构与接口规约设计",
                description="定义模块拆分、数据结构、错误语义与扩展点。",
                task_type="planning",
                complexity="medium",
                depends_on=["t1"],
            ),
            TaskNode(
                id="t3",
                title=f"「{topic}」核心逻辑编码实现",
                description="完成关键路径实现、并发控制与可观测性埋点。",
                task_type="code",
                complexity="high",
                depends_on=["t2"],
            ),
            TaskNode(
                id="t4",
                title=f"「{topic}」复杂度与压测指标分析",
                description="设计基准测试用例，评估吞吐量、内存占用与降级阈值。",
                task_type="analysis",
                complexity="medium",
                depends_on=["t2"],
            ),
        ]
        review_deps = ["t3", "t4"]
        if include_extra_branch:
            tasks.append(
                TaskNode(
                    id="t5",
                    title=f"「{topic}」集成示例与使用文档撰写",
                    description="编写配置说明、调用示例与常见问题排查指南。",
                    task_type="writing",
                    complexity="low",
                    depends_on=["t3"],
                )
            )
            review_deps.append("t5")
        tasks.append(
            TaskNode(
                id=f"t{len(tasks) + 1}",
                title=f"「{topic}」边界场景与代码质量评审",
                description="审查异常处理、并发安全与验收标准达成度。",
                task_type="review",
                complexity="high",
                depends_on=review_deps,
            )
        )
        return tasks

    if domain == "finance":
        tasks = [
            TaskNode(
                id="t1",
                title=f"「{topic}」行业基准与可比标的调研",
                description=f"针对「{goal}」，整理行业增速、利润率区间与市场预期。",
                task_type="research",
                complexity="medium",
                depends_on=[],
            ),
            TaskNode(
                id="t2",
                title=f"「{topic}」核心指标与现金流定量拆解",
                description="构建收入、利润、现金流及关键驱动因子的结构化数据表。",
                task_type="analysis",
                complexity="high",
                depends_on=[],
            ),
            TaskNode(
                id="t3",
                title=f"「{topic}」敏感性情景与风险敞口建模",
                description="结合同业基准测试乐观/中性/悲观假设下的估值变化。",
                task_type="analysis",
                complexity="high",
                depends_on=["t1", "t2"],
            ),
            TaskNode(
                id="t4",
                title=f"「{topic}」决策建议与跟踪框架撰写",
                description="撰写执行摘要、核心论点、风险清单与后续观察点。",
                task_type="writing",
                complexity="medium",
                depends_on=["t3"],
            ),
        ]
        if include_extra_branch:
            tasks.append(
                TaskNode(
                    id="t5",
                    title=f"「{topic}」关键里程碑与触发条件规划",
                    description="制定仓位调整或复盘触发条件及时间表。",
                    task_type="planning",
                    complexity="low",
                    depends_on=["t3"],
                )
            )
            last_deps = ["t4", "t5"]
        else:
            last_deps = ["t4"]
        tasks.append(
            TaskNode(
                id=f"t{len(tasks) + 1}",
                title=f"「{topic}」数据口径与逻辑一致性复核",
                description="逐项核验结论与测算依据，确保无矛盾推论。",
                task_type="review",
                complexity="high",
                depends_on=last_deps,
            )
        )
        return tasks

    if domain == "product":
        tasks = [
            TaskNode(
                id="t1",
                title=f"「{topic}」用户痛点与竞品动态调研",
                description=f"围绕「{goal}」明确目标受众、差异化价值与竞品参照。",
                task_type="research",
                complexity="low",
                depends_on=[],
            ),
            TaskNode(
                id="t2",
                title=f"「{topic}」交付就绪与风险预案评估",
                description="检查技术依赖、灰度监控、资源保障与应急回退机制。",
                task_type="analysis",
                complexity="medium",
                depends_on=[],
            ),
            TaskNode(
                id="t3",
                title=f"「{topic}」阶段排期与渠道协同规划",
                description="制定关键里程碑、跨团队职责分工与上线节奏。",
                task_type="planning",
                complexity="medium",
                depends_on=["t1", "t2"],
            ),
            TaskNode(
                id="t4",
                title=f"「{topic}」核心传播物料与说明文档撰写",
                description="输出对外核心话术、功能亮点与支持手册。",
                task_type="writing",
                complexity="medium",
                depends_on=["t3"],
            ),
        ]
        review_deps = ["t4"]
        if include_polish_step:
            tasks.append(
                TaskNode(
                    id="t5",
                    title=f"「{topic}」转化指标与复盘看板指标设计",
                    description="定义北极星指标、漏斗埋点与首周复盘阈值。",
                    task_type="analysis",
                    complexity="low",
                    depends_on=["t3"],
                )
            )
            review_deps.append("t5")
        tasks.append(
            TaskNode(
                id=f"t{len(tasks) + 1}",
                title=f"「{topic}」上线方案完整性与一致性评审",
                description="复核时间线、物料承诺与预案覆盖度。",
                task_type="review",
                complexity="medium",
                depends_on=review_deps,
            )
        )
        return tasks

    if domain == "travel":
        tasks = [
            TaskNode(
                id="t1",
                title=f"「{topic}」目的地政策、交通与季节调研",
                description=f"针对「{goal}」收集签证/预约要求、当地气候与交通方式。",
                task_type="research",
                complexity="low",
                depends_on=[],
            ),
            TaskNode(
                id="t2",
                title=f"「{topic}」预算结构与性价比分析",
                description="测算交通、住宿、餐饮与应急备用金成本区间。",
                task_type="analysis",
                complexity="low",
                depends_on=[],
            ),
            TaskNode(
                id="t3",
                title=f"「{topic}」动线优化与逐日日程规划",
                description="合理串联每日活动、通勤时长与休整缓冲。",
                task_type="planning",
                complexity="medium",
                depends_on=["t1", "t2"],
            ),
            TaskNode(
                id="t4",
                title=f"「{topic}」行前清单与实用贴士整理",
                description="汇总证件、装备、离线导航与本地应急联络方式。",
                task_type="writing",
                complexity="low",
                depends_on=["t3"],
            ),
            TaskNode(
                id="t5",
                title=f"「{topic}」行程衔接与备选方案复核",
                description="检查紧凑度、天气备选与预算偏差风险。",
                task_type="review",
                complexity="medium",
                depends_on=["t3", "t4"],
            ),
        ]
        return tasks

    if domain == "research":
        tasks = [
            TaskNode(
                id="t1",
                title=f"「{topic}」文献与核心资料检索",
                description=f"针对「{goal}」收集权威一手资料、关键概念与代表案例。",
                task_type="research",
                complexity="medium",
                depends_on=[],
            ),
            TaskNode(
                id="t2",
                title=f"「{topic}」评测维度与对比框架规划",
                description="确定评估指标体系、样本范围与对比基线。",
                task_type="planning",
                complexity="medium",
                depends_on=[],
            ),
            TaskNode(
                id="t3",
                title=f"「{topic}」多维度横向分析与证据归纳",
                description="基于调研素材逐项比对优劣、适用条件与权衡点。",
                task_type="analysis",
                complexity="high",
                depends_on=["t1", "t2"],
            ),
            TaskNode(
                id="t4",
                title=f"「{topic}」结构化研究报告撰写",
                description="输出背景、方法、对比矩阵、核心发现与行动建议。",
                task_type="writing",
                complexity="medium",
                depends_on=["t3"],
            ),
            TaskNode(
                id="t5",
                title=f"「{topic}」论据充分性与偏差审查",
                description="检验引用逻辑、边界条件及结论是否回应原始问题。",
                task_type="review",
                complexity="high",
                depends_on=["t4"],
            ),
        ]
        return tasks

    # General multi-stage decomposition
    tasks = [
        TaskNode(
            id="t1",
            title=f"「{topic}」背景信息与约束条件调研",
            description=f"明确「{goal}」的核心背景、目标受众与关键限制因素。",
            task_type="research",
            complexity="low",
            depends_on=[],
        ),
        TaskNode(
            id="t2",
            title=f"「{topic}」关键风险与资源评估",
            description="识别主要不确定性、投入产出比与优先解决的问题。",
            task_type="analysis",
            complexity="medium",
            depends_on=[],
        ),
        TaskNode(
            id="t3",
            title=f"「{topic}」分阶段执行路线规划",
            description="整合前置调研与风险分析，制定清晰的行动阶段与交付物。",
            task_type="planning",
            complexity="medium",
            depends_on=["t1", "t2"],
        ),
        TaskNode(
            id="t4",
            title=f"「{topic}」完整行动方案文档撰写",
            description="将目标、方案细节、执行步骤与保障措施形成可读文档。",
            task_type="writing",
            complexity="medium",
            depends_on=["t3"],
        ),
    ]
    if include_extra_branch:
        tasks.append(
            TaskNode(
                id="t5",
                title=f"「{topic}」验收指标与里程碑清单梳理",
                description="制定可量化的检查点与复盘标准。",
                task_type="analysis",
                complexity="low",
                depends_on=["t3"],
            )
        )
        review_deps = ["t4", "t5"]
    else:
        review_deps = ["t4"]
    tasks.append(
        TaskNode(
            id=f"t{len(tasks) + 1}",
            title=f"「{topic}」方案质量与目标覆盖度审查",
            description="从完整性、可行性与清晰度角度进行最终复核。",
            task_type="review",
            complexity="medium",
            depends_on=review_deps,
        )
    )
    return tasks


def decompose_goal(
    goal: str,
    *,
    seed: int = 42,
    routing_policy: RoutingPolicy = "balanced",
    agents: list[AgentSpec] | None = None,
    models: list[ModelSpec] | None = None,
) -> Plan:
    """Deterministically decompose ``goal`` into a routed, acyclic Mock Plan."""
    normalized = goal.strip()
    if not normalized:
        raise ValueError("任务目标不能为空")

    # If the goal matches a curated preset verbatim, reuse its structure with current routing
    for preset in get_presets():
        if preset.goal.strip() == normalized:
            return route_plan(
                preset.plan,
                agents=agents,
                models=models,
                policy=routing_policy,
            )

    digest = _stable_digest(normalized, seed)
    rng = random.Random(int(digest[:16], 16))
    domain = _classify_domain(normalized)
    topic = _extract_topic(normalized)
    tasks = _build_domain_tasks(domain, topic, normalized, rng)

    plan = Plan(
        plan_id=f"plan_{digest[:10]}",
        goal=normalized,
        source="mock",
        tasks=tasks,
    )
    return route_plan(
        plan,
        agents=agents,
        models=models,
        policy=routing_policy,
    )


async def decompose_goal_async(
    goal: str,
    *,
    mode: Literal["auto", "mock", "llm"] = "auto",
    seed: int = 42,
    routing_policy: RoutingPolicy = "balanced",
    agents: list[AgentSpec] | None = None,
    models: list[ModelSpec] | None = None,
) -> tuple[Plan, str | None]:
    """Decompose using LLM when requested and configured, else fall back to Mock.

    Returns ``(plan, note)`` where ``note`` describes any fallback reason.
    """
    if mode == "mock":
        return (
            decompose_goal(
                goal,
                seed=seed,
                routing_policy=routing_policy,
                agents=agents,
                models=models,
            ),
            None,
        )

    model_pool = models if models else get_default_models()
    configured_live = [m for m in model_pool if m.requires_key and m.configured]

    if not configured_live:
        note = (
            "未配置外部模型密钥，已自动使用确定性 Mock Planner 拆解。"
            if mode == "llm"
            else None
        )
        return (
            decompose_goal(
                goal,
                seed=seed,
                routing_policy=routing_policy,
                agents=agents,
                models=model_pool,
            ),
            note,
        )

    selected_model = configured_live[0]
    system_prompt = (
        "你是任务编排规划器(Planner)。请将用户目标拆解为 4-7 个有向无环(DAG)子任务，"
        "严格返回 JSON 对象，不要包含额外文字，格式为："
        '{"tasks":[{"id":"t1","title":"...","description":"...",'
        '"task_type":"research|code|analysis|writing|review|planning",'
        '"complexity":"low|medium|high","depends_on":[]}]}。'
        "确保至少包含一组可并行执行的无依赖分支，且无依赖环。"
    )
    user_prompt = f"目标：{goal.strip()}"

    llm_result = await call_openai_compatible(
        selected_model,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=0.2,
        max_tokens=1100,
    )
    if llm_result.ok and llm_result.content:
        try:
            raw_text = llm_result.content.strip()
            match = re.search(r"\{[\s\S]*\}", raw_text)
            parsed = json.loads(match.group(0) if match else raw_text)
            raw_tasks = [TaskNode.model_validate(item) for item in parsed["tasks"]]
            digest = _stable_digest(goal, seed)
            plan = Plan(
                plan_id=f"plan_llm_{digest[:8]}",
                goal=goal.strip(),
                source="llm",
                tasks=raw_tasks,
            )
            routed = route_plan(
                plan,
                agents=agents,
                models=model_pool,
                policy=routing_policy,
            )
            return routed, None
        except Exception as exc:  # noqa: BLE001
            fallback_note = (
                f"LLM 拆解输出未通过 Pydantic/DAG 校验（{exc}），已回退至 Mock Planner。"
            )
    else:
        fallback_note = llm_result.fallback_reason or "LLM 调用未成功，已回退至 Mock Planner。"

    return (
        decompose_goal(
            goal,
            seed=seed,
            routing_policy=routing_policy,
            agents=agents,
            models=model_pool,
        ),
        fallback_note,
    )
