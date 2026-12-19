"""Export shared/protocol.schema.json and real-engine example event streams."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

from pydantic import BaseModel

from app.graph.workflow import OrchestrationRunner
from app.mock.presets import get_presets
from app.schemas import (
    AgentSpec,
    AggregationResult,
    DecomposeRequest,
    EvaluationResult,
    FailureInjection,
    HealthResponse,
    ModelSpec,
    Plan,
    PresetScenario,
    RunConfig,
    RunEvent,
    TaskCompletedPayload,
    TaskNode,
    WsCommand,
)


class ProtocolBundle(BaseModel):
    """Root bundle exposing every shared protocol type in one JSON Schema."""

    plan: Plan
    task_node: TaskNode
    agent_spec: AgentSpec
    model_spec: ModelSpec
    failure_injection: FailureInjection
    run_config: RunConfig
    run_event: RunEvent
    task_completed_payload: TaskCompletedPayload
    aggregation_result: AggregationResult
    evaluation_result: EvaluationResult
    ws_command: WsCommand
    decompose_request: DecomposeRequest
    health_response: HealthResponse
    preset_scenario: PresetScenario


async def _run_and_dump(
    preset_id: str,
    output_path: Path,
    *,
    run_id: str,
) -> int:
    presets = {p.id: p for p in get_presets()}
    preset = presets[preset_id]
    config = RunConfig(
        routing_policy=preset.recommended_policy,
        speed=10.0,
        seed=preset.seed,
        failure_injection=preset.failure_injection,
        max_retries=2,
        force_eval_fail_once=preset.force_eval_fail_once,
        max_replans=1,
    )
    runner = OrchestrationRunner(plan=preset.plan, config=config, run_id=run_id)
    await runner.run()

    output_path.parent.mkdir(parents=True, exist_ok=True)
    lines = [
        json.dumps(ev.model_dump(mode="json"), ensure_ascii=False)
        for ev in runner.events
    ]
    output_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return len(runner.events)


def export_all() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    shared_dir = repo_root / "shared"
    shared_dir.mkdir(parents=True, exist_ok=True)

    schema = ProtocolBundle.model_json_schema(mode="serialization")
    schema["$schema"] = "https://json-schema.org/draft/2020-12/schema"
    schema["title"] = "Agent Orchestration Lab Protocol Schema"
    schema_path = shared_dir / "protocol.schema.json"
    schema_path.write_text(
        json.dumps(schema, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    normal_count = asyncio.run(
        _run_and_dump(
            "product-launch",
            shared_dir / "examples" / "normal_run.jsonl",
            run_id="run_example_normal",
        )
    )
    replan_count = asyncio.run(
        _run_and_dump(
            "eval-replan-demo",
            shared_dir / "examples" / "replan_run.jsonl",
            run_id="run_example_replan",
        )
    )
    print(
        f"Exported {schema_path}, normal_run.jsonl ({normal_count} events), "
        f"replan_run.jsonl ({replan_count} events)"
    )


if __name__ == "__main__":
    export_all()
