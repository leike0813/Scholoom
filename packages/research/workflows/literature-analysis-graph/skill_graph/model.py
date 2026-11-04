from __future__ import annotations

import json
import os
import re
import time
from typing import Any

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import HumanMessage, SystemMessage


_SYSTEM_PROMPT = (
    "You are a literature-analysis stage model. Use only the source material and "
    "instructions in the current request, and support substantive claims with source "
    "excerpts, fields, or identifiers from that material. Return exactly one JSON object "
    "and no prose. Do not run or write code, call tools, read files, or access the network."
)
_JSON_FENCE = re.compile(r"\A```json[ \t]*\r?\n(.*?)\r?\n```\Z", re.DOTALL)
_USAGE_FIELDS = (
    ("inputTokens", "input_tokens"),
    ("outputTokens", "output_tokens"),
    ("totalTokens", "total_tokens"),
    ("cacheCreationInputTokens", "cache_creation_input_tokens"),
    ("cacheReadInputTokens", "cache_read_input_tokens"),
)


class JsonModel:
    def __init__(
        self,
        *,
        model: str,
        endpoint: str,
        credential_env: str,
        max_tokens: int = 16384,
        client: Any | None = None,
    ) -> None:
        self.model = model
        self.endpoint = endpoint
        self.credential_env = credential_env
        self.max_tokens = max_tokens
        self._client = client
        self.metrics: list[dict[str, Any]] = []

    def _get_client(self) -> Any:
        if self._client is None:
            self._client = ChatAnthropic(
                model=self.model,
                anthropic_api_url=self.endpoint,
                api_key=os.environ[self.credential_env],
                max_retries=0,
                max_tokens=self.max_tokens,
                timeout=180,
                thinking={"type": "adaptive"},
                output_config={"effort": "low"},
            )
        return self._client

    def generate(
        self,
        stage: str,
        instructions: str,
        context: dict[str, Any],
        config: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        messages = [
            SystemMessage(content=_SYSTEM_PROMPT),
            HumanMessage(
                content=json.dumps(
                    {"instructions": instructions, "context": context},
                    ensure_ascii=False,
                )
            ),
        ]
        started = time.perf_counter()
        try:
            response = self._get_client().invoke(messages, config=config)
        except Exception as exc:
            self._record_metric(stage, started, error_type=type(exc).__name__)
            raise

        self._record_metric(stage, started, response=response)
        if getattr(response, "response_metadata", {}).get("stop_reason") == "max_tokens":
            raise ValueError("model output reached its token limit before a complete payload")
        return _parse_json_response(response)

    def _record_metric(
        self,
        stage: str,
        started: float,
        *,
        response: Any | None = None,
        error_type: str | None = None,
    ) -> None:
        metric: dict[str, Any] = {
            "stage": stage,
            "model": self.model,
            "elapsedSeconds": round(time.perf_counter() - started, 3),
            "inputTokens": None,
            "outputTokens": None,
        }
        if response is not None:
            metric.update(_token_usage(response))
        if error_type is not None:
            metric["errorType"] = error_type
        self.metrics.append(metric)


def _response_text(response: Any) -> str:
    content = getattr(response, "content", "")
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        text_blocks = [
            block["text"]
            for block in content
            if isinstance(block, dict)
            and block.get("type") == "text"
            and isinstance(block.get("text"), str)
        ]
        return "\n".join(text_blocks).strip()
    return ""


def _parse_json_response(response: Any) -> dict[str, Any]:
    text = _response_text(response)
    fence = _JSON_FENCE.fullmatch(text)
    if fence is not None:
        text = fence.group(1)
    try:
        value = json.loads(text)
    except (json.JSONDecodeError, TypeError):
        raise ValueError("model response is not valid JSON") from None
    if not isinstance(value, dict):
        raise ValueError("model response must be a JSON object") from None
    return value


def _token_usage(response: Any) -> dict[str, int | float]:
    usage = getattr(response, "usage_metadata", None)
    if not isinstance(usage, dict):
        metadata = getattr(response, "response_metadata", None)
        candidate = metadata.get("usage") if isinstance(metadata, dict) else None
        usage = candidate if isinstance(candidate, dict) else {}

    result: dict[str, int | float] = {}
    for output_key, source_key in _USAGE_FIELDS:
        value = usage.get(source_key)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            result[output_key] = value
    return result
