"""Deterministic Mock Worker with optional live OpenAI-compatible execution.

Supports:
- Deterministic failure injection on the Nth attempt for a target task.
- Realistic async execution delay scaled by ``config.speed`` so concurrent
  tasks dispatched via ``asyncio.gather`` genuinely overlap in wall-clock time.
- Structured Chinese deliverables referencing upstream task outputs.
- Token count and estimated cost calculations explicitly marked as estimates.
"""

from __future__ import annotations

import asyncio
import hashlib
import random
import time
from dataclasses import dataclass

from app.providers.llm_client import call_openai_compatible
from app.schemas import (
    AgentSpec,
    ModelSpec,
    RunConfig,
    TaskCompletedPayload,
    TaskNode,
)


class TaskExecutionError(RuntimeError):
    """Raised when a task fails (via failure injection or runtime error)."""

    def __init__(self, message: str, *, injected: bool = False) -> None:
        super().__init__(message)
        self.injected = injected


@dataclass(frozen=True)
class WorkerExecutionResult:
    """Output returned by ``execute_task``."""

    payload: TaskCompletedPayload
    token_chunks: list[str]
    used_live_llm: bool = False
    fallback_log: str | None = None


def _build_task_input_summary(
    goal: str,
    task: TaskNode,
    upstream_outputs: dict[str, str],
) -> str:
    lines = [
        f"总目标：{goal}",
        f"当前子任务：{task.title}（{task.task_type} / {task.complexity}）",
    ]
    if task.description:
        lines.append(f"任务说明：{task.description}")
    if task.depends_on:
        upstream_snippets: list[str] = []
        for dep_id in task.depends_on:
            dep_out = upstream_outputs.get(dep_id, "")
            first_line = dep_out.strip().splitlines()[0] if dep_out.strip() else "已完成"
            upstream_snippets.append(f"- [{dep_id}] {first_line[:90]}")
        lines.append("上游上下文：\n" + "\n".join(upstream_snippets))
    else:
        lines.append("上游上下文：无前置依赖（根节点，可立即并行执行）")
    return "\n".join(lines)


def _generate_mock_output(
    goal: str,
    task: TaskNode,
    agent: AgentSpec,
    upstream_outputs: dict[str, str],
    attempt: int,
    rng: random.Random,
) -> str:
    upstream_refs = (
        "、".join(f"[{dep}]" for dep in task.depends_on)
        if task.depends_on
        else "初始目标输入"
    )
    retry_note = f"（第 {attempt} 次尝试恢复完成）" if attempt > 1 else ""

    type_templates: dict[str, list[str]] = {
        "research": [
            f"基于{upstream_refs}完成背景与基准调研，识别出 3 项关键约束与行业通行做法。",
            f"核心发现：围绕「{goal[:26]}」，优先确保关键路径清晰与可验证指标对齐。",
            f"建议下游任务重点参考本阶段整理的事实清单与风险假设（置信度 {rng.randint(84, 95)}%）。",
        ],
        "code": [
            f"依据{upstream_refs}完成「{task.title}」模块设计与关键逻辑实现。",
            "结构要点：采用显式状态边界、幂等接口与超时熔断保护，降低级联故障概率。",
            f"验证摘要：覆盖核心正常路径与边界异常路径，关键操作预估 P95 开销约 {rng.randint(12, 48)}ms。",
        ],
        "analysis": [
            f"结合{upstream_refs}对「{task.title}」完成定量拆解与情景敏感性分析。",
            f"指标结论：基线方案达成率预估 {rng.randint(86, 96)}%，主要瓶颈集中在高负载与边界异常阶段。",
            "权衡建议：在质量与成本间优先保障关键路径稳定性，并预留可观测告警阈值。",
        ],
        "planning": [
            f"整合{upstream_refs}输出「{task.title}」的分阶段实施路线与依赖里程碑。",
            "阶段拆解：分为准备校验、核心执行、灰度验证与复盘固化四个可执行节拍。",
            "协同机制：明确上游交付物验收口径，避免下游阻塞与返工。",
        ],
        "writing": [
            f"汇总{upstream_refs}形成「{task.title}」的结构化交付文档。",
            "文档结构：包含执行摘要、关键实施方案、量化检查清单与风险应对条款。",
            "可读性校准：统一术语口径，确保面向执行方与评审方均可直接落地。",
        ],
        "review": [
            f"由 {agent.name} 对{upstream_refs}产出执行逐项一致性与覆盖度评审。",
            "核查结论：依赖链路数据前后一致，主要风险均已配套缓解与回退措施。",
            "最终建议：满足当前阶段准出要求，可进入聚合与综合评估阶段。",
        ],
    }

    bullets = type_templates.get(task.task_type, type_templates["analysis"])
    upstream_excerpt = ""
    if task.depends_on:
        referenced = []
        for dep_id in task.depends_on:
            text = upstream_outputs.get(dep_id, "")
            snippet = text.strip().splitlines()[0] if text.strip() else "已完成产出"
            referenced.append(f"  - 引用 {dep_id}：{snippet[:72]}")
        upstream_excerpt = "\n上游引用：\n" + "\n".join(referenced)

    return (
        f"【{task.title}】产出摘要{retry_note}\n"
        f"- 1. {bullets[0]}\n"
        f"- 2. {bullets[1]}\n"
        f"- 3. {bullets[2]}"
        f"{upstream_excerpt}"
    )


