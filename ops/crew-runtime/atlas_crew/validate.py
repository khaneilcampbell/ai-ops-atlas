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


def _hedged(text: str) -> bool:
    return bool(HEDGE.search(text))


HEX = re.compile(r"#[0-9A-Fa-f]{6}")
NEEDS_APPROVAL = re.compile(r"\b(publish\w*|list(ing)? (it|them|the)|go live|launch the (store|shop)|price|charge|pay|buy|purchas\w*|email\w*|send|post\w*|upload\w*|advertis\w*|run ads?)\b", re.I)


def check_niche(a: dict[str, Any], ids: set[str], c: CommerceParams) -> list[str]:
    out: list[str] = []
    _need(a, ["candidates", "chosen_niche", "why_chosen", "uncertainty"], "niche_scout", out)
    cands = [x for x in a.get("candidates") or [] if isinstance(x, dict)]
    if not 3 <= len(cands) <= 5:
        out.append(f"niche_scout: {len(cands)} candidates; the scout evaluates 3 to 5")
    for i, cand in enumerate(cands):
        p = f"niche_scout.candidates[{i}]"
        _need(cand, ["name", "demand_signal", "competition_gap", "digital_fit", "willingness_to_pay", "durability", "price_usd", "confidence", "evidence"], p, out)
        _cites(cand, ids, p, out)
        if cand.get("confidence") not in LEVELS:
            out.append(f"{p}: confidence must be high, medium or low")
        price = cand.get("price_usd")
        if isinstance(price, (int, float)) and not (c.price_min_usd <= price <= c.price_max_usd):
            out.append(f"{p}: price ${price} is outside the mission's ${c.price_min_usd:g}-${c.price_max_usd:g} band")
        _claims(" ".join(str(v) for v in cand.values()), p, out)
    if cands and a.get("chosen_niche") not in {x.get("name") for x in cands}:
        out.append("niche_scout: the chosen niche must be one of the candidates")
    return out


def check_market(a: dict[str, Any], ids: set[str]) -> list[str]:
    out: list[str] = []
    _need(a, ["niche", "competitor_overview", "buyer_sentiment", "keywords", "positioning_gaps", "visual_landscape", "problem_validation", "decision", "confidence", "uncertainty"], "market_analysis", out)
    for i, comp in enumerate(a.get("competitor_overview") or []):
        if isinstance(comp, dict):
            _cites(comp, ids, f"market_analysis.competitor_overview[{i}]", out)
    for part in ("buyer_sentiment", "visual_landscape"):
        if isinstance(a.get(part), dict):
            _cites(a[part], ids, f"market_analysis.{part}", out)
    gaps = [g for g in a.get("positioning_gaps") or [] if isinstance(g, dict)]
    if len(gaps) < 2:
        out.append("market_analysis.positioning_gaps: at least 2 gaps")
    for i, g in enumerate(gaps):
        _cites(g, ids, f"market_analysis.positioning_gaps[{i}]", out)
    if len(a.get("keywords") or []) > 10:
        out.append("market_analysis.keywords: at most 10")
    if a.get("decision") not in {"go", "no_go", "needs_evidence"}:
        out.append("market_analysis: decision must be go, no_go or needs_evidence")
    if a.get("confidence") not in LEVELS:
        out.append("market_analysis: confidence must be high, medium or low")
    pv = a.get("problem_validation") or {}
    if isinstance(pv, dict):
        if pv.get("status") not in {"validated", "partial", "unvalidated"}:
            out.append("market_analysis.problem_validation: status must be validated, partial or unvalidated")
        if pv.get("status") == "validated" and a.get("confidence") == "low":
            out.append("market_analysis: a validated problem can't carry low confidence")
    if re.search(r"\$[\d,]+(k)?\s*(/|per|a)\s*month", str(a.get("competitor_overview")), re.I) and not _hedged(str(a.get("competitor_overview"))):
        out.append("market_analysis.competitor_overview: revenue stated as fact; say it is an estimate")
    _claims(str(a), "market_analysis", out)
    return out


def check_brand(a: dict[str, Any]) -> list[str]:
    out: list[str] = []
    _need(a, ["refined_niche", "persona", "store_names", "recommended_name", "recommended_reason", "positioning_statement", "tone", "based_on", "unverified"], "brand_strategy", out)
    names = [n.get("name") for n in a.get("store_names") or [] if isinstance(n, dict)]
    if len(names) != 3:
        out.append("brand_strategy.store_names: exactly 3 options")
    if names and a.get("recommended_name") not in names:
        out.append("brand_strategy: the recommended name must be one of the options")
    if len(a.get("tone") or []) != 3:
        out.append("brand_strategy.tone: exactly 3 adjectives")
    if not a.get("based_on"):
        out.append("brand_strategy.based_on: name the research findings it rests on")
    if not any(re.search(r"not (yet )?(checked|verified)|unverified", str(x), re.I) for x in a.get("unverified") or []):
        out.append("brand_strategy.unverified: must say store names, domains and trademarks were not checked")
    _claims(str(a), "brand_strategy", out)
    return out


