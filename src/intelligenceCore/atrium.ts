import type { OperationalState } from "./types";

// The atrium's colour: one rule table over the verified operational state, checked in order.
// Simulated activity (walking, sitting, NPCs) never takes part; only real records do.

export type AtriumTone = "critical" | "attention" | "strategic" | "active" | "healthy" | "neutral";

export const TONE_COLOR: Record<AtriumTone, string> = {
  critical: "#d0473c",
  attention: "#e08a2c",
  strategic: "#d4af37",
  active: "#3f84d6",
  healthy: "#3fae6a",
  neutral: "#a7aba3",
};

export const TONE_LABEL: Record<AtriumTone, string> = {
  critical: "Critical incident",
  attention: "Needs attention",
  strategic: "Strategic mission underway",
  active: "Work in progress",
  healthy: "Healthy",
  neutral: "Idle or not verified",
};

export interface AtriumState {
  tone: AtriumTone;
  color: string;
  label: string;
  /** Why: the rule that decided, in plain words. */
  reason: string;
}

const make = (tone: AtriumTone, reason: string): AtriumState => ({ tone, color: TONE_COLOR[tone], label: TONE_LABEL[tone], reason });

/**
 * Red: a critical incident (a critical service unavailable, or the site unavailable).
 * Orange: approvals waiting, a degraded service, the emergency stop, or a major incident.
 * Gold: a mission is running. Blue: tasks, n8n runs or agents are working.
 * Green: the site's health is verified healthy and nothing is open.
 * Neutral: nothing verified, or nothing happening while health is unknown.
 */
export function atriumState(s: OperationalState): AtriumState {
  const critical = s.incidents.filter((i) => i.severity === "critical");
  if (critical.length || s.organization.health === "unavailable") return make("critical", critical[0]?.title ?? "The site reports it is unavailable.");
  if (s.missions?.emergencyStop) return make("attention", `Emergency stop is on: ${s.missions.emergencyStop}`);
  if (s.approvals.length) return make("attention", `${s.approvals.length} ${s.approvals.length === 1 ? "approval is" : "approvals are"} waiting for Khaneil.`);
  const major = s.incidents.find((i) => i.severity === "major");
  if (major) return make("attention", major.title);
  if (s.organization.health === "degraded") return make("attention", "A connected service is degraded.");
  if (s.missions?.running) return make("strategic", `${s.missions.running} ${s.missions.running === 1 ? "mission is" : "missions are"} running.`);
  const running = (s.tasks?.running ?? 0) + (s.workflows?.running ?? 0);
  if (running || s.agents.working) {
    const parts = [s.tasks?.running ? `${s.tasks.running} tasks` : null, s.workflows?.running ? `${s.workflows.running} n8n runs` : null, s.agents.working ? `${s.agents.working} agents working` : null].filter(Boolean);
    return make("active", `${parts.join(", ")}.`);
  }
  const verified = s.sources.filter((x) => x.freshness === "live" || x.freshness === "cached").length;
  if (s.organization.health === "healthy" && !s.incidents.length) return make("healthy", "Site health verified healthy; nothing open.");
  if (!verified) return make("neutral", "No source could be read here, so nothing is verified.");
  return make("neutral", s.organization.health === "unknown" ? "Nothing running, and the site's health isn't verified from here." : "Nothing running.");
}
