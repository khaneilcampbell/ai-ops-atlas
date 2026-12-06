import { sensitiveActionsAsked, SENSITIVE_ACTIONS, type SensitiveAction } from "../missions/governance";
import { MISSION_LIMITS } from "../missions/types";

// Natural language Mission Control, intent and context engine. Turns one message from Khaneil into
// a typed, validated intent: what kind of outcome (personal, business, engineering), which mode,
// deadline, budget, deliverables, constraints, and which existing agents, missions or workflows it
// refers to. Deterministic rules, no model: the same words always give the same intent, and the
// output passes `validateIntent` before anything else reads it. A model provider can be put in
// front later (see `IntentProvider`), but its answer must pass the same validator, so it can only
// suggest data, never decide what runs.

export const MODES = ["ask", "research", "strategize", "execute", "monitor"] as const;
export type Mode = (typeof MODES)[number];

export const MODE_LABEL: Record<Mode, string> = {
  ask: "Ask",
  research: "Research",
  strategize: "Strategize",
  execute: "Execute",
  monitor: "Monitor",
};

export const MODE_NOTE: Record<Mode, string> = {
  ask: "Answers from what Atlas already knows. Nothing runs.",
  research: "Plans research for agents to do, with sources.",
  strategize: "Plans options and a decision report. Dry run unless you send it live.",
  execute: "Plans the full mission for your approval.",
  monitor: "Follows running missions, approvals and failures.",
};

export const DOMAINS = ["personal", "business", "engineering"] as const;
export type Domain = (typeof DOMAINS)[number];

export interface Reference {
  kind: "agent" | "mission" | "workflow";
  id: string;
  label: string;
  /** The words in the message that matched. */
  matched: string;
}

export interface ExtractedIntent {
  schema: "atlas-intent/1";
  text: string;
  mode: Mode;
  /** Whether the mode came from the words or from the mode Khaneil picked. */
  modeSource: "words" | "picked";
  domain: Domain | null;
  /** The outcome in Khaneil's words, with deadline and budget phrases removed. */
  objective: string;
  deadline: string | null;
  budgetUsd: number | null;
  deliverables: string[];
  constraints: string[];
  /** "ten jobs" -> 10. */
  count: number | null;
  references: Reference[];
  /** Two or more things matched the same words; Atlas asks which one. */
  ambiguous: { matched: string; options: Reference[] }[];
  sensitive: SensitiveAction[];
  /** "status", "cancel it", "make it cheaper": follow-ups about the conversation's mission. */
  followUp: FollowUp | null;
}

export type FollowUp =
  | { kind: "status" }
  | { kind: "cancel" }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "budget"; usd: number }
  | { kind: "cheaper" }
  | { kind: "live" }
  | { kind: "dry_run" };

export interface ReferenceIndex {
  agents: { id: string; name: string; aliases?: string[] }[];
  missions: { id: string; code: string; title: string }[];
  workflows: { id: string; name: string }[];
}

export const EMPTY_INDEX: ReferenceIndex = { agents: [], missions: [], workflows: [] };

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

// ---- Mode ---------------------------------------------------------------------------------------

const MODE_WORDS: { mode: Mode; re: RegExp }[] = [
  { mode: "monitor", re: /^(status|how(?:'s| is) (?:it|the mission) going|what(?:'s| is) running|monitor|watch|follow)\b|\b(progress of|status of (?:the )?mission|any (?:blocked|failed) (?:missions?|tasks?))\b/i },
  { mode: "strategize", re: /\b(strateg\w*|options?|scenarios?|should (?:i|we)|decide|trade-?offs?|roadmap|plan for (?:the )?(?:next|q[1-4]))\b/i },
  { mode: "research", re: /\b(research|find|look (?:up|into)|investigate|compare|validate|analy[sz]e|rank|discover|scan)\b/i },
  { mode: "execute", re: /\b(do|run|start|execute|coordinate|produce|prepare|build|draft|create|make|audit|organi[sz]e)\b/i },
  { mode: "ask", re: /^(what|who|which|when|where|why|how many|how much|is|are|did|does|do i|can you tell|tell me|brief me|show me)\b/i },
];

