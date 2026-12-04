// Isometric drawing pieces for the 2D map: boxes, trees, labels, nameplates. Moved out of Map.tsx.
import { SYMBOLS } from "../map3d/symbols";
import { projectRepositories } from "../../catalog/projects";
import { type Status } from "../../catalog/types";
import { type IconName } from "../../components/Icon";
import { hash, iso, type District, type Park } from "../mapLayout";
import { measure, SANS, SERIF, wrap } from "../mapText";

export type Pt = { x: number; y: number };
export type Cam = { x: number; y: number; k: number };
export const pts = (p: Pt[]) => p.map((q) => `${q.x},${q.y}`).join(" ");
export const up = (p: Pt, h: number) => ({ x: p.x, y: p.y - h });

export function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

export type Kind = "house" | "tower" | "plain";

/** A point on a wall face: u runs along the bottom edge from a to b, v is height above the ground. */
export const onFace = (a: Pt, b: Pt, u: number, v: number) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u - v });
export const quad = (a: Pt, b: Pt, u0: number, u1: number, v0: number, v1: number) => pts([onFace(a, b, u0, v0), onFace(a, b, u1, v0), onFace(a, b, u1, v1), onFace(a, b, u0, v1)]);

export function Box({ id, gx, gy, w, h, wall, roof, kind = "plain", onClick, onEnter, onLeave, selected, hovered, windows, worker }: {
  id: string; gx: number; gy: number; w: number; h: number; wall: string; roof: string; worker?: "agent" | "automation"; kind?: Kind; selected?: boolean; hovered?: boolean; windows?: boolean;
  onClick?: () => void; onEnter?: (e: React.MouseEvent) => void; onLeave?: () => void;
}) {
  const A = iso(gx, gy + w), B = iso(gx + w, gy + w), C = iso(gx + w, gy), D = iso(gx, gy);
  const base = iso(gx + w / 2, gy + w / 2);
  const front = shade(wall, 0.97);
  const side = shade(wall, 0.8);
  const edge = selected ? "#c9a35a" : hovered ? "#fffbe9" : "rgba(255,255,255,0.45)";
  const edgeW = selected ? 3 : hovered ? 2 : 1;
  const faceLen = Math.hypot(B.x - A.x, B.y - A.y);

  // Lit and unlit windows, decided per building so they do not flicker between renders.
  const lit = (i: number) => hash(`${id}:${i}`) > 0.55;
  // Towers keep their ground floor for the entrance.
  const firstRow = kind === "tower" ? 26 : 10;
  const windowRows = (a: Pt, b: Pt, face: string) => {
    if (!windows) return null;
    const rows = Math.max(1, Math.floor((h - firstRow - 4) / 13));
    const cols = Math.max(1, Math.floor(faceLen / 18));
    const out: React.ReactNode[] = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const u0 = (c + 0.25) / cols;
        const u1 = (c + 0.75) / cols;
        const v0 = firstRow + r * 13;
        out.push(<polygon key={`${face}${r}:${c}`} points={quad(a, b, u0, u1, v0, v0 + 7)} fill={lit(r * 31 + c + (face === "s" ? 500 : 0)) ? "#f6dc8f" : "rgba(52,74,62,0.55)"} />);
      }
    return out;
  };
  // Darker band where the walls meet the ground, so buildings sit on the grass instead of floating.
  const footing = (
    <>
      <polygon points={quad(A, B, 0, 1, 0, 4)} fill="rgba(40,52,32,0.16)" />
      <polygon points={quad(B, C, 0, 1, 0, 4)} fill="rgba(40,52,32,0.24)" />
    </>
  );

  let body: React.ReactNode;
  if (kind === "house") {
    // Gable or hip roof, chosen per agent so a street of houses is not a row of copies.
    const rh = Math.max(10, w * 13);
    const o = 0.1;
    const hip = hash(`${id}:roof`) > 0.5;
    const tA = up(iso(gx - o, gy + w + o), h), tB = up(iso(gx + w + o, gy + w + o), h), tC = up(iso(gx + w + o, gy - o), h), tD = up(iso(gx - o, gy - o), h);
    const ri = hip ? w * 0.3 : -o;
    const m1 = up(iso(gx + ri, gy + w / 2), h + rh), m2 = up(iso(gx + w - ri, gy + w / 2), h + rh);
    const g1 = up(B, h), g2 = up(C, h), gm = up(iso(gx + w, gy + w / 2), h + rh);
    // A chimney on the front slope of gabled houses.
    const cs = w * 0.13, cx = gx + w * 0.22, cy = gy + w * 0.62;
    const cv0 = h + rh * 0.45, cv1 = h + rh + 4;
    const ch = [iso(cx, cy + cs), iso(cx + cs, cy + cs), iso(cx + cs, cy)];
    body = (
      <>
        <polygon points={pts([A, B, up(B, h), up(A, h)])} fill={front} />
        <polygon points={pts([B, C, up(C, h), up(B, h)])} fill={side} />
        {footing}
        {!hip && <polygon points={pts([g1, g2, gm])} fill={side} />}
        <polygon points={quad(A, B, 0.42, 0.6, 0, Math.min(h - 4, 14))} fill="#5d4a36" />
        <polygon points={quad(A, B, 0.38, 0.64, Math.min(h - 4, 14), Math.min(h - 4, 14) + 2.5)} fill={shade(roof, 0.85)} />
        {windows && (
          <g stroke="#fffaf0" strokeWidth={0.8}>
            <polygon points={quad(A, B, 0.12, 0.3, h * 0.45, h * 0.45 + 8)} fill={lit(1) ? "#f6dc8f" : "#7d9488"} />
            <polygon points={quad(A, B, 0.72, 0.9, h * 0.45, h * 0.45 + 8)} fill={lit(2) ? "#f6dc8f" : "#7d9488"} />
            <polygon points={quad(B, C, 0.35, 0.65, h * 0.45, h * 0.45 + 8)} fill={lit(3) ? "#f6dc8f" : "#7d9488"} />
          </g>
        )}
        <polygon points={pts([tD, tC, m2, m1])} fill={shade(roof, 0.78)} />
        {hip && <polygon points={pts([tB, tC, m2])} fill={shade(roof, 0.68)} />}
        <polygon points={pts([tA, tB, m2, m1])} fill={roof} stroke={edge} strokeWidth={edgeW} strokeLinejoin="round" />
        <line x1={tA.x} y1={tA.y} x2={tB.x} y2={tB.y} stroke={shade(roof, 0.6)} strokeWidth={2} strokeLinecap="round" />
        <line x1={m1.x} y1={m1.y} x2={m2.x} y2={m2.y} stroke={shade(roof, 1.25)} strokeWidth={1.5} />
        {!hip && (
          <>
            <polygon points={pts([up(ch[0], cv0), up(ch[1], cv0), up(ch[1], cv1), up(ch[0], cv1)])} fill="#b9a487" />
            <polygon points={pts([up(ch[1], cv0), up(ch[2], cv0), up(ch[2], cv1), up(ch[1], cv1)])} fill="#9a856a" />
            <polygon points={pts([up(ch[0], cv1), up(ch[1], cv1), up(ch[2], cv1), up(iso(cx, cy), cv1)])} fill="#6b5a48" />
          </>
        )}
      </>
    );
  } else {
    const top = [up(D, h), up(C, h), up(B, h), up(A, h)];
    const inset = (p: Pt, f: number) => ({ x: base.x + (p.x - base.x) * f, y: base.y - h + (p.y - (base.y - h)) * f });
    const mast = up(inset(top[0], 0.5), 9);
    body = (
      <>
        <polygon points={pts([A, B, up(B, h), up(A, h)])} fill={front} />
        <polygon points={pts([B, C, up(C, h), up(B, h)])} fill={side} />
        {kind === "tower" && <polygon points={quad(A, B, 0, 1, 0, 6)} fill={shade(wall, 0.85)} />}
        {kind === "tower" && <polygon points={quad(B, C, 0, 1, 0, 6)} fill={shade(wall, 0.7)} />}
        {footing}
        {windowRows(A, B, "f")}
        {windowRows(B, C, "s")}
        {kind === "tower" && (
          <>
            {/* Lit glass entrance under a small canopy. */}
            <polygon points={quad(A, B, 0.37, 0.63, 0, 17)} fill="#2f4535" />
            <polygon points={quad(A, B, 0.41, 0.59, 0, 14)} fill="#f3dc95" opacity={0.9} />
            <polygon points={quad(A, B, 0.32, 0.68, 17, 20)} fill={shade(roof, 1.15)} />
            <line x1={B.x} y1={B.y - 6} x2={B.x} y2={B.y - h} stroke="rgba(255,255,255,0.55)" strokeWidth={1.2} />
          </>
        )}
        <polygon points={pts(top)} fill={roof} stroke={edge} strokeWidth={edgeW} />
        {kind === "tower" && (
          <>
            <polygon points={pts(top.map((p) => inset(p, 0.78)))} fill={shade(roof, 0.82)} />
            <polygon points={pts(top.map((p) => up(inset(p, 0.3), 9)))} fill={shade(roof, 1.2)} />
            <polygon points={pts([up(inset(top[3], 0.3), 0), up(inset(top[2], 0.3), 0), up(inset(top[2], 0.3), 9), up(inset(top[3], 0.3), 9)])} fill={shade(wall, 0.9)} />
            <polygon points={pts([up(inset(top[2], 0.3), 0), up(inset(top[1], 0.3), 0), up(inset(top[1], 0.3), 9), up(inset(top[2], 0.3), 9)])} fill={shade(wall, 0.75)} />
            {hash(`${id}:mast`) > 0.4 && (
              <>
                <line x1={mast.x} y1={mast.y} x2={mast.x} y2={mast.y - 16} stroke="#46584b" strokeWidth={1.5} />
                <circle cx={mast.x} cy={mast.y - 16} r={2} fill="#e2c27a" />
              </>
            )}
          </>
        )}
      </>
    );
  }

  return (
    <g onClick={onClick} onMouseEnter={onEnter} onMouseLeave={onLeave} style={{ cursor: onClick ? "pointer" : undefined }}>
      <polygon points={pts([B, C, { x: C.x + w * 22, y: C.y + w * 4 }, { x: B.x + w * 22, y: B.y + w * 4 }])} fill="rgba(36,58,30,0.16)" />
      {(selected || hovered) && <ellipse className={selected ? "sel-glow" : "hover-glow"} cx={base.x} cy={base.y} rx={w * 62 + 18} ry={w * 31 + 9} />}
      {selected && <ellipse className="sel-ring" cx={base.x} cy={base.y} rx={w * 48 + 10} ry={w * 24 + 5} />}
      <g className={`bldg ${hovered ? "hover" : ""} ${selected ? "selected" : ""}`}>{body}</g>
      {worker && <g transform={`translate(${base.x - 9},${base.y - h - 21})`} pointerEvents="none"><rect width={18} height={18} rx={worker === "agent" ? 4 : 9} fill="#263c32" stroke="#c7d0bd"/><g transform="translate(2,2) scale(.58)" fill="none" stroke="#eff0df" strokeWidth={1.7}>{SYMBOLS[worker].stroke.map(d => <path key={d} d={d}/>)}</g></g>}
    </g>
  );
}

