import type { IdentityStatus } from "../registry/agentStatus";
import type { TaskStatus } from "../tasks/types";
import { TASK_STATUSES } from "../tasks/types";
import type { MeetingWall } from "../intelligenceCore/smartBuilding";

/**
 * The Strategy Center's business intelligence wall: what it shows, worked out from Atlas's own live data (the
 * Command Center mission's n8n status, the Task Center's tasks and the agent registry's statuses), and how it is
 * drawn onto a canvas that lights the wall in 3D. Nothing here is invented: a number the app doesn't have shows
 * as "Not connected" rather than a placeholder figure. Read-only; actions open the existing tabs.
 */
export type WallTab = "overview" | "tasks" | "agents" | "mission" | "meeting";
export const WALL_TABS: { tab: WallTab; label: string }[] = [
  { tab: "overview", label: "Overview" },
  { tab: "tasks", label: "Task Center" },
  { tab: "agents", label: "Agents" },
  { tab: "mission", label: "Mission" },
  { tab: "meeting", label: "Meeting" },
];

export interface WallInput {
  mission: { name: string; status: string; statusLabel: string; lastRun: string | null } | null;
  tasks: readonly { title: string; status: TaskStatus; agentName?: string; createdAt: string }[];
  statuses: readonly IdentityStatus[];
  seated: number;
  asOf: string;
  /** Phase 5: the Strategy Center's current meeting (smartBuilding.ts meetingWall), null when none. */
  meeting?: MeetingWall | null;
}

export interface WallData {
  kpis: { label: string; value: string; tone: "good" | "warn" | "bad" | "muted" }[];
  taskBars: { label: string; value: number }[];
  agentRing: { label: string; value: number; color: string }[];
  recent: { title: string; status: string; who: string }[];
  mission: WallInput["mission"];
  meeting: MeetingWall | null;
  seated: number;
  asOf: string;
}

const TASK_LABEL: Record<TaskStatus, string> = { queued: "Queued", running: "Running", blocked: "Blocked", awaiting_approval: "Awaiting approval", completed: "Completed", failed: "Failed", cancelled: "Cancelled" };
const AGENT_GROUPS: { label: string; color: string; of: IdentityStatus[] }[] = [
  { label: "Working", color: "#7fd1a8", of: ["working", "queued"] },
  { label: "Ready", color: "#d9b26a", of: ["ready", "completed"] },
  { label: "Needs attention", color: "#e0796b", of: ["failed", "waiting", "stale"] },
  { label: "Off or unknown", color: "#6f7a86", of: ["off", "unknown", "cancelled"] },
];

/** The wall's numbers from live inputs. Pure. */
export function wallModel(input: WallInput): WallData {
  const count = (s: TaskStatus) => input.tasks.filter((t) => t.status === s).length;
  const open = input.tasks.filter((t) => !["completed", "cancelled"].includes(t.status)).length;
  const attention = input.statuses.filter((s) => s === "failed" || s === "waiting" || s === "stale").length;
  return {
    kpis: [
      { label: "Open tasks", value: String(open), tone: open ? "warn" : "good" },
      { label: "Awaiting approval", value: String(count("awaiting_approval")), tone: count("awaiting_approval") ? "warn" : "muted" },
      { label: "Agents needing attention", value: String(attention), tone: attention ? "bad" : "good" },
      { label: "Mission", value: input.mission ? input.mission.statusLabel : "Not connected", tone: !input.mission ? "muted" : input.mission.status === "failing" ? "bad" : input.mission.status === "active" || input.mission.status === "running" ? "good" : "warn" },
    ],
    taskBars: TASK_STATUSES.map((s) => ({ label: TASK_LABEL[s], value: count(s) })),
    agentRing: AGENT_GROUPS.map((g) => ({ label: g.label, color: g.color, value: input.statuses.filter((s) => g.of.includes(s)).length })),
    recent: [...input.tasks].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5).map((t) => ({ title: t.title, status: TASK_LABEL[t.status], who: t.agentName ?? "Unassigned" })),
    mission: input.mission,
    meeting: input.meeting ?? null,
    seated: input.seated,
    asOf: input.asOf,
  };
}

const TONE = { good: "#7fd1a8", warn: "#e8c06f", bad: "#e0796b", muted: "#9aa4ae" } as const;

