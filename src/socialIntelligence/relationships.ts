import { terms } from "../intelligence/retrieval";
import type { EngineState } from "./engine";
import type { GoalRef, IntelligenceParticipant } from "./types";

/**
 * Professional relationships: how knowledge actually flows between agents, kept apart from the Living City's simulated
 * friendships (src/lifestyle/social.ts). A friendship score says who likes the café together; it never stands for
 * competence or reliability. These edges count only recorded exchanges and joint outcomes, plus how well two agents'
 * expertise and goals complement each other.
 */
export interface ProfessionalEdge {
  a: string;
  b: string;
  /** Verified items that moved between them (either way), from recorded sessions. */
  exchanges: number;
  /** Sessions they completed together. */
  sessions: number;
  /** Opportunities both contributed to. */
  jointOutcomes: number;
  /** 0 to 1: different departments, little expertise overlap, shared goal areas. */
  complementarity: number;
  sharedGoalAreas: number;
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function complementarity(x: IntelligenceParticipant, y: IntelligenceParticipant): number {
  const ex = new Set(x.expertise.flatMap((e) => terms(e)));
  const ey = new Set(y.expertise.flatMap((e) => terms(e)));
  const overlap = [...ex].filter((t) => ey.has(t)).length / Math.max(1, Math.min(ex.size, ey.size));
  const dept = x.department && y.department && x.department !== y.department ? 0.5 : 0;
  const goals = x.goalAreas.some((g) => y.goalAreas.includes(g)) ? 0.3 : 0;
  return Math.round(Math.min(1, dept + goals + 0.2 * (1 - overlap)) * 100) / 100;
}

export function professionalGraph(state: EngineState, people: readonly IntelligenceParticipant[]): ProfessionalEdge[] {
  const edges = new Map<string, ProfessionalEdge>();
  const byId = new Map(people.map((p) => [p.id, p]));
  const edge = (a: string, b: string) => {
    const k = pairKey(a, b);
    let e = edges.get(k);
    if (!e) {
      const [x, y] = k.split("|");
      const px = byId.get(x), py = byId.get(y);
      e = { a: x, b: y, exchanges: 0, sessions: 0, jointOutcomes: 0, complementarity: px && py ? complementarity(px, py) : 0, sharedGoalAreas: px && py ? px.goalAreas.filter((g) => py.goalAreas.includes(g)).length : 0 };
      edges.set(k, e);
    }
    return e;
  };
  for (const s of state.sessions) {
    if (s.status !== "completed" || s.level < 1) continue;
    for (let i = 0; i < s.participants.length; i++) for (let j = i + 1; j < s.participants.length; j++) edge(s.participants[i], s.participants[j]).sessions++;
    for (const t of s.outcome.transfers) edge(t.from, t.to).exchanges++;
  }
  for (const o of state.opportunities) for (let i = 0; i < o.contributors.length; i++) for (let j = i + 1; j < o.contributors.length; j++) edge(o.contributors[i], o.contributors[j]).jointOutcomes++;
  return [...edges.values()].sort((x, y) => y.exchanges - x.exchanges || y.sessions - x.sessions || pairKey(x.a, x.b).localeCompare(pairKey(y.a, y.b)));
}

/** Introductions worth making: complementary agents serving the same goals who have not worked together yet. */
export function introductions(state: EngineState, people: readonly IntelligenceParticipant[], goals: readonly GoalRef[], limit = 3): { a: string; b: string; why: string; score: number }[] {
  const worked = new Set(professionalGraph(state, people).filter((e) => e.sessions > 0).map((e) => pairKey(e.a, e.b)));
  const out: { a: string; b: string; why: string; score: number }[] = [];
  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) {
      const x = people[i], y = people[j];
      if (worked.has(pairKey(x.id, y.id))) continue;
      const shared = goals.filter((g) => x.goalAreas.includes(g.area) && y.goalAreas.includes(g.area));
      if (!shared.length) continue;
      const c = complementarity(x, y);
      if (c < 0.6) continue;
      out.push({ a: x.id, b: y.id, score: c, why: `Different departments, both serve "${shared[0].title}", and they haven't exchanged knowledge yet` });
    }
  }
  return out.sort((p, q) => q.score - p.score || pairKey(p.a, p.b).localeCompare(pairKey(q.a, q.b))).slice(0, limit);
}
