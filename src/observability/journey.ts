import type { OrgMetrics } from "./missionMetrics";

// The Observability Center's Journey (layout A, Khaneil picked 2026-12-18): three plain answers,
// five numbered steps, details folded. Pure, so every sentence is tested against real-shaped data.
// "Not available" is said as such and never shown as 0.

export interface ObservabilitySummary {
  at: string;
  windowDays: number;
  /** null: the database couldn't be read. */
  metrics: OrgMetrics | null;
  /** Blocked or failed missions, by code, with their failed tasks. */
  attention: { code: string; state: string; failedTasks: { agent: string; attempts: number; at: string | null }[] }[];
  /** Whether the runtime worker tables (migration 0023) exist; null = unknown. */
  runtimeReady: boolean | null;
  telemetry: { state: "healthy" | "degraded" | "unknown"; detail: string; monthSent: number; cap: number };
  /** Gateway calls in 30 days by provider and state; null = not readable. */
  gateway: { provider: string; state: string; n: number; last: string }[] | null;
}

export type Tone = "good" | "warn" | "bad" | "neutral";
export interface Answer {
  label: string;
  big: string;
  why: string;
  tone: Tone;
  badge?: string;
}
export interface Step {
  title: string;
  text: string;
  tone: Tone;
  badge?: string;
}

const money = (n: number) => `$${n.toFixed(2)}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function journeyAnswers(s: ObservabilitySummary | null, name: (id: string) => string = (x) => x): Answer[] {
  const m = s?.metrics ?? null;
  if (!s || !m) {
    const why = s ? "The mission records couldn't be read just now." : "Reading the site…";
    return [
      { label: "Is Atlas's work verified?", big: "Not available", why, tone: "neutral" },
      { label: "Is anything failing right now?", big: "Not available", why, tone: "neutral" },
      { label: "Is it costing money?", big: "Not available", why, tone: "neutral" },
    ];
  }
  const v = m.verifiedSuccess;
  const verified: Answer =
    v.denominator === 0
      ? { label: "Is Atlas's work verified?", big: "No finished missions", why: `None completed or failed in ${s.windowDays} days, so there is nothing to verify yet.`, tone: "neutral" }
      : {
          label: "Is Atlas's work verified?",
          big: `${v.numerator} of ${plural(v.denominator, "mission")}`,
          why: m.pendingVerification ? `${plural(m.pendingVerification, "completed mission")} still waiting for an independent reviewer.` : "Counted only when a reviewer passed every deliverable.",
          tone: v.numerator === v.denominator ? "good" : "warn",
          badge: v.sampleOk ? undefined : "sample too small",
        };
  const a = s.attention;
  const failing: Answer = a.length
    ? {
        label: "Is anything failing right now?",
        big: `${plural(a.length, a[0].state === "FAILED" && a.length === 1 ? "failed mission" : "blocked mission")}`,
        why: a
          .slice(0, 2)
          .map((x) => (x.failedTasks[0] ? `${x.code}: ${name(x.failedTasks[0].agent)}'s step failed after ${plural(x.failedTasks[0].attempts, "attempt")}` : `${x.code}: ${x.state.toLowerCase()}`))
          .join(". ") + ".",
        tone: "bad",
      }
    : { label: "Is anything failing right now?", big: "Nothing blocked", why: m.missions.open ? `${plural(m.missions.open, "mission")} running normally.` : "No open missions.", tone: "good" };
  const gemini = s.gateway?.filter((g) => g.provider === "gemini" && g.state === "done").reduce((n, g) => n + g.n, 0) ?? 0;
  const cost: Answer = {
    label: "Is it costing money?",
    big: `${money(m.tasks.costUsd)} recorded`,
    why: `Estimates from mission reports in ${s.windowDays} days. Gemini $0 (${gemini ? `${plural(gemini, "free request")}` : "not called"}). Langfuse $0.`,
    tone: "neutral",
  };
  return [verified, failing, cost];
}

const DEPT: Record<string, string> = {
  business_operations: "Business Ops",
  product_growth: "Product & Growth",
  financial_intelligence: "Finance",
  agent_operations: "Agent Ops",
  security_operations: "Security",
  ai_engineering: "AI Engineering",
  career_development: "Career",
  documentation_knowledge: "Docs & Knowledge",
};
export const departmentLabel = (id: string) => DEPT[id] ?? id.replace(/_/g, " ");

export function journeySteps(s: ObservabilitySummary | null): Step[] {
  const m = s?.metrics ?? null;
  const na = (title: string): Step => ({ title, text: "Not available", tone: "neutral", badge: "unavailable" });
  if (!s) return ["Missions", "Departments", "AI providers", "Infrastructure", "Telemetry export"].map(na);
  const missions: Step = m
    ? {
        title: "Missions",
        text: `${m.missions.total} in ${s.windowDays} days: ${[m.missions.completed && `${m.missions.completed} completed`, m.missions.open - m.missions.blocked && `${m.missions.open - m.missions.blocked} open`, m.missions.blocked && `${m.missions.blocked} blocked`, m.missions.failed && `${m.missions.failed} failed`, m.missions.cancelled && `${m.missions.cancelled} cancelled`].filter(Boolean).join(", ") || "none"}`,
        tone: m.missions.blocked || m.missions.failed ? "warn" : "good",
        badge: m.missions.blocked || m.missions.failed ? "attention" : undefined,
      }
    : na("Missions");
  const depts: Step = m
    ? {
        title: "Departments",
        text:
          Object.entries(m.departments)
            .filter(([, d]) => d.completed + d.failed > 0)
            .sort((a, b) => b[1].assigned - a[1].assigned)
            .map(([k, d]) => `${departmentLabel(k)} ${d.completed}/${d.completed + d.failed} tasks done`)
            .join(", ") || "No finished tasks yet",
        tone: "neutral",
        badge: Object.values(m.departments).some((d) => d.completion.denominator >= 10) ? undefined : "n<10",
      }
    : na("Departments");
  const g = s.gateway;
  const providers: Step = {
    title: "AI providers",
    text: [
      m ? `Claude via n8n: ${plural(Object.values(m.agents).filter((a) => a.costUsd > 0).length, "agent")} reported model cost` : null,
      g === null ? "gateway: not readable" : g.length ? `gateway: ${g.reduce((n, r) => n + r.n, 0)} calls in 30 days` : "gateway: no calls in 30 days",
      g?.some((r) => r.provider === "gemini") ? `Gemini: ${g.filter((r) => r.provider === "gemini").reduce((n, r) => n + r.n, 0)} requests` : "Gemini: not called",
    ]
      .filter(Boolean)
      .join(" · "),
    tone: "neutral",
  };
  const infra: Step = {
    title: "Infrastructure",
    text: s.runtimeReady === true ? "Cloud runtime tables ready · worker health in System Health" : s.runtimeReady === false ? "Cloud runtime (Oracle): not set up yet · n8n in System Health" : "Cloud runtime: unknown · n8n in System Health",
    tone: "neutral",
    badge: s.runtimeReady === false ? "unavailable" : undefined,
  };
  const t = s.telemetry;
  const telemetry: Step = { title: "Telemetry export", text: t.detail, tone: t.state === "healthy" ? "good" : t.state === "degraded" ? "warn" : "neutral", badge: t.state === "unknown" ? (t.detail.startsWith("Off") ? "off" : "not proven") : undefined };
  return [missions, depts, providers, infra, telemetry];
}
