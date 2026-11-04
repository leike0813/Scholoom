"""Deterministic stdin bridge between a host product and the source runtime."""
from __future__ import annotations

import json
import sys
from copy import deepcopy
from functools import lru_cache
from pathlib import Path
from typing import Any

from skill_graph.node_contract import GUIDANCE, STAGES, fill_reference_draft, fill_scoring_draft
from skill_graph.runtime import Runtime, SOURCE


DB_PATH = Path(".literature_analysis_tmp") / "literature_analysis.db"
PREPARED_PATH = Path("product_prepared.json")
MAX_ARTIFACT_BYTES = 262_144
MAX_ARTIFACT_TOTAL_BYTES = 1_048_576
MAX_STDOUT_BYTES = 1_048_576

ARTIFACTS = (
    ("digest_path", "digest", "digest.md"),
    ("references_path", "references", "references.json"),
    ("citation_analysis_path", "citations", "citation_analysis.json"),
    ("literature_matching_metadata_path", "matching", "literature_matching_metadata.json"),
    ("citation_analysis_report_path", "citation-report", "citation_analysis.md"),
    ("literature_score_path", "score", "literature_score.json"),
)

REFERENCE_CORE_INSTRUCTIONS = """
Return only {reference_reviews:[...]} for the assigned batch. Keep each reference_key
unchanged and choose a selected_parse_pattern from that package. Use
reuse_prepared_authors:true and omit authors when the prepared candidate is complete;
otherwise set it false and provide corrected authors. Never submit metadata in this round.
"""

METADATA_INSTRUCTIONS = """
Return only {metadata_evidence_reviews:[...]} for the assigned batch. Keep each
reference_key unchanged, use only local batch evidence, and never perform an external lookup.
"""

SPLIT_INSTRUCTIONS = """
Return only {split_reviews:[...]} covering every assigned block_key exactly once. Use
the package's allowed actions and preserve the original reference text when keeping a block.
"""

CITATION_BATCH_INSTRUCTIONS = """
Return only {citation_semantic_reviews:[...]} for the assigned batch. Keep each
citation_work_key unchanged and do not add timeline summaries or the global summary.
"""

CITATION_GLOBAL_INSTRUCTIONS = """
Using the completed citation batch reviews, return only summary and timeline_summaries.
timeline_summaries may contain only early, middle, and recent narrative text. Do not
repeat citation_semantic_reviews or assign reference membership.
"""

SCORE_INSTRUCTIONS = """
Return semantic edits only in this JSON shape:
{selected_paper_type, paper_type_reason, dimension_reviews:[{dimension_key,confidence,summary}],
criterion_reviews:[{criterion_key,applicable,score,reason,evidence_quotes}]}.
Cover each runtime form key exactly once and omit locked fields. Quotes must be exact
contiguous substrings of source_for_exact_quotes.
"""


class BridgeError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _failure(code: str, message: str, action: str = "initialize") -> dict[str, Any]:
    return {
        "next_action": action,
        "warnings": [],
        "error": {"code": code, "message": message},
    }


def _envelope(action: str, response: dict[str, Any], **extra: Any) -> dict[str, Any]:
    return {"nextAction": action, "response": response, **extra}


def _serialized(value: object) -> str:
    return json.dumps(value, ensure_ascii=False)


def _within_stdout_limit(value: dict[str, Any]) -> dict[str, Any]:
    if len(_serialized(value).encode("utf-8")) <= MAX_STDOUT_BYTES:
        return value
    action = value.get("nextAction")
    action = action if isinstance(action, str) and action else "initialize"
    return _envelope(action, _failure("output_too_large", f"JSON output exceeds {MAX_STDOUT_BYTES} bytes", action))


def _roots(working_dir: str | Path | None) -> tuple[Path, Path, Runtime]:
    root = Path(working_dir or Path.cwd()).resolve()
    return root, root / DB_PATH, Runtime(str(root))


def _canonical_action(runtime: Runtime, db_path: Path, response: dict[str, Any], fallback: str) -> str:
    action = response.get("next_action") or response.get("nextAction")
    if action in (*STAGES, "completed"):
        return str(action)
    try:
        status = runtime.call("status", db_path=str(db_path))
        action = status.get("next_action")
    except Exception:
        action = None
    return str(action) if action in (*STAGES, "completed") else fallback


@lru_cache(maxsize=None)
def _guidance(stage: str) -> str:
    return (SOURCE / "references" / GUIDANCE[stage]).read_text(encoding="utf-8")


