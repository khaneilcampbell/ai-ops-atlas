/**
 * Customer feedback to actions (ATLAS-N8N-001 P05, 2027-01-02). Template 7721 (feedback analysis to a CRM) is the
 * reference pattern; Atlas keeps it inside its own records: feedback Atlas already receives through an
 * authenticated hook (benjaire.com inquiries, the n8n sales feed) becomes one deduplicated task-desk draft per
 * theme, with the evidence, an owner agent, a priority and the Benjaire objective it serves (`objectives.ts`).
 *
 * Pure and rules-only: no model, no CRM, no outside service. It never keeps a name, email or company, quotes
 * only redacted text, and never drafts or sends a message to a customer: replying stays Khaneil's own mail
 * (inquiries/model.ts). Test data makes test actions, never mixed with real ones.
 */
import type { Inquiry } from "../inquiries/model";
import { redact } from "../observability/policy";
import type { NewTask } from "../tasks/store";
import type { TaskPriority } from "../tasks/types";
import { objectiveById } from "./objectives";

export interface FeedbackItem {
  id: string;
  receivedAt: string;
  /** Where it came from, as Atlas records it. */
  channel: "inquiry" | "sale" | "support";
  /** It arrived through an authenticated Atlas hook (the site Worker's or n8n's key). */
  authenticated: boolean;
  /** Atlas may use it for this purpose (the person wrote to Benjaire, or it is Khaneil's own sales record). */
  authorized: boolean;
  provenance: "real" | "test";
  category?: string;
  /** The customer's words. Redacted here before anything keeps them. */
  text: string;
  spam?: boolean;
}

interface Theme {
  id: string;
  label: string;
  match: RegExp;
  objective: string;
  owner: string;
  base: TaskPriority;
  action: string;
}

/** Fixed themes, first match wins. Each owner is a supporting agent of its objective (tested). */
export const THEMES: readonly Theme[] = [
  { id: "refund", label: "Refunds and failed orders", match: /\b(refund|charged twice|chargeback|didn'?t (get|receive)|never (arrived|got)|broken download|can'?t download)\b/i, objective: "BJR-007", owner: "commerce-operations-manager", base: "high", action: "Check each order against Stripe or Etsy and list what is owed; Khaneil decides and replies." },
  { id: "defect", label: "Something doesn't work", match: /\b(bug|broken|error|doesn'?t work|not working|crash(es|ed)?|can'?t (log ?in|open|sign))\b/i, objective: "BJR-002", owner: "benjaire-product-lab", base: "high", action: "Reproduce the problem and write it up for engineering with the customer's words as evidence." },
  { id: "integration", label: "Asks for an integration", match: /\b(crm|hubspot|salesforce|zapier|integrat\w*|api|sync|connect (to|with))\b/i, objective: "BJR-002", owner: "benjaire-product-lab", base: "medium", action: "Add the requested integration to Leila's validation backlog with the count of asks." },
  { id: "pricing", label: "Price and buying questions", match: /\b(price|pricing|cost|how much|discount|quote|invoice|pay(ment)?|buy|purchase)\b/i, objective: "BJR-001", owner: "benjaire-shop-manager", base: "medium", action: "Compare the asks with the current prices and listing text; propose one change for Khaneil." },
  { id: "request", label: "Feature or product requests", match: /\b(wish|would love|could you (add|make)|feature|request|please add|do you (have|sell|offer))\b/i, objective: "BJR-001", owner: "benjaire-product-lab", base: "low", action: "Log the request as a product idea with its evidence for the next Product Lab pick." },
];
export const OTHER = "other";

/** A higher priority once the same theme is seen this often. */
export const ESCALATE_AT = 3;
const RAISE: Record<TaskPriority, TaskPriority> = { low: "medium", medium: "high", high: "critical", critical: "critical" };
const QUOTE = 160;