export function modeFromWords(text: string): Mode | null {
  return MODE_WORDS.find((m) => m.re.test(text))?.mode ?? null;
}

// ---- Domain -------------------------------------------------------------------------------------

const DOMAIN_WORDS: { domain: Domain; re: RegExp }[] = [
  { domain: "personal", re: /\b(my (?:finances?|money|budget|savings|portfolio|investments?|career|resume|cv|health|family|taxes?)|personal|job (?:opportunit\w*|search|applications?|openings?|offers?)|jobs?\b(?! queue)|career|interview|salary|household)\b/i },
  { domain: "engineering", re: /\b(atlas|repos?|repositor\w*|code|ci|builds?|tests?|deploy\w*|bugs?|workflows?|n8n|automations?|reliab\w*|uptime|incidents?|engineering|pull requests?|prs?|github)\b/i },
  { domain: "business", re: /\b(benjaire|business|products?|market\w*|customers?|clients?|revenue|sales|competitors?|pricing|brand|shop|store|commerce|opportunit\w*)\b/i },
];

export function domainOf(text: string): Domain | null {
  return DOMAIN_WORDS.find((d) => d.re.test(text))?.domain ?? null;
}

// ---- Deadline -----------------------------------------------------------------------------------

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, a: 1 };

const endOfDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(23, 59, 0, 0);
  return x;
};

/** A deadline phrase and the date it means, read against `now` in local time. */
export function deadlineOf(text: string, now: number): { phrase: string; at: string } | null {
  const t = text.toLowerCase();
  const base = new Date(now);
  let m: RegExpMatchArray | null;
  if ((m = t.match(/\b(?:by |before |due )?(today|tonight|end of (?:the )?day|eod)\b/))) return { phrase: m[0], at: endOfDay(base).toISOString() };
  if ((m = t.match(/\b(?:by |before |due )?tomorrow\b/))) {
    const d = new Date(base);
    d.setDate(d.getDate() + 1);
    return { phrase: m[0], at: endOfDay(d).toISOString() };
  }
  if ((m = t.match(/\bin (\d+|[a-z]+) (hours?|days?|weeks?)\b/))) {
    const n = Number(m[1]) || NUMBER_WORDS[m[1]] || 0;
    if (n > 0) {
      const ms = m[2].startsWith("hour") ? 3_600_000 : m[2].startsWith("day") ? 86_400_000 : 7 * 86_400_000;
      return { phrase: m[0], at: new Date(now + n * ms).toISOString() };
    }
  }
  if ((m = t.match(/\b(?:by |before |due )?(?:the )?end of (?:the )?(week|month)\b|\bthis (week|month)\b/))) {
    const unit = m[1] ?? m[2];
    const d = new Date(base);
    if (unit === "week") d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7));
    else d.setMonth(d.getMonth() + 1, 0);
    return { phrase: m[0], at: endOfDay(d).toISOString() };
  }
  if ((m = t.match(new RegExp(`\\b(?:by |before |due |on )(?:next )?(${DAYS.join("|")})\\b`)))) {
    const want = DAYS.indexOf(m[1]);
    const d = new Date(base);
    const ahead = (want - d.getDay() + 7) % 7 || 7;
    d.setDate(d.getDate() + ahead);
    return { phrase: m[0], at: endOfDay(d).toISOString() };
  }
  if ((m = t.match(new RegExp(`\\b(?:by |before |due |on )(${MONTHS.join("|")})[a-z]* (\\d{1,2})\\b`)))) {
    const d = new Date(base.getFullYear(), MONTHS.indexOf(m[1]), Number(m[2]));
    if (d.getTime() < now - 86_400_000) d.setFullYear(d.getFullYear() + 1);
    return { phrase: m[0], at: endOfDay(d).toISOString() };
  }
  if ((m = t.match(/\b(?:by |before |due |on )(\d{4}-\d{2}-\d{2})\b/))) {
    const d = new Date(`${m[1]}T23:59:00`);
    if (!Number.isNaN(d.getTime())) return { phrase: m[0], at: d.toISOString() };
  }
  return null;
}

