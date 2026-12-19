"""Async OpenAI-compatible HTTP client with automatic Mock fallback.

Calls external providers (OpenRouter, Groq, Google Gemini OpenAI-compat) only
when an API key is configured in backend environment variables. Any missing
key, network error, timeout, or non-2xx response cleanly falls back to Mock
with a structured Chinese diagnostic message for the runtime log.
"""

from __future__ import annotations

import time
from dataclasses import dataclass

import httpx

from app.providers.registry import get_api_key_for_model
from app.schemas import ModelSpec


@dataclass(frozen=True)
class LlmCallResult:
    """Normalized response from an OpenAI-compatible chat completion call."""

    ok: bool
    used_fallback: bool
    content: str = ""
    latency_ms: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    fallback_reason: str | None = None


async def call_openai_compatible(
    model: ModelSpec,
    system_prompt: str,
    user_prompt: str,
    *,
    temperature: float = 0.2,
    max_tokens: int = 900,
    timeout_seconds: float = 25.0,
) -> LlmCallResult:
    """Execute an OpenAI-compatible ``/chat/completions`` request."""
    if not model.requires_key or model.provider == "mock":
        return LlmCallResult(
            ok=False,
            used_fallback=True,
            fallback_reason="当前模型为确定性 Mock 模型，直接使用本地模拟执行。",
        )

    api_key = get_api_key_for_model(model)
    if not api_key:
        env_label = model.env_key or "API_KEY"
        return LlmCallResult(
            ok=False,
            used_fallback=True,
            fallback_reason=(
                f"未检测到环境变量 {env_label}，模型 {model.id} 自动回退至 Mock 执行。"
            ),
        )

    if not model.base_url or not model.api_model:
        return LlmCallResult(
            ok=False,
            used_fallback=True,
            fallback_reason=f"模型 {model.id} 缺少端点或模型名配置，已回退至 Mock 执行。",
        )

    endpoint = f"{model.base_url.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    if model.provider == "openrouter":
        headers["HTTP-Referer"] = "https://agent-orchestration-lab.local"
        headers["X-Title"] = "Agent Orchestration Lab"

    body = {
        "model": model.api_model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": temperature,
        "max_tokens": max_tokens,
    }

    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            response = await client.post(endpoint, headers=headers, json=body)
        elapsed_ms = int((time.perf_counter() - started) * 1000)

        if response.status_code >= 400:
            return LlmCallResult(
                ok=False,
                used_fallback=True,
                latency_ms=elapsed_ms,
                fallback_reason=(
                    f"提供方 {model.provider} 返回 HTTP {response.status_code}，"
                    f"模型 {model.id} 已自动回退至 Mock 执行。"
                ),
            )

        data = response.json()
        choices = data.get("choices") or []
        if not choices:
            return LlmCallResult(
                ok=False,
                used_fallback=True,
                latency_ms=elapsed_ms,
                fallback_reason=(
                    f"提供方 {model.provider} 返回空 choices，已自动回退至 Mock 执行。"
                ),
            )

        content = str(choices[0].get("message", {}).get("content", "")).strip()
        usage = data.get("usage") or {}
        prompt_tokens = int(usage.get("prompt_tokens", 0) or 0)
        completion_tokens = int(usage.get("completion_tokens", 0) or 0)
        total_tokens = int(
            usage.get("total_tokens", prompt_tokens + completion_tokens) or 0
        )

        return LlmCallResult(
            ok=True,
            used_fallback=False,
            content=content,
            latency_ms=elapsed_ms,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
        )
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        return LlmCallResult(
            ok=False,
            used_fallback=True,
            latency_ms=elapsed_ms,
            fallback_reason=(
                f"调用 {model.provider} ({model.id}) 失败（{type(exc).__name__}），"
                "已自动回退至 Mock 执行。"
            ),
        )
