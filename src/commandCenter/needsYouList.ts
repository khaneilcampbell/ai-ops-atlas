// The "Needs you" list (Khaneil approved design v2, 2026-12-21): every approval, decision and result
// review that waits on Khaneil, in one place, opened from the header on Mac and web and from a tab
// on iPhone.
//
// It is the Today block's own `needsYou` list (src/commandCenter/today.ts), read from the same
// records, so the two never disagree. This module only adds three things on top: it keeps the lines
// that need a decision (Approve, Decide, Review; "Fix" items stay on Mission Control and the alert
// pills), it marks what would leave Atlas, and it says which lines can be approved in place.
//
// Approving in place is allowed only where the record's own screen already does exactly that call
// and nothing reaches the outside world: an atlas.approvals row of kind "other", and a mission plan
// waiting for approval (decide, then advance, as the mission card does). Everything else, and
// anything that would send a message, spend money, delete or write outside Atlas, opens its record
// instead, so Khaneil reads it before approving. The server re-checks every decision.

import type { MissionView } from "../missions/types";
import type { DecisionView } from "../decisions/types";
import type { PendingApprovalRow } from "../strategy/decisions";
import { needsYou, type Source, type TodayInputs, type TodayLine } from "./today";

export type NeedsVerb = "Approve" | "Decide" | "Review";

/** What a line can do without leaving the list. */
export type NeedsInline =
  | { kind: "approval"; approvalId: string }
  | { kind: "mission-plan"; approvalId: string; missionId: string };

export interface NeedsItem extends TodayLine {
  verb: NeedsVerb;
  /** Approving would send, spend, delete or write outside Atlas: open the record first. */
  leavesAtlas: boolean;
  /** Approve and Reject right in the list; null opens the record. */
  inline: NeedsInline | null;
  /** The agent that asked, for its portrait, when the record names one. */
  agentId: string | null;
}

export interface NeedsList {
  items: NeedsItem[];
  counts: Record<NeedsVerb, number>;
  /** Sources that couldn't be read here, in plain words. */
  missing: string[];
  /** True when at least one source was read, so an empty list means "nothing waits". */
  readable: boolean;
}

/** atlas.approvals kinds that act outside Atlas (db/migrations/0001_atlas_core.sql). */
export const OUTSIDE_KINDS: ReadonlySet<string> = new Set(["external_message", "financial", "destructive", "external_write"]);

const NEEDS_VERBS: ReadonlySet<string> = new Set<NeedsVerb>(["Approve", "Decide", "Review"]);
const rows = <T>(s: Source<T>): readonly T[] => (s.ok ? s.rows : []);
const idOf = (line: TodayLine, prefix: string) => (line.id.startsWith(prefix) ? line.id.slice(prefix.length) : null);

export function needsYouList(i: TodayInputs): NeedsList {
  const approvals = new Map<string, PendingApprovalRow>(rows(i.approvals).map((a) => [a.id, a]));
  const missions = new Map<string, MissionView>(rows(i.missions).map((m) => [m.id, m]));
  const decisions = new Map<string, DecisionView>(rows(i.decisions).map((d) => [d.id, d]));

  const items: NeedsItem[] = [];
  for (const line of needsYou({ ...i, attention: [] })) {
    if (!NEEDS_VERBS.has(line.verb)) continue;
    const base = { ...line, verb: line.verb as NeedsVerb, leavesAtlas: false, inline: null as NeedsInline | null, agentId: null as string | null };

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

    const rerunId = idOf(line, "rerun:");
    items.push({ ...base, agentId: rerunId ? (i.reruns.find((p) => p.id === rerunId)?.agentId ?? null) : null });
  }

  const counts: Record<NeedsVerb, number> = { Approve: 0, Decide: 0, Review: 0 };
  for (const it of items) counts[it.verb]++;
  const sources = [["Missions", i.missions], ["Decisions", i.decisions], ["Approvals", i.approvals]] as const;
  const missing = sources.flatMap(([name, s]) => (s.ok ? [] : [`${name}: ${s.why}`]));
  return { items, counts, missing, readable: missing.length < sources.length };
}

/** The header and tab count: the number, or a dash when nothing could be read here. */
export function needsYouCount(list: NeedsList): string {
  return list.readable ? String(list.items.length) : "–";
}