// ---- Budget, count, deliverables, constraints ---------------------------------------------------

export function budgetOf(text: string): { phrase: string; usd: number } | null {
  const m = text.match(/\b(?:(?:under|below|max(?:imum)?|at most|no more than|up to|budget(?: of| is)?|spend(?: up to)?|for|within|cap(?:ped)? at)\s+)?\$\s?(\d+(?:\.\d{1,2})?)\b|\b(\d+(?:\.\d{1,2})?) ?(?:dollars|usd)\b/i);
  if (!m) return null;
  const usd = Number(m[1] ?? m[2]);
  return Number.isFinite(usd) && usd > 0 ? { phrase: m[0], usd: Math.round(usd * 100) / 100 } : null;
}

export function countOf(text: string): number | null {
  const m = text.toLowerCase().match(/\b(?:top |best )?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\b (?:[a-z-]+ ){0,3}(?:jobs?|roles?|opportunit\w*|ideas?|products?|competitors?|options?|leads?|items?|workflows?|improvements?|recommendations?)/);
  if (!m) return null;
  const n = Number(m[1]) || NUMBER_WORDS[m[1]] || 0;
  return n > 0 ? n : null;
}

const DELIVERABLE_WORDS: { label: string; re: RegExp }[] = [
  { label: "Ranked list", re: /\b(rank\w*|top \d+|shortlist|ranked list)\b/i },
  { label: "Report", re: /\breport\b/i },
  { label: "PDF", re: /\bpdf\b/i },
  { label: "Summary", re: /\b(summary|summari[sz]e|brief)\b/i },
  { label: "Recommendation", re: /\b(recommend\w*|advice|should (?:i|we))\b/i },
  { label: "Plan", re: /\b(plan|roadmap)\b/i },
  { label: "Requirements", re: /\brequirements?\b/i },
  { label: "Competitor analysis", re: /\bcompetit\w*\b/i },
  { label: "Market research", re: /\bmarket\b/i },
  { label: "Financial analysis", re: /\bfinanc\w* analysis|\bcash ?flow\b|\bspending\b/i },
  { label: "Audit findings", re: /\baudit\b/i },
];

export function deliverablesOf(text: string): string[] {
  return DELIVERABLE_WORDS.filter((d) => d.re.test(text)).map((d) => d.label);
}

