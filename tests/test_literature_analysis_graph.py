from __future__ import annotations

import json
import sys
from pathlib import Path
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packages/research/workflows/literature-analysis-graph"))

from skill_graph.graph import fill_reference_draft, make_graph


@pytest.mark.parametrize("reuse", [True, False])
def test_reference_author_selection_keeps_candidate_boundaries_and_explicit_semantic_corrections(reuse):
    batch = {"reference_review_packages": [{"reference_key": "reference-a", "parse_candidates": [{"selected_parse_pattern": "authors_year", "authors_hint": ["First A, Second B"]}]}]}
    draft = {"reference_reviews": [{"reference_key": "reference-a", "selected_parse_pattern": "authors_year", "reuse_prepared_authors": reuse, **({} if reuse else {"authors": ["Missing First A", "Second B"]})}]}
    result = fill_reference_draft(batch, draft)
    assert result["reference_reviews"][0]["authors"] == (["First A, Second B"] if reuse else ["Missing First A", "Second B"])
    assert "reuse_prepared_authors" not in result["reference_reviews"][0]
    assert draft["reference_reviews"][0]["reuse_prepared_authors"] is reuse


def test_reference_author_selection_rejects_a_candidate_outside_its_package():
    batch = {"reference_review_packages": [{"reference_key": "reference-a", "parse_candidates": []}]}
    with pytest.raises(ValueError):
        fill_reference_draft(batch, {"reference_reviews": [{"reference_key": "reference-a", "selected_parse_pattern": "unavailable", "reuse_prepared_authors": True}]})


class ScoringModel:
    metrics = []

    def __init__(self):
        self.stages = []

    def generate(self, stage, instructions, context, config=None):
        self.stages.append(stage)
        assert stage == "persist_literature_score"
        form = context["files"]["scoring_review_draft_path"]
        return {
            "selected_paper_type": form["paper_type_choices"][0]["paper_type"],
            "paper_type_reason": "Controlled fixture for scoring execution.",
            "dimension_reviews": [{"dimension_key": d["dimension_key"], "confidence": 0.5, "summary": "Limited synthetic evidence."} for d in form["dimension_reviews"]],
            "criterion_reviews": [{"criterion_key": c["criterion_key"], "applicable": True, "score": 0, "reason": "The synthetic source provides no evidence for this criterion.", "evidence_quotes": []} for c in form["criterion_reviews"]],
        }


def test_score_only_uses_actual_runtime_and_generates_only_the_score(tmp_path):
    source = tmp_path / "source.txt"
    source.write_text("# Synthetic paper\nWe describe a synthetic method with no evaluation.\n", encoding="utf-8")
    model = ScoringModel()
    config = {"configurable": {"working_dir": str(tmp_path / "run"), "model": "controlled-fixture"}}
    graph = make_graph(config, model=model)
    state = graph.invoke({"source_path": str(source), "language": "en-US", "score_only": True}, config)
    result = state["result"]
    assert not result["error"], result
    assert model.stages == ["persist_literature_score"]
    score = json.loads(Path(result["literature_score_path"]).read_text())
    assert score["schema"] == "literature_score.v1"
    assert result["digest_path"] == result["references_path"] == result["citation_analysis_path"] == ""
    resumed = make_graph(config, model=model).invoke({"db_path": state["db_path"], "repair_action": "finalize_outputs"}, config)
    assert resumed["result"] == result
    assert model.stages == ["persist_literature_score"]


def test_missing_source_stops_before_model_and_preserves_failure_shape(tmp_path):
    model = ScoringModel()
    config = {"configurable": {"working_dir": str(tmp_path / "run")}}
    state = make_graph(config, model=model).invoke({"source_path": str(tmp_path / "missing.md"), "language": "zh-CN"}, config)
    result = state["result"]
    assert result["error"]["code"] in ("FILE_NOT_FOUND", "normalize_source_failed")
    assert not result["digest_path"] and not result["literature_score_path"]
    assert model.stages == []