def _read_private_json(root: Path, value: object, code: str) -> dict[str, Any]:
    if not isinstance(value, str) or not value:
        raise BridgeError(code, "source runtime did not provide a private JSON path")
    path = Path(value).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise BridgeError(code, "source runtime path is outside the private analysis directory or missing")
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        raise BridgeError(code, f"private JSON is unreadable: {error}") from error
    if not isinstance(payload, dict):
        raise BridgeError(code, "private JSON must contain an object")
    return payload


def _load_batch(
    root: Path,
    value: object,
    package_key: str,
    key_field: str,
) -> tuple[dict[str, Any], list[str]]:
    batch = _read_private_json(root, value, "batch_file_invalid")
    packages = batch.get(package_key)
    if not isinstance(packages, list):
        raise BridgeError("batch_file_invalid", f"batch is missing {package_key}[]")
    keys: list[str] = []
    for package in packages:
        if not isinstance(package, dict):
            raise BridgeError("batch_file_invalid", f"{package_key} entries must be objects")
        key = package.get(key_field)
        if not isinstance(key, str) or not key:
            raise BridgeError("batch_file_invalid", f"{package_key} contains an empty {key_field}")
        keys.append(key)
    if len(keys) != len(set(keys)):
        raise BridgeError("batch_file_invalid", f"{package_key} contains duplicate {key_field} values")
    return batch, keys


