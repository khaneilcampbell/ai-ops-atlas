import { Suspense, lazy, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  CENTER,
  CHILD_BOX,
  DOMAIN_BOX,
  ORBIT,
  DOMAIN_LABEL,
  DOMAINS,
  EDGE_KIND_LABEL,
  GAP_INFO,
  NODE_KIND_LABEL,
  TRUTH_LABEL,
  TRUTH_STATES,
  childPositions,
  degreeOf,
  domainChildren,
  domainLinks,
  domainPositions,
  domainTruth,
  explorerAnswers,
  explorerFocus,
  filterNodes,
  highlight,
  inspect,
  lifecycle,
  nodeForCatalogId,
  setExplorerFocus,
  subscribeExplorerFocus,
  worstTruth,
  VIEW_SPECS,
  type ViewId,
  type Domain,
  type GraphNode,
  type Point,
  type Truth,
} from "../../intelGraph";
import { relative } from "../../lib/time";
import { useAtlas, type View } from "../../state";
import { HealthPanel } from "./HealthPanel";
import { LaneCanvas } from "./LaneCanvas";
import { Stage } from "./Stage";
import { useExplorerGraph } from "./useExplorerGraph";
import "../../styles/intelligence-explorer.css";
import { HowItWorks } from "../../components/HowItWorks";

/** The six Explorer views (brief §5), all over the same graph. */
type Mode = "architecture" | ViewId | "health";
const MODES: { id: Mode; label: string }[] = [
  { id: "architecture", label: "Architecture" },
  { id: "agents", label: VIEW_SPECS.agents.label },
  { id: "memory", label: VIEW_SPECS.memory.label },
  { id: "flows", label: VIEW_SPECS.flows.label },
  { id: "missions", label: VIEW_SPECS.missions.label },
  { id: "health", label: "System Health" },
];

const LIST_SHOWN = 8;
// three.js loads only when 3D is switched on.
const Explorer3D = lazy(() => import("./Explorer3D"));

/**
 * Intel → Explorer: how Atlas fits together, as one typed graph read from the catalog, contracts,
 * grants and hosting list, with live n8n, agent, database and deploy evidence laid over it.
 * Read-only. Unknown stays unknown: nothing is drawn as working without a record proving it.
 */
