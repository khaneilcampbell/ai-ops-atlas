import { LIVE_ADAPTERS } from "./adapters";
import { workKind } from "./departments";
import type { MissionReceipt } from "./receipt";
import type { DeliverableView } from "./types";

// Mission Outcome (ATLAS-UX-DEL-001, Khaneil 2026-12-26): what a finished mission actually left behind, in the
// order Khaneil asks it: what was requested, what was accomplished, where the finished product is, whether it
// is verified, and what to do next. Derived on read from the mission's receipt (receipt.ts, which decides the
// outcome) and the deliverables the engine stored (atlas.mission_deliverables). Nothing is stored or copied,
// and nothing here invents a link: a deliverable opens only through a reference the record already holds
// (an Intelligence Library output id, a web address, an n8n execution id). Pure: no database, no clock.

export type MissionKind = "research" | "engineering" | "operational" | "commercial" | "planning";

export const MISSION_KIND_LABEL: Record<MissionKind, string> = {
  research: "Research mission",
  engineering: "Engineering mission",
  operational: "Operational mission",
  commercial: "Commercial mission",
  planning: "Planning mission",
};

/** What a mission of each kind should leave behind. Not every kind needs a PDF. */
export const EXPECTED_PRODUCT: Record<MissionKind, { title: string; expect: string }> = {
  research: { title: "Research report", expect: "a report with its sources" },
  engineering: { title: "Implementation", expect: "pull requests or code references, with test results" },
  operational: { title: "Action receipts", expect: "a receipt for each action taken" },
  commercial: { title: "Product or sales evidence", expect: "product files or proof of real commercial activity" },
  planning: { title: "The finished plan", expect: "the completed plan with actions you can take" },
};

/**
 * The distinct states a product can be in. "produced" is real, filed, but not checked by Atlas, so it needs
 * Khaneil's review; "simulated" came from a dry run; "missing" was expected and never filed.
 */
export type ProductStatus = "verified" | "produced" | "failed" | "simulated" | "missing";

export const PRODUCT_STATUS_LABEL: Record<ProductStatus, string> = {
  verified: "Verified by Atlas",
  produced: "Your review needed",
  failed: "Failed Atlas checks",
  simulated: "Simulated (dry run)",
  missing: "Missing",
};

/** A way to open what a product points at, only when the record holds a real reference. */
export type ProductLink =
  | { type: "library"; id: string; label: string }
  | { type: "pull_request"; href: string; label: string }
  | { type: "web"; href: string; label: string }
  | { type: "n8n_execution"; id: string; label: string; href: string };

export interface OutcomeProduct {
  key: string;
  title: string;
  version: number | null;
  status: ProductStatus;
  /** One plain line: the stored summary's first line, or why the product is missing. */
  note: string;
  /** The full stored summary (for a simulated or produced report), shown in Atlas, never a file of its own. */
  summary: string | null;
  links: ProductLink[];
  /** References with nothing to open (a mission step, a cloud worker run): named, not linked. */
  records: string[];
}

export type OutcomeTone = "good" | "warn" | "bad" | "neutral";

export interface OutcomeAnswer {
  label: string;
  value: string;
  sub: string;
  tone: OutcomeTone;
}

export interface MissionOutcome {
  kind: MissionKind;
  kindLabel: string;
  expected: string;
  answers: { requested: OutcomeAnswer; accomplished: OutcomeAnswer; product: OutcomeAnswer; verified: OutcomeAnswer; next: OutcomeAnswer };
  products: OutcomeProduct[];
  /** Numbered next steps; always at least one. */
  next: string[];
  /** Outstanding work or blockers, in plain words; empty when nothing is outstanding. */
  outstanding: string[];
  /** The mission report Atlas filed in the Intelligence Library when Khaneil accepted a live mission, or null. */
  report: { id: string; at: string } | null;
}

/** History event that records the Library id of a filed mission report (server/missions/libraryFiling.ts). */
export const FILED_EVENT = "mission.filed";

const LIBRARY_ID = /^out_[0-9a-f]{20}$/;

/** Khaneil's n8n Cloud instance (also in src/tasks/registry.ts and the Context Bridge link hosts). */
export const N8N_INSTANCE = "https://khancam15.app.n8n.cloud";
/**
 * n8n Cloud prunes execution history: on 2026-12-26 the oldest run it still held was from Dec 19, and none of
 * the mission orchestrator's runs (ATLAS-002 1590, ATLAS-008 3477-3540) could be found. Atlas links a run only
 * while it is younger than this, so an old link never opens a "not found" page.
 */
