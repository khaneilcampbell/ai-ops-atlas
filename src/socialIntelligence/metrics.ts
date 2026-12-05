import type { EngineState } from "./engine";
import type { IntelligenceParticipant, IntelligenceSession } from "./types";

/**
 * The Center's numbers, counted from recorded sessions only. Each figure says where it came from; with nothing
 * recorded it is null and the screen says "Not recorded yet", never zero dressed up as a measurement.
 */
export interface IntelligenceOverview {
  encounters: number;
  socialOnly: number;
  exchanges: number;
  activeSessions: number;
  verifiedDiscoveries: number;
  openOpportunities: number;
  crossDepartment: number;
  proposals: number;
  /** Share of encounters that moved knowledge (0 to 1), or null with no encounters. */
  utilization: number | null;
  spendUsd: number;
  modelSessions: number;
  costPerSession: number | null;
  costPerInsight: number | null;
  costPerAcceptedProposal: number | null;
  fixtures: boolean;
}

export function overviewOf(state: EngineState, participants: ReadonlyMap<string, IntelligenceParticipant>, since = 0): IntelligenceOverview {
  const sessions = state.sessions.filter((s) => s.startedAt >= since);
  const ran = sessions.filter((s) => s.level >= 1 && (s.status === "completed" || s.status === "running"));
  const transfers = ran.flatMap((s) => s.outcome.transfers);
  const spend = sessions.reduce((n, s) => n + s.cost.usd, 0);
  const insights = ran.reduce((n, s) => n + s.outcome.insights.length, 0);
  const accepted = state.opportunities.filter((o) => o.status === "accepted").length;
  const deptOf = (s: IntelligenceSession) => new Set(s.participants.map((id) => participants.get(id)?.department).filter(Boolean)).size;
  const r = (n: number) => Math.round(n * 1e4) / 1e4;
  return {
    encounters: sessions.length,
    socialOnly: sessions.filter((s) => s.status === "skipped").length,
    exchanges: transfers.length,
    activeSessions: sessions.filter((s) => s.status === "running").length,
    verifiedDiscoveries: new Set(transfers.filter((t) => t.claim === "fact" || t.claim === "observation").map((t) => t.itemId)).size,
    openOpportunities: state.opportunities.filter((o) => o.status === "hypothesis" || o.status === "evidence_backed").length,
    crossDepartment: ran.filter((s) => deptOf(s) >= 2).length,
    proposals: state.proposals.length,
    utilization: sessions.length ? r(ran.length / sessions.length) : null,
    spendUsd: r(spend),
    modelSessions: sessions.filter((s) => s.level >= 2 && s.cost.basis !== "none").length,
    costPerSession: ran.length ? r(spend / ran.length) : null,
    costPerInsight: insights ? r(spend / insights) : null,
    costPerAcceptedProposal: accepted ? r(spend / accepted) : null,
    fixtures: sessions.some((s) => s.fixture),
  };
}

/** What Atlas learned: per agent, items learned and contributed, from the memory pointers sessions wrote. */
export function learningOf(state: EngineState): { agentId: string; learned: number; contributed: number; notes: string[] }[] {
  const by = new Map<string, { learned: number; contributed: number; notes: string[] }>();
  for (const m of state.memory) {
    const row = by.get(m.agentId) ?? { learned: 0, contributed: 0, notes: [] };
    if (m.kind === "learned") row.learned++;
    if (m.kind === "contributed") row.contributed++;
    row.notes.push(m.note);
    by.set(m.agentId, row);
  }
  return [...by].map(([agentId, v]) => ({ agentId, ...v })).sort((a, b) => b.learned + b.contributed - (a.learned + a.contributed) || a.agentId.localeCompare(b.agentId));
}
