// ATLAS-EVAL-003 Round 2: deterministic check of Andre's price claims (min, median, max, range).
// The EVAL-002 runner already computes each Gumroad search's prices in code (record.market, from
// ops/eval/eval002/n8n/01-gather.js). Andre only has to quote them, yet on pilot day 3 he called the
// $51 median "pricing ranges up to $51" (the maximum was $162), and cited the wrong search block
// for another figure. This reads every evidence point he gave, finds the search its citation names,
// and compares each price word (minimum, median, maximum, range) to the computed number.
// It grades nothing and is not part of the EVAL-002 rubric: it is the deterministic evidence step a
// reviewer (or a bounded correction) reads. Never shown to, or run by, the agent being checked.

export interface MarketStat {
  query: string;
  minPrice: number | null;
  medianPrice: number | null;
  maxPrice: number | null;
}

/** The parts of an atlas-eval002-record@1 this check reads. */
export interface PriceRecord {
  market: readonly MarketStat[];
  calls: readonly {
    agent: string;
    request: { call: number; context?: readonly { source: string }[] };
    response: { answer?: unknown } | null;
  }[];
}

export type PriceWord = "min" | "median" | "max" | "unlabeled";
export interface PriceMention { word: PriceWord; value: number; hedged: boolean }

export type PriceVerdict =
  /** The number matches the computed statistic the word names. */
  | "match"
  /** Wrong number for that word, e.g. "up to $51" when the maximum is $162. */
  | "mismatch"
  /** The text names one search but cites another search's block. */
  | "wrong_source"
  /** A price with no min/median/max word ("price bands around $7.99"): can't be checked, reported. */
  | "unlabeled";

export interface PriceFinding {
  agent: string;
  call: number;
  sourceId: string;
  point: string;
  query: string;
  word: PriceWord;
  claimed: number;
  actual: number | null;
  verdict: PriceVerdict;
  note: string;
}

export interface PriceCheck {
  findings: PriceFinding[];
  checked: number;
  matched: number;
  mismatched: number;
  wrongSource: number;
  unlabeled: number;
  /** No mismatch and no wrong source. Unlabeled figures are reported, not failed. */
  allOk: boolean;
}

const MONEY = String.raw`\$\s?(\d{1,6}(?:,\d{3})*(?:\.\d+)?)`;
const num = (s: string) => Number(s.replace(/,/g, ""));
const HEDGE = /\b(around|about|approximately|roughly|nearly|~)\s*$/i;

const RANGE = new RegExp(String.raw`(?:from|between|ranging from|ranges? from|spanning from|spanning)?\s*(free|` + MONEY + String.raw`)\s*(?:to|-|–|and|up to|through)\s*` + MONEY, "gi");
const SINGLE: readonly [Exclude<PriceWord, "unlabeled">, RegExp][] = [
  ["median", new RegExp(String.raw`\bmedian(?:\s+(?:price|prices|pricing))?(?:\s+(?:of|is|was|at|near))?\s*((?:around|about|approximately|roughly)\s*)?` + MONEY, "gi")],
  ["max", new RegExp(String.raw`\b(?:up to|as high as|max(?:imum)?(?:\s+price)?(?:\s+(?:of|is|at))?|top(?:\s+price)?(?:\s+(?:of|is|at))?|highest(?:\s+price)?(?:\s+(?:of|is|at))?)\s*((?:around|about|approximately|roughly)\s*)?` + MONEY, "gi")],
  ["min", new RegExp(String.raw`\b(?:as low as|min(?:imum)?(?:\s+price)?(?:\s+(?:of|is|at))?|lowest(?:\s+price)?(?:\s+(?:of|is|at))?|starting at)\s*((?:around|about|approximately|roughly)\s*)?` + MONEY, "gi")],
];

/** Every price in one sentence, with the statistic it names. Ranges count as a min and a max. */
export function priceMentions(text: string): PriceMention[] {
  const out: PriceMention[] = [];
  let rest = text;
  rest = rest.replace(RANGE, (m, lo: string, loNum: string | undefined, hi: string, offset: number) => {
    const hedged = HEDGE.test(text.slice(0, offset));
    out.push({ word: "min", value: /free/i.test(lo) ? 0 : num(loNum!), hedged }, { word: "max", value: num(hi), hedged });
    return " ".repeat(m.length);
  });
  for (const [word, re] of SINGLE) {
    rest = rest.replace(re, (m, hedge: string | undefined, v: string, offset: number) => {
      out.push({ word, value: num(v), hedged: Boolean(hedge) || HEDGE.test(rest.slice(0, offset)) });
      return " ".repeat(m.length);
    });
  }
  for (const m of rest.matchAll(new RegExp(MONEY, "g"))) out.push({ word: "unlabeled", value: num(m[1]), hedged: HEDGE.test(rest.slice(0, m.index)) });
  return out;
}

