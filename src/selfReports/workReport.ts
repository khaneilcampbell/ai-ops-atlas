import type { OutputSummary, OutputVersion } from "../library/model";
import { SELF_REPORTS } from "./selfReports";

// Each agent's work report, read inside Atlas (Khaneil, 2026-12-04). The n8n workflow "Data Intelligence ·
// Agent Self-Reports" files three versions of the same report in the Output Library under the agent's
// own id: a PDF, an Excel workbook and this data file (ops/self-reports/engine.cjs `agentData`). The
// Work report tab draws the data file and opens the PDF and workbook of the same run. Nothing here is
// computed again: unknown values stay as the report wrote them ("Not connected", "No data").

export const WORK_REPORT_SCHEMA = "atlas.work-report/1";
export const WORK_REPORT_TASK = "work-report";

/** Output keys of the three files (engine.cjs agentFiles). */
export const workReportKeys = (agentId: string) => ({
  data: `${agentId}:work-report-json`,
  pdf: `${agentId}:work-report-pdf`,
  workbook: `${agentId}:work-report-xlsx`,
});

/** Agents with a daily report time get a work report (catalog/workspace/self-reports.yaml). */
export const hasWorkReport = (agentId: string): boolean => Object.prototype.hasOwnProperty.call(SELF_REPORTS.slots, agentId);

export interface WorkReportRec { rule: string; priority: string; text: string; evidence: string }
export interface WorkReportDay { label: string; ok: number; bad: number; other: number }
export interface WorkReportWorkflow { name: string; source: string; owner: string; state: string; read: boolean; runs?: number; ok?: number; bad?: number; rate?: string; last?: string; lastStatus?: string }
export interface WorkReportLink { id: string; name: string; owner: string; team: string; crossTeam: boolean; health?: string; failing?: boolean; on?: string[] }
export interface WorkReportOrg {
  team: string; teamPurpose: string; lead: string; isLead: boolean; members: string[]; commandLead: string; commandTeam: string;
  dependsOn: WorkReportLink[]; dependents: WorkReportLink[]; needs: string[];
  /** Skills that run inside this agent's own runs (essentialRoles.ts). */
  skills: string[];
}
/** What the Atlas database recorded for the agent and the automations it owns (counts only). */
export interface WorkReportDbCounts {
  runs: number; succeeded: number; failed: number; inputTokens: number; outputTokens: number; costUsd: number;
  memoryItems: number; memoryVerified: number; memoryToCheck: number; memoryProcedures: number; memoryLessons: number; feedback: number; feedbackPassed: number;
}
export interface WorkReportDbEntry extends WorkReportDbCounts { id: string; name: string; lastRunAt: string }
export type WorkReportDatabase =
  | { connected: false; note: string }
  | ({ connected: true; windowDays: number; lastRunAt: string; memoryUpdatedAt: string; entries: WorkReportDbEntry[] } & WorkReportDbCounts);