/** Round, conifer or (rarely) blossom tree, picked from its position so the choice is stable. */
export function Tree({ gx, gy, r: r0 }: { gx: number; gy: number; r: number }) {
  const p = iso(gx, gy);
  const r = r0 * 1.35;
  const t = 6 + r * 0.5;
  const pick = hash(`${gx.toFixed(2)}:${gy.toFixed(2)}`);
  if (pick < 0.24) {
    const hh = r * 2.6;
    return (
      <g>
        <ellipse cx={p.x + r * 0.5} cy={p.y} rx={r * 0.9} ry={r * 0.36} fill="rgba(30,52,26,0.2)" />
        <rect x={p.x - 1.5} y={p.y - 6} width={3} height={6} fill="#6b523a" />
        <polygon points={pts([{ x: p.x - r * 0.95, y: p.y - 5 }, { x: p.x + r * 0.95, y: p.y - 5 }, { x: p.x, y: p.y - 5 - hh * 0.62 }])} fill="#3f6b3f" />
        <polygon points={pts([{ x: p.x - r * 0.75, y: p.y - 5 - hh * 0.32 }, { x: p.x + r * 0.75, y: p.y - 5 - hh * 0.32 }, { x: p.x, y: p.y - 5 - hh }])} fill="#55834c" />
        <polygon points={pts([{ x: p.x, y: p.y - 5 - hh }, { x: p.x + r * 0.75, y: p.y - 5 - hh * 0.32 }, { x: p.x, y: p.y - 5 - hh * 0.32 }])} fill="rgba(20,40,20,0.18)" />
      </g>
    );
  }
  const blossom = pick > 0.95;
  return (
    <g>
      <ellipse cx={p.x + r * 0.5} cy={p.y} rx={r * 1.05} ry={r * 0.42} fill="rgba(30,52,26,0.2)" />
      <rect x={p.x - 1.8} y={p.y - t} width={3.6} height={t} rx={1} fill="#7a5f42" />
      <circle cx={p.x} cy={p.y - t - r * 0.6} r={r} fill={blossom ? "#c99aa4" : "url(#tree-dark)"} />
      <circle cx={p.x - r * 0.42} cy={p.y - t - r * 0.95} r={r * 0.62} fill={blossom ? "#e0b7bf" : "url(#tree-mid)"} />
      <circle cx={p.x + r * 0.32} cy={p.y - t - r * 1.2} r={r * 0.55} fill={blossom ? "#efd3d7" : "url(#tree-light)"} />
    </g>
  );
}

