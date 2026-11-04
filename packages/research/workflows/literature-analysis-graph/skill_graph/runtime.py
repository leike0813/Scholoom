"""The original runtime owns validation, persistence and public rendering."""
from __future__ import annotations

import json
import sqlite3
import subprocess
import sys
import uuid
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parents[1]
SOURCE = APP_ROOT / "source" / "literature-analysis"
SCRIPT = SOURCE / "scripts" / "run_analysis.py"


class Runtime:
    def __init__(self, working_dir: str):
        self.working_dir = Path(working_dir).resolve()

    def call(self, action: str, *, db_path: str = "", payload: dict | None = None,
             payload_path: str = "", arguments: list[str] | None = None) -> dict:
        command = [sys.executable, "-B", str(Path(__file__).with_name("source_cli.py")), str(SCRIPT), action]
        if db_path:
            command += ["--db-path", db_path]
        if payload is not None:
            path = Path(payload_path) if payload_path else Path(db_path).parent / "graph_payloads" / f"{action}-{uuid.uuid4().hex}.json"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
            command += ["--payload-file", str(path)]
        command += arguments or []
        self.working_dir.mkdir(parents=True, exist_ok=True)
        completed = subprocess.run(command, cwd=self.working_dir, capture_output=True, text=True, encoding="utf-8", check=False)
        try:
            result = json.loads(completed.stdout)
            if not isinstance(result, dict):
                raise ValueError("runtime output is not an object")
        except (ValueError, json.JSONDecodeError) as error:
            raise RuntimeError(f"Source runtime failed without a JSON result (exit {completed.returncode})") from error
        if completed.returncode and not result.get("error"):
            raise RuntimeError(f"Source runtime returned an unclassified failure (exit {completed.returncode})")
        if action == "persist_references" and not result.get("error"):
            path = Path(db_path).parent / "graph_reference_context.json"
            temporary = path.with_suffix(".tmp")
            temporary.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
            temporary.replace(path)
        return result

    def reference_context(self, db_path: str) -> dict | None:
        path = Path(db_path).parent / "graph_reference_context.json"
        return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None

    def inputs(self, db_path: str) -> dict:
        with sqlite3.connect(f"file:{Path(db_path).resolve()}?mode=ro", uri=True) as db:
            return dict(db.execute("SELECT key,value FROM runtime_inputs"))

    def context(self, db_path: str, prepared: dict) -> dict:
        with sqlite3.connect(f"file:{Path(db_path).resolve()}?mode=ro", uri=True) as db:
            row = db.execute("SELECT content FROM source_documents WHERE doc_key='normalized_source'").fetchone()
            source = row[0] if row else ""
            outline = [dict(zip(("node_id", "title", "line_start", "line_end"), r)) for r in db.execute("SELECT node_id,title,line_start,line_end FROM outline_nodes ORDER BY line_start")] if db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='outline_nodes'").fetchone() else []
        files = {}
        for name, value in prepared.items():
            if name.endswith("_path") and isinstance(value, str) and value:
                path = Path(value).resolve()
                if path.is_relative_to(self.working_dir) and path.is_file() and path.suffix in (".json", ".md", ".txt"):
                    text = path.read_text(encoding="utf-8")
                    files[name] = json.loads(text) if path.suffix == ".json" else text
        return {"runtime_inputs": self.inputs(db_path), "normalized_source": "\n".join(f"{i}: {line}" for i, line in enumerate(source.splitlines(), 1)), "source_for_exact_quotes": source, "outline_nodes": outline, "prepared": prepared, "files": files}

    def result(self, db_path: str) -> dict | None:
        path = self.inputs(db_path).get("result_json_path")
        return json.loads(Path(path).read_text(encoding="utf-8")) if path and Path(path).is_file() else None

    def failure(self, error: dict, db_path: str = "", model: str = "") -> dict:
        inputs = self.inputs(db_path) if db_path and Path(db_path).is_file() else {}
        return {"digest_path": "", "references_path": "", "citation_analysis_path": "", "literature_matching_metadata_path": "", "literature_score_path": "", "provenance": {"generated_at": inputs.get("generated_at", ""), "input_hash": inputs.get("input_hash", ""), "model": inputs.get("model", model)}, "warnings": [], "error": {"code": str(error.get("code", "graph_execution_failed")), "message": str(error.get("message", "Graph execution failed"))}}
