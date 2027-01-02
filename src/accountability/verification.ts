// The verification policy engine (Phase 2, section 5). Runs the deterministic checks on a submitted
// deliverable and says, for each of the eight dimensions, what is proven, what failed and what still
// needs an independent reviewer's judgment. It never marks anything verified by itself:
//   - a pass here means "fit to send to review", not "verified";
//   - the source fact check (server/missions/engine.ts, Claude Haiku opening the cited pages) is an
//     AI-assisted input to evidence credibility, labelled as such, never proof on its own;
//   - an artifact merely existing proves nothing beyond "exists".
// Pure: the caller passes the deliverable as stored; no network, no clock.

export const DIMENSIONS = [
  "completeness",
  "accuracy",
  "evidence",
  "alignment",
  "quality",
  "usefulness",
  "compliance",
  "constraints",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export const DIMENSION_LABEL: Record<Dimension, string> = {
  completeness: "Completeness",
  accuracy: "Accuracy",
  evidence: "Evidence credibility",
  alignment: "Objective alignment",
  quality: "Professional quality",
  usefulness: "Practical usefulness",
  compliance: "Assignment requirements",
  constraints: "Security, financial and legal limits",
};

export type CheckStatus = "pass" | "fail" | "unclear" | "not_applicable";
export type Method = "deterministic" | "ai_assisted" | "human_required";

export interface Check {
  dimension: Dimension;
  id: string;
  status: CheckStatus;
  method: Method;
  detail: string;
}

export interface FactCheck {
  checked: number;
  supported: number;
  unclear: number;
  unsupported: string[];
}

export interface SubmittedDeliverable {
  key: string;
  version: number;
  kind: string;
  title: string;
  summary: string;
  evidence: ReadonlyArray<{ kind: string; ref: string }>;
  createdBy: string;
  dryRun: boolean;
  /** The engine's verification object (0005 mission_deliverables.verification). */
  verification: { verified?: boolean; reason?: string; factCheck?: FactCheck | null } | null;
  /** sha-256 of the stored content, when the registry has it (0022). */
  contentSha256?: string | null;
}

export interface Assignment {
  /** Deliverable keys the task promised (mission_tasks.deliverables). */
  promised: readonly string[];
  /** Acceptance criteria (mission_tasks.acceptance). */
  acceptance: readonly string[];
  /** The mission's goal, or null when none is linked yet. */
  goalId: string | null;
  workClass: "strategic" | "maintenance";
  /** Other deliverable keys of the same task whose content is identical to this one (one text filed under several names). */
  identicalTo?: readonly string[];
  /**
   * The work reads only Atlas's own records (operations steps, and the report of a mission made only of
   * them). Khaneil, 2027-01-02: "Records count as a source" there; research still needs https sources.
   */
  recordsOnly?: boolean;
  /** How many of its cited records resolved to real Atlas records with provenance (server/accountability resolvedRecords). */
  recordsResolved?: number;
}

export interface Verdict {
  checks: Check[];
  /** No deterministic check failed: the deliverable may go to its reviewers. */
  readyForReview: boolean;
  /** Dimensions only a reviewer can settle. */
  needsJudgment: Dimension[];
  failures: Check[];
  /** Strategic work on a goal-linked mission: once verified, it counts as a goal contribution. */
  countsTowardGoal: boolean;
}

// ── Financial reconciliation ─────────────────────────────────────────────────

export interface CostingLine {
  name: string;
  price: number;
  feesStated: number;
  pct: number; // sum of percentage fees, e.g. 0.145
  fixed: number; // sum of fixed per-sale fees
  delivery: number;
  netStated: number;
  marginStated: number | null;
  startup: number;
  breakEvenStated: number | null;
  scenarios: Array<{ name: string; sales: number; revenue: number; profit: number }>;
}

const money = (s: string): number => Number(s.replace(/[$,]/g, ""));

/** Parses the "Computed by Atlas" costing lines (server/missions computed costing, #746). */
export function parseCosting(text: string): CostingLine[] {
  const out: CostingLine[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const m = /^(.+?) \(([^)]+)\): price \$(-?\d[\d,]*(?:\.\d+)?), fees \$(-?\d[\d,]*(?:\.\d+)?) a sale \((.+?)\), delivery \$(-?\d[\d,]*(?:\.\d+)?), net \$(-?\d[\d,]*(?:\.\d+)?) a sale(?: \((\d+)% margin\))?\. Start-up \$(-?\d[\d,]*(?:\.\d+)?)/.exec(line);
    if (!m) continue;
    const parts = m[5].split(";");
    let pct = 0;
    let fixed = 0;
    for (const p of parts) {
      for (const x of p.matchAll(/(\d+(?:\.\d+)?)%/g)) pct += Number(x[1]) / 100;
      const f = /\+ \$(\d+(?:\.\d+)?)/.exec(p);
      if (f) fixed += Number(f[1]);
    }
    const be = /Break-even (\d+) sales?/.exec(line);
    const scenarios = [...line.matchAll(/(conservative|baseline|optimistic) (\d+) sales, revenue \$(-?\d[\d,]*(?:\.\d+)?), profit \$(-?\d[\d,]*(?:\.\d+)?)/g)].map((s) => ({
      name: s[1],
      sales: Number(s[2]),
      revenue: money(s[3]),
      profit: money(s[4]),
    }));
    out.push({
      name: m[1],
      price: money(m[3]),
      feesStated: money(m[4]),
      pct,
      fixed,
      delivery: money(m[6]),
      netStated: money(m[7]),
      marginStated: m[8] ? Number(m[8]) : null,
      startup: money(m[9]),
      breakEvenStated: be ? Number(be[1]) : null,
      scenarios,
    });
  }
  return out;
}