def _estimate_cost_usd(
    model: ModelSpec,
    prompt_tokens: int,
    completion_tokens: int,
) -> float:
    raw = (
        (prompt_tokens / 1000.0) * model.input_cost_per_1k_usd
        + (completion_tokens / 1000.0) * model.output_cost_per_1k_usd
    )
    return round(raw, 6)


async def execute_task(
    *,
    goal: str,
    task: TaskNode,
    agent: AgentSpec,
    model: ModelSpec,
    upstream_outputs: dict[str, str],
    config: RunConfig,
    attempt: int,
    on_token: callable | None = None,
) -> WorkerExecutionResult:
    """Execute a single task (Live OpenAI-compatible if configured, else Mock)."""
    seed_key = f"{config.seed}:{task.id}:{attempt}:{model.id}".encode("utf-8")
    rng = random.Random(int(hashlib.sha256(seed_key).hexdigest()[:16], 16))
    task_input = _build_task_input_summary(goal, task, upstream_outputs)

    # Check deterministic failure injection rules first
    for rule in config.failure_injection:
        if rule.task_id == task.id and rule.fail_on_attempt == attempt:
            # Brief delay so the UI & timestamps observe realistic execution before failing
            fail_delay_s = max(0.03, (120.0 / max(config.speed, 0.25)) / 1000.0)
            await asyncio.sleep(fail_delay_s)
            reason = rule.reason or f"触发失败注入（第 {attempt} 次尝试模拟上游超时/校验失败）"
            raise TaskExecutionError(reason, injected=True)

    started_at = time.perf_counter()
    fallback_log: str | None = None

    # Attempt live OpenAI-compatible call if an external model is selected and configured
    if model.requires_key and model.configured:
        system_prompt = (
            f"你是 {agent.name}（{agent.role}）。请用简洁专业中文完成子任务，"
            "使用 3-5 条要点直接给出可执行结果，不超过 280 字。"
        )
        llm_res = await call_openai_compatible(
            model,
            system_prompt=system_prompt,
            user_prompt=task_input,
            temperature=0.3,
            max_tokens=500,
        )
        if llm_res.ok and llm_res.content:
            prompt_tokens = llm_res.prompt_tokens or max(80, len(task_input) // 2)
            completion_tokens = llm_res.completion_tokens or max(
                60, len(llm_res.content) // 2
            )
            total_tokens = llm_res.total_tokens or (prompt_tokens + completion_tokens)
            cost_usd = _estimate_cost_usd(model, prompt_tokens, completion_tokens)
            chunks = [
                llm_res.content[i : i + 48]
                for i in range(0, len(llm_res.content), 48)
            ]
            if on_token is not None:
                for chunk in chunks[:3]:
                    await on_token(chunk)
            return WorkerExecutionResult(
                payload=TaskCompletedPayload(
                    input=task_input,
                    output=llm_res.content,
                    latency_ms=llm_res.latency_ms,
                    prompt_tokens=prompt_tokens,
                    completion_tokens=completion_tokens,
                    total_tokens=total_tokens,
                    cost_usd=cost_usd,
                    cost_is_estimate=True,
                    cost_note="按示例单价估算",
                    attempt=attempt,
                ),
                token_chunks=chunks[:3],
                used_live_llm=True,
                fallback_log=None,
            )
        fallback_log = llm_res.fallback_reason

    # Deterministic Mock execution with simulated latency scaled by config.speed
    complexity_ms = {"low": 220, "medium": 340, "high": 460}[task.complexity]
    speed_factor = max(0.55, 1.35 - (model.speed_score / 125.0))
    simulated_ms = int(complexity_ms * speed_factor + rng.randint(25, 90))
    sleep_seconds = max(0.05, (simulated_ms / max(config.speed, 0.25)) / 1000.0)

    output_text = _generate_mock_output(
        goal=goal,
        task=task,
        agent=agent,
        upstream_outputs=upstream_outputs,
        attempt=attempt,
        rng=rng,
    )

    # Emit two lightweight progress token chunks across the sleep interval
    mid = max(1, len(output_text) // 2)
    chunks = [output_text[:mid], output_text[mid:]]
    await asyncio.sleep(sleep_seconds * 0.5)
    if on_token is not None:
        await on_token(chunks[0])
    await asyncio.sleep(sleep_seconds * 0.5)
    if on_token is not None:
        await on_token(chunks[1])

    actual_ms = max(1, int((time.perf_counter() - started_at) * 1000))
    # Report deterministic latency at 1x or wall-clock latency
    reported_latency_ms = max(actual_ms, int(simulated_ms / max(config.speed, 0.25)))

    base_prompt = 120 + len(task_input) // 2 + len(task.depends_on) * 45
    base_completion = 110 + len(output_text) // 2 + rng.randint(15, 65)
    total_tokens = base_prompt + base_completion
    cost_usd = _estimate_cost_usd(model, base_prompt, base_completion)

    return WorkerExecutionResult(
        payload=TaskCompletedPayload(
            input=task_input,
            output=output_text,
            latency_ms=reported_latency_ms,
            prompt_tokens=base_prompt,
            completion_tokens=base_completion,
            total_tokens=total_tokens,
            cost_usd=cost_usd,
            cost_is_estimate=True,
            cost_note="按示例单价估算",
            attempt=attempt,
        ),
        token_chunks=chunks,
        used_live_llm=False,
        fallback_log=fallback_log,
    )
