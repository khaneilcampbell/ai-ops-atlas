import type { EngineState } from "./engine";
import { overviewOf } from "./metrics";
import { MODE_CHOICES, levelCeiling, type IntelligencePolicy } from "./policy";
import {
  CLAIM_LABEL,
  INTERACTION_LABEL,
  LEVEL_BASIS,
  LEVEL_LABEL,
  LOCATION_LABEL,
  OPPORTUNITY_STATUS_LABEL,
  SESSION_STATUS_LABEL,
  type IntelligenceParticipant,
  type IntelligenceSession,
} from "./types";

/**
 * What the Social Intelligence section shows, in the "Journey" layout (three plain answers, numbered steps, details
 * folded). Every line is derived here from recorded sessions so the screen only lays it out.
 */

export type Basis = "simulated" | "deterministic" | "model";
export const BASIS_LABEL: Record<Basis, string> = { simulated: "Simulated lifestyle", deterministic: "Deterministic transfer", model: "Model-generated" };
export const basisOf = (s: IntelligenceSession): Basis => (s.level === 0 || s.status === "skipped" ? "simulated" : s.cost.basis === "none" ? "deterministic" : "model");

export interface Answer {
  label: string;
  title: string;
  sub: string;
  urgent?: boolean;
}

export interface FeedRow {
  id: string;
  title: string;
  location: string;
  people: string[];
  level: string;
  basis: Basis;
  basisText: string;
  status: string;
  type: string;
  goals: string[];
  knowledge: { title: string; claim: string; from: string; to: string }[];
  sources: string[];
  outcomes: string[];
  reasons: string[];
  fixture: boolean;
}

export interface Step {
  n: number;
  title: string;
  detail: string;
  note: string;
  tone: "good" | "warn" | "muted";
}

const first = (people: ReadonlyMap<string, IntelligenceParticipant>, id: string) => (people.get(id)?.name ?? id).split(" ")[0];

export function feedRow(s: IntelligenceSession, people: ReadonlyMap<string, IntelligenceParticipant>, goalTitle: (id: string) => string): FeedRow {
  const basis = basisOf(s);
  return {
    id: s.id,
    title: s.title,
    location: LOCATION_LABEL[s.location],
    people: s.participants.map((id) => people.get(id)?.name ?? id),
    level: LEVEL_LABEL[s.level],
    basis,
    basisText: LEVEL_BASIS[s.level],
    status: SESSION_STATUS_LABEL[s.status],
    type: s.level === 0 ? "Social time" : INTERACTION_LABEL[s.type],
    goals: s.goals.map(goalTitle),
    knowledge: s.outcome.transfers.map((t) => ({ title: t.title, claim: CLAIM_LABEL[t.claim], from: first(people, t.from), to: first(people, t.to) })),
    sources: [...new Set(s.context.map((c) => c.url ?? `${c.kind}: ${c.ref}`))],
    outcomes: [...s.outcome.insights, ...s.outcome.followUps, ...(s.stopReason ? [s.stopReason] : [])],
    reasons: s.reasons,
    fixture: !!s.fixture,
  };
}

export function answersOf(input: { policy: IntelligencePolicy; localHour: number; live: EngineState; timetableLoaded: boolean; people: ReadonlyMap<string, IntelligenceParticipant> }): Answer[] {
  const { policy, live } = input;
  const max = levelCeiling(policy, input.localHour);
  const mode = MODE_CHOICES.find((c) => c.mode === policy.mode)!;
  const o = overviewOf(live, input.people);
  const status: Answer = policy.paused
    ? { label: "Is it on?", title: "Paused", sub: "Emergency pause is on: no session starts.", urgent: true }
    : !policy.enabled || policy.mode === "off"
      ? { label: "Is it on?", title: "Off", sub: "Agents socialize only." }
      : { label: "Is it on?", title: mode.label, sub: max === 0 ? "Quiet hours: agents socialize only right now." : max === 1 ? "Knowledge exchange only. Model levels stay off until the budget is raised." : `Up to ${LEVEL_LABEL[max]}.` };
  const today: Answer = !input.timetableLoaded
    ? { label: "Today in the city", title: "Not loaded", sub: "Open the map once today to load the city timetable." }
    : { label: "Today in the city", title: `${o.encounters} encounter${o.encounters === 1 ? "" : "s"}`, sub: o.encounters === 0 ? "No meetups or events yet today." : `${o.encounters - o.socialOnly} moved knowledge, ${o.socialOnly} socialized only.` };
  const cost: Answer = { label: "What it cost today", title: `$${o.spendUsd.toFixed(2)}`, sub: o.modelSessions ? `${o.modelSessions} model session${o.modelSessions === 1 ? "" : "s"}` : "No model calls: levels 0 and 1 are free." };
  return [status, today, cost];
}

/** The example session as numbered steps, from detection to the proposal waiting for Khaneil. */
export function stepsOf(s: IntelligenceSession, state: EngineState, people: ReadonlyMap<string, IntelligenceParticipant>): Step[] {
  const opp = state.opportunities.find((o) => s.outcome.opportunities.includes(o.id));
  const prop = state.proposals.find((p) => s.outcome.proposals.includes(p.id));
  const withheld = s.reasons.find((r) => /withheld/.test(r));
  return [
    { n: 1, title: "Meetup noticed", detail: `${s.participants.map((id) => first(people, id)).join(", ")} · ${LOCATION_LABEL[s.location]}`, note: "From the Living City timetable", tone: "muted" },
    { n: 2, title: "Worth a session?", detail: s.reasons.filter((r) => !/withheld/.test(r)).slice(0, 2).join(". "), note: `${LEVEL_LABEL[s.level]} chosen`, tone: s.level > 0 ? "good" : "muted" },
    { n: 3, title: "Knowledge shared", detail: `${s.outcome.transfers.length} verified reference${s.outcome.transfers.length === 1 ? "" : "s"} moved`, note: withheld ?? "Nothing withheld", tone: withheld ? "warn" : "good" },
    { n: 4, title: "Opportunity found", detail: opp ? opp.title : "None worth showing", note: opp ? OPPORTUNITY_STATUS_LABEL[opp.status] : "Quality over quantity", tone: opp ? "good" : "muted" },
    { n: 5, title: "Task proposed", detail: prop ? `${prop.objective} · owner ${first(people, prop.responsible)}` : "No proposal", note: prop ? "Waits for your approval" : "", tone: prop ? "warn" : "muted" },
  ];
}
