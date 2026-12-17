import { useMemo } from "react";
import { EDGE_KIND_LABEL, LANE_BOX, NODE_KIND_LABEL, TRUTH_LABEL, VIEW_H, laneLayout, type GraphIndex, type Point, type ViewSpec } from "../../intelGraph";
import { Stage } from "./Stage";

const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** A link between two drawn rows: left to right as a soft S, within a column as an arc on its right. */
function link(a: Point, b: Point): string {
  const half = LANE_BOX.w / 2;
  if (a.x === b.x) {
    const x = a.x + half;
    const bow = x + 30 + Math.min(60, Math.abs(b.y - a.y) / 4);
    return `M${x},${a.y} C${bow},${a.y} ${bow},${b.y} ${x},${b.y}`;
  }
  const [l, r] = a.x < b.x ? [a, b] : [b, a];
  const x1 = l.x + half;
  const x2 = r.x - half;
  const mid = (x1 + x2) / 2;
  return `M${x1},${l.y} C${mid},${l.y} ${mid},${r.y} ${x2},${r.y}`;
}

/** One focused Explorer view: the graph's nodes in columns with the view's relationships between them. */
export function LaneCanvas({ spec, ix, selected, pick }: { spec: ViewSpec; ix: GraphIndex; selected: string | null; pick: (id: string | null) => void }) {
  const lay = useMemo(() => laneLayout(spec, ix, selected), [spec, ix, selected]);
  const near = useMemo(() => {
    if (!selected || !lay.at.has(selected)) return null;
    const s = new Set([selected]);
    for (const e of lay.edges) {
      if (e.from === selected) s.add(e.to);
      if (e.to === selected) s.add(e.from);
    }
    return s;
  }, [lay, selected]);

  return (
    <Stage label={`${spec.label}: ${spec.question}`} onReset={() => pick(null)} hint={`${spec.question} Tap a part to bring its links to the top of each column.`}>
      {(tap) => (
        <>
          {lay.columns.map((c) => (
            <g key={c.label} className="ix-lane-head">
              <text x={c.x} y={28} className="ix-lane-title">{c.label}</text>
              <text x={c.x} y={46} className="ix-lane-sub">{c.hidden ? `${c.rows.length} of ${c.total} shown` : `${c.total}`}</text>
            </g>
          ))}
          {lay.edges.map((e) => {
            const on = !!near && (e.from === selected || e.to === selected);
            return (
              <path key={e.id} d={link(lay.at.get(e.from)!, lay.at.get(e.to)!)} className={`ix-lane-edge t-${e.truth}${on ? " lit" : near ? " dim" : ""}`}>
                <title>{`${ix.byId.get(e.from)?.label} ${EDGE_KIND_LABEL[e.kind].toLowerCase()} ${ix.byId.get(e.to)?.label}`}</title>
              </path>
            );
          })}
          {lay.columns.flatMap((c) =>
            c.rows.map(({ node: n, at: p }) => {
              const on = n.id === selected;
              return (
                <g key={n.id} className={`ix-node${on ? " on" : ""}${near && !near.has(n.id) ? " dim" : ""}`} onClick={tap(() => pick(on ? null : n.id))} role="button" aria-label={`${n.label}, ${TRUTH_LABEL[n.truth]}`} aria-pressed={on}>
                  <rect x={p.x - LANE_BOX.w / 2} y={p.y - LANE_BOX.h / 2} width={LANE_BOX.w} height={LANE_BOX.h} rx={LANE_BOX.h / 2} />
                  <circle cx={p.x - LANE_BOX.w / 2 + 14} cy={p.y} r={5} className={`ix-dot-svg t-${n.truth}`} />
                  <text x={p.x - LANE_BOX.w / 2 + 26} y={p.y + 5}>{short(n.label, 22)}</text>
                  <title>{`${n.label} · ${NODE_KIND_LABEL[n.kind]} · ${TRUTH_LABEL[n.truth]}`}</title>
                </g>
              );
            }),
          )}
          {lay.columns.map((c) => c.hidden > 0 && <text key={`more-${c.label}`} x={c.x} y={Math.min(VIEW_H - 8, (c.rows[c.rows.length - 1]?.at.y ?? 60) + 36)} className="ix-more">{`+${c.hidden} more: search or pick one to bring it up`}</text>)}
        </>
      )}
    </Stage>
  );
}