/** "don't contact anyone", "only read-only data", "without spending": kept word for word. */
export function constraintsOf(text: string): string[] {
  const out: string[] = [];
  const re = /\b(?:(?:do not|don't|never|without|no|only|must|keep it|avoid)\b[^.,;!?]{3,80})/gi;
  for (const m of text.matchAll(re)) {
    const c = clean(m[0]);
    if (/^no (?:more than|later than)\b/i.test(c)) continue;
    out.push(c);
  }
  return [...new Set(out)].slice(0, 6);
}

// ---- References ---------------------------------------------------------------------------------

const word = (s: string) => new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");

export function referencesOf(text: string, index: ReferenceIndex): { references: Reference[]; ambiguous: ExtractedIntent["ambiguous"] } {
  const refs: Reference[] = [];
  for (const m of index.missions) {
    if (word(m.code).test(text)) refs.push({ kind: "mission", id: m.id, label: `${m.code} ${m.title}`, matched: m.code });
  }
  for (const w of index.workflows) {
    if (w.name.length >= 6 && word(w.name).test(text)) refs.push({ kind: "workflow", id: w.id, label: w.name, matched: w.name });
  }
  const byWord = new Map<string, Reference[]>();
  for (const a of index.agents) {
    for (const n of [a.name, ...(a.aliases ?? [])]) {
      if (n.length < 3 || !word(n).test(text)) continue;
      const key = n.toLowerCase();
      const list = byWord.get(key) ?? [];
      if (!list.some((r) => r.id === a.id)) list.push({ kind: "agent", id: a.id, label: a.name, matched: n });
      byWord.set(key, list);
    }
  }
  const ambiguous: ExtractedIntent["ambiguous"] = [];
  for (const [matched, list] of byWord) {
    if (list.length === 1) {
      if (!refs.some((r) => r.id === list[0].id)) refs.push(list[0]);
    } else ambiguous.push({ matched, options: list });
  }
  return { references: refs, ambiguous };
}

// ---- Follow-ups ---------------------------------------------------------------------------------

export function followUpOf(text: string): FollowUp | null {
  const t = clean(text).toLowerCase();
  if (/^(status|update|progress|how(?:'s| is) it going|where are we|any news)\??$/.test(t)) return { kind: "status" };
  if (/^(cancel|stop|abort|kill)(?: it| that| the mission| this)?[.!]?$/.test(t)) return { kind: "cancel" };
  if (/^pause(?: it| that| the mission)?[.!]?$/.test(t)) return { kind: "pause" };
  if (/^(resume|continue|carry on)(?: it| that| the mission)?[.!]?$/.test(t)) return { kind: "resume" };
  if (/^(make it |go )?(cheaper|less expensive|lower (?:the )?(?:cost|budget))[.!]?$/.test(t)) return { kind: "cheaper" };
  if (/^(make it |run it |go )?live[.!]?$/.test(t) || /^(for real|run it for real)[.!]?$/.test(t)) return { kind: "live" };
  if (/^(make it |run it as )?(a )?dry[- ]?run[.!]?$/.test(t)) return { kind: "dry_run" };
  const b = t.match(/^(?:set |change |make )?(?:the )?budget (?:to |is |of )?\$?\s?(\d+(?:\.\d{1,2})?)\b/);
  if (b) return { kind: "budget", usd: Math.round(Number(b[1]) * 100) / 100 };
  return null;
}

// ---- Extraction ---------------------------------------------------------------------------------

export function extractIntent(text: string, picked: Mode | null, now: number, index: ReferenceIndex = EMPTY_INDEX): ExtractedIntent {
  const raw = clean(text).slice(0, MISSION_LIMITS.maxObjectiveChars);
  const followUp = followUpOf(raw);
  const deadline = deadlineOf(raw, now);
  const budget = budgetOf(raw);
  let objective = raw;
  for (const p of [deadline?.phrase, budget?.phrase]) if (p) objective = objective.replace(new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " ");
  objective = clean(objective.replace(/\s+([,.;!?])/g, "$1").replace(/(?:,|\band\b)\s*$/i, "")).replace(/^[,.;\s]+/, "");
  const words = followUp?.kind === "status" ? "monitor" : modeFromWords(raw);
  const { references, ambiguous } = referencesOf(raw, index);
  return {
    schema: "atlas-intent/1",
    text: raw,
    mode: picked ?? words ?? "ask",
    modeSource: picked ? "picked" : "words",
    domain: domainOf(raw),
    objective,
    deadline: deadline?.at ?? null,
    budgetUsd: budget?.usd ?? null,
    deliverables: deliverablesOf(raw),
    constraints: constraintsOf(raw),
    count: countOf(raw),
    references,
    ambiguous,
    sensitive: sensitiveActionsAsked(raw),
    followUp,
  };
}

// ---- Runtime validation -------------------------------------------------------------------------

const isStr = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const isStrList = (v: unknown, n: number, max: number): v is string[] => Array.isArray(v) && v.length <= n && v.every((x) => isStr(x, max));

/**
 * Checks any intent, from the rules above or from a future model provider, before Atlas reads it.
 * Returns the problems; an empty list means the intent can be used.
 */
export function validateIntent(v: unknown, now: number): string[] {
  const p: string[] = [];
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (o.schema !== "atlas-intent/1") p.push("schema must be atlas-intent/1");
  if (!isStr(o.text, MISSION_LIMITS.maxObjectiveChars)) p.push("text must be a string under the objective limit");
  if (!MODES.includes(o.mode as Mode)) p.push("mode is not one of the five modes");
  if (o.modeSource !== "words" && o.modeSource !== "picked") p.push("modeSource must be words or picked");
  if (o.domain !== null && !DOMAINS.includes(o.domain as Domain)) p.push("domain must be personal, business, engineering or null");
  if (!isStr(o.objective, MISSION_LIMITS.maxObjectiveChars)) p.push("objective must be a string");
  if (o.deadline !== null && (typeof o.deadline !== "string" || Number.isNaN(Date.parse(o.deadline)))) p.push("deadline must be a date or null");
  if (o.budgetUsd !== null && (typeof o.budgetUsd !== "number" || !(o.budgetUsd > 0))) p.push("budgetUsd must be a positive number or null");
  if (!isStrList(o.deliverables, 12, 120)) p.push("deliverables must be up to 12 short strings");
  if (!isStrList(o.constraints, 6, 120)) p.push("constraints must be up to 6 short strings");
  if (o.count !== null && !(Number.isInteger(o.count) && (o.count as number) > 0 && (o.count as number) <= 50)) p.push("count must be 1 to 50 or null");
  const refOk = (r: unknown) => {
    const x = (r ?? {}) as Record<string, unknown>;
    return ["agent", "mission", "workflow"].includes(x.kind as string) && isStr(x.id, 200) && isStr(x.label, 200) && isStr(x.matched, 200);
  };
  if (!Array.isArray(o.references) || !o.references.every(refOk)) p.push("references are malformed");
  if (!Array.isArray(o.ambiguous) || !o.ambiguous.every((a) => isStr((a as { matched?: unknown })?.matched, 200) && Array.isArray((a as { options?: unknown })?.options) && ((a as { options: unknown[] }).options).every(refOk))) p.push("ambiguous is malformed");
  if (!Array.isArray(o.sensitive) || !o.sensitive.every((s) => typeof s === "string" && s in SENSITIVE_ACTIONS)) p.push("sensitive lists an unknown action");
  void now;
  return p;
}

/**
 * A pluggable interpreter. The default is the rules above. A model-backed provider may be added,
 * but `interpretMessage` validates whatever it returns and falls back to the rules when it fails,
 * so the provider is interchangeable and can never widen what Atlas does.
 */
export interface IntentProvider {
  id: string;
  interpret(text: string, picked: Mode | null, now: number, index: ReferenceIndex): ExtractedIntent;
}

export const RULES_PROVIDER: IntentProvider = { id: "rules", interpret: extractIntent };

export function interpretMessage(text: string, picked: Mode | null, now: number, index: ReferenceIndex, provider: IntentProvider = RULES_PROVIDER): { intent: ExtractedIntent; provider: string; fellBack: boolean } {
  if (provider.id !== RULES_PROVIDER.id) {
    try {
      const out = provider.interpret(text, picked, now, index);
      // The provider may not invent sensitive-free text: sensitive actions are always re-read by rule.
      if (!validateIntent(out, now).length) return { intent: { ...out, sensitive: sensitiveActionsAsked(text) }, provider: provider.id, fellBack: false };
    } catch {
      /* fall back to the rules */
    }
    return { intent: extractIntent(text, picked, now, index), provider: RULES_PROVIDER.id, fellBack: true };
  }
  return { intent: extractIntent(text, picked, now, index), provider: RULES_PROVIDER.id, fellBack: false };
}