export function IntelligenceExplorerView() {
  const { graph, ix, gaps, refresh } = useExplorerGraph();
  const { setView, select } = useAtlas();
  const focus = useSyncExternalStore(subscribeExplorerFocus, explorerFocus, explorerFocus);

  const [mode, setMode] = useState<Mode>("architecture");
  const [three, setThree] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<Domain | null>(null);
  const [query, setQuery] = useState("");
  const [truths, setTruths] = useState<Truth[]>([]);

  // A deep link from another tab (catalog id or node id) opens that node once.
  useEffect(() => {
    if (!focus) return;
    const n = ix.byId.get(focus) ?? nodeForCatalogId(ix, focus);
    if (n) {
      setSelected(n.id);
      setOpen(n.kind === "control-plane" ? null : n.domain);
    }
    setExplorerFocus(null);
  }, [focus, ix]);

  const pick = (id: string | null) => {
    setSelected(id);
    const n = id ? ix.byId.get(id) : null;
    if (n && n.kind !== "control-plane") setOpen(n.domain);
  };

  const answers = useMemo(() => explorerAnswers(graph, gaps), [graph, gaps]);
  const steps = useMemo(() => lifecycle(graph), [graph]);
  const matches = useMemo(() => (query.trim() || truths.length ? filterNodes(graph, { text: query, truths }).slice(0, 40) : []), [graph, query, truths]);
  const searching = query.trim() !== "" || truths.length > 0;
  const truthCounts = useMemo(() => domainTruth(graph), [graph]);
  const node = selected ? ix.byId.get(selected) ?? null : null;

  return (
    <div className="page ix">
      <div className="page-head">
        <div className="grow">
          <div className="eyebrow">Intel · Explorer</div>
          <div className="tool-title"><h1>Intelligence Explorer</h1><HowItWorks tool="explorer" /></div>
          <p className="lede">Every part of Atlas and how it connects: agents, automations, memory, data and goals. Read from the catalog and live records; anything without evidence says so.</p>
        </div>
      </div>

      <div className="ix-answers">
        {answers.map((a) => (
          <div key={a.eyebrow} className={`card ix-answer${a.attention ? " attention" : ""}`}>
            <div className="eyebrow">{a.eyebrow}</div>
            <div className="num">{a.headline}</div>
            <div className="sub">{a.detail}</div>
          </div>
        ))}
      </div>

      <div className="ix-bar">
        <div className="ix-pills" role="tablist" aria-label="Explorer views">
          {MODES.map((m) => (
            <button key={m.id} type="button" role="tab" aria-selected={m.id === mode} className={`ix-pill${m.id === mode ? " on" : ""}`} onClick={() => setMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        <div className="ix-pills" role="group" aria-label="Dimension">
          <button type="button" className={`ix-pill small${three ? "" : " on"}`} aria-pressed={!three} onClick={() => setThree(false)}>2D</button>
          <button type="button" className={`ix-pill small${three ? " on" : ""}`} aria-pressed={three} disabled={mode === "health"} onClick={() => setThree(true)}>3D</button>
        </div>
      </div>

      <div className="ix-console">
        <aside className="card ix-dir" aria-label="Directory">
          <input className="ix-search" type="search" placeholder="Search agents, workflows, stores…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search the graph" />
          <div className="ix-truths" role="group" aria-label="Filter by state">
            {TRUTH_STATES.map((t) => (
              <button key={t} type="button" className={`ix-chip t-${t}${truths.includes(t) ? " on" : ""}`} aria-pressed={truths.includes(t)} onClick={() => setTruths((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]))}>
                <i className={`ix-dot t-${t}`} />
                {TRUTH_LABEL[t].split(",")[0]}
              </button>
            ))}
          </div>
          {searching ? (
            <ul className="ix-list">
              {matches.length ? matches.map((n) => <NodeRow key={n.id} n={n} on={n.id === selected} pick={pick} />) : <li className="muted">Nothing matches.</li>}
            </ul>
          ) : (
            <ul className="ix-list">
              {DOMAINS.map((d) => {
                const c = truthCounts[d];
                return (
                  <li key={d}>
                    <button type="button" className={`ix-row${open === d ? " on" : ""}`} onClick={() => setOpen(open === d ? null : d)} aria-expanded={open === d}>
                      <i className={`ix-dot t-${worstTruth(c)}`} />
                      <span className="grow">{DOMAIN_LABEL[d]}</span>
                      <b>{c.total}</b>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="ix-sources">
            <div className="eyebrow">Sources</div>
            {graph.sources.map((s) => (
              <div key={s.id} className="ix-source" title={s.note}>
                <i className={`ix-dot s-${s.state}`} />
                <span className="grow">{s.label}</span>
                <span className="muted">{s.state === "connected" ? (s.observedAt ? relative(s.observedAt) : "in code") : s.state.replace("-", " ")}</span>
              </div>
            ))}
          </div>
        </aside>

        {three && mode !== "health" ? (
          <section className="card ix-stage ix-3d" aria-label="Atlas in 3D">
            <Suspense fallback={<div className="ix-3d-wait muted">Loading 3D…</div>}>
              <Explorer3D ix={ix} selected={selected} pick={pick} />
            </Suspense>
            <p className="ix-hint">Every part of Atlas in 3D, from the same data as 2D. Green is proven, gold is running, grey is configured, red is failing, and faint parts have no evidence yet. Drag to turn, scroll or pinch to zoom, right-drag to move; tap a part to light up its links.</p>
          </section>
        ) : mode === "architecture" ? (
          <ArchitectureCanvas graph={graph} ix={ix} selected={selected} open={open} setOpen={setOpen} pick={pick} />
        ) : mode === "health" ? (
          <HealthPanel graph={graph} gaps={gaps} refresh={refresh} pick={pick} />
        ) : (
          <LaneCanvas spec={VIEW_SPECS[mode]} ix={ix} selected={selected} pick={pick} />
        )}

        <Inspector node={node} ix={ix} gaps={gaps} pick={pick} openTarget={(n) => {
          const t = n.target;
          if (!t) return;
          if (t.kind === "agent") select({ kind: "agent", id: t.id });
          else if (t.kind === "project") select({ kind: "project", id: t.id });
          else if (t.kind === "view") setView(t.view as View);
          else window.open(t.url, "_blank", "noopener,noreferrer");
        }} />
      </div>

      <ol className="card ix-life" aria-label="From goals to proof">
        {steps.map((s) => (
          <li key={s.label}>
            <div className="eyebrow">{s.label}</div>
            <div className="num">{s.count}</div>
            <div className="sub">{s.sub}</div>
          </li>
        ))}
      </ol>

      <div className="ix-legend" aria-label="Legend">
        {TRUTH_STATES.map((t) => (
          <span key={t}><i className={`ix-dot t-${t}`} />{TRUTH_LABEL[t]}</span>
        ))}
        <span className="muted">Built {relative(graph.builtAt)}</span>
      </div>
    </div>
  );
}

function NodeRow({ n, on, pick }: { n: GraphNode; on: boolean; pick: (id: string) => void }) {
  return (
    <li>
      <button type="button" className={`ix-row${on ? " on" : ""}`} onClick={() => pick(n.id)}>
        <i className={`ix-dot t-${n.truth}`} />
        <span className="grow">{n.label}<small>{NODE_KIND_LABEL[n.kind]}</small></span>
      </button>
    </li>
  );
}

const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

function ArchitectureCanvas({ graph, ix, selected, open, setOpen, pick }: {
  graph: ReturnType<typeof useExplorerGraph>["graph"];
  ix: ReturnType<typeof useExplorerGraph>["ix"];
  selected: string | null;
  open: Domain | null;
  setOpen: (d: Domain | null) => void;
  pick: (id: string | null) => void;
}) {
  const anchors = useMemo(() => domainPositions(), []);
  const links = useMemo(() => domainLinks(graph), [graph]);
  const truth = useMemo(() => domainTruth(graph), [graph]);
  const degree = useMemo(() => degreeOf(graph.edges), [graph]);
  const lit = useMemo(() => (selected ? highlight(ix, selected) : null), [ix, selected]);

  const children = useMemo(() => {
    if (!open) return { shown: [] as GraphNode[], hidden: 0, at: [] as Point[] };
    const c = domainChildren(graph, open, degree);
    const sel = selected ? ix.byId.get(selected) : null;
    const shown = sel && sel.domain === open && sel.kind !== "control-plane" && !c.shown.some((n) => n.id === sel.id) ? [...c.shown.slice(0, -1), sel] : c.shown;
    return { shown, hidden: c.hidden, at: childPositions(shown.length) };
  }, [graph, open, degree, selected, ix]);

  const posOf = (id: string): Point | null => {
    const i = children.shown.findIndex((n) => n.id === id);
    if (i >= 0) return children.at[i];
    if (open) return null;
    const n = ix.byId.get(id);
    if (!n) return null;
    return n.kind === "control-plane" ? CENTER : anchors[n.domain];
  };
  const domainLit = (d: Domain) => !!lit && graph.nodes.some((n) => n.domain === d && lit.nodes.has(n.id));

  const neighbours = selected ? [...(ix.out.get(selected) ?? []), ...(ix.in.get(selected) ?? [])] : [];
  const from = selected ? posOf(selected) : null;

  return (
    <Stage
      label="Atlas architecture: Atlas in the middle, eight domains around it"
      back={open ? <button type="button" className="ix-tool ix-back" onClick={() => { setOpen(null); pick(null); }}>← All of Atlas</button> : null}
      onReset={() => { setOpen(null); pick(null); }}
      hint={open ? "Tap a part to trace what it needs and feeds; tap the middle card to go back." : "Tap a domain to open it. Lines are links between domains; green ones are proven by a record."}
    >
      {(tap) => (
        <>
            {!open && (
              <>
                <ellipse cx={CENTER.x} cy={CENTER.y} rx={ORBIT.rx} ry={ORBIT.ry} className="ix-orbit" />
                {DOMAINS.map((d) => <line key={`spoke-${d}`} x1={CENTER.x} y1={CENTER.y} x2={anchors[d].x} y2={anchors[d].y} className="ix-spoke" />)}
                {links.map((l) => (
                  <path key={`${l.a}-${l.b}`} d={curve(anchors[l.a], anchors[l.b])} className={`ix-link${l.verified ? " verified" : ""}${lit && domainLit(l.a) && domainLit(l.b) ? " lit" : ""}`} strokeWidth={Math.min(1 + Math.log2(l.count + 1), 6)}>
                    <title>{`${DOMAIN_LABEL[l.a]} ↔ ${DOMAIN_LABEL[l.b]}: ${l.count} links${l.verified ? ", some proven" : ""}`}</title>
                  </path>
                ))}
                <g className={`ix-core${selected === "control-plane:atlas" ? " on" : ""}`} onClick={tap(() => pick("control-plane:atlas"))} role="button" aria-label="Atlas control plane">
                  <circle cx={CENTER.x} cy={CENTER.y} r={78} />
                  <text x={CENTER.x} y={CENTER.y - 4} className="ix-core-title">Atlas</text>
                  <text x={CENTER.x} y={CENTER.y + 20} className="ix-core-sub">Control plane</text>
                </g>
                {DOMAINS.map((d) => (
                  <DomainCard key={d} d={d} at={anchors[d]} counts={truth[d]} dim={!!lit && !domainLit(d)} onClick={tap(() => setOpen(d))} />
                ))}
              </>
            )}

            {open && (
              <>
                {children.shown.map((n, i) => <line key={`c-${n.id}`} x1={CENTER.x} y1={CENTER.y} x2={children.at[i].x} y2={children.at[i].y} className="ix-child-line" />)}
                {from && neighbours.map((e) => {
                  const to = posOf(e.from === selected ? e.to : e.from);
                  if (!to) return null;
                  return <line key={`n-${e.id}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} className={`ix-edge t-${e.truth}`}><title>{EDGE_KIND_LABEL[e.kind]}</title></line>;
                })}
                <DomainCard d={open} at={CENTER} counts={truth[open]} on dim={false} onClick={tap(() => setOpen(null))} />
                {children.shown.map((n, i) => {
                  const p = children.at[i];
                  const on = n.id === selected;
                  return (
                    <g key={n.id} className={`ix-node${on ? " on" : ""}${lit && !lit.nodes.has(n.id) ? " dim" : ""}`} onClick={tap(() => pick(n.id))} role="button" aria-label={`${n.label}, ${TRUTH_LABEL[n.truth]}`} aria-pressed={on}>
                      <rect x={p.x - CHILD_BOX.w / 2} y={p.y - CHILD_BOX.h / 2} width={CHILD_BOX.w} height={CHILD_BOX.h} rx={CHILD_BOX.h / 2} />
                      <circle cx={p.x - CHILD_BOX.w / 2 + 15} cy={p.y} r={5} className={`ix-dot-svg t-${n.truth}`} />
                      <text x={p.x - CHILD_BOX.w / 2 + 27} y={p.y + 5}>{short(n.label, 20)}</text>
                      <title>{`${n.label} · ${NODE_KIND_LABEL[n.kind]} · ${TRUTH_LABEL[n.truth]}`}</title>
                    </g>
                  );
                })}
                {children.hidden > 0 && <text x={CENTER.x} y={CENTER.y + DOMAIN_BOX.h / 2 + 22} className="ix-more">{`+${children.hidden} more in the directory`}</text>}
              </>
            )}
        </>
      )}
    </Stage>
  );
}

function DomainCard({ d, at, counts, on, dim, onClick }: { d: Domain; at: Point; counts: Partial<Record<Truth, number>> & { total: number }; on?: boolean; dim: boolean; onClick: () => void }) {
  const proven = (counts.verified ?? 0) + (counts.executing ?? 0);
  const x = at.x - DOMAIN_BOX.w / 2;
  return (
    <g className={`ix-domain${on ? " on" : ""}${dim ? " dim" : ""}`} onClick={onClick} role="button" aria-label={on ? `Close ${DOMAIN_LABEL[d]}` : `Open ${DOMAIN_LABEL[d]}, ${counts.total} parts`}>
      <rect x={x} y={at.y - DOMAIN_BOX.h / 2} width={DOMAIN_BOX.w} height={DOMAIN_BOX.h} rx={14} />
      <circle cx={x + 18} cy={at.y - 10} r={6} className={`ix-dot-svg t-${worstTruth(counts)}`} />
      <text x={x + 32} y={at.y - 4} className="ix-domain-title">{DOMAIN_LABEL[d]}</text>
      <text x={x + 18} y={at.y + 20} className="ix-domain-sub">{`${counts.total} parts · ${proven} proven`}</text>
    </g>
  );
}

/** A gentle curve between two domains that bows toward the centre, so links read as passing through Atlas. */
function curve(a: Point, b: Point): string {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const cx = mx + (CENTER.x - mx) * 0.55;
  const cy = my + (CENTER.y - my) * 0.55;
  return `M${a.x},${a.y} Q${cx},${cy} ${b.x},${b.y}`;
}

function Inspector({ node, ix, gaps, pick, openTarget }: {
  node: GraphNode | null;
  ix: ReturnType<typeof useExplorerGraph>["ix"];
  gaps: ReturnType<typeof useExplorerGraph>["gaps"];
  pick: (id: string) => void;
  openTarget: (n: GraphNode) => void;
}) {
  const info = useMemo(() => (node ? inspect(ix, node.id) : null), [ix, node]);
  if (!node || !info) {
    return (
      <aside className="card ix-inspect" aria-label="Inspector">
        <div className="eyebrow">Inspector</div>
        <h2>Pick a part</h2>
        <p className="muted">Open a domain on the map, or search the directory. The inspector shows what the part is, who owns it, what it needs and feeds, and the record behind its state.</p>
      </aside>
    );
  }
  const own = gaps.filter((g) => g.nodeId === node.id);
  return (
    <aside className="card ix-inspect" aria-label={`${node.label} details`}>
      <div className="eyebrow">{NODE_KIND_LABEL[node.kind]} · {DOMAIN_LABEL[node.domain]}</div>
      <h2>{node.label}</h2>
      <span className={`ix-state t-${node.truth}`}><i className={`ix-dot t-${node.truth}`} />{TRUTH_LABEL[node.truth]}</span>
      <p className="ix-reason">{node.truthReason}</p>
      {node.purpose && <p>{node.purpose}</p>}
      <dl className="ix-rows">
        <div><dt>Owner</dt><dd>{info.owner ? <button type="button" className="text-btn inline" onClick={() => pick(info.owner!.id)}>{info.owner.label}</button> : "Not documented"}</dd></div>
        <div><dt>Last evidence</dt><dd>{info.lastVerifiedAt ? relative(info.lastVerifiedAt) : "No record yet"}</dd></div>
        <div><dt>From</dt><dd>{[...new Set(node.provenance.map((p) => p.source))].join(", ")}</dd></div>
      </dl>
      {own.length > 0 && (
        <div className="ix-gaps">
          <div className="eyebrow">Gaps</div>
          <ul>{own.map((g) => <li key={g.kind}><b>{GAP_INFO[g.kind].title}.</b> {GAP_INFO[g.kind].fix}</li>)}</ul>
        </div>
      )}
      <Links title="Needs" items={info.upstream} pick={pick} />
      <Links title="Feeds" items={info.downstream} pick={pick} />
      {node.target && <button type="button" className="btn" onClick={() => openTarget(node)}>{node.target.kind === "url" ? "Open link" : "Open in Atlas"}</button>}
    </aside>
  );
}

function Links({ title, items, pick }: { title: string; items: { edge: { id: string; kind: keyof typeof EDGE_KIND_LABEL; truth: Truth }; node: GraphNode }[]; pick: (id: string) => void }) {
  const [all, setAll] = useState(false);
  if (!items.length) return <div className="ix-links"><div className="eyebrow">{title}</div><p className="muted">Nothing recorded.</p></div>;
  const shown = all ? items : items.slice(0, LIST_SHOWN);
  return (
    <div className="ix-links">
      <div className="eyebrow">{title} · {items.length}</div>
      <ul>
        {shown.map(({ edge, node }) => (
          <li key={edge.id}>
            <i className={`ix-dot t-${edge.truth}`} title={TRUTH_LABEL[edge.truth]} />
            <span className="muted">{EDGE_KIND_LABEL[edge.kind]}</span>
            <button type="button" className="text-btn inline" onClick={() => pick(node.id)}>{node.label}</button>
          </li>
        ))}
      </ul>
      {items.length > LIST_SHOWN && <button type="button" className="text-btn" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</button>}
    </div>
  );
}
