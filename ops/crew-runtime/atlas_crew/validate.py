"""Deterministic checks on each task's answer, run by the runtime, never by a model.

A task passes only when its answer has the required shape, every finding cites at least one source the
job actually read, nothing claims a check nobody made (trademark, domain, keyword volume, revenue), prices
sit in the mission's band, and listing text fits the marketplace's limits. Failing answers are not
"corrected" by the runtime: the job reports them as failed checks.
"""

from __future__ import annotations

import re
from typing import Any

from .policy import MARKETPLACE_RULES, CommerceParams

# Claims nobody in this runtime can verify. Allowed only as "unverified" / "not checked" statements.
UNVERIFIABLE = re.compile(r"\b(trademark(ed)? (is )?(clear|available|free)|domain (is )?available|search volume of \d|\d[\d,]* (monthly )?searches|will (earn|make|generate) \$|guaranteed (sales|revenue))", re.I)
HEDGE = re.compile(r"\b(unverified|not (yet )?(checked|verified)|unknown|estimate|hypothesis)\b", re.I)
FABRICATED_HISTORY = re.compile(r"\b(\d+\+? years of experience|certified (by|in)|award[- ]winning|former(ly)? (at|with) [A-Z])", re.I)

LEVELS = {"high", "medium", "low"}


def _need(obj: dict, keys: list[str], path: str, out: list[str]) -> None:
    for k in keys:
        if k not in obj or obj[k] in (None, "", []):
            out.append(f"{path}: missing {k}")


def _cites(item: dict, ids: set[str], path: str, out: list[str]) -> None:
    cited = item.get("evidence") or []
    if not isinstance(cited, list) or not cited:
        out.append(f"{path}: no evidence cited")
        return
    unknown = [c for c in cited if c not in ids]
    if unknown:
        out.append(f"{path}: cites {', '.join(map(str, unknown))}, which the job never read")


def _claims(text: str, path: str, out: list[str]) -> None:
    for m in UNVERIFIABLE.finditer(text):
        window = text[max(0, m.start() - 80): m.end() + 80]
        if not HEDGE.search(window):
            out.append(f"{path}: claims \"{m.group(0)}\" without evidence; say it is unverified")


def check_research(a: dict[str, Any], ids: set[str], c: CommerceParams) -> list[str]:
    out: list[str] = []
    _need(a, ["question", "candidates", "uncertainty"], "research", out)
    for i, cand in enumerate(a.get("candidates") or []):
        p = f"research.candidates[{i}]"
        _need(cand, ["name", "demand_signals", "competition_gaps", "digital_suitability", "willingness_to_pay", "durability", "price_usd", "confidence", "evidence"], p, out)
        _cites(cand, ids, p, out)
        if cand.get("confidence") not in LEVELS:
            out.append(f"{p}: confidence must be high, medium or low")
        price = cand.get("price_usd")
        if isinstance(price, (int, float)) and not (c.price_min_usd <= price <= c.price_max_usd):
            out.append(f"{p}: price ${price} is outside the mission's ${c.price_min_usd:g}-${c.price_max_usd:g} band")
        _claims(" ".join(str(v) for v in cand.values()), p, out)
    if len(a.get("candidates") or []) > 3:
        out.append("research: at most 3 candidates")
    return out


def check_brief(a: dict[str, Any], ids: set[str], candidate_names: set[str]) -> list[str]:
    out: list[str] = []
    _need(a, ["recommendation", "decision", "customer_problem", "problem_validation", "competitor_overview", "buyer_sentiment", "keywords", "positioning_gaps", "visual_landscape", "confidence", "uncertainty", "evidence"], "brief", out)
    _cites(a, ids, "brief", out)
    if a.get("decision") not in {"go", "no_go", "needs_evidence"}:
        out.append("brief: decision must be go, no_go or needs_evidence")
    if a.get("confidence") not in LEVELS:
        out.append("brief: confidence must be high, medium or low")
    if candidate_names and a.get("recommendation") not in candidate_names:
        out.append("brief: recommendation must be one of the research candidates")
    pv = a.get("problem_validation") or {}
    if isinstance(pv, dict):
        _need(pv, ["status", "signals"], "brief.problem_validation", out)
        if pv.get("status") not in {"validated", "partial", "unvalidated"}:
            out.append("brief.problem_validation: status must be validated, partial or unvalidated")
        if pv.get("status") == "validated" and a.get("confidence") == "low":
            out.append("brief: a validated problem can't carry low confidence")
    _claims(str(a), "brief", out)
    return out


