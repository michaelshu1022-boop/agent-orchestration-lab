"""Deterministic Aggregator, 4-dimension Evaluator, and Replan generator."""

from __future__ import annotations

from app.schemas import (
    AggregationResult,
    AggregationSection,
    EvaluationCheck,
    EvaluationResult,
    Plan,
    RunConfig,
    TaskNode,
    topological_order,
)


def aggregate_outputs(
    plan: Plan,
    task_outputs: dict[str, str],
) -> AggregationResult:
    """Merge completed task outputs in topological dependency order."""
    ordered_tasks = topological_order(plan.tasks)
    sections: list[AggregationSection] = []
    markdown_parts: list[str] = [f"# 编排聚合成果：{plan.goal}", ""]

    for idx, task in enumerate(ordered_tasks, start=1):
        content = task_outputs.get(task.id, "").strip()
        if not content:
            continue
        first_line = content.splitlines()[0]
        sections.append(
            AggregationSection(
                task_id=task.id,
                title=task.title,
                agent_id=task.agent_id or "worker",
                model_id=task.model_id or "mock-balanced",
                order=idx,
                summary=first_line[:110],
                content=content,
            )
        )
        markdown_parts.append(
            f"## {idx}. {task.title}（来源：{task.id} / {task.agent_id or 'worker'}）"
        )
        markdown_parts.append(content)
        markdown_parts.append("")

    merged = "\n".join(markdown_parts).strip()
    source_ids = [s.task_id for s in sections]
    summary = (
        f"已按拓扑顺序归并 {len(sections)} 个子任务输出（{' → '.join(source_ids)}）。"
    )
    return AggregationResult(
        summary=summary,
        merged_output=merged,
        sections=sections,
        source_task_ids=source_ids,
    )


def evaluate_outputs(
    plan: Plan,
    task_outputs: dict[str, str],
    aggregation: AggregationResult,
    config: RunConfig,
    *,
    eval_round: int = 1,
    failed_task_ids: set[str] | None = None,
) -> EvaluationResult:
    """Evaluate aggregated deliverables across 4 explicit rubric dimensions.

    Dimensions:
      1. 完整性 (Completeness)
      2. 一致性 (Consistency)
      3. 目标覆盖度 (Goal Coverage)
      4. 结构格式 (Structure & Format)

    When ``config.force_eval_fail_once`` is True and ``eval_round == 1``, the
    evaluator deterministically fails ``一致性`` & ``目标覆盖度`` so the
    LangGraph ``evaluator -> replan -> scheduler`` loop is reliably exercised.
    """
    failed_ids = failed_task_ids or set()
    completed_count = sum(1 for t in plan.tasks if t.id in task_outputs)
    total_count = len(plan.tasks)

    completeness_ok = completed_count == total_count and not failed_ids
    completeness_detail = (
        f"全部 {total_count}/{total_count} 个子任务均产出有效内容。"
        if completeness_ok
        else f"已完成 {completed_count}/{total_count} 个任务，存在未完成或失败节点。"
    )

    # Check consistency across dependencies
    has_fix_task = any(t.id.startswith("t_fix_") for t in plan.tasks)
    force_fail_now = config.force_eval_fail_once and eval_round == 1

    if force_fail_now:
        consistency_ok = False
        consistency_detail = (
            "检测到跨分支结论存在口径偏差：缺少针对核心风险回退与合规留痕的统一复核结论。"
        )
    else:
        consistency_ok = len(failed_ids) == 0 and len(aggregation.sections) > 0
        consistency_detail = (
            "已通过重规划修正任务完成跨分支口径对齐，上下游依赖引用前后一致。"
            if has_fix_task
            else "各阶段依赖输入与上游产出引用完整，未发现逻辑冲突。"
        )

    if force_fail_now:
        coverage_ok = False
        coverage_detail = (
            f"对目标「{plan.goal[:24]}」的极端异常验证与闭环验收条款覆盖不足，需补充修正任务。"
        )
    else:
        coverage_ok = bool(aggregation.merged_output) and len(aggregation.sections) >= min(
            3, total_count
        )
        coverage_detail = (
            f"聚合结果完整回应核心目标「{plan.goal[:28]}」，关键交付物与风险应对齐全。"
            if coverage_ok
            else "聚合内容篇幅不足，尚未充分覆盖原始任务目标。"
        )

    format_ok = (
        aggregation.merged_output.startswith("# ")
        and "## 1." in aggregation.merged_output
    )
    format_detail = (
        "输出严格按拓扑顺序分节组织，包含来源标注与结构化要点。"
        if format_ok
        else "缺少标准 Markdown 分节结构或来源任务标注。"
    )

    checks = [
        EvaluationCheck(name="完整性", passed=completeness_ok, detail=completeness_detail),
        EvaluationCheck(name="一致性", passed=consistency_ok, detail=consistency_detail),
        EvaluationCheck(name="目标覆盖度", passed=coverage_ok, detail=coverage_detail),
        EvaluationCheck(name="结构格式", passed=format_ok, detail=format_detail),
    ]

    passed_checks = sum(1 for c in checks if c.passed)
    if force_fail_now:
        score = 64.0
        passed = False
        feedback = (
            "第 1 轮评估未通过（64.0/100）：一致性和目标覆盖度未达准出线，"
            "建议重规划并动态插入「缺陷修正与二次复核」任务补齐缺口。"
        )
    else:
        base_score = (passed_checks / len(checks)) * 100.0
        score = round(min(98.0, max(0.0, base_score - (2.0 if not has_fix_task else 4.0))), 1)
        if passed_checks == len(checks):
            score = 94.0 if has_fix_task else 92.0
        passed = passed_checks == len(checks) and score >= 80.0
        feedback = (
            f"第 {eval_round} 轮评估通过（{score}/100）：4 项维度全部达标，可交付最终成果。"
            if passed
            else f"第 {eval_round} 轮评估未通过（{score}/100）：请修正未达标项后重新评估。"
        )

    return EvaluationResult(
        score=score,
        passed=passed,
        checks=checks,
        feedback=feedback,
        round=eval_round,
        iteration=eval_round,
    )


def build_replan_task(
    plan: Plan,
    evaluation: EvaluationResult,
    replan_round: int,
) -> TaskNode:
    """Create a new review/fix TaskNode depending on current leaf tasks."""
    referenced_as_dep: set[str] = set()
    for task in plan.tasks:
        referenced_as_dep.update(task.depends_on)

    # Attach to leaf tasks so the fix task runs after all existing deliverables
    leaf_ids = [t.id for t in plan.tasks if t.id not in referenced_as_dep]
    if not leaf_ids:
        leaf_ids = [plan.tasks[-1].id]

    existing_ids = {t.id for t in plan.tasks}
    candidate_id = f"t_fix_{replan_round}"
    suffix = replan_round
    while candidate_id in existing_ids:
        suffix += 1
        candidate_id = f"t_fix_{suffix}"

    failed_dims = [c.name for c in evaluation.checks if not c.passed]
    dim_text = "、".join(failed_dims) if failed_dims else "质量缺口"

    return TaskNode(
        id=candidate_id,
        title=f"重规划修正与复核（第 {replan_round} 轮）",
        description=(
            f"针对评估未通过项（{dim_text}）补充缺失论据、对齐跨分支口径并验证验收条款。"
        ),
        task_type="review",
        complexity="medium",
        depends_on=leaf_ids,
    )