export function Bush({ gx, gy, r }: { gx: number; gy: number; r: number }) {
  const p = iso(gx, gy);
  // Every third bush flowers in cream and gold.
  const flowers = hash(`${gx.toFixed(2)}:${gy.toFixed(2)}:f`) > 0.66;
  return (
    <g>
      <ellipse cx={p.x} cy={p.y - r * 0.4} rx={r * 1.3} ry={r * 0.8} fill="#5f8b44" />
      <ellipse cx={p.x - r * 0.3} cy={p.y - r * 0.7} rx={r * 0.7} ry={r * 0.5} fill="#86b25f" />
      {flowers && (
        <>
          <circle cx={p.x - r * 0.6} cy={p.y - r * 0.6} r={1.6} fill="#f6efd8" />
          <circle cx={p.x + r * 0.2} cy={p.y - r * 0.9} r={1.6} fill="#e9c97a" />
          <circle cx={p.x + r * 0.7} cy={p.y - r * 0.4} r={1.6} fill="#f6efd8" />
        </>
      )}
    </g>
  );
}

/** Gradients and the glow filter shared by every district. */
export function MapDefs() {
  return (
    <defs>
      <linearGradient id="grass" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#b9d38c" />
        <stop offset="1" stopColor="#97bd6b" />
      </linearGradient>
      <linearGradient id="grass-hot" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#c8dd97" />
        <stop offset="1" stopColor="#a4c776" />
      </linearGradient>
      <linearGradient id="soil-l" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#7aa356" />
        <stop offset="0.22" stopColor="#7aa356" />
        <stop offset="0.24" stopColor="#8f7151" />
        <stop offset="1" stopColor="#6e563d" />
      </linearGradient>
      <linearGradient id="soil-r" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#668e45" />
        <stop offset="0.22" stopColor="#668e45" />
        <stop offset="0.24" stopColor="#755b41" />
        <stop offset="1" stopColor="#5a4632" />
      </linearGradient>
      <radialGradient id="tree-dark" cx="0.4" cy="0.35" r="0.75">
        <stop offset="0" stopColor="#6e9d4a" />
        <stop offset="1" stopColor="#3f6b33" />
      </radialGradient>
      <radialGradient id="tree-mid" cx="0.4" cy="0.35" r="0.75">
        <stop offset="0" stopColor="#8fbb5e" />
        <stop offset="1" stopColor="#5a8a40" />
      </radialGradient>
      <radialGradient id="tree-light" cx="0.4" cy="0.3" r="0.75">
        <stop offset="0" stopColor="#b5d77a" />
        <stop offset="1" stopColor="#77a64f" />
      </radialGradient>
      <radialGradient id="aura" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#fbe7a6" stopOpacity="0.95" />
        <stop offset="0.55" stopColor="#efd48a" stopOpacity="0.4" />
        <stop offset="1" stopColor="#e9cf86" stopOpacity="0" />
      </radialGradient>
      <pattern id="grass-tex" width="26" height="13" patternUnits="userSpaceOnUse">
        <path d="M4 9 l1 -3 M6.5 9 l-0.8 -2.6 M17 3.5 l1 -3 M19.5 3.5 l-0.8 -2.4" stroke="rgba(62,100,44,0.28)" strokeWidth="1" strokeLinecap="round" />
        <circle cx="11" cy="11" r="0.9" fill="rgba(255,255,235,0.35)" />
      </pattern>
    </defs>
  );
}

