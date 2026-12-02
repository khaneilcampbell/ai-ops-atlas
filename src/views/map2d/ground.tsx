// The 2D map's ground: meadows, ramps, district ground, parks, neighborhood plates, the project bar. Moved out of Map.tsx.
import { toolWorkflowRoads } from "../toolWorkflowLayout";
import { isAiAgent, residentsLabel } from "../../catalog/roles";
import { type Agent } from "../../catalog/types";
import { Icon } from "../../components/Icon";
import { StatusPill, statusLabel } from "../../components/bits";
import { overallHealth, repoData, repoHealth } from "../../lib/derive";
import { useAtlas } from "../../state";
import { iso, treeSpots, TW, type District, type Neighborhood, type Meadow, type Park, type Walk } from "../mapLayout";
import { SERIF } from "../mapText";
import { projectDisplayName } from "../map3d/businessHqPlan";
import { type Pt, pts, up, Tree, Label, STATUS_ICON, short } from "./shapes";

export const ISLAND = 26;
/** The meadow surface sits this far below the island tops, so islands keep a strip of soil above it. */
export const DROP = 20;
export const PATH_HW = 0.15;
export const RAMP = 0.7;
export const below = (p: Pt, h = DROP) => ({ x: p.x, y: p.y + h });

/** One low landmass under every island in a neighborhood, with stone walkways between the islands. */
export function Meadows({ meadows, walks, visible, texture }: { meadows: Meadow[]; walks: Walk[]; visible: (ox: number, oy: number, w: number, h: number) => boolean; texture: boolean }) {
  const shown = meadows.filter((m) => visible(m.ox, m.oy, m.w, m.h));
  const top = (m: Meadow) => [iso(m.ox, m.oy), iso(m.ox + m.w, m.oy), iso(m.ox + m.w, m.oy + m.h), iso(m.ox, m.oy + m.h)].map((p) => below(p));
  const SOIL = 30;
  return (
    <g pointerEvents="none">
      {/* Sides first, then every top: a side only shows where no neighboring patch covers it, which is the shoreline. */}
      {shown.map((m, i) => {
        const t = top(m);
        return (
          <g key={`s${i}`}>
            <polygon points={pts([t[3], t[2], below(t[2], SOIL), below(t[3], SOIL)])} fill="url(#soil-l)" />
            <polygon points={pts([t[2], t[1], below(t[1], SOIL), below(t[2], SOIL)])} fill="url(#soil-r)" />
          </g>
        );
      })}
      {shown.map((m, i) => (
        <polygon key={`t${i}`} points={pts(top(m))} fill="#9fbd79" stroke="#9fbd79" strokeWidth={1.5} strokeLinejoin="round" />
      ))}
      {texture && shown.map((m, i) => <polygon key={`x${i}`} points={pts(top(m))} fill="url(#grass-tex)" />)}
      {walks.map((w, i) => {
        const along = w.axis === "x";
        const a = along ? { gx: w.a.gx + RAMP, gy: w.a.gy } : { gx: w.a.gx, gy: w.a.gy + RAMP };
        if (!visible(Math.min(a.gx, w.b.gx) - 1, Math.min(a.gy, w.b.gy) - 1, 2 + Math.abs(w.b.gx - a.gx), 2 + Math.abs(w.b.gy - a.gy))) return null;
        const q = along
          ? [iso(a.gx, a.gy - PATH_HW), iso(w.b.gx, a.gy - PATH_HW), iso(w.b.gx, a.gy + PATH_HW), iso(a.gx, a.gy + PATH_HW)]
          : [iso(a.gx - PATH_HW, a.gy), iso(a.gx + PATH_HW, a.gy), iso(a.gx + PATH_HW, w.b.gy), iso(a.gx - PATH_HW, w.b.gy)];
        const mid = iso((a.gx + w.b.gx) / 2, (a.gy + w.b.gy) / 2);
        return (
          <g key={`w${i}`}>
            <polygon points={pts(q.map((p) => below(p, DROP + 2)))} fill="rgba(60,80,45,0.22)" />
            <polygon points={pts(q.map((p) => below(p)))} fill="#ece5cf" stroke="#c8bd9b" strokeWidth={1} strokeLinejoin="round" />
            {/* A lamp post halfway along each walk. */}
            {texture && (
              <g>
                <line x1={mid.x + 14} y1={mid.y + DROP - 2} x2={mid.x + 14} y2={mid.y + DROP - 20} stroke="#3c4c40" strokeWidth={1.4} />
                <circle cx={mid.x + 14} cy={mid.y + DROP - 21} r={2.4} fill="#f3dc95" />
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** Stone steps from an island's edge down to the meadow, on the two faces the viewer can see. */
export function Ramps({ ramps, m }: { ramps?: Walk[]; m: number }) {
  if (!ramps?.length) return null;
  return (
    <g pointerEvents="none">
      {ramps.map((w, i) => {
        const x = w.axis === "x";
        // u runs across the stair, v down it; corners at the island top (v=0) and on the meadow (v=1).
        const at = (u: number, v: number) => {
          const p = x ? iso(w.a.gx + m + v * (RAMP - m), w.a.gy + u) : iso(w.a.gx + u, w.a.gy + m + v * (RAMP - m));
          return below(p, v * DROP);
        };
        const hw = PATH_HW;
        const steps = [0.25, 0.5, 0.75];
        return (
          <g key={i}>
            <polygon points={pts([at(hw, 0), at(hw, 1), below(at(hw, 1), 6), below(at(hw, 0), ISLAND - 2)])} fill="#9b8a6d" />
            <polygon points={pts([at(-hw, 0), at(hw, 0), at(hw, 1), at(-hw, 1)])} fill="#e4dcc4" stroke="#b3a684" strokeWidth={1} strokeLinejoin="round" />
            {steps.map((v) => {
              const p = at(-hw, v), q = at(hw, v);
              return <line key={v} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="#b3a684" strokeWidth={1} />;
            })}
          </g>
        );
      })}
    </g>
  );
}

export function Ground({ d, ramps, focused, hovered, selected, detail, onFocus, onEnter, onLeave }: {
  d: District; ramps?: Walk[]; focused: boolean; hovered: boolean; selected: boolean; detail: boolean; onFocus: () => void; onEnter: () => void; onLeave: () => void;
}) {
  // A raised grass plateau on the meadow: soil on the two visible sides, a contact shadow and a glow when active.
  const m = 0.45;
  const top = [iso(d.ox - m, d.oy - m), iso(d.ox + d.size + m, d.oy - m), iso(d.ox + d.size + m, d.oy + d.size + m), iso(d.ox - m, d.oy + d.size + m)];
  const c = iso(d.ox + d.size / 2, d.oy + d.size / 2);
  const span = (d.size + 2 * m) * TW;
  const lit = selected || hovered || focused;
  return (
    <g onClick={onFocus} onMouseEnter={onEnter} onMouseLeave={onLeave} className={`ground ${hovered ? "hover" : ""}`}>
      <polygon points={pts(top.map((p) => ({ x: p.x + 16, y: p.y + DROP + 4 })))} fill="rgba(38,60,30,0.22)" />
      {lit && <ellipse className={selected ? "district-aura on" : "district-aura"} cx={c.x} cy={c.y} rx={span * 1.15} ry={span * 0.6} fill="url(#aura)" />}
      <polygon points={pts([top[3], top[2], up(top[2], -ISLAND), up(top[3], -ISLAND)])} fill="url(#soil-l)" />
      <polygon points={pts([top[2], top[1], up(top[1], -ISLAND), up(top[2], -ISLAND)])} fill="url(#soil-r)" />
      <polygon
        points={pts(top)}
        fill={lit ? "url(#grass-hot)" : "url(#grass)"}
        stroke={selected || focused ? "#e2c27a" : hovered ? "rgba(246,226,160,0.8)" : "rgba(255,255,255,0.25)"}
        strokeWidth={selected || focused ? 3 : hovered ? 2 : 1}
        strokeLinejoin="round"
      />
      {detail && <polygon points={pts(top)} fill="url(#grass-tex)" pointerEvents="none" />}
      {detail &&
        treeSpots(`${d.project.id}:tuft`, d.ox, d.oy, d.size, Math.round(d.size * 3)).map((t, i) => {
          const q = iso(t.gx, t.gy);
          return <ellipse key={i} cx={q.x} cy={q.y} rx={t.r * 1.4} ry={t.r * 0.5} fill={i % 2 ? "rgba(255,255,230,0.14)" : "rgba(70,110,50,0.14)"} />;
        })}
      <Ramps ramps={ramps} m={m} />
    </g>
  );
}

export function Connections({ d, exits }: { d: District; exits?: { gx: number; gy: number }[] }) {
  // Pale stone paths from the repository HQ to each agent house, and out to the walkways at the island's edge.
  const hc = { gx: d.hq.gx + d.hq.size / 2, gy: d.hq.gy + d.hq.size / 2 };
  const lines = d.lots.map((l) => {
    const lc = { gx: l.gx + l.size / 2, gy: l.gy + l.size / 2 };
    return { id: l.agent.id, p: pts([iso(hc.gx, hc.gy), iso(lc.gx, hc.gy), iso(lc.gx, lc.gy)]) };
  });
  toolWorkflowRoads(d.hq, d.kiosks).forEach((path, i) => lines.push({ id: `tool-flow:${i}`, p: pts(path.map(p => iso(p.gx, p.gy))) }));
  d.kiosks.forEach((k, i) => lines.push({ id: `tool-door:${i}`, p: pts([iso(k.gx+k.size/2,k.gy+k.size), iso(k.gx+k.size/2,k.gy+k.size+0.25)]) }));
  // Clamp to the island top (which overhangs the lot by its margin) so paths meet the steps.
  const m = 0.45;
  const clamp = (v: number, lo: number) => Math.min(lo + d.size + m, Math.max(lo - m, v));
  for (const [i, e] of (exits ?? []).entries()) {
    const ex = { gx: clamp(e.gx, d.ox), gy: clamp(e.gy, d.oy) };
    const onX = e.gx <= d.ox || e.gx >= d.ox + d.size;
    const corner = onX ? iso(hc.gx, ex.gy) : iso(ex.gx, hc.gy);
    lines.push({ id: `exit${i}`, p: pts([iso(hc.gx, hc.gy), corner, iso(ex.gx, ex.gy)]) });
  }
  return (
    <g pointerEvents="none" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {lines.map((l) => <polyline key={`u${l.id}`} points={l.p} stroke="#b9b29a" strokeWidth={13} />)}
      {lines.map((l) => <polyline key={l.id} points={l.p} stroke="#efe9d6" strokeWidth={10} />)}
    </g>
  );
}

export function ParkTile({ p, ramps, textScale, trees }: { p: Park; ramps?: Walk[]; textScale: number; trees: boolean }) {
  const { ox, oy, w, h } = p;
  const hasStrays = p.strays.length > 0;
  const ground = [iso(ox, oy), iso(ox + w, oy), iso(ox + w, oy + h), iso(ox, oy + h)];
  const pond = [iso(ox + w * 0.35, oy + h * 0.3), iso(ox + w * 0.75, oy + h * 0.3), iso(ox + w * 0.75, oy + h * 0.7), iso(ox + w * 0.35, oy + h * 0.7)];
  const front = iso(ox + w, oy + h);
  return (
    <g pointerEvents="none">
      <polygon points={pts(ground.map((q) => ({ x: q.x + 16, y: q.y + DROP + 4 })))} fill="rgba(38,60,30,0.22)" />
      <polygon points={pts([ground[3], ground[2], up(ground[2], -ISLAND), up(ground[3], -ISLAND)])} fill="url(#soil-l)" />
      <polygon points={pts([ground[2], ground[1], up(ground[1], -ISLAND), up(ground[2], -ISLAND)])} fill="url(#soil-r)" />
      <polygon points={pts(ground)} fill="url(#grass)" />
      {trees && <polygon points={pts(ground)} fill="url(#grass-tex)" />}
      {!hasStrays && <polygon points={pts(pond)} fill="#8fb3a8" stroke="#a9c7bc" strokeWidth={3} />}
      <Ramps ramps={ramps} m={0} />
      {trees && treeSpots(`park:${ox}:${oy}`, ox, oy, w, Math.min(40, Math.round((w + h) * 0.9)), h).map((t, i) => <Tree key={i} {...t} />)}
      {hasStrays ? (
        <text x={front.x} y={front.y + DROP + 40 + 26 * textScale} textAnchor="middle" fontFamily={SERIF} fontSize={26 * textScale} fill="#1d2b22">
          {`Not in the catalog yet (${p.strays.length})`}
        </text>
      ) : (
        <Label x={iso(ox + w / 2, oy + h / 2).x} y={iso(ox + w / 2, oy + h / 2).y} text="Room for the next project" tone="light" scale={textScale} />
      )}
    </g>
  );
}

export function NeighborhoodPlate({ n }: { n: Neighborhood }) {
  const m = 2;
  const c = [iso(n.ox - m, n.oy - m), iso(n.ox + n.w + m, n.oy - m), iso(n.ox + n.w + m, n.oy + n.h + m), iso(n.ox - m, n.oy + n.h + m)];
  return <polygon points={pts(c)} fill="rgba(241,242,234,0.18)" stroke="rgba(29,43,34,0.22)" strokeWidth={2} strokeDasharray="14 10" pointerEvents="none" />;
}

export function NeighborhoodLabel({ n, scale }: { n: Neighborhood; scale: number }) {
  const p = iso(n.ox - 2, n.oy - 2);
  return (
    <text x={p.x} y={p.y - 24 * scale} textAnchor="middle" fontSize={15 * scale} letterSpacing={3 * scale} fill="#47524a" pointerEvents="none" fontFamily="-apple-system, system-ui, sans-serif">
      {`${n.label.toUpperCase()} · ${n.count}`}
    </text>
  );
}

export function ProjectBar({ d, title, onOpenList }: { d: Pick<District,"project"|"crew"|"lots">; title?: string; onOpenList: () => void }) {
  const { repos, select, setFilters, clearFilters } = useAtlas();
  const agents: Agent[] = [...d.crew, ...d.lots.map((l) => l.agent)];
  const snap = repoData(repos[d.project.repository]);
  const health = overallHealth(repoHealth(snap, agents.length));
  return (
    <div className="map-bar">
      <div className="row">
        <span className="brand-mark" style={{ width: 44, height: 44, borderRadius: 12 }}>
          <Icon name="repos" size={20} />
        </span>
        <div>
          <div className="eyebrow">
            {d.project.repository} · {residentsLabel(d.crew.filter(isAiAgent).length, d.crew.filter(a => !isAiAgent(a)).length + d.lots.length)}
          </div>
          <h3>{title ?? projectDisplayName(d.project)}</h3>
        </div>
        <span className="grow" />
        <StatusPill status={d.project.status} />
        <span className="health" style={{ color: "var(--on-dark-2)" }}>
          <i className={`h-${health}`} /> Repo {health === "good" ? "healthy" : health === "unknown" ? "not synced" : health === "warn" ? "needs a look" : "failing"}
        </span>
        <button className="ghost-btn" onClick={() => select({ kind: "project", id: d.project.id })}>
          <Icon name="repos" size={15} /> Inspect
        </button>
        <button
          className="ghost-btn"
          onClick={() => {
            clearFilters();
            setFilters({ project: d.project.id });
            onOpenList();
          }}
        >
          <Icon name="agents" size={15} /> List agents
        </button>
      </div>
      <div className="steps" aria-label={`Agents in ${d.project.name}`}>
        {agents.map((a, i) => (
          <div key={a.id} style={{ display: "flex", alignItems: "center" }}>
            {i > 0 && <span className="step-line" />}
            <button className={`step s-${a.status}`} onClick={() => select({ kind: "agent", id: a.id })} title={`${a.name}: ${statusLabel(a.status)}`}>
              <span className="ring">
                <Icon name={STATUS_ICON[a.status]} size={12} />
              </span>
              {short(a.name, 22)}
            </button>
          </div>
        ))}
        {agents.length === 0 && <span className="muted">No agents registered for this project</span>}
      </div>
    </div>
  );
}
