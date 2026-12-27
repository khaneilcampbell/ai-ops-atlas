// The "Needs you" list (Khaneil approved design v2, 2026-12-21): every approval, decision, result
// review and problem that waits on Khaneil, in one place, opened from the header on Mac and web and
// from a tab on iPhone.
//
// It is Atlas's one attention model (ATLAS-UX-002, 2026-12-24). Every global count (the Needs you
// button, the Mission Control badge on the switch, the iPhone tabs) and Mission Control's Today
// block read it, so they never disagree. It sorts what Atlas knows into five kinds:
//   approval      decisions and approvals waiting for Khaneil's OK       counted
//   review        finished work waiting for Khaneil to check it          counted
//   intervention  a failed run, failing CI or an agent alert to fix      counted
//   information   worth knowing, nothing to do (a quiet agent, a stale repo)   not counted
//   recoverable   Atlas reads it again on its own (a repository it couldn't reach) not counted
// The lines themselves come from Today's `needsYou` (src/commandCenter/today.ts), which already shows
// each thing once. This module marks what would leave Atlas and says which lines can be approved in
// place. A source it couldn't read is never counted as zero: the count is a dash until it is read.
//
// Approving in place is allowed only where the record's own screen already does exactly that call
// and nothing reaches the outside world: an atlas.approvals row of kind "other", and a mission plan
// waiting for approval (decide, then advance, as the mission card does). Everything else, and
// anything that would send a message, spend money, delete or write outside Atlas, opens its record
// instead, so Khaneil reads it before approving. The server re-checks every decision.

import type { MissionView } from "../missions/types";
import type { DecisionView } from "../decisions/types";
import type { PendingApprovalRow } from "../strategy/decisions";
import { needsYou, type Source, type TodayInputs, type TodayLine, type TodayTarget } from "./today";

export type NeedsVerb = "Approve" | "Decide" | "Review" | "Fix";

/** The five kinds of attention. Only the first three wait on Khaneil and are counted. */
export type AttentionKind = "approval" | "review" | "intervention" | "information" | "recoverable";
export const COUNTED_KINDS: readonly AttentionKind[] = ["approval", "review", "intervention"];
const KIND_OF_VERB: Record<NeedsVerb, AttentionKind> = { Approve: "approval", Decide: "approval", Review: "review", Fix: "intervention" };

/** Something worth knowing that doesn't wait on Khaneil: shown under the list, never counted. */
export interface NeedsNote {
  id: string;
  kind: "information" | "recoverable";
  title: string;
  detail: string;
  open: TodayTarget;
}

/** What a line can do without leaving the list. */
export type NeedsInline =
  | { kind: "approval"; approvalId: string }
  | { kind: "mission-plan"; approvalId: string; missionId: string };

export interface NeedsItem extends TodayLine {
  verb: NeedsVerb;
  kind: AttentionKind;
  /** Approving would send, spend, delete or write outside Atlas: open the record first. */
  leavesAtlas: boolean;
  /** Approve and Reject right in the list; null opens the record. */
  inline: NeedsInline | null;
  /** The agent that asked, for its portrait, when the record names one. */
  agentId: string | null;
}

export interface NeedsList {
  /** What waits on Khaneil (approval, review, intervention), most urgent first. */
  items: NeedsItem[];
  counts: Record<NeedsVerb, number>;
  /** How many of each kind; information and recoverable are notes, not items. */
  kinds: Record<AttentionKind, number>;
  notes: NeedsNote[];
  /** Sources that couldn't be read here, in plain words. */
  missing: string[];
  /** True when at least one source was read. */
  readable: boolean;
  /** True when every source was read, so an empty list really means "nothing waits". */
  complete: boolean;
}

/** atlas.approvals kinds that act outside Atlas (db/migrations/0001_atlas_core.sql). */
export const OUTSIDE_KINDS: ReadonlySet<string> = new Set(["external_message", "financial", "destructive", "external_write"]);

const NEEDS_VERBS: ReadonlySet<string> = new Set<NeedsVerb>(["Approve", "Decide", "Review", "Fix"]);
const rows = <T>(s: Source<T>): readonly T[] => (s.ok ? s.rows : []);
const idOf = (line: TodayLine, prefix: string) => (line.id.startsWith(prefix) ? line.id.slice(prefix.length) : null);

