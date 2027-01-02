"""price-evidence 1.0.0: stated prices per source, summarized against a mission's price band.

Pilot tool for Leila's product research (ATLAS-AGENT-DEV-001). Pure function: it reads the public pages
and search results the site already fetched (each with its source id, such as E1) and returns every
price it finds tied to that id, so a crew can cite real numbers instead of guessing. No network, no
model, no files. Runs only in the tool sandbox.
"""

import re
import statistics

MAX_OBSERVATIONS = 200
MAX_PRICE = 10_000

# $12, $12.99, $1,250, US$12, USD 12, 12 USD, 12.99 dollars; a range like $3-$12 or $3 to $12.
AMOUNT = r"\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?"
PRICE = re.compile(
    r"(?:(?:US)?\$|USD\s?)(?P<a>" + AMOUNT + r")"
    r"(?:\s?(?:-|–|to)\s?(?:(?:US)?\$|USD\s?)?(?P<b>" + AMOUNT + r"))?"
    r"|(?P<c>" + AMOUNT + r")\s?(?:USD|dollars?)\b",
    re.I,
)


def _num(text):
    return round(float(text.replace(",", "")), 2)


def _context(text, start, end):
    snippet = text[max(0, start - 40): end + 40]
    return " ".join(snippet.split())[:120]


def _percentile(values, q):
    if len(values) == 1:
        return values[0]
    cuts = statistics.quantiles(values, n=4, method="inclusive")
    return round(cuts[0] if q == 25 else cuts[2], 2)


def _summary(prices, lo, hi):
    if not prices:
        return {"count": 0, "min": None, "max": None, "median": None, "p25": None, "p75": None, "in_band": 0, "below_band": 0, "above_band": 0}
    s = sorted(prices)
    return {
        "count": len(s),
        "min": s[0],
        "max": s[-1],
        "median": round(statistics.median(s), 2),
        "p25": _percentile(s, 25),
        "p75": _percentile(s, 75),
        "in_band": sum(1 for p in s if lo <= p <= hi),
        "below_band": sum(1 for p in s if p < lo),
        "above_band": sum(1 for p in s if p > hi),
    }


def run(data):
    if not isinstance(data, dict):
        return {"error": "input must be an object with sources and band"}
    band = data.get("band") if isinstance(data.get("band"), dict) else {}
    lo = band.get("min_usd")
    hi = band.get("max_usd")
    if not isinstance(lo, (int, float)) or not isinstance(hi, (int, float)) or lo < 0 or lo > hi:
        return {"error": "band needs min_usd <= max_usd, both numbers"}
    sources = data.get("sources") if isinstance(data.get("sources"), list) else []
    observations = []
    seen_ids = []
    for src in sources:
        if not isinstance(src, dict) or not isinstance(src.get("id"), str) or not isinstance(src.get("text"), str):
            continue
        sid = src["id"]
        if sid in seen_ids:
            continue
        seen_ids.append(sid)
        for m in PRICE.finditer(src["text"]):
            if len(observations) >= MAX_OBSERVATIONS:
                break
            raw = [m.group("a"), m.group("b")] if m.group("a") else [m.group("c")]
            for i, part in enumerate(x for x in raw if x):
                value = _num(part)
                if value <= 0 or value > MAX_PRICE or len(observations) >= MAX_OBSERVATIONS:
                    continue
                observations.append({
                    "source_id": sid,
                    "price_usd": value,
                    "range_end": "low" if (m.group("b") and i == 0) else ("high" if m.group("b") else None),
                    "context": _context(src["text"], m.start(), m.end()),
                })
    by_source = []
    for sid in seen_ids:
        prices = [o["price_usd"] for o in observations if o["source_id"] == sid]
        by_source.append({"source_id": sid, **_summary(prices, lo, hi)})
    all_prices = [o["price_usd"] for o in observations]
    evidence = [b["source_id"] for b in by_source if b["count"]]
    notes = []
    if not observations:
        notes.append("No stated prices found in any source; price claims would be unsupported.")
    if len(observations) >= MAX_OBSERVATIONS:
        notes.append(f"Stopped at {MAX_OBSERVATIONS} prices.")
    return {
        "tool": "price-evidence",
        "version": "1.0.0",
        "band": {"min_usd": lo, "max_usd": hi},
        "summary": _summary(all_prices, lo, hi),
        "by_source": by_source,
        "observations": observations,
        "evidence": evidence,
        "notes": notes,
    }