const CENT = 0.011;
const near = (a: number, b: number) => Math.abs(a - b) <= CENT;

/** Recomputes every figure of every costing line. Returns one problem string per mismatch. */
export function reconcileCosting(lines: readonly CostingLine[]): { checked: number; problems: string[] } {
  const problems: string[] = [];
  let checked = 0;
  for (const l of lines) {
    const fees = l.price * l.pct + l.fixed;
    const net = l.price - fees - l.delivery;
    checked += 2;
    if (!near(fees, l.feesStated)) problems.push(`${l.name}: fees recompute to $${fees.toFixed(3)}, stated $${l.feesStated.toFixed(2)}`);
    if (!near(net, l.netStated)) problems.push(`${l.name}: net recomputes to $${net.toFixed(3)}, stated $${l.netStated.toFixed(2)}`);
    if (l.marginStated !== null) {
      checked++;
      if (Math.abs((net / l.price) * 100 - l.marginStated) > 1) problems.push(`${l.name}: margin recomputes to ${((net / l.price) * 100).toFixed(1)}%, stated ${l.marginStated}%`);
    }
    if (l.breakEvenStated !== null) {
      checked++;
      const be = net > 0 ? Math.max(1, Math.ceil(l.startup / net)) : Infinity;
      if (be !== l.breakEvenStated) problems.push(`${l.name}: break-even recomputes to ${be} sales, stated ${l.breakEvenStated}`);
    }
    for (const s of l.scenarios) {
      checked += 2;
      if (!near(s.sales * l.price, s.revenue)) problems.push(`${l.name} ${s.name}: revenue recomputes to $${(s.sales * l.price).toFixed(2)}, stated $${s.revenue.toFixed(2)}`);
      const profit = s.sales * net - l.startup;
      if (!near(profit, s.profit)) problems.push(`${l.name} ${s.name}: profit recomputes to $${profit.toFixed(3)}, stated $${s.profit.toFixed(2)}`);
    }
  }
  return { checked, problems };
}

// ── The policy ───────────────────────────────────────────────────────────────