export function needsYouList(i: TodayInputs): NeedsList {
  const approvals = new Map<string, PendingApprovalRow>(rows(i.approvals).map((a) => [a.id, a]));
  const missions = new Map<string, MissionView>(rows(i.missions).map((m) => [m.id, m]));
  const decisions = new Map<string, DecisionView>(rows(i.decisions).map((d) => [d.id, d]));

  const items: NeedsItem[] = [];
  for (const line of needsYou(i)) {
    if (!NEEDS_VERBS.has(line.verb)) continue;
    const verb = line.verb as NeedsVerb;
    const base = { ...line, verb, kind: KIND_OF_VERB[verb], leavesAtlas: false, inline: null as NeedsInline | null, agentId: null as string | null };

    const approvalId = idOf(line, "approval:");
    if (approvalId) {
      const a = approvals.get(approvalId);
      const leaves = a ? OUTSIDE_KINDS.has(a.kind) : true;
      items.push({ ...base, leavesAtlas: leaves, inline: a && a.kind === "other" ? { kind: "approval", approvalId } : null, agentId: a?.requested_by ?? null, detail: a?.context ? `${a.context}`.slice(0, 160) : line.detail });
      continue;
    }

    const missionId = idOf(line, "mission:");
    if (missionId) {
      const m = missions.get(missionId);
      if (m && m.state === "AWAITING_APPROVAL" && m.approvalId) {
        const cost = m.mode === "live" ? `Live, up to $${m.budgetUsd.toFixed(2)}` : "Dry run, no cost";
        items.push({ ...base, inline: { kind: "mission-plan", approvalId: m.approvalId, missionId: m.id }, agentId: m.coordinator ?? null, detail: `Mission plan · ${m.progress.total} ${m.progress.total === 1 ? "step" : "steps"} · ${cost}` });
      } else {
        items.push({ ...base, agentId: m?.coordinator ?? null });
      }
      continue;
    }

    const decisionId = idOf(line, "decision:");
    if (decisionId) {
      items.push({ ...base, agentId: decisions.get(decisionId)?.proposingAgent ?? null });
      continue;
    }

    const alertId = idOf(line, "alert:");
    if (alertId || line.open.to === "agent") {
      items.push({ ...base, agentId: alertId ?? (line.open.to === "agent" ? line.open.id : null) });
      continue;
    }

    const rerunId = idOf(line, "rerun:");
    items.push({ ...base, agentId: rerunId ? (i.reruns.find((p) => p.id === rerunId)?.agentId ?? null) : null });
  }

  // Lower-severity attention is worth knowing but waits on no one. A repository Atlas couldn't read
  // is read again on the next refresh, so it is recoverable rather than something to fix.
  const notes: NeedsNote[] = i.attention
    .filter((a) => a.severity !== "high")
    .map((a) => ({ id: `note:${a.id}`, kind: a.id.endsWith(":error") ? "recoverable" : "information", title: a.title, detail: a.detail, open: a.target ? { to: a.target.kind, id: a.target.id } : { to: "settings" } }));

  const counts: Record<NeedsVerb, number> = { Approve: 0, Decide: 0, Review: 0, Fix: 0 };
  const kinds: Record<AttentionKind, number> = { approval: 0, review: 0, intervention: 0, information: 0, recoverable: 0 };
  for (const it of items) {
    counts[it.verb]++;
    kinds[it.kind]++;
  }
  for (const n of notes) kinds[n.kind]++;
  const sources = [["Missions", i.missions], ["Decisions", i.decisions], ["Approvals", i.approvals]] as const;
  const missing = sources.flatMap(([name, s]) => (s.ok ? [] : [`${name}: ${s.why}`]));
  return { items, counts, kinds, notes, missing, readable: missing.length < sources.length, complete: missing.length === 0 };
}

/**
 * The one count every global indicator shows: the number waiting, or a dash when that number could
 * be wrong because a source wasn't read and nothing was found in the rest. A dash is never a zero.
 */
export function needsYouCount(list: NeedsList): string {
  if (list.items.length) return String(list.items.length);
  return list.complete ? "0" : "–";
}

/** The same count in words, for screen readers and tooltips. */
export function needsYouLabel(list: NeedsList): string {
  const n = list.items.length;
  const not = list.missing.map((m) => m.slice(0, m.indexOf(":") < 0 ? undefined : m.indexOf(":")).toLowerCase());
  const unread = not.length ? ` (${not.join(", ")} not reached)` : "";
  if (!n && !list.complete) return `Can't tell what waits${unread}`;
  if (!n) return "Nothing waits for you";
  return `${list.complete ? "" : "At least "}${n} waiting${unread}`;
}