export interface WorkReportCheck { id: string; label: string; state: "Met" | "Not met" | "Unknown"; evidence: string }
/** Autonomy level from the catalog and the evidence for the next one. The decision stays Khaneil's. */
export interface WorkReportAutonomy {
  level: number | null; label: string; note: string; risk: string; killSwitch: string; caps: string;
  next: number | null; nextLabel: string; checks: WorkReportCheck[]; met: number; verdict: string;
}
export interface WorkReportDetail {
  title: string; purpose: string; problem: string; tasks: string[]; tools: string[]; inputs: string[]; outputs: string[];
  model: string; runtime: string; trigger: string; org: WorkReportOrg | null; workflows: WorkReportWorkflow[];
  days: WorkReportDay[]; hours: number[]; readable: boolean; state: string; mix: { scheduled: number; event: number; manual: number; other: number };
  /** Absent in reports written before Dec 4, 2026. */
  database: WorkReportDatabase | null; autonomy: WorkReportAutonomy | null;
}
/** The report's row: numbers are blank strings (never 0) when nothing could be counted. */
export type WorkReportRow = Record<string, string | number>;
export interface WorkReport {
  agentId: string; agent: string; generatedAt: string; stamp: string; tz: string; mode: string; scheduleState: string; memory: string; note: string;
  row: WorkReportRow; recs: WorkReportRec[]; detail: WorkReportDetail | null; sources: { source: string; availability: string; coverage: string; note: string }[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

function link(o: Obj): WorkReportLink {
  return { id: str(o.id), name: str(o.name), owner: str(o.owner), team: str(o.team), crossTeam: o.crossTeam === true, health: str(o.health) || undefined, failing: o.failing === true, on: strs(o.on) };
}

const DB_COUNTS = ["runs", "succeeded", "failed", "inputTokens", "outputTokens", "costUsd", "memoryItems", "memoryVerified", "memoryToCheck", "memoryProcedures", "memoryLessons", "feedback", "feedbackPassed"] as const;
const countsOf = (o: Obj) => Object.fromEntries(DB_COUNTS.map((k) => [k, num(o[k])])) as unknown as WorkReportDbCounts;

function databaseOf(v: unknown): WorkReportDatabase | null {
  if (!isObj(v)) return null;
  if (v.connected !== true) return { connected: false, note: str(v.note) || "Not connected" };
  return { connected: true, windowDays: num(v.windowDays) || 30, lastRunAt: str(v.lastRunAt), memoryUpdatedAt: str(v.memoryUpdatedAt), ...countsOf(v),
    entries: objs(v.entries).map((e) => ({ id: str(e.id), name: str(e.name) || str(e.id), lastRunAt: str(e.lastRunAt), ...countsOf(e) })) };
}

const CHECK_STATES = new Set(["Met", "Not met", "Unknown"]);
function autonomyOf(v: unknown): WorkReportAutonomy | null {
  if (!isObj(v)) return null;
  const level = typeof v.level === "number" && Number.isInteger(v.level) && v.level >= 0 && v.level <= 4 ? v.level : null;
  const next = typeof v.next === "number" && Number.isInteger(v.next) && v.next >= 1 && v.next <= 4 ? v.next : null;
  return {
    level, label: str(v.label) || "Not documented", note: str(v.note), risk: str(v.risk), killSwitch: str(v.killSwitch), caps: str(v.caps), next, nextLabel: str(v.nextLabel),
    // A check with a state Atlas doesn't know reads as Unknown, never as met.
    checks: objs(v.checks).map((c) => ({ id: str(c.id), label: str(c.label), state: (CHECK_STATES.has(str(c.state)) ? str(c.state) : "Unknown") as WorkReportCheck["state"], evidence: str(c.evidence) })).filter((c) => c.label),
    met: num(v.met), verdict: str(v.verdict),
  };
}

function detailOf(v: unknown): WorkReportDetail | null {
  if (!isObj(v)) return null;
  const o = isObj(v.org) ? v.org : null;
  const mix = isObj(v.mix) ? v.mix : {};
  return {
    title: str(v.title), purpose: str(v.purpose), problem: str(v.problem), tasks: strs(v.tasks), tools: strs(v.tools), inputs: strs(v.inputs), outputs: strs(v.outputs),
    model: str(v.model), runtime: str(v.runtime), trigger: str(v.trigger),
    org: o && {
      team: str(o.team), teamPurpose: str(o.teamPurpose), lead: str(o.lead), isLead: o.isLead === true, members: strs(o.members), commandLead: str(o.commandLead), commandTeam: str(o.commandTeam),
      dependsOn: objs(o.dependsOn).map(link), dependents: objs(o.dependents).map(link), needs: strs(o.needs), skills: strs(o.skills),
    },
    workflows: objs(v.workflows).map((w) => ({
      name: str(w.name), source: str(w.source), owner: str(w.owner), state: str(w.state), read: w.read === true,
      ...(w.read === true ? { runs: num(w.runs), ok: num(w.ok), bad: num(w.bad), rate: str(w.rate), last: str(w.last), lastStatus: str(w.lastStatus) } : {}),
    })),
    days: objs(v.days).map((d) => ({ label: str(d.label), ok: num(d.ok), bad: num(d.bad), other: num(d.other) })),
    hours: Array.isArray(v.hours) && v.hours.length === 24 ? v.hours.map(num) : [],
    readable: v.readable === true, state: str(v.state),
    mix: { scheduled: num(mix.scheduled), event: num(mix.event), manual: num(mix.manual), other: num(mix.other) },
    database: databaseOf(v.database), autonomy: autonomyOf(v.autonomy),
  };
}

/** Parses the data file. Throws a plain sentence when it isn't a work report Atlas can read. */
export function parseWorkReport(text: string): WorkReport {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new Error("This work report file isn't complete data. Open the PDF instead.");
  }
  if (!isObj(v) || v.schema !== WORK_REPORT_SCHEMA) throw new Error("This work report was written in a format this version of Atlas doesn't read. Open the PDF instead.");
  const row: WorkReportRow = {};
  if (isObj(v.row)) for (const [k, x] of Object.entries(v.row)) if (typeof x === "string" || (typeof x === "number" && Number.isFinite(x))) row[k] = x;
  return {
    agentId: str(v.agentId), agent: str(v.agent), generatedAt: str(v.generatedAt), stamp: str(v.stamp), tz: str(v.tz), mode: str(v.mode),
    scheduleState: str(v.scheduleState), memory: str(v.memory), note: str(v.note), row,
    recs: objs(v.recs).map((r) => ({ rule: str(r.rule), priority: str(r.priority), text: str(r.text), evidence: str(r.evidence) })).filter((r) => r.text),
    detail: detailOf(v.detail),
    sources: objs(v.sources).map((s) => ({ source: str(s.source), availability: str(s.availability), coverage: str(s.coverage), note: str(s.note) })),
  };
}

export interface WorkReportFiles { data?: OutputSummary; pdf?: OutputSummary; workbook?: OutputSummary }

/** The agent's three work-report outputs among a Library page. */
export function workReportFiles(outputs: readonly OutputSummary[], agentId: string): WorkReportFiles {
  const k = workReportKeys(agentId);
  const by = (key: string) => outputs.find((o) => o.outputKey === key);
  return { data: by(k.data), pdf: by(k.pdf), workbook: by(k.workbook) };
}

/** A version that can be opened: its file was stored. */
export const readable = (v: OutputVersion | undefined): v is OutputVersion => !!v && v.storage === "saved";

/**
 * The PDF or workbook version written in the same run as a data version. The workflow stamps all three
 * with the run's time (producedAt), so a match is exact; there is no "closest" guess.
 */
export function sameRun(history: readonly OutputVersion[] | undefined, data: OutputVersion): OutputVersion | undefined {
  return history?.find((v) => v.producedAt === data.producedAt && readable(v));
}

/** A number cell from the row, or null when the report left it blank because nothing was counted. */
export function countOf(row: WorkReportRow, key: string): number | null {
  const v = row[key];
  return typeof v === "number" ? v : null;
}

/** Height scale for a bar chart: the largest value fills the chart; nothing to draw gives 0. */
export function barMax(values: readonly number[]): number {
  return values.reduce((m, v) => Math.max(m, v), 0);
}

/** "her", "his" or "its" is a guess Atlas never makes: headings use the agent's first name. */
export const firstName = (name: string): string => name.split(/\s+/)[0] || name;
