import { RUNTIME_ADAPTERS, RUNTIME_WORK } from "../missions/adapters";
import { DELIVERABLES, TEMPLATES } from "../missions/templates";
import { AGENT_INTELLIGENCE, GEMINI_PILOT } from "../intelligence/providers";

// The agents whose work runs on the Oracle Cloud worker, read from the mission templates (the source of truth
// for which agent does which work) and the runtime adapters. Nothing is listed by hand except crew members,
// who run inside another agent's job: Connor reviews security inside the operations crew
// (server/runtime/crew.ts OPS_CREW.security; a test keeps the two in step).

export interface CloudAgent {
  agentId: string;
  work: string;
  /** The work in plain words, from the deliverable it produces. */
  label: string;
  /** Mission template codes that send this work. */
  missions: string[];
  /** "Lead" runs the job; "Crew member" runs inside another agent's job. */
  role: "Lead" | "Crew member";
  /** Model calls one attempt makes (0 = no AI). */
  modelCalls: number;
  /** Who the gateway lets this agent call, from src/intelligence/providers.ts (paid shares and the Gemini free-tier pilot). */
  providers: string[];
}

export const CREW_MEMBERS: readonly { agentId: string; work: string }[] = [{ agentId: "soc-detection-lead", work: "operations.crew_health" }];

const labelOf = (work: string) => Object.values(DELIVERABLES).find((d) => d.work === work)?.label ?? work;
const providersOf = (agentId: string): string[] => [...new Set([...(AGENT_INTELLIGENCE[agentId]?.providers ?? []), ...(GEMINI_PILOT[agentId] ? ["gemini"] : [])])];

function build(): CloudAgent[] {
  const out = new Map<string, CloudAgent>();
  for (const [code, t] of Object.entries(TEMPLATES)) {
    for (const task of t.build().tasks) {
      if (!task.work || !RUNTIME_WORK.has(task.work)) continue;
      const key = `${task.agentId}|${task.work}`;
      const had = out.get(key);
      if (had) {
        if (!had.missions.includes(code)) had.missions.push(code);
        continue;
      }
      out.set(key, {
        agentId: task.agentId,
        work: task.work,
        label: labelOf(task.work),
        missions: [code],
        role: "Lead",
        modelCalls: RUNTIME_ADAPTERS.find((a) => a.work === task.work)?.modelCallsPerAttempt ?? 0,
        providers: [...(RUNTIME_ADAPTERS.find((a) => a.work === task.work)?.providers ?? providersOf(task.agentId))],
      });
    }
  }
  for (const m of CREW_MEMBERS) {
    const lead = [...out.values()].find((a) => a.work === m.work);
    out.set(`${m.agentId}|${m.work}`, { agentId: m.agentId, work: m.work, label: labelOf(m.work), missions: lead ? [...lead.missions] : [], role: "Crew member", modelCalls: lead?.modelCalls ?? 0, providers: providersOf(m.agentId) });
  }
  return [...out.values()];
}

export const CLOUD_AGENTS: readonly CloudAgent[] = build();

/** Every agent id that may spend AI through a cloud job, for the spend figure. */
export const CLOUD_AGENT_IDS: readonly string[] = [...new Set(CLOUD_AGENTS.map((a) => a.agentId))];