export const PILL_FONT = 12;
export const pillWidth = (text: string) => Math.max(40, measure(text, PILL_FONT, SANS, 500) + 20);
export const PILL_H = 22;

export function Label({ x, y, text, tone, onClick, scale = 1, state = "idle" }: { x: number; y: number; text: string; tone: "dark" | "light" | "gold"; onClick?: () => void; scale?: number; state?: "idle" | "hover" | "selected" }) {
  const w = pillWidth(text);
  const fill = tone === "dark" ? "#1d2b22" : tone === "gold" ? "#6e5323" : "#f6f5ec";
  const color = tone === "light" ? "#1d2620" : "#f1f2ea";
  const stroke = state !== "idle" || tone === "gold" ? "#c9a35a" : tone === "dark" ? "rgba(201,163,90,0.35)" : "rgba(29,43,34,0.16)";
  return (
    <g className={`map-label ${state}`} transform={`translate(${x},${y}) scale(${scale})`} onClick={onClick} style={{ cursor: onClick ? "pointer" : undefined }}>
      <g className="lift">
        <rect x={-w / 2} y={-PILL_H / 2 + 2} width={w} height={PILL_H} rx={PILL_H / 2} fill="rgba(22,33,26,0.16)" />
        <rect className="plate" x={-w / 2} y={-PILL_H / 2} width={w} height={PILL_H} rx={PILL_H / 2} fill={fill} stroke={stroke} strokeWidth={state === "selected" ? 2 : 1} />
        <text textAnchor="middle" y={4.2} fontSize={PILL_FONT} fontWeight={500} fill={color} fontFamily={SANS}>
          {text}
        </text>
      </g>
    </g>
  );
}

