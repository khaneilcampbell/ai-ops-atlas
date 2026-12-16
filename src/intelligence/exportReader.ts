import { planIntake, type IntakeTurn, type IntakePlan, type SourceKind } from "./knowledgeIntake";

// Reads a ChatGPT or Claude data export (its conversations.json) on Khaneil's device, into
// conversations that planIntake screens one by one (Intelligence Evolution Phase 2). Nothing here
// sends anything: the export never leaves the device, only passages Khaneil picks after screening.
// Both formats are read defensively: unknown shapes are skipped and counted, never guessed.
//   ChatGPT: [{ title, create_time (seconds), mapping: { <id>: { message: { author: { role },
//             content: { parts: [string | object] }, create_time } } } }]
//   Claude:  [{ uuid, name, created_at (ISO), chat_messages: [{ sender: "human" | "assistant",
//             text, content: [{ type: "text", text }], created_at }] }]

export interface ExportConversation {
  ref: string;
  title: string;
  capturedAt: string;
  turns: IntakeTurn[];
}

export interface ExportRead {
  kind: SourceKind;
  conversations: ExportConversation[];
  /** Entries that weren't a readable conversation. */
  skipped: number;
}

/** Biggest export Atlas reads on the device (most exports are far smaller). */
export const MAX_EXPORT_BYTES = 200 * 1024 * 1024;

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const iso = (v: unknown): string | null => {
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  if (typeof v === "string" && !Number.isNaN(Date.parse(v))) return new Date(v).toISOString();
  return null;
};
const role = (r: string): IntakeTurn["role"] => (r === "user" || r === "human" ? "founder" : r === "assistant" ? "assistant" : r === "tool" ? "tool" : "system");

function chatgpt(c: Record<string, unknown>, i: number): ExportConversation | null {
  const mapping = obj(c.mapping);
  if (!mapping) return null;
  const msgs = Object.values(mapping)
    .map((n) => obj(obj(n)?.message))
    .filter((m): m is Record<string, unknown> => !!m)
    .map((m) => {
      const parts = obj(m.content)?.parts;
      const text = Array.isArray(parts) ? parts.filter((p): p is string => typeof p === "string").join("\n\n") : str(obj(m.content)?.text);
      return { at: typeof m.create_time === "number" ? m.create_time : 0, turn: { role: role(str(obj(m.author)?.role)), text: text.trim() } };
    })
    .filter((m) => m.turn.text)
    .sort((a, b) => a.at - b.at);
  const at = iso(c.create_time) ?? iso(c.update_time);
  if (!at) return null;
  return { ref: str(c.id) || str(c.conversation_id) || `conversation ${i + 1}`, title: str(c.title).slice(0, 200) || "Untitled", capturedAt: at, turns: msgs.map((m) => m.turn) };
}

function claude(c: Record<string, unknown>, i: number): ExportConversation | null {
  if (!Array.isArray(c.chat_messages)) return null;
  const turns = c.chat_messages
    .map((m) => obj(m))
    .filter((m): m is Record<string, unknown> => !!m)
    .map((m) => {
      const blocks = Array.isArray(m.content) ? m.content.map((b) => obj(b)).filter((b) => b?.type === "text").map((b) => str(b?.text)) : [];
      return { role: role(str(m.sender)), text: (str(m.text) || blocks.join("\n\n")).trim() };
    })
    .filter((t) => t.text);
  const at = iso(c.created_at) ?? iso(c.updated_at);
  if (!at) return null;
  return { ref: str(c.uuid) || `conversation ${i + 1}`, title: str(c.name).slice(0, 200) || "Untitled", capturedAt: at, turns };
}

/** Reads the parsed conversations.json of either export. Anything else is refused with a reason. */
export function readExport(data: unknown): ExportRead | { error: string } {
  const list = Array.isArray(data) ? data : null;
  if (!list) return { error: "This isn't a conversations.json from a ChatGPT or Claude export." };
  const first = list.map(obj).find(Boolean);
  const kind: SourceKind | null = first && "mapping" in first ? "chatgpt_export" : first && "chat_messages" in first ? "claude_chat_export" : null;
  if (!kind) return { error: "This isn't a conversations.json from a ChatGPT or Claude export." };
  const read = kind === "chatgpt_export" ? chatgpt : claude;
  const out: ExportRead = { kind, conversations: [], skipped: 0 };
  list.forEach((c, i) => {
    const o = obj(c);
    const conv = o ? read(o, i) : null;
    if (conv && conv.turns.length) out.conversations.push(conv);
    else out.skipped++;
  });
  return out;
}

export interface ConversationPlan {
  conversation: ExportConversation;
  plan: IntakePlan;
}

/**
 * Screens every conversation and keeps only those with something to review, most candidates first.
 * Private topics stay out unless Khaneil opts this export in.
 */
export function planExport(read: ExportRead, includePrivate = false): ConversationPlan[] {
  return read.conversations
    .map((conversation) => ({ conversation, plan: planIntake({ kind: read.kind, ref: conversation.ref, capturedAt: conversation.capturedAt, turns: conversation.turns, includePrivate }) }))
    .filter((p) => p.plan.candidates.length > 0)
    .sort((a, b) => b.plan.candidates.length - a.plan.candidates.length);
}

/** What the server is sent for one conversation: the screened passages, never the conversation. */
export function intakeRequest(p: ConversationPlan, kind: SourceKind, picked: readonly number[], includePrivate = false) {
  const chosen = picked.map((i) => p.plan.candidates[i]).filter(Boolean);
  return {
    source: { kind, ref: `${p.conversation.title} (${p.conversation.ref})`.slice(0, 300), capturedAt: p.conversation.capturedAt },
    candidates: chosen.map((c) => ({ text: c.text, epistemic: c.epistemic === "ai_recommendation" ? "ai_recommendation" : "historical", domain: c.domain, note: c.note, masked: c.masked, includePrivate })),
  };
}
