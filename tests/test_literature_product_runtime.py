from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path


APP_ROOT = Path(__file__).resolve().parents[1] / "packages/research/workflows/literature-analysis-graph"
sys.path.insert(0, str(APP_ROOT))


def _bridge(cwd: Path, request: dict) -> dict:
    completed = subprocess.run(
        [sys.executable, "-B", "-m", "skill_graph.product_runtime"],
        cwd=cwd,
        env={**os.environ, "PYTHONPATH": str(APP_ROOT)},
        input=json.dumps(request),
        text=True,
        capture_output=True,
        check=False,
    )
    assert completed.returncode == 0, completed.stderr
    return json.loads(completed.stdout)


def test_score_only_bridge_uses_the_actual_runtime_and_returns_only_the_score(tmp_path):
    source = tmp_path / "source.txt"
    source.write_text("# Synthetic paper\nWe describe a synthetic method with no evaluation.\n", encoding="utf-8")
    analysis = tmp_path / "analysis"
    analysis.mkdir()

    initialized = _bridge(
        analysis,
        {"command": "initialize", "source_path": str(source), "language": "en-US", "score_only": True},
    )
    assert initialized["nextAction"] == "persist_literature_score"
    db_path = analysis / ".literature_analysis_tmp" / "literature_analysis.db"
    original_db = db_path.read_bytes()

    repeated = _bridge(analysis, {"command": "initialize", "source_path": str(source)})
    assert repeated["response"]["error"]["code"] == "analysis_already_initialized"
    assert db_path.read_bytes() == original_db

    prepared = _bridge(analysis, {"command": "prepare"})
    assert prepared["nextAction"] == "persist_literature_score"
    assert len(prepared["requests"]) == 1
    form = prepared["requests"][0]["context"]["files"]["scoring_review_draft_path"]
    edits = {
        "selected_paper_type": form["paper_type_choices"][0]["paper_type"],
        "paper_type_reason": "Controlled fixture for score-only execution.",
        "dimension_reviews": [
            {"dimension_key": item["dimension_key"], "confidence": 0.5, "summary": "Limited synthetic evidence."}
            for item in form["dimension_reviews"]
        ],
        "criterion_reviews": [
            {
                "criterion_key": item["criterion_key"],
                "applicable": True,
                "score": 0,
                "reason": "The synthetic source provides no evidence for this criterion.",
                "evidence_quotes": [],
            }
            for item in form["criterion_reviews"]
        ],
    }

    submitted = _bridge(analysis, {"command": "submit", "payload": {"drafts": [edits]}})
    assert submitted["nextAction"] == "completed", submitted
    assert not submitted["response"]["error"], submitted

    completed = _bridge(analysis, {"command": "artifacts"})
    assert completed["nextAction"] == "completed"
    assert [(item["role"], item["filename"]) for item in completed["artifacts"]] == [
        ("score", "literature_score.json")
    ]
    score = json.loads(completed["artifacts"][0]["content"])
    assert score["schema"] == "literature_score.v1"
    assert not (analysis / "product_prepared.json").exists()


def test_reference_submit_rejects_a_key_from_another_batch_before_writing_the_db(tmp_path, monkeypatch):
    import skill_graph.product_runtime as module

    analysis = tmp_path / "analysis"
    db_path = analysis / ".literature_analysis_tmp" / "literature_analysis.db"
    batch_path = analysis / ".literature_analysis_tmp" / "agent_work" / "reference_core" / "batch.json"
    db_path.parent.mkdir(parents=True)
    batch_path.parent.mkdir(parents=True)
    db_path.write_text("untouched", encoding="utf-8")
    batch = {
        "reference_review_packages": [
            {
                "reference_key": "reference-a",
                "allowed_parse_patterns": ["authors_year"],
                "parse_candidates": [],
            }
        ]
    }
    batch_path.write_text(json.dumps(batch), encoding="utf-8")

    class FakeRuntime:
        calls: list[str] = []

        def __init__(self, working_dir):
            self.working_dir = working_dir

        def inputs(self, db_path):
            return {"language": "en-US"}

        def reference_context(self, db_path):
            return {
                "next_action": "persist_references",
                "requires_split_review": False,
                "split_review_package_count": 1,
                "reference_core_batch_paths": [str(batch_path)],
            }

        def call(self, *args, **kwargs):
            self.calls.append(str(args[0]) if args else "unknown")
            raise AssertionError("boundary rejection must happen before runtime submission")

    monkeypatch.setattr(module, "Runtime", FakeRuntime)
    prepared = module.execute(
        {"command": "prepare", "stage": "persist_references", "language": "en-US"},
        analysis,
    )
    assert prepared["nextAction"] == "persist_references"
    assert len(prepared["requests"]) == 1

    rejected = module.execute(
        {
            "command": "submit",
            "stage": "persist_references",
            "payload": {
                "drafts": [
                    {
                        "reference_reviews": [
                            {
                                "reference_key": "reference-b",
                                "selected_parse_pattern": "authors_year",
                                "authors": ["Outside Author"],
                                "title": "Outside the assigned batch",
                                "publication_year": 2024,
                                "review_notes": "Synthetic boundary check.",
                            }
                        ]
                    }
                ]
            },
        },
        analysis,
    )
    assert rejected["response"]["error"]["code"] == "draft_key_outside_batch"
    assert FakeRuntime.calls == []
    assert db_path.read_text(encoding="utf-8") == "untouched"


def test_rejected_plan_can_prepare_a_correction_without_replaying_the_submission(tmp_path):
    source = tmp_path / "paper.txt"
    source.write_text("# Synthetic paper\nA synthetic method without evaluation.\n", encoding="utf-8")
    analysis = tmp_path / "analysis"
    analysis.mkdir()
    initialized = _bridge(analysis, {"command": "initialize", "source_path": str(source)})
    assert initialized["nextAction"] == "persist_analysis_plan"
    assert _bridge(analysis, {"command": "prepare"})["requests"]
    rejected = _bridge(analysis, {"command": "submit", "payload": {"drafts": [{}]}})
    assert rejected["response"]["error"]
    prepared = _bridge(analysis, {"command": "prepare", "stage": "persist_analysis_plan"})
    assert not prepared["response"]["error"]
    assert prepared["requests"][0]["context"]["previous_error"]


def test_finalize_prepare_renders_through_the_source_without_semantic_requests(tmp_path, monkeypatch):
    import skill_graph.product_runtime as module

    analysis = tmp_path / "analysis"
    db_path = analysis / ".literature_analysis_tmp" / "literature_analysis.db"
    db_path.parent.mkdir(parents=True)
    db_path.write_text("runtime", encoding="utf-8")

    class FinalizeRuntime:
        def __init__(self, working_dir):
            self.working_dir = working_dir

        def inputs(self, db_path):
            return {}

        def call(self, action, **kwargs):
            assert action == "finalize_outputs"
            assert "payload" not in kwargs
            return {"literature_score_path": "", "error": {}}

    monkeypatch.setattr(module, "Runtime", FinalizeRuntime)
    finalized = module.execute({"command": "prepare", "stage": "finalize_outputs"}, analysis)
    assert finalized["nextAction"] == "completed"
    assert finalized["requests"] == []
