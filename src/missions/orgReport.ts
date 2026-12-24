/**
 * Organization mission report (Khaneil, 2026-12-22): one Library file per mission that shows the whole team at
 * work, with full transparency. Layout picked from the ATLAS-008 sample (project files
 * ai-ops-atlas/org-mission-report/). Built only from Atlas's own records (missions, mission_tasks,
 * mission_events, mission_deliverables, deliverable_reviews): nothing is estimated, and what the records don't
 * show is said to be missing, never filled in. Simulated (dry-run) work is labeled and never counts as verified.
 *
 * Pure: the caller loads the rows (server/missions/orgReport.ts). Markdown, so the Library shows it as text
 * and it diffs between versions.
 */
import { formatDateTime } from "../lib/timezone";
import { STAFF_INDEX } from "../organization/staffIndex.data";

export interface OrgMission {
  code: string;
  title: string;
  objective: string;
  state: string;
  mode: string;
  budget_usd: number;
  spent_usd: number;
  created_at: string;
  completed_at: string | null;
  state_reason: string | null;
}

export interface OrgTask {
  id: string;
  plan_key: string;
  title: string;
  kind: string;
  department: string;
  work: string;
  agent_id: string;
  state: string;
  attempts: number;
  revisions: number;
  cost_usd: number;
  started_at: string | null;
  finished_at: string | null;
  external_execution_id: string | null;
  error: string | null;
  reviews: string | null;
}

export interface OrgEvent {
  created_at: string;
  kind: string;
  actor: string;
  detail: string;
  task_id: string | null;
}

export interface OrgDeliverable {
  deliverable_key: string;
  title: string;
  version: number;
  task_id: string | null;
  summary: string;
  verified: boolean;
  reason: string | null;
  evidence: { kind: string; ref: string; title?: string }[];
}

export interface OrgReview {
  deliverable_key: string;
  reviewer: string;
  verdict: string;
  checks: { id: string; status: string; detail: string }[];
  created_at: string;
}

export interface OrgInputs {
  mission: OrgMission;
  tasks: OrgTask[];
  events: OrgEvent[];
  /** Latest version of each deliverable. */
  deliverables: OrgDeliverable[];
  /** Non-test reviews, any order. */
  reviews: OrgReview[];
  /** The Mission Receipt's outcome (src/missions/receipt.ts); when present it is the answer, never recomputed. */
  receipt?: { outcomeLabel: string; reasons: string[] };
}

