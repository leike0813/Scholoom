"""Shared deterministic stage contracts and locked-form mappings."""
from __future__ import annotations

from copy import deepcopy

GUIDANCE = {
    "persist_analysis_plan": "source_and_plan.md",
    "persist_digest": "digest_generation.md",
    "persist_literature_score": "paper_scoring.md",
    "persist_references": "reference_extraction.md",
    "persist_citation_analysis": "citation_analysis.md",
    "finalize_outputs": "finalization_and_recovery.md",
}
STAGES = tuple(GUIDANCE)

def fill_scoring_draft(draft: dict, edits: dict) -> dict:
    """Copy only declared semantic answers into the runtime's locked form."""
    result = deepcopy(draft)
    selected = edits["selected_paper_type"]
    choices = {item["paper_type"] for item in result["paper_type_choices"]}
    if selected not in choices:
        raise ValueError("Selected paper type is not in the runtime form")
    for item in result["paper_type_choices"]:
        item["selected"] = item["paper_type"] == selected
    result["paper_type_reason"] = edits["paper_type_reason"]
    for name, key, editable in (("dimension_reviews", "dimension_key", ("confidence", "summary")),
                                ("criterion_reviews", "criterion_key", ("applicable", "score", "reason", "evidence_quotes"))):
        answers = edits[name]
        by_key = {item[key]: item for item in answers}
        if len(by_key) != len(answers) or set(by_key) != {item[key] for item in result[name]}:
            raise ValueError("Scoring answers must cover each runtime key exactly once")
        for item in result[name]:
            answer = by_key[item[key]]
            if set(answer) - {key, *editable}:
                raise ValueError("Scoring answers include locked or unknown fields")
            for field in editable:
                if field not in answer:
                    if field == "evidence_quotes" and answer.get("applicable") is False:
                        item[field] = []
                        continue
                    raise ValueError(f"Missing semantic field {field} for {item[key]}; explicitly provide empty evidence_quotes when no quote applies")
                item[field] = answer[field]
    return result


def fill_reference_draft(batch: dict, draft: dict) -> dict:
    """Resolve an explicit candidate-author selection without changing its boundaries."""
    result = deepcopy(draft)
    packages = {item["reference_key"]: item for item in batch["reference_review_packages"]}
    for item in result.get("reference_reviews", []):
        reuse = item.pop("reuse_prepared_authors", None)
        if reuse is None:
            continue
        if not isinstance(reuse, bool):
            raise ValueError("reuse_prepared_authors must be a boolean")
        if reuse:
            if "authors" in item:
                raise ValueError("Select prepared authors or provide corrected authors, not both")
            candidates = packages[item["reference_key"]]["parse_candidates"]
            selected = next((c for c in candidates if c["selected_parse_pattern"] == item["selected_parse_pattern"]), None)
            if selected is None:
                raise ValueError("Reference parse pattern is not in the assigned package")
            item["authors"] = deepcopy(selected["authors_hint"])
        elif not isinstance(item.get("authors"), list):
            raise ValueError("Corrected reference authors must be provided explicitly")
    return result