def check_launch(a: dict[str, Any], c: CommerceParams) -> list[str]:
    out: list[str] = []
    rules = MARKETPLACE_RULES.get(c.marketplace, {})
    _need(a, ["persona", "store_names", "positioning", "tone", "palette", "typography", "logo_direction", "mockup_style", "title_formula", "example_title", "tags", "description_template", "review_request", "checklist_30_days", "unverified"], "launch", out)
    for i, hexv in enumerate(a.get("palette") or []):
        if not re.fullmatch(r"#[0-9A-Fa-f]{6}", str(hexv)):
            out.append(f"launch.palette[{i}]: {hexv} is not a #RRGGBB color")
    tags = a.get("tags") or []
    if rules and len(tags) > rules["tags_max"]:
        out.append(f"launch.tags: {len(tags)} tags, {c.marketplace} allows {rules['tags_max']}")
    for t in tags:
        if rules and len(str(t)) > rules["tag_chars_max"]:
            out.append(f"launch.tags: \"{t}\" is over {rules['tag_chars_max']} characters")
    if rules and len(str(a.get("example_title", ""))) > rules["title_max"]:
        out.append(f"launch.example_title: over {rules['title_max']} characters")
    days = [s.get("day") for s in (a.get("checklist_30_days") or []) if isinstance(s, dict)]
    if days and (min(days) < 1 or max(days) > 30):
        out.append("launch.checklist_30_days: days run from 1 to 30")
    if len(days) < 5:
        out.append("launch.checklist_30_days: at least 5 dated steps")
    if any(re.search(r"\b(publish|list it|go live|charge|pay|send)\b", str(s.get("action", "")), re.I) and not s.get("needs_approval") for s in (a.get("checklist_30_days") or []) if isinstance(s, dict)):
        out.append("launch.checklist_30_days: a publish, payment or send step must say needs_approval")
    names = a.get("store_names") or []
    if names and not any("not checked" in str(x).lower() or "unverified" in str(x).lower() for x in a.get("unverified") or []):
        out.append("launch.unverified: must say store names, domains and trademarks were not checked")
    _claims(str(a), "launch", out)
    return out


def check_backstory(text: str) -> list[str]:
    """Professional backstories describe intended expertise, never invented history."""
    m = FABRICATED_HISTORY.search(text or "")
    return [f"backstory claims \"{m.group(0)}\"; describe intended expertise instead"] if m else []


# ── Operations crew (Andre + Connor) ─────────────────────────────────────────────────────────────────────

SEVERITIES = {"low", "medium", "high", "critical"}
CHANGE_WORDS = re.compile(r"\b(deploy|rotate|revoke|delete|disable|enable|publish|grant|change|modify|restart|merge|apply|upgrade|switch)\b", re.I)


def check_ops_review(a: dict[str, Any], ids: set[str]) -> list[str]:
    out: list[str] = []
    if a.get("overall") not in {"healthy", "degraded", "failing", "unknown"}:
        out.append("ops_review.overall: healthy, degraded, failing or unknown")
    findings = [f for f in a.get("findings") or [] if isinstance(f, dict)]
    if not findings:
        out.append("ops_review.findings: at least one finding")
    seen: set[str] = set()
    for f in findings:
        fid = str(f.get("id", ""))
        if not re.fullmatch(r"F\d{1,2}", fid) or fid in seen:
            out.append(f"ops_review.findings: id {fid or '(none)'} must be a unique F1, F2...")
        seen.add(fid)
        if f.get("severity") not in SEVERITIES:
            out.append(f"ops_review.{fid}.severity: low, medium, high or critical")
        ev = [str(x) for x in f.get("evidence") or []]
        if not ev or any(x not in ids for x in ev):
            out.append(f"ops_review.{fid}.evidence: cite the data blocks Atlas sent ({', '.join(sorted(ids)) or 'none'})")
    return out


def check_security_review(a: dict[str, Any], finding_ids: set[str], ids: set[str]) -> list[str]:
    out: list[str] = []
    covered = {str(x) for x in a.get("no_risk_found") or []}
    for r in [r for r in a.get("risks") or [] if isinstance(r, dict)]:
        fid = str(r.get("finding", ""))
        if fid != "new" and fid not in finding_ids:
            out.append(f"security_review.risk: {fid or '(none)'} is not one of Andre's findings")
        covered.add(fid)
        if r.get("severity") not in SEVERITIES:
            out.append(f"security_review.{fid}.severity: low, medium, high or critical")
        ev = [str(x) for x in r.get("evidence") or []]
        if not ev or any(x not in ids for x in ev):
            out.append(f"security_review.{fid}.evidence: cite the data blocks Atlas sent")
    missing = sorted(finding_ids - covered)
    if missing:
        out.append(f"security_review: no verdict on {', '.join(missing)}")
    return out


def check_action_plan(a: dict[str, Any], finding_ids: set[str], members: tuple[str, ...]) -> list[str]:
    out: list[str] = []
    actions = [x for x in a.get("actions") or [] if isinstance(x, dict)]
    if not actions:
        out.append("action_plan.actions: at least one action")
    for x in actions:
        n = x.get("order")
        if x.get("owner") not in (*members, "khaneil"):
            out.append(f"action_plan.{n}.owner: one of {', '.join(members)} or khaneil")
        if not [f for f in x.get("from") or [] if f in finding_ids]:
            out.append(f"action_plan.{n}.from: name the finding ids behind it")
        risky = x.get("changes_production") or CHANGE_WORDS.search(str(x.get("action", "")))
        if risky and x.get("needs_approval") is not True:
            out.append(f"action_plan.{n}: a step that changes production, access or spending must say needs_approval")
    return out