export const STATUS_DOT: Record<Status, string> = { active: "#7fbf7a", idle: "#a9b4a0", paused: "#c4b07c", attention: "#e2b55a", retired: "#7d857a" };
export const TITLE_FONT = 14;
export const TITLE_LINE = 17;
export const TITLE_MAX = 190;

export interface Plaque {
  lines: string[];
  sub: string;
  w: number;
  /** Height of the plate, not counting the pointer below it. */
  h: number;
}

export const plaques = new Map<string, Plaque>();
/** Plaque geometry, cached because labels are re-placed on every hover. */
export function plaque(name: string, sub: string): Plaque {
  const key = `${name}\n${sub}`;
  const hit = plaques.get(key);
  if (hit) return hit;
  const p = measurePlaque(name, sub);
  plaques.set(key, p);
  return p;
}

export function measurePlaque(name: string, sub: string): Plaque {
  const lines = wrap(name, TITLE_FONT, SERIF, TITLE_MAX);
  const titleW = Math.max(...lines.map((l) => measure(l, TITLE_FONT, SERIF)));
  const subW = measure(sub, 10.5, SANS) + 14;
  return { lines, sub, w: Math.max(titleW, subW) + 26, h: lines.length * TITLE_LINE + 26 };
}

/** Compact plaque above a repository tower: full project name, then a status dot and agent count. The pointer tip sits at (x, y). */
export function DistrictLabel({ x, y, p, status, state, onClick, onEnter, onLeave, scale }: {
  x: number; y: number; p: Plaque; status: Status; state: "idle" | "hover" | "selected"; onClick: () => void; onEnter: () => void; onLeave: () => void; scale: number;
}) {
  const y0 = -7 - p.h;
  const subW = measure(p.sub, 10.5, SANS);
  const subY = y0 + 8 + p.lines.length * TITLE_LINE + 9;
  return (
    <g className={`map-label plaque ${state}`} transform={`translate(${x},${y}) scale(${scale})`} onClick={onClick} onMouseEnter={onEnter} onMouseLeave={onLeave} style={{ cursor: "pointer" }}>
      <g className="lift">
        <rect x={-p.w / 2 + 1} y={y0 + 3} width={p.w} height={p.h} rx={9} fill="rgba(22,33,26,0.22)" />
        <path className="plate" d={`M-6 -8 L0 0 L6 -8 Z`} fill="#1d2b22" />
        <rect className="plate" x={-p.w / 2} y={y0} width={p.w} height={p.h} rx={9} fill="#1d2b22" stroke={state === "idle" ? "rgba(201,163,90,0.3)" : "#c9a35a"} strokeWidth={state === "selected" ? 2 : 1} />
        {p.lines.map((l, i) => (
          <text key={i} textAnchor="middle" y={y0 + 21 + i * TITLE_LINE} fontSize={TITLE_FONT} fill="#f1f2ea" fontFamily={SERIF}>
            {l}
          </text>
        ))}
        <circle className={status === "attention" ? "dot-pulse" : undefined} cx={-subW / 2 - 4} cy={subY - 3.5} r={3.2} fill={STATUS_DOT[status]} />
        <text textAnchor="middle" x={5} y={subY} fontSize={10.5} fill={state === "selected" ? "#e2c27a" : "#a9b3a5"} fontFamily={SANS} letterSpacing={0.2}>
          {p.sub}
        </text>
      </g>
    </g>
  );
}