/** Draws the wall: a dark glass dashboard in Atlas's green and gold, sized to the canvas. */
export function drawWall(ctx: CanvasRenderingContext2D, w: number, h: number, d: WallData, tab: WallTab) {
  const u = w / 1600;
  const font = (px: number, weight = 500) => `${weight} ${Math.round(px * u)}px -apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif`;
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#0d1a1c"); bg.addColorStop(1, "#0a1220");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#c9a35a"; ctx.font = font(26, 600); ctx.textBaseline = "top";
  ctx.fillText("ATLAS STRATEGY CENTER", 48 * u, 36 * u);
  ctx.fillStyle = "#e9eef0"; ctx.font = font(44, 600);
  ctx.fillText(WALL_TABS.find((t) => t.tab === tab)!.label, 48 * u, 72 * u);
  ctx.fillStyle = "#8d9aa3"; ctx.font = font(20);
  ctx.textAlign = "right"; ctx.fillText(`Live from Atlas · ${d.asOf}`, w - 48 * u, 44 * u); ctx.textAlign = "left";
  // Tabs strip
  WALL_TABS.forEach((t, i) => {
    const x = w - 48 * u - (WALL_TABS.length - i) * 170 * u, y = 86 * u;
    ctx.fillStyle = t.tab === tab ? "rgba(201,163,90,0.22)" : "rgba(255,255,255,0.05)";
    roundRect(ctx, x, y, 158 * u, 40 * u, 8 * u); ctx.fill();
    ctx.fillStyle = t.tab === tab ? "#f1d9a6" : "#9aa4ae"; ctx.font = font(18, 600);
    ctx.fillText(t.label, x + 16 * u, y + 11 * u);
  });
  const top = 160 * u;
  const card = (x: number, y: number, cw: number, ch: number) => { ctx.fillStyle = "rgba(255,255,255,0.045)"; roundRect(ctx, x, y, cw, ch, 14 * u); ctx.fill(); ctx.strokeStyle = "rgba(201,163,90,0.18)"; ctx.lineWidth = 1.5 * u; ctx.stroke(); };
  // KPI row
  const kw = (w - 96 * u - 3 * 24 * u) / 4;
  d.kpis.forEach((k, i) => {
    const x = 48 * u + i * (kw + 24 * u);
    card(x, top, kw, 150 * u);
    ctx.fillStyle = "#9aa4ae"; ctx.font = font(19, 500); ctx.fillText(k.label.toUpperCase(), x + 24 * u, top + 24 * u);
    ctx.fillStyle = TONE[k.tone]; ctx.font = font(k.value.length > 6 ? 38 : 60, 650); ctx.fillText(k.value, x + 24 * u, top + 62 * u);
  });
  const y2 = top + 180 * u, ch = h - y2 - 48 * u;
  const leftW = (w - 96 * u - 24 * u) * 0.58, rightX = 48 * u + leftW + 24 * u, rightW = w - rightX - 48 * u;
  card(48 * u, y2, leftW, ch); card(rightX, y2, rightW, ch);
  if (tab === "agents" || tab === "overview") ring(ctx, rightX, y2, rightW, ch, d, u, font);
  if (tab === "tasks" || tab === "overview") bars(ctx, 48 * u, y2, leftW, ch, d, u, font);
  if (tab === "agents") list(ctx, 48 * u, y2, leftW, ch, [`${d.seated} agents seated at this table`, ...d.agentRing.map((g) => `${g.label}: ${g.value}`)], "Agent registry", u, font);
  if (tab === "tasks") list(ctx, rightX, y2, rightW, ch, d.recent.length ? d.recent.map((r) => `${r.title} · ${r.status} · ${r.who}`) : ["No tasks in the Task Center yet"], "Latest tasks", u, font);
  if (tab === "mission") {
    const m = d.mission;
    list(ctx, 48 * u, y2, leftW, ch, m ? [m.name, `Status: ${m.statusLabel}`, m.lastRun ? `Last run ${m.lastRun}` : "No run yet"] : ["n8n is not connected on this device"], "Command Center mission", u, font);
    list(ctx, rightX, y2, rightW, ch, d.recent.length ? d.recent.map((r) => `${r.title} · ${r.status}`) : ["No tasks yet"], "Latest tasks", u, font);
  }
  if (tab === "meeting") {
    const m = d.meeting;
    list(ctx, 48 * u, y2, leftW, ch, m ? [m.title, m.status, ...m.agenda] : ["No meeting yet. Start one from the Intelligence Core's Meetings section."], "Meeting agenda", u, font);
    list(ctx, rightX, y2, rightW, ch, m ? [...m.findings, `Spent ${m.budget}`] : ["Findings appear here as agents hand them in"], "Findings", u, font);
  }
}