def _batch_requests(
    root: Path,
    paths: object,
    *,
    language: str,
    stage: str,
    instructions: str,
    package_key: str,
    key_field: str,
    draft_field: str,
    mode: str,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    if not isinstance(paths, list):
        paths = []
    requests: list[dict[str, Any]] = []
    controls: list[dict[str, Any]] = []
    for value in paths:
        batch, keys = _load_batch(root, value, package_key, key_field)
        requests.append(
            {
                "stage": stage,
                "instructions": instructions,
                "context": {"language": language, "batch": batch},
            }
        )
        controls.append(
            {
                "stage": stage,
                "mode": mode,
                "path": str(Path(str(value)).resolve()),
                "keyField": key_field,
                "draftField": draft_field,
                "keys": keys,
            }
        )
    return requests, controls


def _write_prepared(root: Path, payload: dict[str, Any]) -> None:
    path = root / PREPARED_PATH
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    temporary.chmod(0o600)
    temporary.replace(path)


def _read_prepared(root: Path) -> dict[str, Any]:
    path = root / PREPARED_PATH
    if not path.is_file():
        raise BridgeError("prepare_session_missing", "no prepared merge session exists in the analysis directory")
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        raise BridgeError("prepare_session_invalid", f"prepared merge session is unreadable: {error}") from error
    if not isinstance(payload, dict) or payload.get("version") != 1:
        raise BridgeError("prepare_session_invalid", "prepared merge session has an unsupported shape")
    return payload


def _clear_prepared(root: Path) -> None:
    for path in (root / PREPARED_PATH, root / PREPARED_PATH.with_suffix(".tmp")):
        if path.is_file():
            path.unlink()


def _language(runtime: Runtime, db_path: Path, request: dict[str, Any]) -> str:
    requested = request.get("language")
    if requested is not None:
        if not isinstance(requested, str) or not requested:
            raise BridgeError("input_invalid", "language must be a non-empty string")
        return requested
    try:
        persisted = runtime.inputs(str(db_path)).get("language")
    except Exception:
        persisted = None
    return persisted if isinstance(persisted, str) and persisted else "zh-CN"


def _initialize(request: dict[str, Any], root: Path, db_path: Path, runtime: Runtime) -> dict[str, Any]:
    if db_path.exists():
        response = _failure(
            "analysis_already_initialized",
            "the fixed analysis database already exists; existing runs are not overwritten",
            "initialize",
        )
        return _envelope("initialize", response)
    source_path = request.get("source_path")
    if not isinstance(source_path, str) or not source_path:
        return _envelope("initialize", _failure("input_invalid", "source_path is required for initialize"))
    language = request.get("language", "zh-CN")
    score_only = request.get("score_only", False)
    identifier = request.get("identifier", "")
    if not isinstance(language, str) or not isinstance(score_only, bool) or not isinstance(identifier, str):
        return _envelope("initialize", _failure("input_invalid", "language, score_only, and identifier have invalid types"))
    arguments = [
        "--source-path", str(Path(source_path).expanduser().resolve()),
        "--language", language,
        "--working-dir", str(root),
        "--db-path", str(db_path),
    ]
    if score_only:
        arguments.append("--score-only")
    if identifier:
        arguments += ["--identifier", identifier]
    response = runtime.call("init_runtime", arguments=arguments)
    return _envelope(_canonical_action(runtime, db_path, response, "initialize"), response)


def _prepare_references(
    root: Path,
    db_path: Path,
    runtime: Runtime,
    language: str,
) -> tuple[dict[str, Any], list[dict[str, Any]], list[dict[str, Any]], dict[str, Any] | None]:
    prepared = runtime.reference_context(str(db_path))
    if prepared is None:
        prepared = runtime.call("persist_references", db_path=str(db_path))
    if prepared.get("error"):
        return prepared, [], [], None

    base = _guidance("persist_references")
    split_required = prepared.get("requires_split_review", prepared.get("split_review_package_count", 0))
    if split_required:
        requests, controls = _batch_requests(
            root,
            [prepared.get("split_review_packages_path")],
            language=language,
            stage="persist_references:split_review",
            instructions=f"{base}\n{SPLIT_INSTRUCTIONS}",
            package_key="split_review_packages",
            key_field="block_key",
            draft_field="split_reviews",
            mode="reference_split",
        )
    elif prepared.get("reference_core_batch_paths"):
        requests, controls = _batch_requests(
            root,
            prepared.get("reference_core_batch_paths"),
            language=language,
            stage="persist_references:reference_reviews",
            instructions=f"{base}\n{REFERENCE_CORE_INSTRUCTIONS}",
            package_key="reference_review_packages",
            key_field="reference_key",
            draft_field="reference_reviews",
            mode="reference_core",
        )
    elif prepared.get("metadata_evidence_batch_paths"):
        requests, controls = _batch_requests(
            root,
            prepared.get("metadata_evidence_batch_paths"),
            language=language,
            stage="persist_references:metadata_evidence_reviews",
            instructions=f"{base}\n{METADATA_INSTRUCTIONS}",
            package_key="metadata_evidence_packages",
            key_field="reference_key",
            draft_field="metadata_evidence_reviews",
            mode="reference_metadata",
        )
    else:
        requests, controls = [], []
    return prepared, requests, controls, None


def _prepare(request: dict[str, Any], root: Path, db_path: Path, runtime: Runtime) -> dict[str, Any]:
    if not db_path.is_file():
        return _envelope("initialize", _failure("analysis_not_initialized", "initialize must run before prepare", "initialize"))

    stage = request.get("stage")
    if stage is None:
        status = runtime.call("status", db_path=str(db_path))
        stage = _canonical_action(runtime, db_path, status, "initialize")
        if stage == "completed":
            _clear_prepared(root)
            return _envelope("completed", status, requests=[])
    if stage not in STAGES:
        return _envelope("initialize", _failure("input_invalid", f"stage must be one of {list(STAGES)}", "initialize"))

    language = _language(runtime, db_path, request)
    if language is None:
        return _envelope(str(stage), _failure("input_invalid", "language must be a non-empty string", str(stage)))
    try:
        score_only = runtime.inputs(str(db_path)).get("score_only", "false").lower() == "true"
    except Exception:
        score_only = False
    if score_only and stage not in ("persist_literature_score", "finalize_outputs"):
        response = _failure("score_only_action_forbidden", f"{stage} is unavailable when score_only=true", str(stage))
        return _envelope(str(stage), response, requests=[])

    if stage in ("persist_analysis_plan", "persist_digest"):
        status = runtime.call("status", db_path=str(db_path))
        context = runtime.context(str(db_path), {})
        if status.get("error"):
            context["previous_error"] = status["error"]
        request_entry = {
            "stage": stage,
            "instructions": _guidance(stage),
            "context": context,
        }
        _write_prepared(root, {"version": 1, "stage": stage, "mode": "single", "language": language, "requests": []})
        return _envelope(str(stage), {**status, "error": None}, requests=[request_entry])

    if stage == "persist_literature_score":
        prepared = runtime.call(stage, db_path=str(db_path))
        if prepared.get("error"):
            return _envelope(_canonical_action(runtime, db_path, prepared, str(stage)), prepared, requests=[])
        context = runtime.context(str(db_path), prepared)
        draft_path = prepared.get("scoring_review_draft_path")
        if not isinstance(draft_path, str) or "scoring_review_draft_path" not in context.get("files", {}):
            response = _failure("scoring_context_invalid", "source scoring draft is missing", str(stage))
            return _envelope(str(stage), response, requests=[])
        request_entry = {
            "stage": stage,
            "instructions": f"{_guidance(stage)}\n{SCORE_INSTRUCTIONS}",
            "context": context,
        }
        _write_prepared(
            root,
            {
                "version": 1,
                "stage": stage,
                "mode": "scoring",
                "language": language,
                "formPath": prepared.get("scoring_review_form_path", ""),
                "draftPath": draft_path,
                "requests": [],
            },
        )
        action = _canonical_action(runtime, db_path, prepared, str(stage))
        return _envelope(action, prepared, requests=[request_entry])

    if stage == "persist_references":
        try:
            prepared, requests, controls, error = _prepare_references(root, db_path, runtime, language)
        except BridgeError as error:
            return _envelope(str(stage), _failure(error.code, str(error), str(stage)), requests=[])
        if error is not None or prepared.get("error"):
            action = _canonical_action(runtime, db_path, prepared, str(stage))
            return _envelope(action, prepared, requests=[])
        action = _canonical_action(runtime, db_path, prepared, str(stage))
        if not requests:
            _clear_prepared(root)
            return _envelope(action, prepared, requests=[])
        _write_prepared(
            root,
            {"version": 1, "stage": stage, "mode": controls[0]["mode"], "language": language, "requests": controls},
        )
        return _envelope(action, prepared, requests=requests)

    if stage == "persist_citation_analysis":
        prepared = runtime.call(stage, db_path=str(db_path))
        if prepared.get("error"):
            return _envelope(_canonical_action(runtime, db_path, prepared, str(stage)), prepared, requests=[])
        try:
            requests, controls = _batch_requests(
                root,
                prepared.get("citation_batch_paths"),
                language=language,
                stage="persist_citation_analysis:citation_semantic_reviews",
                instructions=f"{_guidance(stage)}\n{CITATION_BATCH_INSTRUCTIONS}",
                package_key="citation_work_packages",
                key_field="citation_work_key",
                draft_field="citation_semantic_reviews",
                mode="citation_batch",
            )
        except BridgeError as error:
            return _envelope(str(stage), _failure(error.code, str(error), str(stage)), requests=[])
        global_request = None
        if requests:
            global_request = {
                "stage": "persist_citation_analysis:global",
                "instructions": f"{_guidance(stage)}\n{CITATION_GLOBAL_INSTRUCTIONS}",
                "context": {"language": language, **runtime.context(str(db_path), prepared)},
            }
            _write_prepared(
                root,
                {"version": 1, "stage": stage, "mode": "citation", "language": language, "requests": controls, "global": True},
            )
        else:
            _clear_prepared(root)
            response = runtime.call(stage, db_path=str(db_path), payload={"citation_semantic_reviews": []})
            return _envelope(_canonical_action(runtime, db_path, response, str(stage)), response, requests=[])
        action = _canonical_action(runtime, db_path, prepared, str(stage))
        result = _envelope(action, prepared, requests=requests)
        if global_request is not None:
            result["globalRequest"] = global_request
        return result

    response = runtime.call("finalize_outputs", db_path=str(db_path))
    _clear_prepared(root)
    return _envelope("completed", response, requests=[])


def _items_from_draft(
    draft: object,
    field: str,
    expected: set[str],
    key_field: str,
    *,
    exact: bool,
) -> list[dict[str, Any]]:
    if not isinstance(draft, dict) or set(draft) != {field}:
        raise BridgeError("draft_shape_invalid", f"each draft must contain only {field}")
    items = draft.get(field)
    if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
        raise BridgeError("draft_shape_invalid", f"{field} must be an array of objects")
    keys: list[str] = []
    for item in items:
        key = item.get(key_field)
        if not isinstance(key, str) or not key:
            raise BridgeError("draft_key_invalid", f"{field} contains an empty {key_field}")
        if key not in expected:
            raise BridgeError("draft_key_outside_batch", f"{key_field} {key!r} is outside the assigned batch")
        keys.append(key)
    if len(keys) != len(set(keys)):
        raise BridgeError("draft_key_duplicate", f"{field} contains duplicate {key_field} values")
    if exact and set(keys) != expected:
        raise BridgeError("draft_coverage_incomplete", f"{field} must cover its assigned {key_field} values exactly once")
    return items


def _merge_batches(root: Path, prepared: dict[str, Any], drafts: list[dict[str, Any]]) -> dict[str, Any]:
    controls = prepared.get("requests")
    if not isinstance(controls, list):
        raise BridgeError("prepare_session_invalid", "prepared requests are missing")
    if len(drafts) != len(controls):
        raise BridgeError("draft_count_invalid", "drafts must be supplied once per prepared request in order")
    merged: list[dict[str, Any]] = []
    seen: set[str] = set()
    for control, draft in zip(controls, drafts, strict=True):
        if not isinstance(control, dict):
            raise BridgeError("prepare_session_invalid", "prepared request controls are invalid")
        key_field = control.get("keyField")
        draft_field = control.get("draftField")
        keys = control.get("keys")
        if not isinstance(key_field, str) or not isinstance(draft_field, str) or not isinstance(keys, list):
            raise BridgeError("prepare_session_invalid", "prepared request control is incomplete")
        expected = {str(key) for key in keys}
        batch = _read_private_json(root, control.get("path"), "batch_file_invalid")
        exact = prepared.get("mode") in {"reference_split", "reference_core", "reference_metadata"}
        if draft_field == "reference_reviews":
            try:
                draft = fill_reference_draft(batch, deepcopy(draft))
            except (KeyError, ValueError) as error:
                raise BridgeError("reference_draft_invalid", str(error)) from error
        items = _items_from_draft(draft, draft_field, expected, key_field, exact=exact)
        for item in items:
            key = item[key_field]
            if key in seen:
                raise BridgeError("draft_key_duplicate", f"{key_field} {key!r} appears more than once")
            seen.add(key)
            merged.append(deepcopy(item))
    return {"items": merged}


def _submit(request: dict[str, Any], root: Path, db_path: Path, runtime: Runtime) -> dict[str, Any]:
    prepared = _read_prepared(root)
    stage = prepared.get("stage")
    if stage not in STAGES:
        raise BridgeError("prepare_session_invalid", "prepared stage is invalid")
    requested_stage = request.get("stage")
    if requested_stage is not None and requested_stage != stage:
        return _envelope(str(stage), _failure("stage_mismatch", "submit stage does not match the prepared round", str(stage)))
    payload = request.get("payload", {})
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except json.JSONDecodeError:
            return _envelope(str(stage), _failure("input_invalid", "payload is not valid JSON", str(stage)))
    if not isinstance(payload, dict) or set(payload) - {"drafts", "global"}:
        return _envelope(str(stage), _failure("input_invalid", "payload may contain only drafts and global", str(stage)))
    drafts = payload.get("drafts", [])
    if not isinstance(drafts, list):
        return _envelope(str(stage), _failure("input_invalid", "payload.drafts must be an array of objects", str(stage)))
    decoded: list[dict[str, Any]] = []
    for item in drafts:
        if isinstance(item, str):
            try:
                item = json.loads(item)
            except json.JSONDecodeError:
                return _envelope(str(stage), _failure("input_invalid", "a serialized draft is not valid JSON", str(stage)))
        if not isinstance(item, dict):
            return _envelope(str(stage), _failure("input_invalid", "payload.drafts must be an array of objects", str(stage)))
        decoded.append(item)
    drafts = decoded

    mode = prepared.get("mode")
    formal_payload: dict[str, Any]
    payload_path = ""
    if mode in {"single", "finalize"}:
        if len(drafts) != 1:
            return _envelope(str(stage), _failure("draft_count_invalid", "this stage requires exactly one draft", str(stage)))
        formal_payload = drafts[0]
        if payload.get("global") is not None:
            return _envelope(str(stage), _failure("input_invalid", "global is only valid for citation analysis", str(stage)))
    elif mode == "scoring":
        if len(drafts) != 1 or payload.get("global") is not None:
            return _envelope(str(stage), _failure("draft_count_invalid", "scoring requires one draft and no global payload", str(stage)))
        form = _read_private_json(root, prepared.get("formPath"), "scoring_form_invalid")
        try:
            formal_payload = fill_scoring_draft(form, drafts[0])
        except (KeyError, ValueError) as error:
            return _envelope(str(stage), _failure("scoring_draft_invalid", str(error), str(stage)))
        payload_path = str(Path(str(prepared.get("draftPath", ""))).resolve())
        if not Path(payload_path).is_relative_to(root):
            return _envelope(str(stage), _failure("scoring_form_invalid", "scoring draft path is outside the analysis directory", str(stage)))
    elif mode in {"reference_split", "reference_core", "reference_metadata"}:
        if payload.get("global") is not None:
            return _envelope(str(stage), _failure("input_invalid", "global is only valid for citation analysis", str(stage)))
        merged = _merge_batches(root, prepared, drafts)
        field = prepared["requests"][0]["draftField"]
        formal_payload = {field: merged["items"]}
    elif mode == "citation":
        merged = _merge_batches(root, prepared, drafts)
        formal_payload = {"citation_semantic_reviews": merged["items"]}
        global_payload = payload.get("global")
        if global_payload is not None:
            if not isinstance(global_payload, dict) or set(global_payload) - {"summary", "timeline_summaries"}:
                return _envelope(str(stage), _failure("global_payload_invalid", "global may contain only summary and timeline_summaries", str(stage)))
            formal_payload.update(deepcopy(global_payload))
    else:
        raise BridgeError("prepare_session_invalid", "prepared merge mode is invalid")

    response = runtime.call(
        str(stage),
        db_path=str(db_path),
        payload=formal_payload,
        payload_path=payload_path,
    )
    action = _canonical_action(runtime, db_path, response, str(stage))
    if not response.get("error"):
        _clear_prepared(root)
    return _envelope(action, response)


def _artifacts(root: Path, db_path: Path, runtime: Runtime) -> dict[str, Any]:
    result = runtime.result(str(db_path))
    if result is None:
        return _envelope("initialize", _failure("analysis_not_complete", "source runtime result is missing", "initialize"))
    action = _canonical_action(runtime, db_path, result, "completed")
    if result.get("error"):
        return _envelope(action, result, artifacts=[])

    artifacts: list[dict[str, str]] = []
    total = 0
    for field, role, filename in ARTIFACTS:
        value = result.get(field)
        if not value:
            continue
        if not isinstance(value, str):
            raise BridgeError("artifact_path_invalid", f"{field} must be a path string")
        path = Path(value).resolve()
        if not path.is_absolute() or not path.is_relative_to(root) or not path.is_file() or path.name != filename:
            raise BridgeError("artifact_path_invalid", f"{field} does not identify the fixed public {filename} in the analysis directory")
        data = path.read_bytes()
        if len(data) > MAX_ARTIFACT_BYTES:
            raise BridgeError("artifact_too_large", f"{filename} exceeds {MAX_ARTIFACT_BYTES} UTF-8 bytes")
        try:
            content = data.decode("utf-8")
        except UnicodeDecodeError as error:
            raise BridgeError("artifact_not_utf8", f"{filename} is not valid UTF-8") from error
        total += len(data)
        if total > MAX_ARTIFACT_TOTAL_BYTES:
            raise BridgeError("artifacts_too_large", f"artifacts exceed {MAX_ARTIFACT_TOTAL_BYTES} UTF-8 bytes in total")
        artifacts.append({"role": role, "filename": filename, "content": content})
    if not artifacts:
        return _envelope(action, _failure("artifact_missing", "source result contains no public artifacts", action))
    return _within_stdout_limit(_envelope("completed", result, artifacts=artifacts))


def execute(request: dict[str, Any], working_dir: str | Path | None = None) -> dict[str, Any]:
    """Execute one host request inside its fixed private analysis directory."""
    root, db_path, runtime = _roots(working_dir)
    stage = request.get("stage")
    fallback = str(stage) if stage in STAGES else "initialize"
    try:
        command = request.get("command")
        if command == "initialize":
            return _initialize(request, root, db_path, runtime)
        if command == "prepare":
            return _prepare(request, root, db_path, runtime)
        if command == "submit":
            return _submit(request, root, db_path, runtime)
        if command == "artifacts":
            return _artifacts(root, db_path, runtime)
        return _envelope(fallback, _failure("input_invalid", f"unsupported command: {command!r}", fallback))
    except BridgeError as error:
        return _envelope(fallback, _failure(error.code, str(error), fallback))
    except Exception as error:
        return _envelope(fallback, _failure("product_bridge_failed", str(error), fallback))


def main() -> int:
    try:
        request = json.load(sys.stdin)
        if not isinstance(request, dict):
            raise ValueError("stdin JSON must be an object")
        result = execute(request, Path.cwd())
    except Exception as error:
        print(f"product runtime input failed: {error}", file=sys.stderr)
        result = _envelope("initialize", _failure("input_invalid", str(error)))
    print(_serialized(_within_stdout_limit(result)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
