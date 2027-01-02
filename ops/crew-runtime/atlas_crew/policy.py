"""Execution limits for one crew job, and the autonomy levels that bound what a job may do.

Every number here is a ceiling. The job's envelope from Atlas may lower one, never raise it: a mission
that asks for more calls, more time or more money than these gets the ceiling, and the reason is logged.

The commerce parameters come from the recovered CrewAI Commerce Pipeline (multi-agent-commerce-pipeline
at 230605f): $5-$35 price band, 7-day freshness, 5 launches a week, 24 h cooldown, 3 strikes then pause.
They are reference settings a mission can change, not rules for every product.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field, replace
from typing import Any

# Level 0 advisory .. 4 governed operational autonomy (ATLAS-INTEL-001 section 10). The runtime itself
# never takes an outside action, so every level here only widens which READ tools a job may use.
# Andre's read-only Atlas record tools (server/runtime/opsTools.ts OPS_TOOLS). The site runs them; on the
# worker they only hand CrewAI the counts the site returned for the step Andre took. web_search: Google
# results for Leila's scout and analyst, run by the site with its Serper key (server/runtime/webSearch.ts).
ATLAS_RECORD_TOOLS = frozenset({"site_health", "database_health", "mission_board", "cloud_worker", "recent_failures"})
# Approved Python tools that run only in the no-network tool sandbox (sandbox_tools.py, ATLAS-AGENT-DEV-001).
# Read-only by construction: they see the pages the job already read and return numbers.
SANDBOX_TOOL_NAMES = frozenset({"price_evidence"})

AUTONOMY_TOOLS: dict[int, frozenset[str]] = {
    0: frozenset(),
    1: frozenset({"public_page", "web_search"}) | ATLAS_RECORD_TOOLS | SANDBOX_TOOL_NAMES,
    2: frozenset({"public_page", "web_search"}) | ATLAS_RECORD_TOOLS | SANDBOX_TOOL_NAMES,
    3: frozenset({"public_page", "web_search"}) | ATLAS_RECORD_TOOLS | SANDBOX_TOOL_NAMES,
    4: frozenset({"public_page", "web_search"}) | ATLAS_RECORD_TOOLS | SANDBOX_TOOL_NAMES,
}

# Tools that would act outside Atlas. None is implemented; a job naming one is refused before it starts.
FORBIDDEN_TOOLS = frozenset({
    "publish_listing", "send_email", "send_message", "stripe", "payment", "purchase", "transfer_funds",
    "delete", "deploy", "grant_permission", "shell", "file_write", "local_files", "create_agent",
})


@dataclass(frozen=True)
class CommerceParams:
    price_min_usd: float = 5.0
    price_max_usd: float = 35.0
    freshness_days: int = 7
    weekly_launch_cap: int = 5
    cooldown_hours: int = 24
    strikes_before_pause: int = 3
    marketplace: str = "etsy"


# Marketplace listing rules, checked 2026-12-19 against Etsy Help "How to Use Tags to Get Found in Search"
# (help.etsy.com/hc/articles/360000336307): 13 tags of up to 20 characters, titles up to 140 characters.
MARKETPLACE_RULES: dict[str, dict[str, int]] = {
    "etsy": {"title_max": 140, "tags_max": 13, "tag_chars_max": 20},
}


@dataclass(frozen=True)
class RuntimePolicy:
    autonomy: int = 1
    max_model_calls: int = 3        # the site sends each crew's own number (Leila's six specialists: 6)
    max_iter: int = 2               # CrewAI agent loop iterations per task
    max_runtime_s: int = 420        # inside the worker's 10 minute job ceiling
    max_rpm: int = 5                # Gemini free-tier default minute limit
    budget_usd: float = 0.0         # pilot runs on the free tier; any priced call is refused
    max_context_chars: int = 40_000
    allow_delegation: bool = False
    tools: frozenset[str] = field(default_factory=lambda: frozenset({"public_page"}))
    commerce: CommerceParams = field(default_factory=CommerceParams)

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["tools"] = sorted(self.tools)
        return d


CEILING = RuntimePolicy(autonomy=2, max_model_calls=11, max_iter=6, max_runtime_s=540, max_rpm=8, budget_usd=1.50)
"""Hard ceilings. $1.50 matches Leila's existing n8n session budget, so the runtime can never exceed it.
11 calls and 6 loop turns (Khaneil 2026-12-22, the agentic standard): Leila's crew, whose scout and analyst
search and answer in up to 3 and 4 steps before four more specialists, and the operations crew, Andre's
investigation (up to 5 steps, one retry included), Connor's review and the plan."""


class PolicyError(ValueError):
    pass


def from_envelope(limits: dict[str, Any] | None, notes: list[str] | None = None) -> RuntimePolicy:
    """The job's policy: defaults, lowered (never raised) by what Atlas sent."""
    notes = notes if notes is not None else []
    p = RuntimePolicy()
    if not limits:
        return p
    out: dict[str, Any] = {}
    for key in ("autonomy", "max_model_calls", "max_iter", "max_runtime_s", "max_rpm", "budget_usd", "max_context_chars"):
        if key not in limits:
            continue
        v = limits[key]
        if not isinstance(v, (int, float)) or isinstance(v, bool) or v < 0:
            raise PolicyError(f"{key} must be a number of 0 or more.")
        ceiling = getattr(CEILING, key)
        if v > ceiling:
            notes.append(f"{key} {v} is above the runtime ceiling {ceiling}; using {ceiling}.")
            v = ceiling
        out[key] = type(getattr(p, key))(v)
    if "tools" in limits:
        asked = set(limits["tools"] or [])
        bad = asked & FORBIDDEN_TOOLS
        if bad:
            raise PolicyError(f"Refused: the runtime never runs {', '.join(sorted(bad))}.")
        level = out.get("autonomy", p.autonomy)
        unknown = asked - AUTONOMY_TOOLS[level]
        if unknown:
            raise PolicyError(f"Autonomy level {level} doesn't allow {', '.join(sorted(unknown))}.")
        out["tools"] = frozenset(asked)
    if limits.get("allow_delegation"):
        notes.append("Delegation was asked for; the pilot runtime never delegates.")
    if "commerce" in limits and isinstance(limits["commerce"], dict):
        c = limits["commerce"]
        known = {k: c[k] for k in CommerceParams.__dataclass_fields__ if k in c}
        out["commerce"] = replace(p.commerce, **known)
    p = replace(p, **out)
    if p.commerce.price_min_usd > p.commerce.price_max_usd:
        raise PolicyError("price_min_usd is above price_max_usd.")
    return p