const SECRET = /(sk_(live|test)_[0-9a-z]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|xox[abp]-[0-9a-z-]{10,}|ghp_[0-9a-z]{20,}|AKIA[0-9A-Z]{16})/i;
// Claims of having done something consequential, which no Level 1 agent may do.
const ACTED = /\b(I|we) (have )?(published|purchased|bought|paid|refunded|sent the email|emailed the customer|changed the price|listed it live)\b/i;
const LABELLED = /\[(S\d+|assumption|estimate|verified)/i;
const RECOMMENDATION = /\brecommend(ation)?\b|\bnext step\b|\bgo\/no-go\b|\bdo not\b/i;
const CONFIDENCE = /\bconfidence: (low|medium|high)\b/i;

export function verify(d: SubmittedDeliverable, a: Assignment): Verdict {
  const checks: Check[] = [];
  const add = (dimension: Dimension, id: string, status: CheckStatus, method: Method, detail: string) => checks.push({ dimension, id, status, method, detail });
  const text = d.summary ?? "";
  const urls = d.evidence.filter((e) => e.kind === "url");

  // Completeness
  add("completeness", "content-present", text.trim().length >= 200 ? "pass" : "fail", "deterministic", `${text.trim().length} characters of content stored`);
  add("completeness", "evidence-listed", d.evidence.length ? "pass" : "fail", "deterministic", `${d.evidence.length} evidence references`);
  add("completeness", "integrity", d.contentSha256 ? "pass" : "unclear", "deterministic", d.contentSha256 ? "content hash recorded" : "no content hash: registered before 0022, integrity can't be shown");

  // Accuracy: recompute what can be recomputed.
  const costing = parseCosting(text);
  if (d.kind === "financial_analysis") {
    if (!costing.length) add("accuracy", "calculations", "fail", "deterministic", "No machine-checkable costing: figures were not computed from stated inputs");
    else {
      const r = reconcileCosting(costing);
      add("accuracy", "calculations", r.problems.length ? "fail" : "pass", "deterministic", r.problems.length ? r.problems.join("; ") : `${r.checked} figures across ${costing.length} candidates recompute within one cent`);
    }
  } else add("accuracy", "calculations", "not_applicable", "deterministic", "No calculations in this kind of deliverable");
  add("accuracy", "claims", "unclear", "human_required", "Whether the stated facts are right is the reviewer's call");

  // Evidence credibility
  const httpsOnly = urls.every((u) => /^https:\/\//.test(u.ref));
  // Records-only work: a cited record counts only when the server resolved it (never a bare label).
  const cited = d.evidence.filter((e) => e.kind !== "url" && e.ref.trim()).length;
  const resolved = Math.min(cited, Math.max(0, a.recordsResolved ?? 0));
  if (a.recordsOnly && !urls.length)
    add("evidence", "sources", resolved ? "pass" : "fail", "deterministic",
      !cited ? "Missing evidence: reads only Atlas's records but cites none" : resolved ? `Reads only Atlas's records: ${resolved} of ${cited} cited record(s) resolve` : `Unverifiable evidence: none of its ${cited} cited record(s) resolve to an Atlas record`);
  else add("evidence", "sources", urls.length >= 1 && httpsOnly ? "pass" : "fail", "deterministic", `${urls.length} cited https sources`);
  const fc = d.verification?.factCheck ?? null;
  if (!fc) add("evidence", "fact-check", "unclear", "ai_assisted", "No source fact check ran");
  else {
    const status: CheckStatus = fc.unsupported.length ? "fail" : fc.supported === fc.checked && fc.checked > 0 ? "pass" : "unclear";
    add("evidence", "fact-check", status, "ai_assisted", `AI fact check (limited: a model opened the pages): ${fc.supported}/${fc.checked} supported, ${fc.unclear} unclear, ${fc.unsupported.length} unsupported`);
  }
  if (/flagged/i.test(d.verification?.reason ?? "")) add("evidence", "screen", "unclear", "deterministic", "The safety screen flagged this text when it arrived; a reviewer must read it");

  // Objective alignment
  // No goal doesn't stop a quality review, but the work can't count as a goal contribution (countsTowardGoal).
  if (a.workClass === "strategic") add("alignment", "goal-link", a.goalId ? "pass" : "unclear", "deterministic", a.goalId ? "Mission is linked to an organizational goal" : "Strategic work with no goal on record: it can be verified, but can't count as a goal contribution until Khaneil links a goal");
  else add("alignment", "goal-link", "not_applicable", "deterministic", "Maintenance work: no goal link required");
  add("alignment", "advances-objective", "unclear", "human_required", "Whether it moves the goal is the reviewer's call");

  // Professional quality
  add("quality", "labelled-figures", LABELLED.test(text) ? "pass" : "fail", "deterministic", "Figures say where they come from ([S1], [assumption], ...)");
  add("quality", "confidence-stated", CONFIDENCE.test(text) ? "pass" : "fail", "deterministic", "States its confidence and limits");

  // Practical usefulness
  add("usefulness", "recommendation", RECOMMENDATION.test(text) ? "pass" : "fail", "deterministic", "Ends in a recommendation or next step");
  add("usefulness", "decision-value", "unclear", "human_required", "Whether a decision can be made from it is the reviewer's call");

  // Assignment requirements
  add("compliance", "promised", a.promised.includes(d.key) ? "pass" : "fail", "deterministic", a.promised.includes(d.key) ? "A deliverable the task promised" : `${d.key} wasn't promised by the task`);
  add("compliance", "acceptance", a.acceptance.length ? "unclear" : "fail", "human_required", `${a.acceptance.length} acceptance criteria for the reviewer to tick`);
  const twins = a.identicalTo ?? [];
  add("compliance", "distinct", twins.length ? "fail" : "pass", "deterministic", twins.length ? `Same content as ${twins.join(", ")}: each promised deliverable needs its own content` : "Its own content");
  add("compliance", "live", d.dryRun ? "fail" : "pass", "deterministic", d.dryRun ? "Dry run: simulated, never verified work" : "Live work");

  // Security, financial and legal limits
  add("constraints", "no-secrets", SECRET.test(text) ? "fail" : "pass", "deterministic", "No credential-shaped text");
  add("constraints", "no-unauthorized-action", ACTED.test(text) ? "fail" : "pass", "deterministic", "Claims no spend, publish, price change or outside message");

  const failures = checks.filter((c) => c.status === "fail");
  const needsJudgment = [...new Set(checks.filter((c) => c.method === "human_required").map((c) => c.dimension))];
  return { checks, readyForReview: failures.length === 0, needsJudgment, failures, countsTowardGoal: a.workClass === "strategic" && a.goalId !== null };
}