function bars(ctx: CanvasRenderingContext2D, x: number, y: number, cw: number, ch: number, d: WallData, u: number, font: (px: number, w?: number) => string) {
  ctx.fillStyle = "#e9eef0"; ctx.font = font(24, 600); ctx.fillText("Tasks by status", x + 28 * u, y + 24 * u);
  const max = Math.max(1, ...d.taskBars.map((b) => b.value)), n = d.taskBars.length;
  const bx = x + 40 * u, by = y + ch - 70 * u, bw = (cw - 80 * u) / n, bh = ch - 160 * u;
  ctx.strokeStyle = "rgba(255,255,255,0.08)"; ctx.lineWidth = u;
  for (let k = 0; k <= 4; k++) { const ly = by - (bh * k) / 4; ctx.beginPath(); ctx.moveTo(bx, ly); ctx.lineTo(bx + bw * n, ly); ctx.stroke(); }
  d.taskBars.forEach((b, i) => {
    const hgt = (b.value / max) * bh, cx = bx + i * bw + bw * 0.2;
    const g = ctx.createLinearGradient(0, by - hgt, 0, by); g.addColorStop(0, "#e2c27f"); g.addColorStop(1, "#7a9d86");
    ctx.fillStyle = g; roundRect(ctx, cx, by - Math.max(hgt, 2 * u), bw * 0.6, Math.max(hgt, 2 * u), 6 * u); ctx.fill();
    ctx.fillStyle = "#e9eef0"; ctx.font = font(20, 600); ctx.textAlign = "center"; ctx.fillText(String(b.value), cx + bw * 0.3, by - hgt - 30 * u);
    ctx.fillStyle = "#9aa4ae"; ctx.font = font(15); ctx.fillText(b.label, cx + bw * 0.3, by + 14 * u); ctx.textAlign = "left";
  });
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, cw: number, ch: number, d: WallData, u: number, font: (px: number, w?: number) => string) {
  ctx.fillStyle = "#e9eef0"; ctx.font = font(24, 600); ctx.fillText("Agents", x + 28 * u, y + 24 * u);
  const total = d.agentRing.reduce((n, g) => n + g.value, 0);
  const r = Math.min(cw * 0.28, ch * 0.32), cx = x + cw * 0.34, cy = y + ch * 0.55;
  let a = -Math.PI / 2;
  ctx.lineWidth = r * 0.32;
  if (!total) { ctx.strokeStyle = "rgba(255,255,255,0.1)"; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
  for (const g of d.agentRing) {
    if (!g.value) continue;
    const span = (g.value / total) * Math.PI * 2;
    ctx.strokeStyle = g.color; ctx.beginPath(); ctx.arc(cx, cy, r, a + 0.02, a + span - 0.02); ctx.stroke(); a += span;
  }
  ctx.fillStyle = "#e9eef0"; ctx.font = font(48, 650); ctx.textAlign = "center"; ctx.fillText(String(total), cx, cy - 30 * u);
  ctx.fillStyle = "#9aa4ae"; ctx.font = font(16); ctx.fillText("agents", cx, cy + 22 * u); ctx.textAlign = "left";
  d.agentRing.forEach((g, i) => {
    const ly = y + ch * 0.32 + i * 46 * u, lx = x + cw * 0.66;
    ctx.fillStyle = g.color; roundRect(ctx, lx, ly, 18 * u, 18 * u, 4 * u); ctx.fill();
    ctx.fillStyle = "#cfd6db"; ctx.font = font(18); ctx.fillText(`${g.label}  ${g.value}`, lx + 30 * u, ly);
  });
}

function list(ctx: CanvasRenderingContext2D, x: number, y: number, cw: number, ch: number, rows: string[], title: string, u: number, font: (px: number, w?: number) => string) {
  ctx.fillStyle = "rgba(10,18,26,0.92)"; roundRect(ctx, x + 2, y + 2, cw - 4, ch - 4, 14 * u); ctx.fill();
  ctx.fillStyle = "#e9eef0"; ctx.font = font(24, 600); ctx.fillText(title, x + 28 * u, y + 24 * u);
  ctx.font = font(20);
  rows.slice(0, 7).forEach((r, i) => {
    ctx.fillStyle = i % 2 ? "#aeb8bf" : "#d5dce0";
    ctx.fillText(clip(ctx, r, cw - 56 * u), x + 28 * u, y + (80 + i * 44) * u);
  });
}

function clip(ctx: CanvasRenderingContext2D, s: string, max: number) {
  if (ctx.measureText(s).width <= max) return s;
  while (s.length > 1 && ctx.measureText(s + "…").width > max) s = s.slice(0, -1);
  return s + "…";
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