export const N8N_KEEPS_DAYS = 6;
const DAY_MS = 86_400_000;
const PULL_REQUEST = /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/i;
const N8N_ID = /^\d+$/;

/** Reads one stored evidence reference. Unknown or unsafe references are named, never linked. */
export function linkOf(
  e: { kind: string; ref: string; title?: string },
  /** For an n8n run: the step's work (which names its workflow), when it was filed, and now. */
  ctx?: { work?: string; at?: string; now?: number },
): ProductLink | string {
  const ref = e.ref.trim();
  if (e.kind === "file" && LIBRARY_ID.test(ref)) return { type: "library", id: ref, label: e.title ?? "Open in the Library" };
  if (PULL_REQUEST.test(ref)) return { type: "pull_request", href: ref, label: e.title ?? `Pull request #${ref.match(/\/pull\/(\d+)/)![1]}` };
  if (/^https:\/\//i.test(ref)) return { type: "web", href: ref, label: e.title ?? ref.replace(/^https:\/\/(www\.)?/i, "").replace(/\/$/, "") };
  if (e.kind === "n8n_execution" && N8N_ID.test(ref)) {
    const wf = ctx?.work ? LIVE_ADAPTERS.find((a) => a.work === ctx.work)?.workflowId : undefined;
    const at = ctx?.at ? Date.parse(ctx.at) : NaN;
    const fresh = ctx?.now != null && Number.isFinite(at) && ctx.now - at < N8N_KEEPS_DAYS * DAY_MS;
    if (wf && fresh) return { type: "n8n_execution", id: ref, label: `n8n run ${ref}`, href: `${N8N_INSTANCE}/workflow/${wf}/executions/${ref}` };
    return wf && ctx?.now != null && Number.isFinite(at)
      ? `n8n run ${ref} (cleared: n8n keeps runs about a week; the result is kept here in Atlas)`
      : `n8n run ${ref}`;
  }
  if (e.kind === "run") return `Cloud worker run ${ref.replace(/^oracle:/, "")}`;
  if (/^dry-run:/.test(ref)) return "Dry run step (simulated)";
  if (/^mission:/.test(ref)) return "This mission's history";
  return `${e.kind} ${ref}`;
}

const KIND_BY_PREFIX: [RegExp, MissionKind][] = [
  [/^(engineering|qa|website\.change)\b/, "engineering"],
  [/^(operations|itops)\./, "operational"],
  [/^(commerce|commercial|business)\.|^requirements\.customer$|^review\.finance$/, "commercial"],
  [/^(research|career|website\.audit)\b/, "research"],
];

/**
 * The mission's kind. An objective that asks for a plan, roadmap or strategy is a planning mission whatever
 * work it was given; otherwise the most common kind among its work steps (first match wins a tie).
 */
export function missionKind(objective: string, works: readonly string[]): MissionKind {
  if (/\b(plan|roadmap|strategy)\b/i.test(objective)) return "planning";
  const counts = new Map<MissionKind, number>();
  for (const w of works) {
    const k = KIND_BY_PREFIX.find(([re]) => re.test(w))?.[1];
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  let best: MissionKind = "research";
  let n = 0;
  for (const [k, c] of counts) if (c > n) [best, n] = [k, c];
  return n ? best : "planning";
}

const firstLine = (s: string | null) => (s ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The latest filed mission report among a mission's history events, only when it names a real Library id. */
export function filedReport(events: readonly { kind: string; detail: string | null; at: string }[]): MissionOutcome["report"] {
  let best: MissionOutcome["report"] = null;
  for (const e of events) if (e.kind === FILED_EVENT && e.detail && LIBRARY_ID.test(e.detail) && (!best || e.at > best.at)) best = { id: e.detail, at: e.at };
  return best;
}

export function missionOutcome(
  r: MissionReceipt,
  deliverables: readonly DeliverableView[],
  now?: number,
  events: readonly { kind: string; detail: string | null; at: string }[] = [],
): MissionOutcome {
  const steps = r.actions.filter((a) => a.tool !== "owner");
  const works = steps.map((a) => a.work).filter((w) => !workKind(w)?.local);
  const kind = missionKind(r.objective.text, works);
  const expected = EXPECTED_PRODUCT[kind];
  const dry = r.mode === "dry_run";

  const filed = new Set(deliverables.map((d) => d.key));
  // Atlas's free rules check runs on every live deliverable as it is filed; a failure is its atlas-rules verdict.
  const failedChecks = new Map(
    r.verification.reviews.latest
      .filter((x) => x.reviewer === "atlas-rules" && x.verdict === "verification_failed")
      .map((x) => [`${x.deliverableKey}|${x.version}`, x.findings ?? []] as const),
  );
  const workOfTask = new Map(r.actions.map((a) => [a.task, a.work]));
  const products: OutcomeProduct[] = deliverables.map((d) => {
    // A deliverable names its step by task id; the receipt's actions by plan key. Match through the deliverable key.
    const work = r.actions.find((a) => a.deliverables.includes(d.key))?.work ?? (d.taskId ? workOfTask.get(d.taskId) : undefined);
    const status: ProductStatus = d.dryRun ? "simulated" : failedChecks.has(`${d.key}|${d.version}`) ? "failed" : d.verified ? "verified" : "produced";
    const links: ProductLink[] = [];
    const records: string[] = [];
    for (const e of d.evidence) {
      const l = linkOf(e, { work, at: d.at, now });
      if (typeof l === "string") {
        if (!records.includes(l)) records.push(l);
      } else if (!links.some((x) => JSON.stringify(x) === JSON.stringify(l))) links.push(l);
    }
    const why = failedChecks.get(`${d.key}|${d.version}`);
    const note = status === "failed" ? `Failed Atlas's rules check: ${why?.length ? why.join("; ") : "see the receipt"}.` : firstLine(d.summary);
    return { key: d.key, title: d.title, version: d.version, status, note, summary: d.summary, links, records };
  });
  // Planned deliverables that no step ever filed.
  for (const a of steps)
    for (const key of a.deliverables)
      if (!filed.has(key) && !products.some((p) => p.key === key))
        products.push({
          key,
          title: key.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()),
          version: null,
          status: "missing",
          note: a.state === "completed" ? `${a.title} finished without filing it.` : `${a.title} is ${a.state.replace(/_/g, " ")}, so it was never filed.`,
          summary: null,
          links: [],
          records: [],
        });
  // When nothing real was filed, the product the mission was for does not exist: say so first, never pass a
  // placeholder off as it.
  const real = products.filter((p) => p.status === "verified" || p.status === "produced" || p.status === "failed");
  if (!real.length && r.outcome !== "in_progress" && r.outcome !== "blocked")
    products.unshift({
      key: "expected-product",
      title: expected.title,
      version: null,
      status: "missing",
      note: dry
        ? "Never produced: a dry run only writes placeholder text, and nothing was filed in the Library."
        : r.outcome === "cancelled"
          ? "Never produced: the mission was cancelled before any step finished."
          : "Never produced: no step filed a real result.",
      summary: null,
      links: [],
      records: [],
    });

  const verified = products.filter((p) => p.status === "verified");
  const produced = products.filter((p) => p.status === "produced" || p.status === "failed");
  const unchecked = produced.filter((p) => p.status === "produced");
  const failed = produced.filter((p) => p.status === "failed");
  const done = steps.filter((a) => a.state === "completed" || a.state === "skipped").length;
  const noPath = steps.filter((a) => a.tool === "unavailable");

  const outstanding: string[] = [];
  for (const p of r.problems) outstanding.push(`${p.title}: ${p.blockedReason ?? p.error ?? p.state.replace(/_/g, " ")}.`);
  for (const p of products) if (p.status === "missing" && p.key !== "expected-product") outstanding.push(`${p.title} is missing. ${p.note}`);
  for (const p of products) if (p.status === "failed") outstanding.push(`${p.title} failed Atlas's rules check.`);
  if (r.verification.reviews.waiting) outstanding.push(`${plural(r.verification.reviews.waiting, "independent review")} still open.`);
  if (r.state === "REVIEW") outstanding.push("Waiting for you to accept or send back the result.");

  const next: string[] = [];
  if (r.outcome === "in_progress") next.push(`Let it finish: ${done} of ${steps.length} steps done. Results appear here as each step files its work.`);
  else if (r.outcome === "blocked") next.push(r.reasons[0] ?? "It is waiting.");
  else if (dry) {
    next.push(`Nothing real ran: this was a dry run, so ${expected.expect} ${kind === "planning" ? "was" : "were"} never produced.`);
    if (noPath.length)
      next.push(
        `${[...new Set(noPath.map((a) => workKind(a.work)?.label ?? a.title))].join(", ")} ${noPath.length === 1 ? "has" : "have"} no live path in Atlas yet, so a live run would report that nothing ran.`,
      );
    next.push("To get the real result, start a new live mission when its work can run live. Atlas will not rerun this mission on its own.");
  } else if (r.outcome === "cancelled") next.push("Nothing to collect. Start a new mission if you still want the result.");
  else {
    if (r.outcome === "failed") next.push(r.reasons[0] ?? "The mission failed.");
    if (failed.length) next.push(`Read why ${failed.map((p) => p.title).join(", ")} failed Atlas's rules check before you rely on ${failed.length === 1 ? "it" : "them"}.`);
    if (unchecked.length) next.push(`Review ${unchecked.map((p) => p.title).join(", ")}: Atlas could not check ${unchecked.length === 1 ? "it" : "them"}, so ${unchecked.length === 1 ? "it counts" : "they count"} only once you've read ${unchecked.length === 1 ? "it" : "them"}.`);
    if (r.verification.reviews.failed > failedChecks.size) next.push("Fix what the independent reviews sent back, then accept again.");
    if (r.state === "REVIEW") next.push("Accept or send back the result in Mission Control.");
    if (!real.length) next.push("No real result was filed. Start a new mission once its work can run live.");
    if (!next.length) next.push(verified.length ? `Open ${verified[0]!.title}: it is verified and ready to use.` : "Nothing more is needed.");
  }

  const reportsChecked = products.filter((p) => p.status !== "missing").length;
  const answers: MissionOutcome["answers"] = {
    requested: { label: "Requested", value: r.objective.text, sub: MISSION_KIND_LABEL[kind].toLowerCase(), tone: "neutral" },
    accomplished:
      r.outcome === "in_progress" || r.outcome === "blocked"
        ? { label: "Accomplished", value: r.outcome === "blocked" ? "Waiting" : "In progress", sub: `${done} of ${plural(steps.length, "step")} done`, tone: "neutral" }
        : dry
          ? { label: "Accomplished", value: "Nothing real", sub: `dry run · ${done} of ${plural(steps.length, "step")} simulated`, tone: "warn" }
          : r.outcome === "cancelled"
            ? { label: "Accomplished", value: "Nothing", sub: "cancelled before work began", tone: "neutral" }
            : { label: "Accomplished", value: `${done} of ${plural(steps.length, "step")}`, sub: r.outcome === "failed" ? "then it failed" : "ran for real", tone: r.outcome === "failed" ? "bad" : done === steps.length ? "good" : "warn" },
    product: real.length
      ? { label: "Finished product", value: plural(real.length, "result"), sub: verified.length === real.length ? "ready to open" : `${produced.length} need your review`, tone: verified.length === real.length ? "good" : "warn" }
      : r.outcome === "in_progress" || r.outcome === "blocked"
        ? { label: "Finished product", value: "Not yet", sub: `expected: ${expected.expect}`, tone: "neutral" }
        : { label: "Finished product", value: "None", sub: `expected: ${expected.expect}`, tone: "bad" },
    verified:
      r.outcome === "successful"
        ? { label: "Verified", value: "Yes", sub: `${verified.length} of ${reportsChecked} checked`, tone: "good" }
        : { label: "Verified", value: verified.length ? "Partly" : "No", sub: `${verified.length} of ${plural(reportsChecked, "report")} checked`, tone: "warn" },
    next: { label: "Next", value: next[0]!.length <= 60 ? next[0]! : shortNext(r.outcome, dry, produced.length > 0, r.state), sub: r.outcome === "successful" ? "ready" : "your call", tone: "neutral" },
  };
  // A live mission only: a dry run's placeholders are never filed, so a stray event can't make one look real.
  const report = dry ? null : filedReport(events);
  return { kind, kindLabel: MISSION_KIND_LABEL[kind], expected: expected.expect, answers, products, next, outstanding, report };
}

function shortNext(outcome: MissionReceipt["outcome"], dry: boolean, needsReview: boolean, state: MissionReceipt["state"]): string {
  if (dry) return "Start a live mission for the real result";
  if (state === "REVIEW") return "Accept or send back the result";
  if (needsReview) return "Review the result";
  if (outcome === "failed") return "See why it failed";
  if (outcome === "blocked") return "Clear what it is waiting on";
  if (outcome === "in_progress") return "Let it finish";
  if (outcome === "cancelled") return "Nothing to collect";
  return "Open the result";
}
