import { useSyncExternalStore } from "react";
import { canRunMissions } from "../missions/client";
import type { MissionView } from "../missions/types";
import { currentAutonomy, AUTONOMY } from "./autonomy";
import { applyReading, markSent, missionBody, needsReading, newConversation, respond, type Context, type Conversation } from "./conversation";
import type { Mode } from "./intent";

// Mission Control conversations on this device, newest first. The missions engine keeps the
// authoritative record (PostgreSQL, with its own event history) of every mission sent from here.

export const CONV_KEY = "atlas:mission-control";
export const CONV_CAP = 20;

function load(): Conversation[] {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(CONV_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? v.filter((c): c is Conversation => !!c && typeof c === "object" && typeof (c as Conversation).id === "string" && Array.isArray((c as Conversation).turns)).slice(0, CONV_CAP) : [];
  } catch {
    return [];
  }
}

let convs: Conversation[] = load();
let activeId: string | null = convs[0]?.id ?? null;
const subs = new Set<() => void>();
let snap: { convs: Conversation[]; activeId: string | null } = { convs, activeId };

function emit() {
  snap = { convs, activeId };
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(CONV_KEY, JSON.stringify(convs.slice(0, CONV_CAP)));
  } catch {
    /* storage blocked */
  }
  subs.forEach((f) => f());
}

export const useConversations = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => snap,
    () => snap,
  );

function put(c: Conversation) {
  convs = [c, ...convs.filter((x) => x.id !== c.id)].slice(0, CONV_CAP);
  activeId = c.id;
  emit();
}

export function startConversation(mode: Mode, now = Date.now()): Conversation {
  const c = newConversation(mode, now);
  put(c);
  return c;
}

export function openConversation(id: string) {
  activeId = id;
  emit();
}

export function say(text: string, mode: Mode, ctx: Context): Conversation {
  const cur = convs.find((c) => c.id === activeId) ?? newConversation(mode, ctx.now);
  const next = respond(cur, text, mode, ctx);
  put(next);
  return next;
}

/**
 * Khaneil's words, then, when the word rules matched no department work, Atlas's AI reading of them
 * (Claude through the site, hosted web page only). The question stays if the reading fails.
 */
export async function sayAndRead(text: string, mode: Mode, ctx: Context, read: (objective: string) => Promise<string[] | null>): Promise<Conversation> {
  const said = say(text, mode, ctx);
  if (!needsReading(said)) return said;
  const work = await read(said.slots.objective).catch(() => null);
  const cur = convs.find((c) => c.id === said.id);
  // Only if nothing else was said meanwhile.
  if (!work?.length || !cur || cur.turns.length !== said.turns.length) return cur ?? said;
  const next = applyReading(cur, work, { ...ctx, now: Date.now() });
  if (next !== cur) put(next);
  return next;
}

/** For tests. */
export function resetConversations() {
  convs = [];
  activeId = null;
  emit();
}

/**
 * Khaneil pressed Send. The engine plans the same objective again with the same deterministic
 * planner, refuses anything outside its own rules, and files the mission approval. Atlas never
 * approves on Khaneil's behalf.
 */
export async function sendDraft(c: Conversation, link: { goalCode: string } | { noGoalReason: string } | null, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; message: string; mission?: MissionView }> {
  const d = c.draft;
  if (!d) return { ok: false, message: "There's no plan to send." };
  if (c.missionId) return { ok: false, message: "This conversation already sent its mission." };
  if (!canRunMissions()) return { ok: false, message: "This copy of Atlas can draft plans but not send them: the missions engine only runs on the hosted Atlas web page." };
  // The level is read again from the settings Khaneil set, never from the draft.
  const level = AUTONOMY[currentAutonomy().level];
  if (!level.canSend || (d.mode === "live" && !level.canLive)) return { ok: false, message: `Autonomy is ${level.label}; raise it to send this.` };
  if (!d.check.ok) return { ok: false, message: d.check.reasons.join(" ") };
  if (!link) return { ok: false, message: "Pick the goal this mission serves, or say why it serves none." };
  try {
    const res = await fetcher("/api/missions/missions", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(missionBody(d, level.engine, link)),
      signal: AbortSignal.timeout(30_000),
    });
    const body = ((await res.json().catch(() => null)) ?? {}) as { mission?: MissionView; message?: string };
    if (!res.ok || !body.mission) return { ok: false, message: body.message ?? `The site answered ${res.status}.` };
    put(markSent(c, body.mission.id, new Date().toISOString()));
    return { ok: true, message: `Mission ${body.mission.code} created. Approve it below or in the Task Center to start.`, mission: body.mission };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