/** An inquiry from the benjaire.com Worker hook: the words only, never who sent it. */
export function fromInquiry(i: Inquiry, provenance: "real" | "test" = "real"): FeedbackItem {
  return { id: i.id, receivedAt: i.received_at, channel: "inquiry", authenticated: true, authorized: true, provenance, category: i.category, text: i.message };
}

export const themeOf = (f: Pick<FeedbackItem, "text" | "category">) => THEMES.find((t) => t.match.test(`${f.category ?? ""} ${f.text}`))?.id ?? OTHER;

export interface FeedbackAction {
  theme: string;
  provenance: "real" | "test";
  count: number;
  firstAt: string;
  lastAt: string;
  /** Up to 3 redacted quotes with their item ids. */
  evidence: { id: string; at: string; quote: string }[];
  task: NewTask;
}

export interface FeedbackReport {
  actions: FeedbackAction[];
  /** Items not used, by reason: they are counted, never silently dropped. */
  skipped: { unauthenticated: number; unauthorized: number; spam: number; duplicate: number; unthemed: number };
}

/** Groups feedback into one action per theme and provenance (one task per theme a month). Same item id twice counts once. */
export function feedbackActions(items: readonly FeedbackItem[]): FeedbackReport {
  const skipped = { unauthenticated: 0, unauthorized: 0, spam: 0, duplicate: 0, unthemed: 0 };
  const seen = new Set<string>();
  const groups = new Map<string, FeedbackItem[]>();
  for (const f of items) {
    if (!f.authenticated) { skipped.unauthenticated++; continue; }
    if (!f.authorized) { skipped.unauthorized++; continue; }
    if (f.spam || /^spam$/i.test(f.category ?? "")) { skipped.spam++; continue; }
    if (seen.has(`${f.channel}:${f.id}`)) { skipped.duplicate++; continue; }
    seen.add(`${f.channel}:${f.id}`);
    const theme = themeOf(f);
    if (theme === OTHER) { skipped.unthemed++; continue; }
    const key = `${theme}|${f.provenance}`;
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }

  const actions: FeedbackAction[] = [];
  for (const [key, list] of groups) {
    const [themeId, provenance] = key.split("|") as [string, "real" | "test"];
    const t = THEMES.find((x) => x.id === themeId)!;
    const sorted = [...list].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    const evidence = sorted.slice(0, 3).map((f) => ({ id: f.id, at: f.receivedAt, quote: redact(f.text).replace(/\s+/g, " ").trim().slice(0, QUOTE) }));
    const priority = list.length >= ESCALATE_AT ? RAISE[t.base] : t.base;
    const objective = objectiveById(t.objective);
    const tag = provenance === "test" ? "[Test] " : "";
    const description = [
      `${list.length} customer message(s) about ${t.label.toLowerCase()} from ${sorted[sorted.length - 1].receivedAt.slice(0, 10)} to ${sorted[0].receivedAt.slice(0, 10)}.`,
      `Objective: ${t.objective}${objective ? ` ${objective.title}` : ""}. Next action: ${t.action}`,
      "Evidence (redacted):",
      ...evidence.map((e) => `- ${e.at.slice(0, 10)} (${e.id}): "${e.quote}"`),
      "No message goes to a customer from this task; Khaneil replies from his own mail.",
    ].join("\n");
    actions.push({
      theme: themeId,
      provenance,
      count: list.length,
      firstAt: sorted[sorted.length - 1].receivedAt,
      lastAt: sorted[0].receivedAt,
      evidence,
      task: { title: `${tag}Customer feedback: ${t.label} (${list.length})`, description, objective: t.objective, priority, source: "system", agentId: t.owner, requiresApproval: true, maxAttempts: 1, intakeKey: `feedback:${themeId}:${provenance}:${sorted[0].receivedAt.slice(0, 7)}` },
    });
  }
  const rank: Record<TaskPriority, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  actions.sort((a, b) => rank[a.task.priority!] - rank[b.task.priority!] || b.count - a.count);
  return { actions, skipped };
}