const who = (id: string): string => {
  if (id === "owner") return "Khaneil (you)";
  const s = STAFF_INDEX[id];
  return s ? `${s.name} · ${s.title}` : id;
};
const firstName = (id: string): string => (id === "owner" ? "you" : STAFF_INDEX[id]?.name.split(" ")[0] ?? id);
const when = (at: string | null): string => (at ? formatDateTime(at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "not recorded");
const money = (n: number): string => `$${(Number(n) || 0).toFixed(2)}`;
const cell = (s: string): string => s.replace(/\|/g, "/").replace(/\s*\n\s*/g, " ").trim();
const fence = "`".repeat(3);
const block = (s: string): string[] => [`${fence}text`, s.split(fence).join("~~~").trim() || "(empty)", fence];

/** Model usage the workflows reported on cut-off answers: "about $0.1123". */
const CUTOFF = /cut off \(max tokens\)/i;
const DOLLARS = /about \$(\d+(?:\.\d+)?)/;

/** The three answers on top: did it work, who did it, what it cost. The receipt decides "did it work"; the fallback
 * below is only for a mission whose receipt can't be read. */
export function outcomeOf(i: OrgInputs): { verdict: string; detail: string } {
  const m = i.mission;
  if (i.receipt) return { verdict: i.receipt.outcomeLabel, detail: i.receipt.reasons.join(" ") };
  const live = m.mode === "live" ? i.deliverables : [];
  const unverified = live.filter((d) => !d.verified);
  const failedReview = new Set(i.reviews.filter((r) => /fail/i.test(r.verdict)).map((r) => r.deliverable_key));
  if (m.mode !== "live") return { verdict: "Dry run: simulated, not verified", detail: "Nothing in a dry run counts as real work." };
  if (m.state === "COMPLETED" && !unverified.length && !failedReview.size)
    return { verdict: "Accepted and verified", detail: `You accepted it ${when(m.completed_at)}; every deliverable passed Atlas's checks.` };
  if (m.state === "COMPLETED")
    return {
      verdict: "Accepted, not verified",
      detail: `You accepted it ${when(m.completed_at)}. ${unverified.length} of ${live.length} deliverables are unverified${failedReview.size ? `, ${failedReview.size} failed review` : ""}.`,
    };
  if (m.state === "REVIEW") return { verdict: "Waiting for you", detail: `Every step settled; ${unverified.length} of ${live.length} deliverables are unverified.` };
  return { verdict: m.state.toLowerCase().replace(/_/g, " "), detail: m.state_reason ?? "No reason recorded." };
}

export function buildOrgReport(i: OrgInputs, generatedAt: string): string {
  const m = i.mission;
  const byTask = new Map(i.tasks.map((t) => [t.id, t]));
  const ofTask = (e: OrgEvent) => (e.task_id ? byTask.get(e.task_id)?.plan_key ?? "" : "");
  const agents = [...new Set(i.tasks.map((t) => t.agent_id))];
  const aiAgents = agents.filter((a) => a !== "owner");
  const cutoffs = i.events.filter((e) => CUTOFF.test(e.detail));
  const cutoffCost = cutoffs.reduce((n, e) => n + Number(e.detail.match(DOLLARS)?.[1] ?? 0), 0);
  const dispatches = i.events.filter((e) => e.kind === "task.dispatched").length;
  const ownerSteps = i.tasks.filter((t) => t.agent_id === "owner").length;
  const outcome = outcomeOf(i);

  const L: string[] = [];
  L.push(`# Organization Mission Report: ${m.code}`, "", `**${m.title}** · ${m.mode === "live" ? "live mission" : "DRY RUN (simulated)"} · ${when(m.created_at)} to ${when(m.completed_at)}`, "");
  L.push(`Objective: ${m.objective}`, "");
  L.push("## At a glance", "");
  L.push(`- **Did the team succeed?** ${outcome.verdict}. ${outcome.detail}`);
  L.push(`- **Who worked on it?** ${aiAgents.length} agent${aiAgents.length === 1 ? "" : "s"}${ownerSteps ? " and you" : ""}: ${i.tasks.length} steps, ${dispatches} dispatches${ownerSteps ? `, ${ownerSteps} approvals by you` : ""}.`);
  L.push(`- **What did it cost?** ${money(m.spent_usd)} of ${money(m.budget_usd)}${cutoffs.length ? `. Cut-off answers report about ${money(cutoffCost)} more; the records don't show whether that is inside the mission spend.` : "."}`, "");

  L.push("## 1. The team", "", "| Agent | Steps | Attempts | Revisions | Cost |", "|---|---|---|---|---|");
  for (const a of agents) {
    const ts = i.tasks.filter((t) => t.agent_id === a);
    const cut = cutoffs.filter((e) => e.actor === a).length;
    L.push(`| ${cell(who(a))} | ${ts.map((t) => t.plan_key).join(", ")} | ${ts.reduce((n, t) => n + t.attempts, 0)}${cut ? `, ${cut} cut off` : ""} | ${ts.reduce((n, t) => n + t.revisions, 0)} | ${money(ts.reduce((n, t) => n + Number(t.cost_usd), 0))} |`);
  }
  L.push("");

  L.push("## 2. How the work moved between agents", "");
  const ordered = [...i.tasks].sort((a, b) => String(a.finished_at ?? a.started_at ?? "9").localeCompare(String(b.finished_at ?? b.started_at ?? "9")));
  ordered.forEach((t, n) => {
    L.push(`### Step ${n + 1} · ${firstName(t.agent_id)}: ${t.title}`, "");
    L.push(`- ${who(t.agent_id)} · ${t.department.replace(/_/g, " ")} · state ${t.state} · ${t.attempts} attempt${t.attempts === 1 ? "" : "s"}${t.revisions ? `, ${t.revisions} revision${t.revisions === 1 ? "" : "s"}` : ""} · ${money(t.cost_usd)}`);
    L.push(`- Started ${when(t.started_at)}, finished ${when(t.finished_at)}${t.external_execution_id ? ` · run ${t.external_execution_id}` : ""}`);
    if (t.reviews) L.push(`- Reviews the "${t.reviews}" step`);
    if (t.error) L.push(`- Error: ${cell(t.error)}`);
    const out = i.deliverables.filter((d) => d.task_id === t.id);
    for (const d of out) L.push(`- Handed on: ${d.title} (v${d.version}) · ${d.verified ? "verified" : `unverified${d.reason ? `: ${cell(d.reason)}` : ""}`}`);
    // The agent's own words: its last completion report for this step, or the start of what it handed on
    // (older reports were logged without their step).
    const reports = i.events.filter((e) => e.task_id === t.id && e.kind === "message.completion_report");
    const said = reports[reports.length - 1]?.detail ?? out[0]?.summary;
    if (said) L.push("", `> ${cell(said).slice(0, 600)}`);
    L.push("");
  });

  L.push("## 3. Where the team disagreed or broke down", "");
  const issues: string[] = [];
  const contradictions = i.deliverables.filter((d) => /Atlas check: The recommendation picks/.test(d.summary));
  for (const d of contradictions) issues.push(`**Pick contradicts an earlier ranking** (${d.title}): ${cell(d.summary.split("Atlas check:")[1] ?? "")}`);
  const refused = i.events.filter((e) => e.kind === "message.refused");
  if (refused.length) issues.push(`**${refused.length} message${refused.length === 1 ? " was" : "s were"} refused** by Atlas's routing rules, so the receiver never saw ${refused.length === 1 ? "it" : "them"}. First: "${cell(refused[0].detail)}"`);
  if (cutoffs.length) issues.push(`**${cutoffs.length} answer${cutoffs.length === 1 ? " was" : "s were"} cut off** at the model's length limit (${[...new Set(cutoffs.map((e) => firstName(e.actor)))].join(", ")}).`);
  const sentBack = i.events.filter((e) => e.kind === "message.revision_request");
  if (sentBack.length) issues.push(`**${sentBack.length} send-back${sentBack.length === 1 ? "" : "s"}** by a reviewer: ${sentBack.map((e) => `${firstName(e.actor)}: "${cell(e.detail).slice(0, 200)}"`).join("; ")}`);
  const blocked = i.events.filter((e) => e.kind === "mission.task.blocked");
  if (blocked.length) issues.push(`**Blocked ${blocked.length} time${blocked.length === 1 ? "" : "s"}**: ${[...new Set(blocked.map((e) => cell(e.detail)))].slice(0, 4).join("; ")}`);
  const failedTasks = i.tasks.filter((t) => t.state === "failed");
  if (failedTasks.length) issues.push(`**${failedTasks.length} step${failedTasks.length === 1 ? "" : "s"} failed**: ${failedTasks.map((t) => t.plan_key).join(", ")}`);
  L.push(...(issues.length ? issues.map((x) => `- ${x}`) : ["- None recorded."]), "");

  L.push("## 4. Checks and reviews", "", "| Deliverable | Verified | Atlas's reason | Reviews |", "|---|---|---|---|");
  for (const d of i.deliverables) {
    const rs = i.reviews.filter((r) => r.deliverable_key === d.deliverable_key);
    const rv = rs.map((r) => `${r.reviewer}: ${r.verdict}${r.checks.some((c) => c.status === "fail") ? ` (failed: ${r.checks.filter((c) => c.status === "fail").map((c) => c.id).join(", ")})` : ""}`).join("; ") || "none";
    L.push(`| ${cell(d.title)} | ${d.verified ? "yes" : "no"} | ${cell(d.reason ?? "not recorded")} | ${cell(rv)} |`);
  }
  L.push("");

  L.push("## 5. Sources, web searches and runs", "");
  const ev = i.deliverables.flatMap((d) => d.evidence.map((e) => ({ ...e, d: d.title })));
  if (!ev.length) L.push("No evidence references were recorded.");
  else {
    L.push("| Deliverable | Kind | Reference |", "|---|---|---|");
    const seen = new Set<string>();
    for (const e of ev) {
      const k = `${e.kind}:${e.ref}`;
      if (seen.has(k)) continue;
      seen.add(k);
      L.push(`| ${cell(e.d)} | ${e.kind} | ${cell(e.title ? `${e.title}: ${e.ref}` : e.ref)} |`);
    }
  }
  L.push("", "Crew steps on the cloud worker file their own report in the Library (listed above as a file) with every web search and all its results in full. Searches run inside n8n before Dec 22, 2026 were counted but not saved.", "");

  L.push("## 6. Your decisions", "");
  const mine = i.events.filter((e) => e.kind.startsWith("mission.owner.") || /^Khaneil/.test(e.actor));
  L.push(...(mine.length ? mine.map((e) => `- ${when(e.created_at)} · ${e.kind.replace("mission.owner.", "")}: ${cell(e.detail)}`) : ["- None recorded."]), "");

  L.push("## 7. Full record", "", "Every event Atlas logged for this mission, oldest first.", "", "| When | Event | Step | By | Detail |", "|---|---|---|---|---|");
  for (const e of i.events) L.push(`| ${when(e.created_at)} | ${e.kind} | ${ofTask(e)} | ${cell(e.actor)} | ${cell(e.detail).slice(0, 400)} |`);
  L.push("", "## Appendix: deliverables in full", "");
  for (const d of i.deliverables) L.push(`### ${d.title} (v${d.version})`, "", ...block(d.summary), "");
  L.push(`Built by Atlas ${when(generatedAt)} from the mission's records. Source: atlas.missions, mission_tasks, mission_events, mission_deliverables, deliverable_reviews.`);
  return L.join("\n");
}