def check_visual(a: dict[str, Any]) -> list[str]:
    out: list[str] = []
    _need(a, ["primary_palette", "neutrals", "fonts", "logo", "aesthetic", "mockup_styles", "differentiation", "based_on"], "visual_identity", out)
    prim, neut = a.get("primary_palette") or [], a.get("neutrals") or []
    if not 2 <= len(prim) <= 3:
        out.append("visual_identity.primary_palette: 2 to 3 colors")
    if not 1 <= len(neut) <= 2:
        out.append("visual_identity.neutrals: 1 to 2 colors")
    for i, sw in enumerate(list(prim) + list(neut)):
        if not isinstance(sw, dict) or not HEX.fullmatch(str(sw.get("hex", ""))):
            out.append(f"visual_identity: color {i + 1} is not a #RRGGBB hex code")
    logo = a.get("logo") or {}
    if isinstance(logo, dict) and logo.get("type") not in {"wordmark", "icon", "combo"}:
        out.append("visual_identity.logo: type is wordmark, icon or combo")
    if len(a.get("mockup_styles") or []) != 3:
        out.append("visual_identity.mockup_styles: exactly 3")
    return out


def check_copy(a: dict[str, Any], c: CommerceParams) -> list[str]:
    out: list[str] = []
    rules = MARKETPLACE_RULES.get(c.marketplace, {})
    _need(a, ["tagline", "tone_guide", "title_formula", "example_title", "description_template", "tags", "review_request"], "copy_seo", out)
    if len(str(a.get("tagline", "")).split()) > 10:
        out.append("copy_seo.tagline: 10 words at most")
    guide = [g for g in a.get("tone_guide") or [] if isinstance(g, dict)]
    if len(guide) != 3 or any(len(g.get("bullets") or []) != 3 for g in guide):
        out.append("copy_seo.tone_guide: 3 bullets for each of the 3 tone adjectives")
    if len(a.get("description_template") or []) != 5:
        out.append("copy_seo.description_template: 5 sections")
    tags = [str(t) for t in a.get("tags") or []]
    want = rules.get("tags_max", 13)
    if len(tags) != want:
        out.append(f"copy_seo.tags: {len(tags)} tags; the plan uses exactly {want}")
    if len({t.lower() for t in tags}) != len(tags):
        out.append("copy_seo.tags: duplicate tags")
    for t in tags:
        if rules and len(t) > rules["tag_chars_max"]:
            out.append(f"copy_seo.tags: \"{t}\" is over {rules['tag_chars_max']} characters")
    if rules and len(str(a.get("example_title", ""))) > rules["title_max"]:
        out.append(f"copy_seo.example_title: over {rules['title_max']} characters")
    _claims(str(a), "copy_seo", out)
    return out


def check_launch_plan(a: dict[str, Any]) -> list[str]:
    out: list[str] = []
    _need(a, ["cover", "research_summary", "weeks", "unverified", "approvals_needed"], "launch_plan", out)
    weeks = [w for w in a.get("weeks") or [] if isinstance(w, dict)]
    if [w.get("week") for w in weeks] != [1, 2, 3, 4]:
        out.append("launch_plan.weeks: weeks 1 to 4, in order")
    gated = 0
    for w in weeks:
        acts = [x for x in w.get("actions") or [] if isinstance(x, dict)]
        if not 5 <= len(acts) <= 7:
            out.append(f"launch_plan.weeks[{w.get('week')}]: 5 to 7 actions")
        if not str(w.get("free_tool", "")).strip():
            out.append(f"launch_plan.weeks[{w.get('week')}]: name a free tool")
        for x in acts:
            if NEEDS_APPROVAL.search(str(x.get("action", ""))) and x.get("needs_approval") is not True:
                out.append(f"launch_plan.weeks[{w.get('week')}]: \"{str(x.get('action'))[:60]}\" publishes, prices, pays or contacts someone, so it must say needs_approval")
            gated += x.get("needs_approval") is True
    if gated and not a.get("approvals_needed"):
        out.append("launch_plan.approvals_needed: list the approvals Khaneil must give")
    _claims(str(a), "launch_plan", out)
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