@pytest.mark.parametrize("resume_from_core", [False, True])
def test_reference_split_core_and_metadata_consume_submission_context_without_reprepare(tmp_path, monkeypatch, resume_from_core):
    import skill_graph.graph as module

    work = tmp_path / "agent_work"
    work.mkdir()
    core = work / "core.json"
    metadata = work / "metadata.json"
    core.write_text(json.dumps({"reference_review_packages": [{"reference_key": "ref-a"}]}))
    metadata.write_text(json.dumps({"metadata_evidence_packages": [{"reference_key": "ref-a"}]}))
    submissions = []

    class ReferenceRuntime:
        def __init__(self, working_dir):
            self.prepares = 0

        def inputs(self, db_path):
            return {"language": "en-US"}

        def reference_context(self, db_path):
            return {"next_action": "persist_references", "requires_split_review": False, "split_review_package_count": 1, "reference_core_batch_paths": [str(core)]} if resume_from_core else None

        def context(self, db_path, prepared):
            return {"runtime_inputs": self.inputs(db_path)}

        def call(self, action, *, payload=None, **kwargs):
            if action == "status":
                return {"next_action": "persist_references"}
            assert action == "persist_references"
            if payload is None:
                self.prepares += 1
                assert self.prepares == 1, "Preparing again would reset accepted split review"
                return {"requires_split_review": True, "split_review_package_count": 1}
            submissions.append(payload)
            if "split_reviews" in payload:
                return {"next_action": "persist_references", "requires_split_review": False, "split_review_package_count": 1, "reference_core_batch_paths": [str(core)]}
            if "reference_reviews" in payload:
                return {"next_action": "persist_references", "metadata_evidence_batch_paths": [str(metadata)]}
            return {"next_action": "completed"}

        def result(self, db_path):
            return {"error": None, "references_path": "controlled-reference-result"}

    class ReferenceModel:
        metrics = []

        def generate(self, stage, instructions, context, config=None):
            if stage.endswith(":split_review"):
                return {"split_reviews": [{"block_key": "block-a", "action": "retain"}]}
            field = "reference_reviews" if stage.endswith(":reference_reviews") else "metadata_evidence_reviews"
            package = "reference_review_packages" if field == "reference_reviews" else "metadata_evidence_packages"
            assert {p["reference_key"] for p in context["batch"][package]} == {"ref-a"}
            assert "normalized_source" not in context
            return {field: [{"reference_key": "ref-a"}]}

    monkeypatch.setattr(module, "Runtime", ReferenceRuntime)
    config = {"recursion_limit": 10, "configurable": {"working_dir": str(tmp_path)}}
    state = make_graph(config, model=ReferenceModel()).invoke({"db_path": str(tmp_path / "runtime.db")}, config)
    assert state["result"]["error"] is None
    assert [next(iter(payload)) for payload in submissions] == (["reference_reviews", "metadata_evidence_reviews"] if resume_from_core else ["split_reviews", "reference_reviews", "metadata_evidence_reviews"])


def test_reference_context_survives_new_adapter_and_rejected_submission(tmp_path, monkeypatch):
    from types import SimpleNamespace
    import skill_graph.runtime as module

    accepted = {"next_action": "persist_references", "requires_split_review": False, "metadata_evidence_batch_paths": ["assigned-batch.json"]}
    rejected = {"error": {"code": "references_stage_failed"}}
    responses = iter([accepted, rejected])
    monkeypatch.setattr(module.subprocess, "run", lambda *args, **kwargs: SimpleNamespace(returncode=0, stdout=json.dumps(next(responses))))
    db_path = str(tmp_path / "runtime.db")
    runtime = module.Runtime(str(tmp_path))
    runtime.call("persist_references", db_path=db_path)
    runtime.call("persist_references", db_path=db_path, payload={"metadata_evidence_reviews": []})
    assert module.Runtime(str(tmp_path)).reference_context(db_path) == accepted
