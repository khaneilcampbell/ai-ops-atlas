import { CC_STYLE } from "./designSystem";

/**
 * What a Mission Control workstation's three monitors show, drawn from live Atlas state only: the agent's name, role
 * and registry status on the left, its open Task Center tasks in the middle, and the tasks it last completed on the
 * right. A desk with no agent stays dark (no invented activity). All desks share one canvas atlas, one tile per desk
 * split into three monitor parts, so the room adds one texture, not sixty.
 */
export interface DeskScreen { name: string; role: string; status: string; statusTone: "ok" | "warn" | "bad" | "idle"; tasks: string[]; done: string[] }

/** One desk's tile: three monitor parts PART wide side by side. */
export const SCREEN_PART = 256;
export const SCREEN_TILE = { w: SCREEN_PART * 3, h: 160, cols: 2 } as const;
export const atlasSize = (n: number) => ({ w: SCREEN_TILE.w * SCREEN_TILE.cols, h: SCREEN_TILE.h * Math.max(1, Math.ceil(n / SCREEN_TILE.cols)) });
/** Monitor `part` (0 left, 1 centre, 2 right) of desk i in the atlas, as uv offset and size (0..1, three.js flipY: v counts from the bottom). */
export function tileUv(i: number, n: number, part: 0 | 1 | 2) {
  const { w, h } = atlasSize(n), col = i % SCREEN_TILE.cols, row = Math.floor(i / SCREEN_TILE.cols);
  const u = (col * SCREEN_TILE.w + part * SCREEN_PART) / w, uw = SCREEN_PART / w;
  const vh = SCREEN_TILE.h / h, v = 1 - (row + 1) * vh;
  return { u, v, uw, vh };
}

const TONE = { ok: "#6fcf8e", warn: "#e3b25a", bad: "#e06a5a", idle: "#8a958f" } as const;

export function drawDeskScreens(ctx: CanvasRenderingContext2D, screens: (DeskScreen | null)[]) {
  const { w, h } = atlasSize(screens.length), T = SCREEN_TILE;
  ctx.fillStyle = "#050607"; ctx.fillRect(0, 0, w, h);
  screens.forEach((s, i) => {
    const x = (i % T.cols) * T.w, y = Math.floor(i / T.cols) * T.h, half = SCREEN_PART;
    if (!s) return;
    for (const k of [0, 1, 2]) {   // every monitor: a dark glass ground with a forest header bar
      const g = ctx.createLinearGradient(0, y, 0, y + T.h); g.addColorStop(0, "#0e1a16"); g.addColorStop(1, "#08100d");
      ctx.fillStyle = g; ctx.fillRect(x + k * half + 3, y + 3, half - 6, T.h - 6);
      ctx.fillStyle = CC_STYLE.forest; ctx.fillRect(x + k * half + 3, y + 3, half - 6, 22);
    }
    ctx.textBaseline = "middle"; ctx.font = "600 12px -apple-system, 'Helvetica Neue', Arial, sans-serif";
    ctx.fillStyle = CC_STYLE.brass; ctx.fillText("ATLAS · AGENT", x + 12, y + 14); ctx.fillText("OPEN TASKS", x + half + 12, y + 14); ctx.fillText("RECENTLY DONE", x + 2 * half + 12, y + 14);
    ctx.fillStyle = "#f2efe6"; ctx.font = "600 22px -apple-system, 'Helvetica Neue', Arial, sans-serif";
    ctx.fillText(clip(ctx, s.name, half - 24), x + 12, y + 50);
    ctx.fillStyle = "#b8c2bc"; ctx.font = "15px -apple-system, 'Helvetica Neue', Arial, sans-serif";
    ctx.fillText(clip(ctx, s.role, half - 24), x + 12, y + 78);
    ctx.fillStyle = TONE[s.statusTone]; ctx.beginPath(); ctx.arc(x + 18, y + 116, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#e9e5da"; ctx.font = "600 15px -apple-system, 'Helvetica Neue', Arial, sans-serif"; ctx.fillText(s.status, x + 32, y + 116);
    ctx.font = "14px -apple-system, 'Helvetica Neue', Arial, sans-serif";
    if (!s.tasks.length) { ctx.fillStyle = "#8a958f"; ctx.fillText("No open tasks", x + half + 12, y + 50); }
    s.tasks.slice(0, 4).forEach((t, j) => { ctx.fillStyle = "#dfe6e1"; ctx.fillText(clip(ctx, `• ${t}`, half - 24), x + half + 12, y + 46 + j * 26); });
    if (!s.done.length) { ctx.fillStyle = "#8a958f"; ctx.fillText("Nothing completed yet", x + 2 * half + 12, y + 50); }
    s.done.slice(0, 4).forEach((t, j) => { ctx.fillStyle = "#c9d6cd"; ctx.fillText(clip(ctx, `✓ ${t}`, half - 24), x + 2 * half + 12, y + 46 + j * 26); });
  });
}

function clip(ctx: CanvasRenderingContext2D, s: string, max: number) {
  if (ctx.measureText(s).width <= max) return s;
  let t = s; while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}
