"""Fixed source stages surround local, source-grounded semantic decisions."""
from __future__ import annotations

import asyncio
import json
from copy import deepcopy
from pathlib import Path
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langchain_core.runnables import RunnableConfig

from skill_graph.model import JsonModel
from skill_graph.runtime import Runtime, SOURCE
from skill_graph.node_contract import GUIDANCE, STAGES, fill_reference_draft, fill_scoring_draft


class State(TypedDict, total=False):
    source_path: str
    language: str
    score_only: bool
    identifier: str
    db_path: str
    repair_action: str
    action: str
    response: dict
    result: dict
    failed: bool
    last_payload: dict
    previous_error: dict
    reference_context: dict
    metrics: list[dict]


BATCHES = (
    ("reference_core_batch_paths", "reference_reviews", "reference_key"),
    ("metadata_evidence_batch_paths", "metadata_evidence_reviews", "reference_key"),
    ("citation_batch_paths", "citation_semantic_reviews", "citation_work_key"),
)

def make_graph(config: RunnableConfig | None = None, *, model=None, checkpointer=None):
    options = (config or {}).get("configurable", {})
    working_dir = options.get("working_dir", str(Path.cwd()))
    runtime = Runtime(working_dir)
    model_id = options.get("model")
    endpoint = options.get("endpoint")
    credential_env = options.get("credential_env")
    semantic = model

    def next_action(response, db_path):
        action = response.get("next_action")
        if action not in (*STAGES, "completed"):
            action = runtime.call("status", db_path=db_path).get("next_action")
        if action not in (*STAGES, "completed"):
            raise ValueError("Source runtime returned an unsupported action")
        return action

    def generate(stage, instructions, context, run_config):
        nonlocal semantic
        if semantic is None:
            if not all((model_id, endpoint, credential_env)):
                raise ValueError("model, endpoint and credential_env must be explicitly configured")
            semantic = JsonModel(model=model_id, endpoint=endpoint, credential_env=credential_env, max_tokens=options.get("max_tokens", 16384))
        return semantic.generate(stage, instructions, context, config=run_config)

    def fail(state, error):
        return {"failed": True, "result": runtime.failure(error, state.get("db_path", ""), model_id or ""), "metrics": getattr(semantic, "metrics", [])}

    def initialize(state: State):
        try:
            if state.get("db_path"):
                inputs = runtime.inputs(state["db_path"])
                for key in ("source_path", "language", "identifier"):
                    if key in state and str(state[key]) != inputs.get(key, ""):
                        raise ValueError(f"Persisted {key} cannot be changed on resume")
                if "score_only" in state and str(state["score_only"]).lower() != inputs.get("score_only", "false"):
                    raise ValueError("Persisted score_only cannot be changed on resume")
                response = runtime.call("status", db_path=state["db_path"])
                action = state.get("repair_action") or response.get("next_action")
                reference_context = state.get("reference_context") or (runtime.reference_context(state["db_path"]) if action == "persist_references" else None)
                return {"action": action or "completed", "response": response, "previous_error": state.get("response", {}).get("error", {}), "failed": False, "result": {}, **({"reference_context": reference_context} if reference_context else {})}
            args = ["--source-path", str(Path(state["source_path"]).resolve()), "--language", state.get("language", "zh-CN"), "--working-dir", working_dir]
            if model_id:
                args += ["--model", model_id]
            if state.get("identifier"):
                args += ["--identifier", state["identifier"]]
            if state.get("score_only"):
                args += ["--score-only"]
            if (Path(working_dir) / ".literature_analysis_tmp" / "literature_analysis.db").exists():
                raise ValueError("Existing runtime requires explicit db_path resume; use a new working directory for a new analysis")
            response = runtime.call("init_runtime", arguments=args)
            update = {"db_path": response.get("db_path", ""), "response": response, "action": response.get("next_action", ""), "failed": False}
            if response.get("error"):
                update.update(fail({**state, **update}, response["error"]))
            return update
        except Exception as error:
            return fail(state, {"code": "graph_initialization_failed", "message": str(error)})

    def stage_node(action):
        def execute(state: State, config: RunnableConfig):
            db_path = state["db_path"]
            try:
                prepared = state.get("reference_context") if action == "persist_references" else None
                if not prepared:
                    prepared = runtime.call(action, db_path=db_path) if action in ("persist_literature_score", "persist_references", "persist_citation_analysis", "finalize_outputs") else {}
                if prepared.get("error"):
                    return {**fail(state, prepared["error"]), "response": prepared}
                if action == "finalize_outputs" or prepared.get("next_action") == "completed":
                    return {"response": prepared, "action": "completed", "result": runtime.result(db_path) or prepared, "metrics": getattr(semantic, "metrics", [])}
                if prepared.get("next_action") in STAGES and prepared["next_action"] != action:
                    return {"response": prepared, "action": prepared["next_action"]}
                instructions = (SOURCE / "references" / GUIDANCE[action]).read_text(encoding="utf-8")
                context = runtime.context(db_path, prepared)
                context["previous_error"] = state.get("previous_error") or state.get("response", {}).get("error")
                context["previous_payload"] = state.get("last_payload")
                payload = None
                if action == "persist_references" and prepared.get("requires_split_review", prepared.get("split_review_package_count", 0)):
                    payload = generate(action + ":split_review", instructions + "\nReview the runtime split_review_packages before core review. Return only {split_reviews:[{block_key,action,corrected_reference_texts?,review_notes?}]}, using each package's allowed_actions and preserving the full original reference evidence. Do not submit core or metadata reviews in this round. If current boundaries are correct, use the package's retain/accept action. Boundary changes must preserve source tokens and are validated by the runtime.", context, config)
                if action == "persist_literature_score":
                    previous_error = context.get("previous_error") or {}
                    details = previous_error.get("details", [])
                    previous_payload = state.get("last_payload")
                    if previous_payload and details and all(item.get("reason") == "evidence_not_found" for item in details):
                        keys = {item["criterion_key"] for item in details}
                        corrections = generate(action + ":evidence_correction", instructions + "\nThe runtime rejected these quotes. Return {criterion_reviews:[{criterion_key,evidence_quotes}]} for exactly the listed criterion keys. Copy short contiguous exact substrings from source_for_exact_quotes, preserving original spelling, whitespace and line breaks. Do not reconstruct sentences from the PDF columns or line numbers. Return [] for a quote only when no supporting original passage exists. Preserve all other answers.", {"language": context["runtime_inputs"]["language"], "source_for_exact_quotes": context["source_for_exact_quotes"], "validation_errors": details, "criterion_reviews": [item for item in previous_payload["criterion_reviews"] if item["criterion_key"] in keys]}, config)
                        answers = corrections["criterion_reviews"]
                        by_key = {item["criterion_key"]: item for item in answers}
                        if len(by_key) != len(answers) or set(by_key) != keys or any(set(item) != {"criterion_key", "evidence_quotes"} for item in answers):
                            raise ValueError("Quote corrections must address exactly the rejected criteria")
                        payload = deepcopy(previous_payload)
                        for item in payload["criterion_reviews"]:
                            if item["criterion_key"] in by_key:
                                item["evidence_quotes"] = by_key[item["criterion_key"]]["evidence_quotes"]
                    else:
                        edits = generate(action, instructions + "\nReturn semantic edits only in this JSON shape: {selected_paper_type: one paper_type from the form, paper_type_reason: string, dimension_reviews: [{dimension_key,confidence,summary}], criterion_reviews: [{criterion_key,applicable,score,reason,evidence_quotes}]}. Cover each form key exactly once. Do not repeat names, prompts, weights, max scores, form_id or any locked fields. The application inserts these answers into the original runtime draft without changing locked fields. Quotes must be exact contiguous substrings of source_for_exact_quotes; do not reconstruct sentences from PDF columns.", context, config)
                        payload = fill_scoring_draft(context["files"]["scoring_review_draft_path"], edits)
                for field, result_key, stable_key in BATCHES:
                    if payload is not None:
                        break
                    paths = prepared.get(field, [])
                    if not paths:
                        continue
                    merged = []
                    seen = set()
                    for path in paths:
                        batch_path = Path(path).resolve()
                        if not batch_path.is_relative_to(Path(db_path).resolve().parent / "agent_work"):
                            raise ValueError("Batch path is outside this runtime's agent work")
                        batch = json.loads(batch_path.read_text(encoding="utf-8"))
                        package_field = {"reference_reviews": "reference_review_packages", "metadata_evidence_reviews": "metadata_evidence_packages", "citation_semantic_reviews": "citation_work_packages"}[result_key]
                        assigned = {item[stable_key] for item in batch[package_field]}
                        previous_items = (state.get("last_payload") or {}).get(result_key, [])
                        previous_items = [item for item in previous_items if item.get(stable_key) in assigned]
                        draft = generate(f"{action}:{result_key}", instructions + "\nOnly review the assigned batch. Return the batch draft JSON. Never submit, write DB, alter stable keys, access external evidence or fill renderer-owned fields. Use the actual language provided. For core references, select one parse_candidates entry by selected_parse_pattern. Its authors_hint is the runtime's prepared author array. If it includes all source authors correctly, return reuse_prepared_authors:true and OMIT authors: the application copies that candidate array without splitting it. If source_text shows omitted names or title fragments wrongly included in authors_hint, return reuse_prepared_authors:false plus the explicitly corrected authors array and explain the source evidence in review_notes. Compare authors_hint with the full beginning of source_text; do not retain a candidate that loses a surname. Do not losslessly split a multi-name candidate element into more elements: the source validator rejects that boundary change. Choose and refine the full original title using source_text, rather than accepting a truncated title_hint. If a prior draft was rejected, correct it against these assigned packages and the runtime error.", {"language": context["runtime_inputs"]["language"], "batch": batch, "previous_draft": previous_items, "validation_error": context.get("previous_error")}, config)
                        if result_key == "reference_reviews":
                            draft = fill_reference_draft(batch, draft)
                        items = draft.get(result_key, [])
                        if not isinstance(items, list):
                            raise ValueError("Batch draft does not contain the required item list")
                        for item in items:
                            key = item.get(stable_key)
                            if key not in assigned or key in seen:
                                raise ValueError("Batch drafts contain missing or duplicate stable keys")
                            seen.add(key)
                            merged.append(item)
                        if result_key != "citation_semantic_reviews" and {item[stable_key] for item in items} != assigned:
                            raise ValueError("Batch draft does not cover its assigned reference keys")
                    if action == "persist_citation_analysis":
                        payload = generate(action, instructions + "\nThese batch reviews are already completed. Return only the global summary and timeline_summaries; do not replace individual reviews or assign timeline membership.", {**context, "batch_reviews": merged}, config)
                        payload[result_key] = merged
                    else:
                        payload = {result_key: merged}
                    break
                if payload is None:
                    payload = generate(action, instructions + "\nReturn only the semantic payload object required for this stage. Preserve locked fields and runtime-generated keys. No network, filesystem writes, SQLite changes, final artifact rendering or invented evidence.", context, config)
                submitted = runtime.call(action, db_path=db_path, payload=payload, payload_path=prepared.get("scoring_review_draft_path", "") if action == "persist_literature_score" else "")
                if submitted.get("error"):
                    return {**fail(state, submitted["error"]), "response": submitted, "last_payload": payload, "action": action, **({"reference_context": prepared} if action == "persist_references" else {})}
                following = next_action(submitted, db_path)
                result = runtime.result(db_path) if following == "completed" else None
                return {"response": submitted, "action": following, "last_payload": payload, "failed": False, "metrics": getattr(semantic, "metrics", []), **({"reference_context": submitted} if action == "persist_references" else {}), **({"result": result} if result else {})}
            except Exception as error:
                return fail(state, {"code": "graph_stage_failed", "message": str(error)})
        return execute

    def route(state):
        if state.get("failed"):
            return END
        action = state.get("action")
        return action if action in STAGES else "finish"

    def finish(state):
        result = state.get("result") or runtime.result(state["db_path"])
        if not result:
            return fail(state, {"code": "missing_runtime_result", "message": "Source runtime has not produced a final result"})
        return {"result": result, "metrics": getattr(semantic, "metrics", [])}

    builder = StateGraph(State)
    builder.add_node("initialize", initialize)
    builder.add_node("finish", finish)
    builder.add_edge(START, "initialize")
    builder.add_conditional_edges("initialize", route)
    for action in STAGES:
        builder.add_node(action, stage_node(action))
        builder.add_conditional_edges(action, route)
    builder.add_edge("finish", END)
    return builder.compile(checkpointer=checkpointer)


async def cli_graph(config: RunnableConfig):
    return await asyncio.to_thread(make_graph, config)