export const STATUS_ICON: Record<Status, IconName> = { active: "play", idle: "circle", paused: "pause", attention: "alert", retired: "close" };
export const short = (s: string, n = 24) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
export const repoShort = (name: string) => name.split("/")[1] ?? name;

/** Where things sit in world space, for camera moves, hit lookups and keyboard navigation. */
export function anchors(districts: District[], parks: Park[]) {
  const m = new Map<string, Pt & { district?: string }>();
  for (const d of districts) {
    const c = iso(d.hq.gx + d.hq.size / 2, d.hq.gy + d.hq.size / 2);
    const hq = { x: c.x, y: c.y - d.hq.height / 2, district: d.project.id };
    m.set(`project:${d.project.id}`, hq);
    for (const name of projectRepositories(d.project)) m.set(`repo:${name}`, hq);
    for (const k of d.kiosks) {
      const point = iso(k.gx + k.size / 2, k.gy + k.size / 2);
      m.set(`service:${d.project.id}:${k.service.id}`, { ...point, district: d.project.id });
    }
    // All workers are inside the project building.
    for (const a of d.crew) m.set(`agent:${a.id}`, hq);
    for (const l of d.lots) {
      const p = iso(l.gx + l.size / 2, l.gy + l.size / 2);
      m.set(`agent:${l.agent.id}`, { x: p.x, y: p.y - l.height / 2, district: d.project.id });
    }
  }
  for (const p of parks) for (const s of p.strays) m.set(`repo:${s.name}`, iso(s.gx + s.size / 2, s.gy + s.size / 2));
  return m;
}
