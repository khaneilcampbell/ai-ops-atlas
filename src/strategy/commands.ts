import type { DashboardInput } from "./dashboard";
import { briefing, kpiCards } from "./dashboard";
import { decisionQueue, type DomainWeights } from "./decisions";
import { buildReport, type ReportKind } from "./reports";

// Phase 6: plain-words commands for the Life Strategy workstation in the Command Center. A fixed
// table of phrases, no model: each command either answers from the same records the page reads or
// opens a Life Strategy page. Nothing here changes a goal, approves anything or sends anything;
// "confirm", "approve" and the like are answered with where to do it, so a phrase can't act for
// Khaneil.

export const STRATEGY_PAGES = ["Overview", "Life Vision", "Objectives", "Intelligence", "Decisions", "Agent Operations", "Reports", "Timeline", "Settings"] as const;
export type StrategyPage = (typeof STRATEGY_PAGES)[number];

export type CommandAnswer =
  | { kind: "answer"; title: string; lines: { text: string; source: string }[]; open: StrategyPage | null }
  | { kind: "open"; page: StrategyPage; text: string }
  | { kind: "refused"; text: string; open: StrategyPage | null }
  | { kind: "unknown"; text: string };

export const COMMAND_EXAMPLES = ["Brief me", "What needs my decision?", "How are my objectives?", "Weekly review", "Show my indicators", "Open settings"];

const has = (t: string, re: RegExp) => re.test(t);

/** The answer to one typed command. `weights` ranks the decision queue as the Decisions page does. */
export function runCommand(text: string, input: DashboardInput, weights: DomainWeights): CommandAnswer {
  const t = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (!t) return { kind: "unknown", text: "Type a question, for example: Brief me." };

  // Anything that would act for Khaneil is pointed at the page where he does it himself.
  if (has(t, /\b(approve|reject|confirm|archive|drop|delete|pay|buy|send|publish|apply|transfer|record)\b/))
    return { kind: "refused", text: "I can't do that from a phrase. Decisions and changes are yours to make on the page, where each one shows what it affects.", open: has(t, /\b(approve|reject)\b/) ? "Decisions" : "Objectives" };

  if (has(t, /\b(brief|briefing|catch me up|today|morning)\b/)) {
    const b = briefing(input);
    return { kind: "answer", title: `Daily brief · ${b.preparedBy}`, lines: b.facts.map((f) => ({ text: `${f.section}: ${f.text}`, source: f.source })), open: "Intelligence" };
  }
  if (has(t, /\b(decision|decide|waiting|approval|queue)\b/)) {
    const q = decisionQueue(input.approvals ?? [], input.tasks, input.seeds, weights, input.now);
    return {
      kind: "answer",
      title: "Decision queue",
      lines: q.length ? q.slice(0, 5).map((i) => ({ text: `${i.impact.score} · ${i.title}`, source: i.source === "approval" ? "Database approvals" : "Task Center" })) : [{ text: "Nothing is waiting for your approval.", source: input.approvals ? "Task Center; database approvals" : "Task Center" }],
      open: "Decisions",
    };
  }
  const report: ReportKind | null = has(t, /\bweek(ly)?\b/) ? "weekly" : has(t, /\bmonth(ly)?\b/) ? "monthly" : has(t, /\b(daily report|risks?|milestones?)\b/) ? "daily" : null;
  if (report) {
    const open = input.tasks.filter((x) => ["queued", "running", "blocked", "awaiting_approval"].includes(x.status));
    const r = buildReport(report, { seeds: input.seeds, measurements: input.measurements, approvals: input.approvals ?? [], decisions: input.decisions ?? null, work: { open: open.length, completed: input.tasks.filter((x) => x.status === "completed").length, failed: input.tasks.filter((x) => x.status === "failed").length, unaligned: open.filter((x) => !x.objective?.trim()).length }, now: input.now });
    return { kind: "answer", title: r.title, lines: r.facts.map((f) => ({ text: `${f.section}: ${f.text}`, source: f.source })), open: "Reports" };
  }
  if (has(t, /\b(objectives?|goals?|progress|how am i doing)\b/)) {
    const annual = input.seeds.filter((s) => s.level === "annual");
    const confirmed = annual.filter((s) => s.ownerConfirmedAt);
    return {
      kind: "answer",
      title: "Objectives",
      lines: [
        { text: `${confirmed.length} of ${annual.length} objectives confirmed, ${confirmed.filter((s) => s.status === "achieved").length} achieved.`, source: "Atlas Compass goals" },
        ...annual.slice(0, 11).map((s) => ({ text: `${s.code} ${s.title}: ${s.status === "proposed" ? "draft" : s.status}${s.targetDate ? `, by ${s.targetDate}` : ""}`, source: "Atlas Compass goals" })),
      ],
      open: "Objectives",
    };
  }
  if (has(t, /\b(kpis?|indicators?|numbers|metrics|income|revenue|debt|savings)\b/)) {
    // Personal figures stay on the page, masked; the console only says whether each is recorded.
    return { kind: "answer", title: "Strategic indicators", lines: kpiCards(input).map((k) => ({ text: `${k.label}: ${k.value.kind === "value" ? (k.personal ? "recorded (open the page to see it)" : k.value.text) : "not recorded"}`, source: k.source })), open: "Overview" };
  }
  for (const page of STRATEGY_PAGES) if (t.includes(page.toLowerCase())) return { kind: "open", page, text: `Opening ${page}.` };
  if (has(t, /\bvision\b/)) return { kind: "open", page: "Life Vision", text: "Opening Life Vision." };
  if (has(t, /\b(agents?|team)\b/)) return { kind: "open", page: "Agent Operations", text: "Opening Agent Operations." };
  return { kind: "unknown", text: `I don't know that one yet. Try: ${COMMAND_EXAMPLES.join(", ")}.` };
}
