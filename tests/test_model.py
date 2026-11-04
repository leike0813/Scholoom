from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import pytest
from langchain_core.messages import AIMessage


sys.path.insert(0, str(Path(__file__).parents[1] / "packages/research/workflows/literature-analysis-graph"))

from skill_graph.model import JsonModel  # noqa: E402


class StaticClient:
    def __init__(self, response: AIMessage) -> None:
        self.response = response
        self.calls: list[tuple[list[Any], dict[str, Any] | None]] = []

    def invoke(self, messages: list[Any], config: dict[str, Any] | None = None) -> AIMessage:
        self.calls.append((messages, config))
        return self.response


def make_model(client: StaticClient) -> JsonModel:
    return JsonModel(
        model="MiniMax-M3.1-Flash",
        endpoint="https://example.invalid/anthropic",
        credential_env="MINIMAX_CN_API_KEY",
        client=client,
    )


def test_extracts_only_text_json_and_records_metrics() -> None:
    client = StaticClient(
        AIMessage(
            content=[
                {"type": "thinking", "thinking": '{"source": "not output"}'},
                {"type": "text", "text": '{"source": "paper", "claim": "supported"}'},
            ],
            usage_metadata={"input_tokens": 12, "output_tokens": 5, "total_tokens": 17},
        )
    )
    model = make_model(client)
    config = {"run_name": "score"}

    result = model.generate("score", "Use the supplied excerpt.", {"excerpt": "Text."}, config)

    assert result == {"source": "paper", "claim": "supported"}
    assert client.calls[0][1] is config
    assert model.metrics == [
        {
            "stage": "score",
            "model": "MiniMax-M3.1-Flash",
            "elapsedSeconds": model.metrics[0]["elapsedSeconds"],
            "inputTokens": 12,
            "outputTokens": 5,
            "totalTokens": 17,
        }
    ]
    payload = json.loads(client.calls[0][0][1].content)
    assert payload == {"instructions": "Use the supplied excerpt.", "context": {"excerpt": "Text."}}


def test_accepts_one_json_fence() -> None:
    client = StaticClient(AIMessage(content='```json\n{"verdict": "ok"}\n```'))

    assert make_model(client).generate("review", "Review it.", {}) == {"verdict": "ok"}


def test_rejects_non_object_json_without_echoing_response() -> None:
    secret_text = '["do not expose this"]'
    client = StaticClient(AIMessage(content=[{"type": "text", "text": secret_text}]))

    with pytest.raises(ValueError, match="JSON object") as raised:
        make_model(client).generate("review", "Review it.", {})

    assert secret_text not in str(raised.value)


def test_invalid_json_is_not_retried() -> None:
    client = StaticClient(AIMessage(content='{"unfinished":'))

    with pytest.raises(ValueError, match="not valid JSON"):
        make_model(client).generate("digest", "Summarize.", {})

    assert len(client.calls) == 1
