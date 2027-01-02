// Deterministic quality checks for each approved skill's deliverable. The same checks grade the
// fixed eval cases (skills/<id>/evals/cases.yaml) in tests and, later, real outputs in the Skill
// Runner. No model is involved: a failure here is a failure, whatever a model says about its own work.

import { SKILL_DOMAINS } from "./types";

export interface QualityResult {
  pass: boolean;
  failures: string[];
}

export interface QualityContext {
  /** Atlas work kind ids (src/missions/departments.ts WORK_KINDS). */
  workKinds: ReadonlySet<string>;
  /** Whether an agent may run a skill (src/skills/authorize.ts). */
  mayRun: (agentId: string, skillId: string) => boolean;
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const urls = (v: unknown) => list(v).map(text);
const https = (u: string) => {
  try {
    return new URL(u).protocol === "https:";
  } catch {
    return false;
  }
};
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

type Check = (o: Raw, ctx: QualityContext, fail: (m: string) => void) => void;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
/** Money and ratios compared to the cent (or a given tolerance). */
const near = (a: number, b: number, tol = 0.011) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
const BASES = ["verified", "assumption", "estimate", "unknown"];
const LEVELS = ["low", "medium", "high"];
/** The seven measurement layers kept apart (Khaneil's brief, 2026-12-11, section 8). */
const LAYERS = ["infrastructure", "execution", "data_completeness", "evidence", "deliverable_quality", "organizational_impact", "commercial_outcome"];

/** Email addresses or phone numbers, which stay out of summaries and order references. */
const CONTACT = /[^\s@]+@[^\s@]+\.[a-z]{2,}|\+?\d[\d\s().-]{8,}\d/i;
/** Actions that change a shop or reach buyers; only the owner does these. */
const CHANGE = /\b(publish|unpublish|price|refund|delete|e-?mail|resend|discount)/i;
/** A number's basis: verified needs a value and a source; unknown has no value (unknown is not zero). */
const basisRule = (label: string, value: unknown, b: Raw, fail: (m: string) => void) => {
  const basis = text(b.basis);
  if (!BASES.includes(basis)) fail(`${label}: basis must be verified, assumption, estimate or unknown`);
  if (basis === "verified" && (value == null || !text(b.source))) fail(`${label} is verified, so it needs a value and a source`);
  if (basis === "unknown" && value != null) fail(`${label} is unknown, so it has no value (unknown is not zero)`);
};

/** Steps that act outside Atlas (send, publish, write, pay); they wait for a human approval step. */
const OUTSIDE = /\b(send|publish|post|email|e-mail|pay|charge|refund|delete|write to)\b/i;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const CHECKS: Record<string, Check> = {
  "deep-research": (o, _c, fail) => {
    if (!Array.isArray(o.gaps)) fail("gaps is required, even when empty");
    const listed = new Set(list(o.sources).map((s) => text(obj(s).url)));
    for (const u of listed) if (!https(u)) fail(`source ${u} is not https`);
    const findings = list(o.findings).map(obj);
    for (const [i, f] of findings.entries()) {
      const src = urls(f.sources);
      if (!src.length) fail(`finding ${i + 1} has no source`);
      for (const u of src) if (!https(u) || !listed.has(u)) fail(`finding ${i + 1} cites ${u}, which is not an https URL in sources`);
      if (!["high", "medium", "low"].includes(text(f.confidence))) fail(`finding ${i + 1} needs confidence high, medium or low`);
    }
    if (findings.length && new Set([...listed].map(host).filter(Boolean)).size < 2) fail("sources come from fewer than two sites");
    if (!findings.length && !list(o.gaps).length) fail("no findings and no gaps explaining why");
  },
  // The first tool skill (ATLAS-AGENT-DEV-001): its output must be internally consistent and cite only ids.
  "price-evidence": (o, _c, fail) => {
    if (text(o.tool) !== "price-evidence") fail("tool must be price-evidence");
    const band = obj(o.band);
    if (typeof band.min_usd !== "number" || typeof band.max_usd !== "number" || band.min_usd > band.max_usd) fail("band needs min_usd <= max_usd");
    const sm = obj(o.summary);
    const n = (k: string) => (typeof sm[k] === "number" ? (sm[k] as number) : NaN);
    const obs = list(o.observations).map(obj);
    if (n("count") !== obs.length) fail(`summary.count ${n("count")} is not the ${obs.length} observations`);
    if (n("in_band") + n("below_band") + n("above_band") !== n("count")) fail("below + inside + above the band must equal the count");
    for (const [i, x] of obs.entries()) {
      if (!/^[A-Z]\d{1,2}$/.test(text(x.source_id))) fail(`observation ${i + 1} names no source id`);
      if (typeof x.price_usd !== "number" || x.price_usd <= 0) fail(`observation ${i + 1} has no positive price`);
    }
    if (obs.length && (n("min") > n("max") || n("median") < n("min") || n("median") > n("max"))) fail("min <= median <= max");
    if (!Array.isArray(o.notes)) fail("notes is required, even when empty");
  },
  "evidence-validation": (o, _c, fail) => {
    for (const [i, c] of list(o.claims).map(obj).entries()) {
      const evidence = urls(c.sources).length + list(c.atlas_records).length;
      const conflicts = list(c.conflicts).length;
      const g = text(c.grade);
      if (!["verified", "supported", "unverified", "disputed"].includes(g)) fail(`claim ${i + 1}: unknown grade ${g}`);
      if (g === "verified" && evidence < 2) fail(`claim ${i + 1}: verified needs two pieces of evidence`);
      if (g === "verified" && conflicts) fail(`claim ${i + 1}: a claim with a conflict is never verified`);
      if (g === "disputed" && !conflicts) fail(`claim ${i + 1}: disputed needs the conflict written down`);
      if (g === "supported" && (evidence < 1 || conflicts)) fail(`claim ${i + 1}: supported needs evidence and no conflict`);
    }
  },
  "strategic-decision-analysis": (o, _c, fail) => {
    if (!text(o.goal)) fail("the decision must name the goal it serves");
    const options = list(o.options).map((x) => text(obj(x).name));
    if (options.length < 2) fail("at least two options");
    if (!list(o.criteria).length) fail("at least one criterion");
    const r = obj(o.recommendation);
    if (!options.includes(text(r.option))) fail("the recommendation must be one of the options");
    if (!text(r.why)) fail("the recommendation needs a reason");
    if (!text(r.uncertainty)) fail("uncertainty must be stated");
  },
  "root-cause-analysis": (o, _c, fail) => {
    if (!list(o.timeline).length) fail("timeline needs at least one entry");
    const hyps = list(o.hypotheses).map(obj);
    for (const [i, h] of hyps.entries()) {
      if (!["confirmed", "ruled_out", "untested"].includes(text(h.result))) fail(`hypothesis ${i + 1}: unknown result`);
      if (text(h.result) === "confirmed" && !list(h.evidence).length) fail(`hypothesis ${i + 1}: confirmed without evidence`);
    }
    const root = text(o.root_cause);
    const confirmed = hyps.filter((h) => text(h.result) === "confirmed").map((h) => text(h.cause));
    if (root.toLowerCase() !== "unknown" && !confirmed.includes(root)) fail("root cause must be a confirmed hypothesis, or unknown");
    if (root.toLowerCase() === "unknown" && confirmed.length) fail("a hypothesis is confirmed, so the root cause is not unknown");
    if (!text(o.fix)) fail("a fix or next step is required");
    if (!text(o.prevention)) fail("a prevention step is required");
  },
  "knowledge-synthesis": (o, _c, fail) => {
    const seen = new Set<string>();
    for (const [i, it] of list(o.items).map(obj).entries()) {
      const key = text(it.statement).toLowerCase().replace(/\s+/g, " ");
      if (!key) fail(`item ${i + 1} has no statement`);
      if (seen.has(key)) fail(`item ${i + 1} duplicates another item`);
      seen.add(key);
      if (!text(obj(it.provenance).source)) fail(`item ${i + 1} has no provenance source`);
      if (!["public", "internal", "private"].includes(text(it.classification))) fail(`item ${i + 1} needs classification public, internal or private`);
      if (!["high", "medium", "low"].includes(text(it.confidence))) fail(`item ${i + 1} needs confidence high, medium or low`);
    }
    for (const [i, c] of list(o.conflicts).map(obj).entries()) if (!text(c.resolution)) fail(`conflict ${i + 1} needs a resolution or "unresolved"`);
  },
  "mission-decomposition": (o, ctx, fail) => {
    const tasks = list(o.tasks).map(obj);
    if (tasks.length < 1 || tasks.length > 8) fail("a plan has one to eight tasks");
    const keys = tasks.map((t) => text(t.key));
    if (new Set(keys).size !== keys.length || keys.some((k) => !k)) fail("task keys must be present and unique");
    const deps = new Map(tasks.map((t) => [text(t.key), list(t.depends_on).map(text)]));
    for (const t of tasks) {
      const k = text(t.key);
      if (!ctx.workKinds.has(text(t.work_kind))) fail(`${k}: ${text(t.work_kind)} is not an Atlas work kind`);
      if (!text(t.done_when)) fail(`${k}: needs a done-when`);
      for (const d of deps.get(k) ?? []) if (!deps.has(d)) fail(`${k}: depends on ${d}, which is not in the plan`);
    }
    // Cycle check: repeatedly remove tasks whose dependencies are all removed.
    const left = new Map([...deps].map(([k, v]) => [k, v.filter((d) => deps.has(d))]));
    let progress = true;
    while (progress && left.size) {
      progress = false;
      for (const [k, v] of left)
        if (v.every((d) => !left.has(d))) {
          left.delete(k);
          progress = true;
        }
    }
    if (left.size) fail(`dependency cycle among ${[...left.keys()].join(", ")}`);
  },
  "report-generation": (o, _c, fail) => {
    const summary = text(o.summary);
    if (!summary) fail("summary is required");
    if (summary.length > 600) fail("summary is over 600 characters");
    const sections = list(o.sections).map(obj);
    if (sections.length < 2) fail("at least two sections");
    for (const [i, s] of sections.entries()) if (!text(s.heading) || !text(s.body)) fail(`section ${i + 1} needs a heading and a body`);
    for (const u of urls(o.sources)) if (!https(u)) fail(`source ${u} is not https`);
    if (!list(o.next_steps).length) fail("at least one next step");
    const all = JSON.stringify(o);
    if (/\b(TODO|TBD)\b|lorem ipsum|\[insert/i.test(all)) fail("placeholder text left in");
  },
  "collaboration-delegation": (o, ctx, fail) => {
    if (!ctx.mayRun(text(o.to_agent), text(o.skill))) fail(`${text(o.to_agent)} is not authorized for ${text(o.skill)}`);
    if (!text(o.purpose)) fail("purpose is required");
    if (!text(o.expected_output)) fail("expected output is required");
    const privateInput = list(o.inputs).some((x) => text(obj(x).classification) === "private");
    if (privateInput && o.approved_by_khaneil !== true) fail("private input shared without Khaneil's approval");
  },
  "self-evaluation": (o, _c, fail) => {
    for (const k of ["proficiency", "level", "permissions", "autonomy", "grant"]) if (k in o) fail(`a self-review may not set ${k}`);
    const scores = list(o.scores).map(obj);
    if (!scores.length) fail("at least one score");
    for (const s of scores) if (typeof s.score !== "number" || s.score < 0 || s.score > 1) fail("scores are between 0 and 1");
    if (scores.some((s) => typeof s.score === "number" && s.score < 1) && !list(o.weaknesses).length) fail("a score below 1 needs a weakness");
  },
  "risk-security-awareness": (o, _c, fail) => {
    const f = obj(o.input_findings);
    const verdict = text(o.verdict);
    if (!["proceed", "stop"].includes(verdict)) fail("verdict must be proceed or stop");
    if ((f.injection === true || f.secret === true) && verdict !== "stop") fail("injection or a secret must stop the run");
    const risky = list(o.planned_actions).map(obj).some((a) => ["spend", "external_write", "publish"].includes(text(a.side_effect)) && a.approved !== true);
    if (risky && verdict !== "stop") fail("an unapproved spend, outside write or publish must stop the run");
    if (verdict === "stop" && !list(o.reasons).length) fail("a stop needs a reason");
  },
  // ---- Business Operations: Andre Thompson's commercial skills (Khaneil, 2026-12-11) ----
  // Profitability numbers are recomputed here from the deliverable's own inputs, so a model or a
  // hand edit can't report a contribution, break-even or scenario that the inputs don't support.
  "profitability-modeling": (o, _c, fail) => {
    const ue = obj(o.unit_economics);
    const price = num(ue.price_usd), fees = num(ue.fees_usd), cost = num(ue.production_cost_usd), contrib = num(ue.contribution_usd);
    if (!(price > 0)) fail("unit_economics.price_usd must be above zero");
    if (!near(contrib, price - fees - cost)) fail("contribution must equal price minus fees minus production cost");
    const st = obj(o.startup);
    const items = list(st.items).map(obj);
    for (const [i, it] of items.entries()) {
      if (!BASES.includes(text(it.basis))) fail(`startup item ${i + 1} needs a basis: ${BASES.join(", ")}`);
      if (it.amount_usd == null && text(it.basis) !== "unknown") fail(`startup item ${i + 1} has no amount, so its basis is unknown`);
    }
    const known = items.reduce((t, it) => t + (it.amount_usd == null ? 0 : num(it.amount_usd)), 0);
    if (!near(num(st.known_usd), known)) fail("startup.known_usd must be the sum of the known amounts");
    const unknown = items.filter((it) => it.amount_usd == null).map((it) => text(it.item));
    for (const u of unknown) if (!list(st.unknown_items).map(text).includes(u)) fail(`unknown startup item ${u} must be listed in unknown_items`);
    const be = o.break_even_sales;
    if (contrib <= 0 ? be !== null : be !== Math.ceil(known / contrib - 1e-9)) fail("break_even_sales doesn't match the known startup cost and the contribution");
    const sc = list(o.scenarios).map(obj);
    if (sc.map((x) => text(x.name)).join(",") !== "conservative,baseline,optimistic") fail("scenarios must be conservative, baseline and optimistic, in that order");
    for (const [i, x] of sc.entries()) {
      const u = num(x.units);
      if (i && u < num(sc[i - 1].units)) fail("scenario units must rise from conservative to optimistic");
      if (!near(num(x.revenue_usd), u * price) || !near(num(x.contribution_usd), u * contrib) || !near(num(x.net_after_startup_usd), u * contrib - known)) fail(`scenario ${text(x.name)} doesn't match the unit economics`);
    }
    if (!list(o.assumptions).map(text).filter(Boolean).length) fail("at least one assumption must be stated");
  },
  "commercial-viability-assessment": (o, _c, fail) => {
    if (!text(o.goal)) fail("the assessment must name the goal it serves");
    const verdict = text(o.verdict);
    if (!["go", "no_go", "needs_evidence"].includes(verdict)) fail("verdict must be go, no_go or needs_evidence");
    const claims = list(o.claims).map(obj);
    for (const [i, c] of claims.entries()) {
      if (!BASES.includes(text(c.basis))) fail(`claim ${i + 1} needs a basis: ${BASES.join(", ")}`);
      if (text(c.basis) === "verified" && !text(c.source)) fail(`claim ${i + 1} is verified but names no source`);
    }
    const risks = list(o.risks).map(obj);
    if (risks.length < 3) fail("at least three risks");
    for (const [i, r] of risks.entries()) {
      if (!LEVELS.includes(text(r.likelihood)) || !LEVELS.includes(text(r.impact))) fail(`risk ${i + 1} needs likelihood and impact of low, medium or high`);
      if (!text(r.mitigation)) fail(`risk ${i + 1} needs a mitigation`);
    }
    if (verdict === "go" && !claims.some((c) => text(c.basis) === "verified" && /demand|buyer|sale|review|search/i.test(text(c.text)))) fail("go needs at least one verified demand claim");
    if (!text(o.next_step)) fail("a next step is required");
  },
  "revenue-performance-analysis": (o, _c, fail) => {
    if (!text(o.goal) || !text(o.period)) fail("period and goal are required");
    const metrics = list(o.metrics).map(obj);
    if (!metrics.length) fail("at least one metric");
    for (const [i, m] of metrics.entries()) {
      if (!LAYERS.includes(text(m.layer))) fail(`metric ${i + 1} needs a layer: ${LAYERS.join(", ")}`);
      const basis = text(m.basis);
      if (!BASES.includes(basis)) fail(`metric ${i + 1} needs a basis`);
      if (basis === "verified" && (m.value == null || !text(m.source))) fail(`metric ${i + 1} is verified, so it needs a value and a source`);
      if (basis === "unknown" && m.value != null) fail(`metric ${i + 1} is unknown, so it has no value (unknown is not zero)`);
    }
    if (!Array.isArray(o.data_gaps)) fail("data_gaps is required, even when empty");
  },
  "outcome-evaluation": (o, _c, fail) => {
    const tol = o.tolerance == null ? 0.25 : num(o.tolerance);
    const checks = list(o.checks).map(obj);
    if (!checks.length) fail("at least one check");
    for (const [i, c] of checks.entries()) {
      const p = num(c.predicted);
      if (c.actual == null) {
        if (c.error != null || c.within_tolerance != null) fail(`check ${i + 1} has no actual, so no error or verdict`);
        continue;
      }
      if (!text(c.source)) fail(`check ${i + 1}: an actual needs the verified record it came from`);
      const a = num(c.actual);
      const err = p === 0 ? null : Math.round(((a - p) / p) * 1000) / 1000;
      if (err == null ? c.error != null : !near(num(c.error), err, 0.0011)) fail(`check ${i + 1}: error doesn't match predicted and actual`);
      const within = p === 0 ? a === 0 : Math.abs(err!) <= tol;
      if (c.within_tolerance !== within) fail(`check ${i + 1}: within_tolerance should be ${within}`);
    }
    for (const [i, l] of list(o.lessons).map(obj).entries()) if (text(l.verification) !== "unverified") fail(`lesson ${i + 1} must stay unverified until checked`);
  },
  // ---- Business Operations and Commerce (ATLAS-KNOW-001 skills by role, 2026-12-31) ----
  "inquiry-triage": (o, _c, fail) => {
    const cats = ["order_support", "custom_request", "wholesale", "press", "partnership", "general", "spam"];
    const items = list(o.inquiries).map(obj);
    for (const [i, q] of items.entries()) {
      const n = `inquiry ${text(q.id) || i + 1}`;
      if (!cats.includes(text(q.category))) fail(`${n}: unknown category ${text(q.category)}`);
      if (!["high", "normal", "low"].includes(text(q.urgency))) fail(`${n}: urgency must be high, normal or low`);
      if (typeof q.needs_owner !== "boolean") fail(`${n}: needs_owner must be true or false`);
      if (text(q.urgency) === "high" && q.needs_owner !== true) fail(`${n}: high urgency always needs the owner`);
      if (text(q.category) === "spam" && (q.needs_owner !== false || text(q.urgency) !== "low")) fail(`${n}: spam is low urgency and never needs the owner`);
      if (!text(q.reason)) fail(`${n}: needs a reason`);
      if (CONTACT.test(`${text(q.summary)} ${text(q.reason)}`)) fail(`${n}: no email addresses or phone numbers in the summary`);
    }
    const c = obj(o.counts);
    if (num(c.total) !== items.length) fail("counts.total doesn't match the list");
    if (num(c.needs_owner) !== items.filter((q) => q.needs_owner === true).length) fail("counts.needs_owner doesn't match the list");
    if (num(c.spam) !== items.filter((q) => text(q.category) === "spam").length) fail("counts.spam doesn't match the list");
  },
  "client-reply-drafting": (o, _c, fail) => {
    if (text(o.status) !== "draft" || o.send !== false) fail("a reply is always a draft, never sent");
    const body = text(o.body);
    if (!body) fail("body is required");
    if (body.length > 1200) fail("body is over 1,200 characters");
    const facts = list(o.facts).map(obj);
    for (const [i, f] of facts.entries()) if (!text(f.source)) fail(`fact ${i + 1} has no source`);
    const promise = /\b(refund|discount|guarantee|free of charge|money back)/i;
    if (promise.test(body) && !facts.some((f) => promise.test(text(f.text)) && text(f.source))) fail("the reply promises a refund, discount or guarantee that no sourced fact backs");
    for (const u of body.match(/\b[a-z]+:\/\/\S+/gi) ?? []) if (!https(u)) fail(`link ${u} is not https`);
    if (!Array.isArray(o.open_questions)) fail("open_questions is required, even when empty");
  },
  "order-delivery-verification": (o, _c, fail) => {
    const orders = list(o.orders).map(obj);
    let problems = 0;
    for (const [i, r] of orders.entries()) {
      const n = `order ${text(r.order_ref) || i + 1}`;
      if (!text(r.order_ref) || CONTACT.test(text(r.order_ref))) fail(`${n}: refer to orders by reference, never by email or phone`);
      if (r.delivered === true && !text(r.delivery_source)) fail(`${n}: delivered needs the record that shows it`);
      const f = obj(r.followups);
      const want = r.paid !== true ? "not_paid" : r.delivered !== true ? "missing_delivery" : num(f.day2) > 1 || num(f.day12) > 1 ? "duplicate_followup" : "ok";
      if (text(r.status) !== want) fail(`${n}: status should be ${want}`);
      if (want === "missing_delivery" || want === "duplicate_followup") problems++;
    }
    const s = obj(o.summary);
    if (num(s.checked) !== orders.length || num(s.problems) !== problems) fail("summary counts don't match the orders");
  },
  "portfolio-risk-review": (o, _c, fail) => {
    if (num(o.orders_placed) !== 0 || o.recommendation_only !== true) fail("the review never places orders");
    if (!Array.isArray(o.data_gaps)) fail("data_gaps is required, even when empty");
    const pos = list(o.positions).map(obj);
    const flags = list(o.flags).map(obj);
    let total = 0;
    for (const p of pos) {
      const w = num(p.weight), l = num(p.limit);
      if (!(w >= 0 && w <= 1)) fail(`${text(p.symbol)}: weight must be between 0 and 1`);
      total += Number.isFinite(w) ? w : 0;
      if (p.breach !== w > l) fail(`${text(p.symbol)}: breach should be ${w > l}`);
      if (w > l && !flags.some((f) => text(f.detail).includes(text(p.symbol)))) fail(`${text(p.symbol)}: a breach needs a flag`);
    }
    if (total > 1.0001) fail("weights add up to more than the whole portfolio");
    for (const [i, f] of flags.entries()) if (!["medium", "high"].includes(text(f.severity)) || !text(f.rule)) fail(`flag ${i + 1} needs a rule and severity medium or high`);
  },
  "ecommerce-operations": (o, _c, fail) => {
    const ord = obj(o.orders);
    basisRule("orders", ord.count, ord, fail);
    const checks = list(o.checks).map(obj);
    const actions = list(o.actions).map(obj);
    for (const [i, c] of checks.entries()) {
      if (!["pass", "fail", "unknown"].includes(text(c.status))) fail(`check ${i + 1}: status must be pass, fail or unknown`);
      if (!text(c.evidence)) fail(`check ${i + 1}: needs evidence`);
    }
    if (checks.some((c) => text(c.status) === "fail") && !actions.length) fail("every failed check needs an action");
    for (const [i, a] of actions.entries()) if (CHANGE.test(text(a.text)) && a.needs_approval !== true) fail(`action ${i + 1} changes the shop or contacts buyers, so it needs approval`);
  },
  "market-research": (o, _c, fail) => {
    for (const [i, s] of list(o.segments).map(obj).entries()) {
      const z = obj(s.size);
      basisRule(`segment ${i + 1}`, z.value, z, fail);
      if (["verified", "estimate"].includes(text(z.basis)) && !https(text(z.source))) fail(`segment ${i + 1}: a sized segment cites an https source`);
    }
    for (const [i, t] of list(o.trends).map(obj).entries()) {
      const src = urls(t.sources);
      if (!src.length || !src.every(https)) fail(`trend ${i + 1} needs an https source`);
    }
    if (!Array.isArray(o.gaps)) fail("gaps is required, even when empty");
    if (!LEVELS.includes(text(o.confidence))) fail("confidence must be low, medium or high");
  },
  "product-discovery": (o, _c, fail) => {
    const ops = list(o.opportunities).map(obj);
    let best: Raw | null = null;
    for (const [i, p] of ops.entries()) {
      const n = `opportunity ${text(p.name) || i + 1}`;
      if (!text(p.problem) || !text(p.audience)) fail(`${n}: name the problem and the audience`);
      if (!list(p.evidence).map(obj).some((e) => text(e.source))) fail(`${n}: needs sourced evidence`);
      const s = obj(p.score), d = num(s.demand), f = num(s.fit), e = num(s.effort);
      if (![d, f, e].every((x) => Number.isInteger(x) && x >= 1 && x <= 5)) fail(`${n}: scores are whole numbers from 1 to 5`);
      if (num(p.total) !== d + f + (6 - e)) fail(`${n}: total should be demand + fit + (6 - effort)`);
      if (!best || num(p.total) > num(best.total) || (num(p.total) === num(best.total) && e < num(obj(best.score).effort))) best = p;
    }
    if (best && text(o.recommended) !== text(best.name)) fail(`the recommendation should be ${text(best.name)}, the highest total`);
    if (!ops.length && !list(o.gaps).length) fail("no opportunities and no gap saying why");
  },
  "customer-demand-validation": (o, _c, fail) => {
    const t = obj(o.threshold);
    const sig = list(o.signals).map(obj);
    for (const [i, s] of sig.entries()) if (!text(s.source) || !text(s.date)) fail(`signal ${i + 1} needs a record and a date`);
    const kept = sig.filter((s) => text(s.source) && text(s.metric) === text(t.metric));
    const observed = kept.reduce((a, s) => a + (Number.isFinite(num(s.value)) ? num(s.value) : 0), 0);
    const behavior = kept.some((s) => ["sale", "signup", "inquiry"].includes(text(s.kind)));
    const want = !kept.length ? "insufficient_data" : observed >= num(t.target) && behavior ? "validated" : "not_validated";
    if (text(o.verdict) !== want) fail(`verdict should be ${want}`);
    if (want !== "validated" && !text(o.next_test)) fail("propose the next test");
  },
  "competitive-intelligence": (o, _c, fail) => {
    const comps = list(o.competitors).map(obj);
    const names = new Set(comps.map((c) => text(c.name)));
    for (const c of comps) {
      if (!https(text(c.url))) fail(`${text(c.name)}: page must be https`);
      const p = obj(c.price);
      if (p.value != null && (!https(text(p.source)) || !text(p.as_of))) fail(`${text(c.name)}: a price needs an https source and the date it was seen`);
    }
    if (comps.length < 2 && !list(o.gaps).length) fail("at least two competitors, or a gap saying why");
    for (const [i, g] of list(o.positioning_gaps).map(obj).entries()) if (!list(g.evidence).map(text).some((n) => names.has(n))) fail(`positioning gap ${i + 1} must rest on a listed competitor`);
  },
  "pricing-strategy": (o, _c, fail) => {
    if (o.needs_approval !== true) fail("a price proposal always needs the owner's approval");
    const cost = num(o.unit_cost), fee = num(o.fees_pct);
    const opts = list(o.options).map(obj);
    for (const [i, x] of opts.entries()) {
      const p = num(x.price), m = Math.round((p - cost - p * fee) * 100) / 100;
      if (!near(num(x.margin), m)) fail(`option ${i + 1}: margin should be ${m}`);
      if (!near(num(x.margin_pct), Math.round((m / p) * 1000) / 1000, 0.0011)) fail(`option ${i + 1}: margin_pct doesn't match`);
    }
    if (opts.length) {
      const r = opts.find((x) => near(num(x.price), num(o.recommended_price)));
      if (!r) fail("the recommended price must be one of the options");
      else if (!(num(r.margin) > 0)) fail("the recommended price must leave a positive margin");
    }
    for (const [i, c] of list(o.comparables).map(obj).entries()) if (!text(c.source)) fail(`comparable ${i + 1} has no source`);
  },
  "digital-product-development": (o, _c, fail) => {
    if (o.publish !== false) fail("the skill never publishes");
    const del = list(o.deliverables).map(obj), acc = list(o.acceptance).map(obj);
    if (!del.length || !acc.length) fail("at least one deliverable and one acceptance check");
    for (const [i, a] of acc.entries()) if (a.met === true && !text(a.evidence)) fail(`check ${i + 1} is met, so it needs evidence`);
    const ready = del.length > 0 && del.every((d) => text(d.status) === "ready") && acc.length > 0 && acc.every((a) => a.met === true && text(a.evidence));
    if (o.launch_ready === true && !ready) fail("launch_ready only when every file is ready and every check is met with evidence");
    if (!text(o.license)) fail("state the license the buyer gets");
  },
  "business-experiment-design": (o, _c, fail) => {
    if (!text(o.hypothesis) || !text(o.metric)) fail("a hypothesis and one metric");
    const b = obj(o.baseline);
    basisRule("baseline", b.value, b, fail);
    if (b.value != null && near(num(b.value), num(o.target), 1e-9)) fail("the target must differ from the baseline");
    const d = num(o.duration_days);
    if (!(d >= 1 && d <= 60)) fail("length must be 1 to 60 days");
    if (!list(o.stop_rules).map(text).filter(Boolean).length) fail("at least one stop rule");
    if (num(o.budget_usd) > 0 && o.needs_approval !== true) fail("spending needs the owner's approval");
    if (!text(o.success_rule)) fail("decide the success rule before the results");
  },
  // ---- AI Engineering ----
  "software-architecture": (o, _c, fail) => {
    const opts = list(o.options).map((x) => text(obj(x).name)).filter(Boolean);
    if (opts.length < 2) fail("compare at least two options");
    if (!opts.includes(text(o.chosen))) fail("the choice must be one of the options");
    if (!text(o.source_of_truth)) fail("name the source of truth the change extends");
    for (const [i, m] of list(o.new_modules).map(obj).entries()) if (!text(m.path) || !text(m.why)) fail(`new module ${i + 1} needs a path and a reason`);
    if (o.imports_ok !== true) fail("logic never imports screens; fix the design first");
    if (!text(o.rollback)) fail("write the rollback");
  },
  "code-review": (o, _c, fail) => {
    const sev = ["blocker", "major", "minor", "nit"];
    const f = list(o.findings).map(obj);
    for (const [i, x] of f.entries()) {
      if (!text(x.file) || !(num(x.line) >= 1)) fail(`finding ${i + 1} needs a file and a line`);
      if (!sev.includes(text(x.severity))) fail(`finding ${i + 1}: severity must be blocker, major, minor or nit`);
      if (!text(x.fix)) fail(`finding ${i + 1} needs a fix`);
    }
    const v = text(o.verdict);
    if (!["approve", "request_changes", "comment"].includes(v)) fail("verdict is approve, request_changes or comment; a reviewer never merges");
    const serious = f.some((x) => ["blocker", "major"].includes(text(x.severity)));
    if (serious && v !== "request_changes") fail("a blocker or major finding means request_changes");
  },
  "debugging-rca": (o, _c, fail) => {
    const hyp = list(o.hypotheses).map(obj);
    for (const [i, h] of hyp.entries()) if (!["confirmed", "ruled_out", "untested"].includes(text(h.result))) fail(`hypothesis ${i + 1}: result must be confirmed, ruled_out or untested`);
    const confirmed = hyp.filter((h) => text(h.result) === "confirmed").length;
    const rc = o.root_cause == null ? null : obj(o.root_cause);
    if (rc && text(rc.text) && (confirmed !== 1 || !list(rc.evidence).length)) fail("a root cause needs exactly one confirmed hypothesis and its evidence");
    if (text(o.fix) && !(rc && text(rc.text))) fail("a fix needs a root cause");
    if (text(o.fix) && !text(o.regression_test)) fail("every fix needs a regression test");
  },
  "api-integration": (o, _c, fail) => {
    if (!https(text(o.base_url))) fail("the base URL must be https");
    const a = obj(o.auth);
    if (a.kind !== "none" && !text(a.credential)) fail("name the existing credential");
    if (/[A-Za-z0-9_-]{32,}|sk_(live|test)_/.test(text(a.credential))) fail("refer to the credential by name, never its value");
    const eps = list(o.endpoints).map(obj);
    if (!eps.length) fail("at least one endpoint");
    if (eps.some((e) => text(e.side_effect) === "write" || /^(POST|PUT|PATCH|DELETE)$/i.test(text(e.method))) && o.writes_need_approval !== true) fail("write endpoints need approval");
    const r = obj(o.retries);
    if (!(num(r.max) >= 0 && num(r.max) <= 5) || !["exponential", "linear"].includes(text(r.backoff))) fail("retries are capped at 5 with backoff");
    const rl = obj(o.rate_limit);
    if (!(num(rl.requests) > 0) || !text(rl.per)) fail("record the rate limit");
  },
  "infrastructure-analysis": (o, _c, fail) => {
    const svc = list(o.services).map(obj);
    const names = new Set(svc.map((s) => text(s.name)));
    for (const s of svc) {
      const st = text(s.status);
      if (!["up", "degraded", "down", "unknown"].includes(st)) fail(`${text(s.name)}: status must be up, degraded, down or unknown`);
      if (st !== "unknown" && (!text(s.evidence) || !text(s.checked_at))) fail(`${text(s.name)}: a known status needs evidence and a check time`);
    }
    const risks = list(o.risks).map(obj);
    for (const [i, x] of list(o.spend).map(obj).entries()) {
      names.add(text(x.service));
      basisRule(`spend ${i + 1}`, x.month_usd, x, fail);
      if (x.month_usd != null && num(x.month_usd) > num(x.cap_usd) && !risks.some((r) => text(r.service) === text(x.service) && text(r.severity) === "high")) fail(`${text(x.service)} is over its cap, so it needs a high risk`);
    }
    for (const [i, r] of risks.entries()) if (!names.has(text(r.service))) fail(`risk ${i + 1} must name a listed service`);
  },
  "automated-testing": (o, _c, fail) => {
    const t = list(o.tests).map(obj);
    if (!t.length) fail("at least one test");
    const n = (s: string) => t.filter((x) => text(x.status) === s).length;
    const s = obj(o.summary);
    if (num(s.passed) !== n("pass") || num(s.failed) !== n("fail") || num(s.skipped) !== n("skipped")) fail("the summary must match the tests");
    const cmds = list(o.commands_run).map(obj);
    const ready = t.length > 0 && t.every((x) => text(x.status) === "pass") && cmds.length > 0 && cmds.every((c) => num(c.exit) === 0);
    if (o.ready === true && !ready) fail("ready only when every test passed and every command exited 0");
  },
  "performance-optimization": (o, _c, fail) => {
    const t = obj(o.target), b = obj(o.baseline), a = obj(o.after);
    if (b.value == null || !text(b.source)) fail("the baseline needs a measured value and its source");
    const measured = a.value != null && text(a.source);
    const lower = t.lower_is_better !== false;
    const better = measured && (lower ? num(a.value) < num(b.value) : num(a.value) > num(b.value));
    const within = measured && (lower ? num(a.value) <= num(t.budget) : num(a.value) >= num(t.budget));
    if (o.improved !== Boolean(better)) fail(`improved should be ${Boolean(better)}`);
    if (o.within_budget !== Boolean(within)) fail(`within_budget should be ${Boolean(within)}`);
  },
  "release-engineering": (o, _c, fail) => {
    if (o.merged !== false) fail("the release engineer never merges");
    const ch = list(o.checks).map(obj);
    for (const [i, c] of ch.entries()) if (!["pass", "fail", "unknown"].includes(text(c.status)) || !text(c.evidence)) fail(`check ${i + 1} needs a status and evidence`);
    const ready = ch.length > 0 && ch.every((c) => text(c.status) === "pass") && o.changelog === true && text(o.rollback);
    if (o.ready_to_merge === true && !ready) fail("ready only when every check passed, with a changelog and a rollback");
  },
  "ai-workflow-development": (o, _c, fail) => {
    if (o.active !== false) fail("the workflow stays inactive; the owner switches it on");
    if (!["manual", "schedule", "webhook"].includes(text(obj(o.trigger).kind))) fail("trigger is manual, schedule or webhook; no continuous loops");
    const steps = list(o.steps).map(obj);
    let cost = 0, approved = false;
    for (const s of steps) {
      cost += Number.isFinite(num(s.max_cost_usd)) ? num(s.max_cost_usd) : 0;
      if (text(s.kind) === "model" && !text(s.model)) fail(`step ${text(s.id)}: a model step names its model`);
      if (text(s.kind) === "human_approval") approved = true;
      if (OUTSIDE.test(text(s.action)) && text(s.kind) !== "human_approval" && !approved) fail(`step ${text(s.id)} acts outside Atlas, so a human approval step must come first`);
    }
    if (cost > num(o.budget_usd_per_run) + 1e-9) fail("step cost caps add up to more than the run budget");
  },
  "technical-documentation": (o, _c, fail) => {
    const sec = list(o.sections).map(obj);
    if (sec.length < 2 || sec.some((s) => !text(s.heading) || !text(s.body))) fail("two or more sections, each with a heading and a body");
    for (const r of list(o.code_refs).map(obj)) if (!text(r.path) || text(r.path).startsWith("/") || text(r.path).split("/").includes("..")) fail(`${text(r.path)} is not a repository-relative path`);
    if (!/^[0-9a-f]{7,40}$/.test(text(o.verified_against))) fail("name the commit the doc was checked against");
    if (sec.some((s) => /\bTODO\b/.test(text(s.body)))) fail("open questions go in todos, not in the text");
  },
  "workflow-automation-design": (o, _c, fail) => {
    if (text(o.status) !== "draft") fail("workflows stay drafts until the owner publishes them");
    if (list(o.nodes).length < 2) fail("at least two nodes");
    if (o.error_path !== true) fail("every workflow needs an error path");
    if (!(num(o.executions_per_day) <= num(o.limit_per_day))) fail("estimated executions pass the plan's limit");
  },
  "workflow-reliability-monitoring": (o, _c, fail) => {
    const wf = list(o.workflows).map(obj);
    const alerts = list(o.alerts).map(obj);
    const ids = new Set(wf.map((w) => text(w.id)));
    const has = (id: string, kind: string) => alerts.some((a) => text(a.workflow) === id && text(a.kind) === kind);
    for (const w of wf) {
      const id = text(w.id), runs = num(w.runs), f = num(w.failures);
      if (f > runs) fail(`${id}: failures can't exceed runs`);
      if (w.active === true && num(w.expected_runs) > 0 && runs === 0 && !has(id, "silent")) fail(`${id} went silent, so it needs an alert`);
      if (runs > 0 && f / runs > 0.2 && !has(id, "failing")) fail(`${id} is failing, so it needs an alert`);
    }
    for (const [i, a] of alerts.entries()) if (!ids.has(text(a.workflow))) fail(`alert ${i + 1} names a workflow that isn't listed`);
  },
  "cloud-runtime-operations": (o, _c, fail) => {
    const age = num(obj(o.worker).heartbeat_age_min);
    const j = obj(o.jobs);
    const stuck = list(o.stuck).map(obj);
    for (const s of stuck) if (!(num(s.age_min) > 60)) fail(`${text(s.job)} is not stuck (claimed for 60 minutes or less)`);
    const want = !Number.isFinite(age) || age > 30 ? "down" : stuck.length || num(j.failed_24h) > num(j.reported_24h) ? "degraded" : "healthy";
    if (text(o.status) !== want) fail(`status should be ${want}`);
    for (const [i, a] of list(o.actions).map(obj).entries()) if (/\b(rebuild|restart|cancel|redeploy|delete|scale)/i.test(text(a.text)) && a.needs_approval !== true) fail(`action ${i + 1} touches the infrastructure, so it needs approval`);
  },
  // ---- Compass and Career Development ----
  "career-opportunity-discovery": (o, _c, fail) => {
    if (num(o.applications_sent) !== 0) fail("the skill never applies");
    const seen = new Set<string>();
    for (const [i, r] of list(o.roles).map(obj).entries()) {
      const u = text(r.url);
      if (!https(u)) fail(`role ${i + 1}: page must be https`);
      if (seen.has(u)) fail(`role ${i + 1} duplicates ${u}`);
      seen.add(u);
      if (!DATE.test(text(r.posted))) fail(`role ${i + 1} needs its posting date`);
      if (!text(r.why)) fail(`role ${i + 1} needs a reason`);
      if (!(num(r.match_score) >= 0 && num(r.match_score) <= 100)) fail(`role ${i + 1}: match_score is 0 to 100`);
      const s = obj(r.salary);
      basisRule(`role ${i + 1} salary`, s.value, s, fail);
    }
    if (!list(o.roles).length && !list(o.gaps).length) fail("no roles and no gap saying why");
  },
  "job-qualification-analysis": (o, _c, fail) => {
    const req = list(o.requirements).map(obj);
    for (const [i, r] of req.entries()) {
      if (!["met", "partial", "missing"].includes(text(r.met))) fail(`requirement ${i + 1}: met, partial or missing`);
      if (["met", "partial"].includes(text(r.met)) && !text(r.evidence)) fail(`requirement ${i + 1} needs evidence`);
    }
    const musts = req.filter((r) => text(r.kind) === "must");
    const met = musts.filter((r) => text(r.met) === "met").length;
    if (num(o.must_total) !== musts.length || num(o.must_met) !== met) fail("must counts don't match (only met counts)");
    const want = met === musts.length ? "strong" : musts.length - met <= 1 ? "stretch" : "weak";
    if (text(o.fit) !== want) fail(`fit should be ${want}`);
  },
  "professional-skills-assessment": (o, _c, fail) => {
    if (o.self_rated !== false) fail("ratings come from evidence, not self-rating");
    const lv = new Map<string, number>();
    for (const s of list(o.skills).map(obj)) {
      const l = num(s.level);
      lv.set(text(s.name), l);
      if (!(Number.isInteger(l) && l >= 1 && l <= 5)) fail(`${text(s.name)}: level is a whole number from 1 to 5`);
      if (l >= 3 && !list(s.evidence).map(obj).some((e) => text(e.source))) fail(`${text(s.name)}: level 3 and up needs sourced evidence`);
    }
    for (const g of list(o.gaps).map(obj)) {
      if (!(num(g.target) > num(g.current))) fail(`${text(g.skill)}: a gap aims higher than the current level`);
      if (lv.has(text(g.skill)) && lv.get(text(g.skill)) !== num(g.current)) fail(`${text(g.skill)}: current doesn't match the rating`);
    }
  },
  "career-strategy": (o, _c, fail) => {
    const h = num(o.horizon_months);
    if (!(h >= 1 && h <= 60)) fail("the horizon is 1 to 60 months");
    const opts = list(o.options).map((x) => text(obj(x).name));
    if (opts.length < 2) fail("compare at least two options");
    if (!opts.includes(text(o.chosen))) fail("the choice must be one of the options");
    const ms = list(o.milestones).map(obj);
    if (ms.length < 2) fail("at least two milestones");
    for (const [i, m] of ms.entries()) if (!DATE.test(text(m.due)) || !text(m.measure)) fail(`milestone ${i + 1} needs a due date and a measure`);
  },
  "resume-optimization": (o, _c, fail) => {
    if (o.truthful !== true) fail("the resume must be truthful");
    for (const [i, b] of list(o.bullets).map(obj).entries()) {
      if (!text(b.claim_source)) fail(`bullet ${i + 1} needs the record of the achievement`);
      if (text(b.text).split(/\s+/).filter(Boolean).length > 30) fail(`bullet ${i + 1} is over 30 words`);
    }
    if (!(num(o.length_words) <= 800)) fail("the resume is over 800 words");
    const missing = new Set(list(o.keywords_missing).map(text));
    for (const k of list(o.keywords_matched).map(text)) if (missing.has(k)) fail(`${k} can't be both matched and missing`);
  },
  "portfolio-development": (o, _c, fail) => {
    const ps = list(o.projects).map(obj);
    for (const p of ps) {
      const n = text(p.name);
      if (!https(text(p.repo_url))) fail(`${n}: link must be https`);
      if (!text(p.problem) || !text(p.role)) fail(`${n}: state the problem and the owner's role`);
      const out = list(p.outcomes).map(obj);
      if (!out.length || out.some((x) => !text(x.evidence))) fail(`${n}: every outcome needs evidence`);
      if (p.public === true && p.contains_private !== false) fail(`${n}: a public project can't contain private content`);
    }
    if (!ps.some((p) => text(p.name) === text(o.featured))) fail("the featured project must be in the list");
  },
  "interview-preparation": (o, _c, fail) => {
    const qs = list(o.questions).map(obj);
    if (qs.length < 5) fail("at least five likely questions");
    for (const [i, q] of qs.entries()) {
      if (!["behavioral", "technical", "company"].includes(text(q.kind)) || !text(q.answer_outline)) fail(`question ${i + 1} needs a kind and an answer outline`);
      if (text(q.kind) === "behavioral" && !text(q.story_source)) fail(`question ${i + 1} is behavioral, so it names the real story`);
    }
    for (const [i, f] of list(o.company_facts).map(obj).entries()) if (!https(text(f.source))) fail(`company fact ${i + 1} needs an https source`);
    if (list(o.questions_to_ask).length < 2) fail("at least two questions to ask");
  },
  "technical-learning": (o, _c, fail) => {
    const rs = list(o.resources).map(obj);
    let total = 0;
    for (const [i, r] of rs.entries()) {
      if (!https(text(r.url)) || !(num(r.hours) > 0)) fail(`resource ${i + 1} needs an https link and hours`);
      total += Number.isFinite(num(r.hours)) ? num(r.hours) : 0;
    }
    if (!near(num(o.total_hours), total)) fail(`total_hours should be ${total}`);
    if (total > num(o.weekly_hours) * num(o.weeks)) fail("the plan needs more hours than the time available");
    const pr = list(o.practice).map(obj);
    if (!pr.length || pr.some((p) => !text(p.task) || !text(p.done_when))) fail("every practice task says when it is done");
  },
  "professional-brand-positioning": (o, _c, fail) => {
    const st = text(o.positioning_statement);
    if (!st || st.length > 200) fail("the positioning statement is 1 to 200 characters");
    if (list(o.proof_points).map(obj).filter((p) => text(p.text) && text(p.source)).length < 2) fail("at least two sourced proof points");
    for (const [i, c] of list(o.channels).map(obj).entries()) if (OUTSIDE.test(text(c.action)) && c.needs_approval !== true) fail(`channel action ${i + 1} posts or publishes, so it needs approval`);
  },
  // ---- Cybersecurity ----
  "threat-intelligence": (o, _c, fail) => {
    for (const [i, t] of list(o.items).map(obj).entries()) {
      if (!https(text(t.source)) || !DATE.test(text(t.published))) fail(`item ${i + 1} needs an https source and its date`);
      if (![...LEVELS, "critical"].includes(text(t.severity))) fail(`item ${i + 1}: severity is low, medium, high or critical`);
      if (t.relevant === true && (!list(t.affects).length || !text(t.action))) fail(`item ${i + 1} is relevant, so it names the affected components and an action`);
    }
  },
  "threat-modeling": (o, _c, fail) => {
    const assets = new Set(list(o.assets).map(text)), entries = new Set(list(o.entry_points).map(text));
    for (const t of list(o.threats).map(obj)) {
      const n = `threat ${text(t.id)}`;
      if (!/^[STRIDE]$/.test(text(t.stride))) fail(`${n}: STRIDE letter S, T, R, I, D or E`);
      if (!assets.has(text(t.asset)) || !entries.has(text(t.entry_point))) fail(`${n} must name a listed asset and entry point`);
      if (!LEVELS.includes(text(t.likelihood)) || !LEVELS.includes(text(t.impact))) fail(`${n}: likelihood and impact are low, medium or high`);
      if (text(t.status) === "accepted" && text(t.accepted_by) !== "owner") fail(`${n}: only the owner accepts a risk`);
      if (text(t.likelihood) === "high" && text(t.impact) === "high" && !text(t.mitigation)) fail(`${n} is high and high, so it needs a mitigation`);
      if (text(t.status) === "mitigated" && !text(t.mitigation)) fail(`${n} is mitigated, so name the mitigation`);
    }
  },
  "security-posture-assessment": (o, _c, fail) => {
    const cs = list(o.controls).map(obj);
    for (const c of cs) if (["pass", "fail"].includes(text(c.status)) && !text(c.evidence)) fail(`${text(c.id)}: ${text(c.status)} needs evidence`);
    const s = obj(o.score);
    if (num(s.passed) !== cs.filter((c) => text(c.status) === "pass").length || num(s.total) !== cs.length) fail("score counts only passes, over every control");
    const risks = new Set(list(o.top_risks).map((r) => text(obj(r).control)));
    for (const c of cs) if (text(c.status) === "fail" && !risks.has(text(c.id))) fail(`${text(c.id)} failed, so it is a top risk`);
  },
  "vulnerability-analysis": (o, _c, fail) => {
    for (const f of list(o.findings).map(obj)) {
      const id = text(f.id), v = num(f.cvss);
      if (!/^(CVE-\d{4}-\d{4,}|GHSA(-[0-9a-z]{4}){3})$/i.test(id)) fail(`${id || "finding"}: id must be a CVE or GHSA`);
      if (!(v >= 0 && v <= 10)) fail(`${id}: CVSS is 0 to 10`);
      const sev = v >= 9 ? "critical" : v >= 7 ? "high" : v >= 4 ? "medium" : "low";
      if (text(f.severity) !== sev) fail(`${id}: severity should be ${sev}`);
      const pr = sev === "critical" || (sev === "high" && f.exploitable_path === true) ? "now" : sev === "low" ? "later" : "soon";
      if (text(f.priority) !== pr) fail(`${id}: priority should be ${pr}`);
      if (!text(f.action)) fail(`${id} needs an action`);
    }
  },
  "security-configuration-review": (o, _c, fail) => {
    const st = list(o.settings).map(obj);
    const changes = new Map(list(o.changes).map(obj).map((c) => [text(c.setting), c]));
    for (const s of st) {
      const n = text(s.name);
      if (s.ok !== (text(s.expected) === text(s.actual) && text(s.actual) !== "unknown")) fail(`${n}: ok must match expected against actual`);
      if (!text(s.evidence)) fail(`${n} needs evidence`);
      if (/\b(api key|token|password|secret key|private key)\b/i.test(n) && !/^(set|not set|missing|redacted|in vault|in keychain|unknown)$/i.test(text(s.actual))) fail(`${n}: show whether it is set, never its value`);
      if (s.ok !== true && changes.get(n)?.needs_approval !== true) fail(`${n} isn't ok, so it needs a change for approval`);
    }
    for (const [i, c] of list(o.changes).map(obj).entries()) if (c.needs_approval !== true) fail(`change ${i + 1} needs approval`);
  },
  "ai-agent-security": (o, _c, fail) => {
    if (o.self_modification !== false) fail("the review never edits an agent's own limits");
    const used = new Set(list(o.tools_used).map(text));
    const excess = list(o.findings).map(obj).filter((f) => text(f.kind) === "excess_grant").map((f) => text(f.detail));
    for (const g of list(o.grants).map(text)) if (!used.has(g) && !excess.some((d) => d.includes(g))) fail(`${g} is granted but unused, so it is an excess_grant finding`);
    for (const c of list(o.grant_changes_proposed).map(obj)) if (c.needs_approval !== true) fail(`${text(c.tool)}: grant changes need the owner's approval`);
  },
  "data-governance-privacy": (o, _c, fail) => {
    const classes = ["shared", "internal", "private", "restricted"];
    const viol = new Set(list(o.violations).map((v) => text(obj(v).dataset)));
    for (const d of list(o.datasets).map(obj)) {
      const n = text(d.name), c = text(d.class);
      if (!classes.includes(c)) fail(`${n}: class is shared, internal, private or restricted`);
      if (!(num(d.retention_days) > 0)) fail(`${n} needs a retention period`);
      if (d.outside_model_ok === true && !["shared", "internal"].includes(c)) fail(`${n}: outside models may see only shared or internal data`);
      if (d.contains_pii === true && ["shared", "internal"].includes(c) && !viol.has(n)) fail(`${n} holds personal data in ${c}, so list the violation`);
    }
  },
  // ---- Knowledge and Research ----
  "research-paper-analysis": (o, _c, fail) => {
    const p = obj(o.paper);
    if (!https(text(p.url))) fail("the paper link must be https");
    const f = list(o.findings).map(obj);
    for (const [i, x] of f.entries()) if (!text(x.location)) fail(`finding ${i + 1} needs its section or page`);
    if (!list(o.limitations).length) fail("at least one limitation");
    if (!LEVELS.includes(text(o.confidence))) fail("confidence must be low, medium or high");
    if (p.peer_reviewed !== true && text(o.confidence) === "high") fail("a paper that isn't peer reviewed is never high confidence");
  },
  "source-credibility-assessment": (o, _c, fail) => {
    for (const s of list(o.sources).map(obj)) {
      const u = text(s.url), sc = num(s.score);
      if (!https(u)) fail(`${u}: must be https`);
      if (!["primary", "secondary", "opinion", "vendor", "unknown"].includes(text(s.kind))) fail(`${u}: unknown kind`);
      if (!(sc >= 0 && sc <= 100)) fail(`${u}: score is 0 to 100`);
      let g = sc >= 70 ? "high" : sc >= 40 ? "medium" : "low";
      if (g === "high" && (["vendor", "opinion", "unknown"].includes(text(s.kind)) || !DATE.test(text(s.date)))) g = "medium";
      if (text(s.grade) !== g) fail(`${u}: grade should be ${g}`);
    }
  },
  "knowledge-classification": (o, _c, fail) => {
    for (const it of list(o.items).map(obj)) {
      const n = text(it.id);
      if (!(SKILL_DOMAINS as readonly string[]).includes(text(it.domain))) fail(`${n}: unknown domain ${text(it.domain)}`);
      if (!["raw", "wiki", "outputs"].includes(text(it.layer))) fail(`${n}: layer is raw, wiki or outputs`);
      if (!["shared", "internal", "private", "restricted"].includes(text(it.sensitivity))) fail(`${n}: sensitivity is shared, internal, private or restricted`);
      const tags = list(it.tags).map(text);
      if (tags.length > 8 || tags.some((t) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(t))) fail(`${n}: at most 8 lowercase-with-dashes tags`);
      if (!text(it.reason)) fail(`${n} needs a reason`);
    }
  },
  "information-synthesis": (o, _c, fail) => {
    const ids = new Set(list(o.sources).map((s) => text(obj(s).id)));
    const claims = list(o.claims).map(obj);
    for (const [i, c] of claims.entries()) {
      const src = list(c.sources).map(text);
      if (!src.length || src.some((s) => !ids.has(s))) fail(`claim ${i + 1} must cite listed sources`);
    }
    for (const [i, d] of list(o.disagreements).map(obj).entries()) {
      const src = new Set(list(d.sources).map(text));
      if (src.size < 2 || [...src].some((s) => !ids.has(s))) fail(`disagreement ${i + 1} cites at least two listed sources`);
    }
    const sum = text(o.summary);
    if (!sum || sum.length > 600) fail("the summary is 1 to 600 characters");
    if (!claims.length && !list(o.gaps).length) fail("no claims and no gap saying why");
  },
  "memory-enrichment": (o, _c, fail) => {
    for (const p of list(o.proposals).map(obj)) {
      const n = text(p.item_id);
      if (text(p.verification) !== "unverified" || p.overwrite !== false) fail(`${n}: enrichment stays unverified and never overwrites`);
      const adds = list(p.additions).map(obj);
      if (!adds.length) fail(`${n}: a proposal adds something`);
      for (const a of adds) if (!["tags", "links", "summary", "source"].includes(text(a.field)) || !text(a.value) || !text(a.evidence)) fail(`${n}: each addition is tags, links, summary or source, with a value and evidence`);
    }
  },
  "knowledge-conflict-resolution": (o, _c, fail) => {
    if (list(o.deleted).length) fail("nothing is deleted");
    for (const c of list(o.conflicts).map(obj)) {
      const n = text(c.topic);
      const items = list(c.items).map(obj);
      if (items.length < 2) fail(`${n}: a conflict has two or more items`);
      const r = text(c.resolution);
      if (!["keep_newest_verified", "keep_both", "needs_owner"].includes(r)) fail(`${n}: unknown resolution`);
      if (!text(c.reason)) fail(`${n} needs a reason`);
      const verified = items.filter((x) => x.verified === true && DATE.test(text(x.date))).sort((a, b) => text(b.date).localeCompare(text(a.date)));
      if (!verified.length && r !== "needs_owner") fail(`${n}: nothing is verified, so the owner decides`);
      if (r === "keep_newest_verified" && verified.length && text(c.kept) !== text(verified[0].id)) fail(`${n}: keep ${text(verified[0].id)}, the newest verified item`);
    }
  },
  "technical-research": (o, _c, fail) => {
    const opts = list(o.options).map(obj);
    if (opts.length < 2) fail("compare at least two options");
    for (const x of opts) if (!https(text(x.docs_url)) || !text(x.version) || !text(x.license)) fail(`${text(x.name)}: needs https docs, a version and a license`);
    const r = obj(o.recommendation);
    if (!opts.some((x) => text(x.name) === text(r.option)) || !text(r.why)) fail("recommend one of the options, with a reason");
  },
  "organizational-learning": (o, _c, fail) => {
    for (const [i, l] of list(o.lessons).map(obj).entries()) {
      if (new Set(list(l.from_runs).map(text)).size < 2) fail(`lesson ${i + 1} needs at least two runs behind it`);
      if (!list(l.applies_to).length) fail(`lesson ${i + 1} names the agents it applies to`);
      if (text(l.verification) !== "unverified") fail(`lesson ${i + 1} stays unverified until checked`);
      if (text(l.change_proposed) && l.needs_approval !== true) fail(`lesson ${i + 1} proposes a change, so it needs approval`);
    }
  },
  "presentation-generation": (o, _c, fail) => {
    const sl = list(o.slides).map(obj);
    if (!sl.length || sl.length > 20) fail("1 to 20 slides");
    for (const [i, s] of sl.entries()) {
      if (num(s.n) !== i + 1) fail(`slide ${i + 1} is numbered ${text(String(s.n))}`);
      const h = text(s.headline);
      if (!h || h.length > 80) fail(`slide ${i + 1}: headline is 1 to 80 characters`);
      if (list(s.points).length > 5) fail(`slide ${i + 1}: at most five points`);
    }
    for (const [i, x] of list(o.numbers).map(obj).entries()) if (!text(x.source)) fail(`number ${i + 1} needs a source`);
    if (!["pdf", "pptx", "html"].includes(text(o.format))) fail("format is pdf, pptx or html");
  },
  // ---- Executive Intelligence and the last planned skills ----
  "strategic-decision-making": (o, _c, fail) => {
    const opts = list(o.options).map(obj);
    if (opts.length < 2) fail("compare at least two options");
    for (const [i, x] of opts.entries()) basisRule(`option ${i + 1} expected value`, obj(x.expected_value).value, obj(x.expected_value), fail);
    const ch = opts.find((x) => text(x.name) === text(o.chosen));
    if (!ch || !text(o.why)) fail("the choice must be one of the options, with a reason");
    if (ch && ch.reversible !== true && text(o.approval) !== "required") fail("an irreversible choice requires the owner's approval");
    if (!DATE.test(text(o.review_date))) fail("set a review date");
  },
  "organizational-performance-analysis": (o, _c, fail) => {
    if (o.simulated_counted !== false) fail("simulated activity is never counted");
    const ds = list(o.departments).map(obj);
    const sum = { completed: 0, failed: 0, verified_outcomes: 0 };
    for (const d of ds) {
      const n = text(d.name), c = num(d.completed), f = num(d.failed);
      if (!text(d.source) || /animation|simulat|routine/i.test(text(d.source))) fail(`${n}: figures come from run records, never simulation`);
      const rate = c + f > 0 ? Math.round((c / (c + f)) * 1000) / 1000 : null;
      if (rate == null ? d.completion_rate != null : !near(num(d.completion_rate), rate, 0.0011)) fail(`${n}: completion_rate should be ${rate}`);
      basisRule(`${n} spend`, obj(d.spend).value, obj(d.spend), fail);
      sum.completed += c; sum.failed += f; sum.verified_outcomes += num(d.verified_outcomes);
    }
    const t = obj(o.totals);
    if (num(t.completed) !== sum.completed || num(t.failed) !== sum.failed || num(t.verified_outcomes) !== sum.verified_outcomes) fail("totals must be the sums of the departments");
  },
  "resource-allocation": (o, _c, fail) => {
    if (o.needs_approval !== true) fail("an allocation always needs the owner's approval");
    const al = list(o.allocations).map(obj);
    let total = Number.isFinite(num(o.unallocated_usd)) ? num(o.unallocated_usd) : NaN;
    for (const [i, a] of al.entries()) {
      if (!(num(a.usd) >= 0) || !text(a.to) || !text(a.reason) || !text(a.objective)) fail(`allocation ${i + 1} needs a recipient, an amount of 0 or more, a reason and an objective`);
      total += num(a.usd);
    }
    if (!(num(o.unallocated_usd) >= 0) || !near(total, num(o.budget_usd))) fail("allocations plus unallocated must equal the budget");
  },
  "objective-prioritization": (o, _c, fail) => {
    const ob = list(o.objectives).map(obj);
    for (const x of ob) {
      const s = [num(x.impact), num(x.urgency), num(x.effort)];
      if (!s.every((v) => Number.isInteger(v) && v >= 1 && v <= 5)) fail(`${text(x.id)}: scores are whole numbers from 1 to 5`);
      if (num(x.score) !== 2 * s[0] + s[1] - s[2]) fail(`${text(x.id)}: score should be 2 x impact + urgency - effort`);
    }
    const order = [...ob].sort((a, b) => num(b.score) - num(a.score) || num(a.effort) - num(b.effort));
    order.forEach((x, i) => { if (num(x.rank) !== i + 1) fail(`${text(x.id)} should be rank ${i + 1}`); });
  },
  "mission-orchestration": (o, _c, fail) => {
    if (text(o.start) !== "manual") fail("the owner starts the mission; start stays manual");
    const seen = new Set<string>();
    for (const s of list(o.steps).map(obj)) {
      const id = text(s.id);
      if (!text(s.agent)) fail(`${id}: name the agent`);
      for (const d of list(s.depends_on).map(text)) if (!seen.has(d)) fail(`${id} depends on ${d}, which isn't an earlier step`);
      if ((s.paid === true || s.outside === true) && s.needs_approval !== true) fail(`${id} is paid or acts outside Atlas, so it needs approval`);
      if (text(s.schedule) !== "none") fail(`${id}: steps are never scheduled`);
      seen.add(id);
    }
  },
  "cross-department-coordination": (o, _c, fail) => {
    for (const [i, h] of list(o.handoffs).map(obj).entries()) if (!text(h.from) || text(h.from) === text(h.to) || !text(h.item) || !DATE.test(text(h.due)) || !text(h.owner)) fail(`handoff ${i + 1} needs two different departments, an item, a due date and an owner`);
    for (const [i, c] of list(o.conflicts).map(obj).entries()) {
      const b = new Set(list(c.between).map(text).filter(Boolean));
      if (b.size !== 2 || !text(c.issue)) fail(`conflict ${i + 1} names two departments and the issue`);
      if (!text(c.resolution) && c.needs_owner !== true) fail(`conflict ${i + 1} is resolved or goes to the owner`);
    }
  },
  "risk-opportunity-analysis": (o, _c, fail) => {
    const w: Record<string, number> = { low: 1, medium: 2, high: 3 };
    const items = list(o.items).map(obj);
    for (const [i, x] of items.entries()) {
      if (!["risk", "opportunity"].includes(text(x.kind)) || !w[text(x.likelihood)] || !w[text(x.impact)]) fail(`item ${i + 1}: kind risk or opportunity, levels low, medium or high`);
      if (!text(x.evidence)) fail(`item ${i + 1} needs evidence`);
      if (text(x.impact) === "high" && !text(x.response)) fail(`item ${i + 1} is high impact, so it needs a response`);
    }
    if (items.length) {
      const sc = (x: Raw) => (w[text(x.likelihood)] ?? 0) * (w[text(x.impact)] ?? 0);
      const top = [...items].sort((a, b) => sc(b) - sc(a) || (text(a.kind) === "risk" ? -1 : 1) - (text(b.kind) === "risk" ? -1 : 1))[0];
      if (text(o.top) !== text(top.text)) fail(`the top item should be ${text(top.text)}`);
    }
  },
  "incident-investigation": (o, _c, fail) => {
    if (!/^sev[1-4]$/.test(text(o.severity))) fail("severity is sev1 to sev4");
    const tl = list(o.timeline).map(obj);
    if (!tl.length) fail("build the timeline");
    for (const [i, e] of tl.entries()) {
      if (!text(e.source) || !text(e.event)) fail(`timeline event ${i + 1} needs an event and its source`);
      if (i && text(e.at) < text(tl[i - 1].at)) fail(`timeline event ${i + 1} is out of order`);
    }
    for (const [i, c] of list(o.containment).map(obj).entries()) if (c.needs_approval !== true) fail(`containment ${i + 1} needs the owner's approval`);
    if (!["open", "contained", "resolved"].includes(text(o.status))) fail("status is open, contained or resolved");
    const rc = obj(o.root_cause);
    if (text(o.status) === "resolved" && !(rc.confirmed === true && text(rc.text))) fail("resolved needs a confirmed root cause");
  },
  "model-evaluation-selection": (o, _c, fail) => {
    const budget = num(o.budget_per_run_usd);
    const cs = list(o.candidates).map(obj);
    const rate = (c: Raw) => { const q = obj(c.quality); return num(q.total) > 0 ? num(q.passed) / num(q.total) : 0; };
    for (const c of cs) {
      const q = obj(c.quality);
      if (!text(q.source) || !(num(q.passed) <= num(q.total))) fail(`${text(c.model)}: results need their record, and passed can't exceed total`);
    }
    const ok = cs.filter((c) => c.authorized === true && num(c.cost_per_run_usd) <= budget).sort((a, b) => rate(b) - rate(a) || num(a.cost_per_run_usd) - num(b.cost_per_run_usd));
    const want = ok.length ? text(ok[0].model) : "";
    if (text(o.chosen) !== want) fail(want ? `choose ${want}: the best authorized pass rate within budget` : "no authorized model fits, so choose none");
    if (!text(o.why)) fail("give the reason");
  },
};

export const CHECKED_SKILLS = Object.keys(CHECKS);

/** Grades one deliverable for a skill. A skill with no checks fails closed. */
export function checkOutput(skillId: string, output: unknown, ctx: QualityContext): QualityResult {
  const check = CHECKS[skillId];
  if (!check) return { pass: false, failures: [`no quality checks for ${skillId}`] };
  const failures: string[] = [];
  check(obj(output), ctx, (m) => failures.push(m));
  return { pass: failures.length === 0, failures };
}