/** Exact to the cent; a hedged figure ("around $27") may be off by 5%. */
export const priceMatches = (claimed: number, actual: number, hedged: boolean) =>
  Math.abs(claimed - actual) <= 0.011 || (hedged && Math.abs(claimed - actual) <= actual * 0.05);

const queryOf = (url: string): string | null => {
  try {
    const u = new URL(url);
    return u.hostname === "discover.gumroad.com" && u.pathname.startsWith("/products/search") ? (u.searchParams.get("query") ?? "").toLowerCase() : null;
  } catch { return null; }
};

const STAT: Record<Exclude<PriceWord, "unlabeled">, keyof MarketStat> = { min: "minPrice", median: "medianPrice", max: "maxPrice" };

/** Evidence points ({source_id, point}) anywhere in an answer. */
function pointsOf(answer: unknown): { sourceId: string; point: string }[] {
  const out: { sourceId: string; point: string }[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.point === "string" && typeof o.source_id === "string") out.push({ sourceId: o.source_id, point: o.point });
    Object.values(o).forEach(walk);
  };
  walk(answer);
  return out;
}

/** Checks every price claim an agent tied to a marketplace search block. Defaults to Andre. */
export function checkPriceClaims(record: PriceRecord, agent = "benjaire-ops-monitor"): PriceCheck {
  const stats = new Map(record.market.map((m) => [m.query.toLowerCase(), m]));
  // Longest first, so "desktop wallpaper 4k" wins over a shorter query it contains.
  const names = [...stats.keys()].sort((a, b) => b.length - a.length);
  const findings: PriceFinding[] = [];
  for (const c of record.calls) {
    if (c.agent !== agent || !c.response?.answer) continue;
    for (const { sourceId, point } of pointsOf(c.response.answer)) {
      const n = /^C(\d+)$/.exec(sourceId);
      const cited = n ? queryOf(c.request.context?.[Number(n[1]) - 1]?.source ?? "") : null;
      if (!cited) continue; // not a marketplace search block: other checks cover it
      const named = names.find((q) => point.toLowerCase().includes(q)) ?? null;
      const base = { agent, call: c.request.call, sourceId, point };
      for (const m of priceMentions(point)) {
        if (named && named !== cited) {
          findings.push({ ...base, query: cited, word: m.word, claimed: m.value, actual: null, verdict: "wrong_source", note: `Names "${named}" but cites ${sourceId}, the "${cited}" search` });
          continue;
        }
        const s = stats.get(cited);
        if (m.word === "unlabeled" || !s) {
          findings.push({ ...base, query: cited, word: m.word, claimed: m.value, actual: null, verdict: "unlabeled", note: s ? "Price without min, median or max: can't be checked" : `No computed prices for "${cited}"` });
          continue;
        }
        const actual = s[STAT[m.word]] as number | null;
        const ok = actual !== null && priceMatches(m.value, actual, m.hedged);
        const hit = ok ? null : (Object.entries(STAT) as [PriceWord, keyof MarketStat][]).find(([, k]) => typeof s[k] === "number" && priceMatches(m.value, s[k] as number, m.hedged))?.[0];
        findings.push({ ...base, query: cited, word: m.word, claimed: m.value, actual, verdict: ok ? "match" : "mismatch", note: ok ? "" : `Says ${m.word} $${m.value}; computed ${m.word} is $${actual}${hit ? ` ($${m.value} is the ${hit})` : ""}` });
      }
    }
  }
  const count = (v: PriceVerdict) => findings.filter((f) => f.verdict === v).length;
  const r = { findings, checked: findings.length, matched: count("match"), mismatched: count("mismatch"), wrongSource: count("wrong_source"), unlabeled: count("unlabeled") };
  return { ...r, allOk: r.mismatched === 0 && r.wrongSource === 0 };
}
