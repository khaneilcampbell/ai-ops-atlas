import { directoryItems } from "../catalog/roles";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { relative, formatDate } from "../lib/time";
import { load, save } from "../lib/storage";
import { useIntel } from "../intel/state";
import { useOperational } from "../operations/useOperational";
import { ownership, rollupHealth } from "../catalog/ownership";
import { buildRegistry, filterEntries, GROUP_LABEL, groupEntries, runtimeOf, SORT_LABEL, sortEntries, summarize, type GroupKey, type RegistryEntry, type SortKey } from "../registry/registry";
import { OPERATIONAL_LABEL } from "../registry/telemetry";
import { CATEGORIES, CATEGORY_LABEL, CLASSIFICATION_INFO, CLASSIFICATIONS, type Operational } from "../registry/types";
import { useAtlas } from "../state";
import { Board } from "./agents/Board";
import { Goals } from "./agents/Goals";
import { Live } from "./agents/Live";
import { Flows } from "./agents/Flows";
import { Inspector } from "./agents/Inspector";
import { Manage } from "./agents/Manage";
import { CLASS_COLOR, ClassBadge, OperationalPill, RiskPill } from "./agents/parts";
import { Portfolio } from "./agents/Portfolio";
import { PortfolioReview } from "./agents/PortfolioReview";
import { Team } from "./agents/Team";
import { Roster, type RosterPrefs } from "./agents/Roster";
import { Sheet } from "./agents/Sheet";
import { RegistryRefresh } from "./agents/RegistryRefresh";
import { Roles, type RoleView } from "./agents/Roles";
import { roleDirectory, SKILL_OF } from "../catalog/essentialRoles";
import "../styles/registry.css";
import { AgentIdentityLine } from "../components/AgentIdentity";
import { identityFor } from "../registry/identity";
import { catalog as bundledCatalog } from "../catalog";
import { agentStatuses, type IdentityStatus } from "../registry/agentStatus";

type Sub = "board" | "live" | "flows" | "team" | "roster" | "directory" | "portfolio" | "review" | "goals" | "sheet" | "manage";
const SUBS: { id: Sub; label: string }[] = [
  { id: "board", label: "Board" },
  { id: "live", label: "Live" },
  { id: "flows", label: "Flows" },
  { id: "team", label: "Team" },
  { id: "roster", label: "Roster" },
  { id: "directory", label: "Directory" },
  { id: "portfolio", label: "Portfolio" },
  { id: "review", label: "Review" },
  { id: "goals", label: "Goals & performance" },
  { id: "sheet", label: "Sheet" },
  { id: "manage", label: "Manage automations" },
];

interface Prefs {
  sub: Sub;
  group: GroupKey;
  sort: SortKey;
  category: string;
  classification: string;
  operational: string;
  runtime: string;
  /** Agents tab only: essential roles (default), Inactive, Archived, or the flat list of all agents. */
  view: RoleView | "all";
  /** Set once Automations has opened on the Board, so a tab picked later is kept. */
  board?: boolean;
  /** Agents > Roster filter and sort. */
  roster: RosterPrefs;
}
const DEFAULT_PREFS: Prefs = { view: "roles", sub: "directory", group: "none", sort: "title", category: "", classification: "", operational: "", runtime: "", roster: { filter: "all", sort: "name", desc: false } };

/** Agent Registry: every registered agent, automation and pipeline, classified and documented. Read-only. */
export function AgentsView({ kind = "agents" }: { kind?: "agents" | "automations" }) {
  const { catalog: allCatalog, repos, filters, setFilters, select, selection } = useAtlas();
  const title = kind === "automations" ? "Automations" : "Agents";
  const catalog = useMemo(() => ({ ...allCatalog, agents: directoryItems(allCatalog.agents, kind) }), [allCatalog, kind]);
  const { telemetry: intel } = useIntel();
  const [prefs, setPrefs] = useState<Prefs>(() => {
    const saved = { ...DEFAULT_PREFS, ...load<Partial<Prefs>>(`registry-prefs-${kind}`, {}) };
    // A saved filter from the former mixed directory must not hide the newly separated list.
    const types = kind === "agents" ? ["A", "F"] : ["B", "C", "D", "E"];
    // Manage moved from Agents to Automations (2026-11-18): the managed GitHub workflows are automations.
    // The Board (2026-11-24) is Automations only, and where Automations opens. Team, Roster and Review (2026-11-24) and Sheet (2026-12-04) are Agents views only.
    const AUTO_ONLY = ["manage", "board", "live", "flows"];
    const AGENT_ONLY = ["team", "roster", "review", "sheet"];
    const sub = kind === "agents" ? (AUTO_ONLY.includes(saved.sub) ? "directory" : saved.sub) : saved.board ? (AGENT_ONLY.includes(saved.sub) ? "directory" : saved.sub) : "board";
    return { ...saved, sub, board: kind === "automations" || saved.board, classification: types.includes(saved.classification) ? saved.classification : "" };
  });
  const set = (p: Partial<Prefs>) => setPrefs((x) => ({ ...x, ...p }));
  useEffect(() => save(`registry-prefs-${kind}`, prefs), [prefs, kind]);
  const list = useRef<HTMLDivElement>(null);

  const allEntries = useMemo(() => buildRegistry(allCatalog, repos, intel), [allCatalog, repos, intel]);
  const entries = useMemo(() => allEntries.filter((e) => catalog.agents.some((a) => a.id === e.profile.id)), [allEntries, catalog]);
  // Agents own goals; their automations are the fixed steps they run (catalog `owned_by`).
  const owns = useMemo(() => ownership(allCatalog), [allCatalog]);
  const byId = useMemo(() => new Map(allEntries.map((e) => [e.profile.id, e])), [allEntries]);
  const owners = useMemo(() => {
    const m = new Map<string, { id: string; title: string }>();
    for (const [agentId, autos] of owns.owned) for (const a of autos) m.set(a.id, { id: agentId, title: byId.get(agentId)?.profile.title ?? agentId });
    return m;
  }, [owns, byId]);
  // Identity status from execution data; owning agents take their automations' rollup.
  const statuses = useMemo(() => agentStatuses(allCatalog.agents, new Map(allEntries.map((e) => [e.profile.id, e.telemetry]))), [allCatalog, allEntries]);
  const orphanIds = useMemo(() => new Set(owns.orphans.map((a) => a.id)), [owns]);
  const summary = useMemo(() => summarize(entries), [entries]);
  const ops = useOperational({ entries: allEntries });
  const skillCount = useMemo(() => entries.filter((e) => SKILL_OF.has(e.profile.id)).length, [entries]);
  const rows = useMemo(
    () => sortEntries(filterEntries(entries, { query: filters.query, project: filters.project, category: prefs.category, classification: prefs.classification, operational: prefs.operational, runtime: prefs.runtime }), prefs.sort),
    [entries, filters.query, filters.project, prefs],
  );
  const groups = useMemo(() => groupEntries(rows, prefs.group, owners), [rows, prefs.group, owners]);
  const flat = groups.flatMap((g) => g.entries);
  const roleView = kind === "agents" && prefs.view !== "all";
  const counts = useMemo(() => roleDirectory(allCatalog.agents).counts, [allCatalog]);
  const current = roleView ? (selection?.kind === "agent" ? byId.get(selection.id) : undefined) : (selection?.kind === "agent" && entries.find((e) => e.profile.id === selection.id)) || flat[0];

  const rosterCurrent = selection?.kind === "agent" ? byId.get(selection.id) : undefined;

  const open = (id: string) => {
    select({ kind: "agent", id });
    set({ sub: "directory" });
  };

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const i = flat.findIndex((x) => x.profile.id === current?.profile.id);
    const next = flat[Math.max(0, Math.min(flat.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
    if (!next) return;
    select({ kind: "agent", id: next.profile.id });
    list.current?.querySelector<HTMLButtonElement>(`[data-id="${next.profile.id}"]`)?.focus();
  };

  const anyFilter = filters.query || filters.project || prefs.category || prefs.classification || prefs.operational || prefs.runtime;

  return (
    <div className="page wide">
      <div className="page-head">
        <div className="grow">
          <div className="eyebrow">{title} registry{prefs.sub === "manage" ? "" : " · read-only"}</div>
          <h1>{title}</h1>
          <p className="lede">
            {kind === "automations" ? `${summary.total} automations, AI-assisted workflows, pipelines, and integrations` : `${summary.total - skillCount} AI agents and planned agents${skillCount ? ` (plus ${skillCount} skills that run inside them)` : ""}`} supporting your projects. {kind === "automations" ? `${ops.verifiedAutomations} of ${ops.population.automations} automations` : `${ops.verifiedAgents} of ${ops.population.agents} AI agents`} verified by a current run record.
          </p>
          {kind === "automations" && owns.orphans.length > 0 && (
            <p className="orphan-note" role="note">
              <Icon name="alert" size={13} /> {owns.orphans.length} {owns.orphans.length === 1 ? "automation has" : "automations have"} no owning agent yet. Each one is marked in the list; group by Owning agent to see them together.
            </p>
          )}
          <p className="muted">{kind === "agents" ? "Agents use model-driven reasoning or own automations that do the work; planned agents are labeled separately. Fixed workflows are listed under Automations." : "Predefined workflows, including those with AI steps. Listed here does not mean enabled or running."}</p>
          {kind === "agents" && prefs.sub !== "sheet" && <RegistryRefresh />}
        </div>
        <div className="seg" role="tablist" aria-label="Registry views">
          {SUBS.filter((s) => (!["manage", "board", "live", "flows"].includes(s.id) || kind === "automations") && (!["team", "roster", "review", "sheet"].includes(s.id) || kind === "agents")).map((s) => (
            <button key={s.id} role="tab" aria-selected={prefs.sub === s.id} className={prefs.sub === s.id ? "on" : ""} onClick={() => set({ sub: s.id })}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {prefs.sub === "board" && kind === "automations" && <Board entries={entries} agents={allCatalog.agents} owns={owns} open={open} />}
      {prefs.sub === "live" && kind === "automations" && <Live entries={entries} agents={allCatalog.agents} open={open} />}
      {prefs.sub === "flows" && kind === "automations" && <Flows entries={entries} agents={allCatalog.agents} owns={owns} open={open} />}
      {prefs.sub === "team" && kind === "agents" && (
        <Team agents={allCatalog.agents} projects={allCatalog.projects} entries={allEntries} statuses={statuses} ops={ops} open={open} openRoles={() => set({ sub: "directory", view: "roles" })} />
      )}
      {prefs.sub === "roster" && kind === "agents" && (
        <Roster
          agents={allCatalog.agents}
          entries={allEntries}
          statuses={statuses}
          query={filters.query}
          setQuery={(query) => setFilters({ query })}
          prefs={prefs.roster}
          setPrefs={(p) => set({ roster: { ...prefs.roster, ...p } })}
          current={selection?.kind === "agent" ? selection.id : undefined}
          pick={(id) => select({ kind: "agent", id })}
          detail={rosterCurrent ? <Inspector key={rosterCurrent.profile.id} entry={rosterCurrent} status={statuses.get(rosterCurrent.profile.id)} /> : <div className="card empty">Pick an agent to see its details.</div>}
        />
      )}
      {prefs.sub === "portfolio" && <Portfolio entries={entries} summary={summary} open={open} />}
      {prefs.sub === "review" && kind === "agents" && <PortfolioReview catalog={allCatalog} entries={allEntries} open={open} />}
      {prefs.sub === "goals" && <Goals entries={rows} open={open} />}
      {prefs.sub === "sheet" && kind === "agents" && <Sheet />}
      {prefs.sub === "manage" && kind === "automations" && <Manage open={open} />}

      {prefs.sub === "directory" && kind === "agents" && (
        <div className="seg role-views" role="tablist" aria-label="Directory views">
          {([["roles", `Teams ${counts.roles}`], ["inactive", `Inactive ${counts.inactive}`], ["archived", `Archived ${counts.archived}`], ["all", "All entries"]] as const).map(([v, label]) => (
            <button key={v} role="tab" aria-selected={prefs.view === v} className={prefs.view === v ? "on" : ""} onClick={() => set({ view: v })}>{label}</button>
          ))}
          <span className="muted small">{counts.aiAgents} agents · {counts.automations} automations in use</span>
        </div>
      )}
      {prefs.sub === "directory" && roleView && (
        <>
          <div className="filters" role="search">
            <label className="field">
              <Icon name="search" size={14} />
              <input value={filters.query} onChange={(e) => setFilters({ query: e.target.value })} placeholder="Search names, ids, projects" aria-label="Search roles" />
            </label>
          </div>
          <div className="agents-split">
            <div className="card agent-list reg-list-pane" aria-label="Teams">
              <Roles agents={allCatalog.agents} projects={allCatalog.projects} entries={allEntries} view={prefs.view as RoleView} query={filters.query} current={current?.profile.id} pick={(id) => select({ kind: "agent", id })} statuses={statuses} />
            </div>
            {current ? <Inspector key={current.profile.id} entry={current} status={statuses.get(current.profile.id)} /> : <div className="card empty">Open a role and pick an agent or automation to see its details.</div>}
          </div>
        </>
      )}
      {prefs.sub === "directory" && !roleView && (
        <>
          <div className="filters" role="search">
            <label className="field">
              <Icon name="search" size={14} />
              <input value={filters.query} onChange={(e) => setFilters({ query: e.target.value })} placeholder={`Search ${title.toLowerCase()}, tools, functions`} aria-label={`Search ${title.toLowerCase()}`} />
            </label>
            <Select label="Project" value={filters.project} onChange={(v) => setFilters({ project: v })} options={catalog.projects.filter((p) => p.agentIds.length).map((p) => ({ value: p.id, label: p.name }))} />
            <Select label="Function" value={prefs.category} onChange={(v) => set({ category: v })} options={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} />
            <Select label="Type" value={prefs.classification} onChange={(v) => set({ classification: v })} options={CLASSIFICATIONS.filter(c => summary.byClass[c] > 0).map((c) => ({ value: c, label: `${c} · ${CLASSIFICATION_INFO[c].label}` }))} />
            <Select
              label="Status"
              value={prefs.operational}
              onChange={(v) => set({ operational: v })}
              options={(Object.keys(OPERATIONAL_LABEL) as Operational[]).map((o) => ({ value: o, label: OPERATIONAL_LABEL[o] }))}
            />
            <Select label="Runtime" value={prefs.runtime} onChange={(v) => set({ runtime: v })} options={[...new Set(entries.map(runtimeOf))].sort().map((r) => ({ value: r, label: r }))} />
            <Select label="Group" value={prefs.group} all={false} onChange={(v) => set({ group: v as GroupKey })} options={(Object.keys(GROUP_LABEL) as GroupKey[]).filter((g) => g !== "owner" || kind === "automations").map((g) => ({ value: g, label: GROUP_LABEL[g] }))} />
            <Select label="Sort" value={prefs.sort} all={false} onChange={(v) => set({ sort: v as SortKey })} options={(Object.keys(SORT_LABEL) as SortKey[]).map((s) => ({ value: s, label: SORT_LABEL[s] }))} />
            {anyFilter && (
              <button
                className="text-btn"
                onClick={() => {
                  setFilters({ query: "", project: "" });
                  set({ category: "", classification: "", operational: "", runtime: "" });
                }}
              >
                Clear filters
              </button>
            )}
            <span className="count">{rows.length} {title.toLowerCase()}</span>
          </div>

          {rows.length === 0 ? (
            <div className="card empty">No {title.toLowerCase()} match these filters.</div>
          ) : (
            <div className="agents-split">
              <div className="card agent-list reg-list-pane" ref={list} onKeyDown={onListKey} aria-label={title}>
                {groups.map((g) => (
                  <section key={g.key}>
                    {prefs.group !== "none" && (
                      <div className="reg-group">
                        {prefs.group === "operational" ? OPERATIONAL_LABEL[g.key as Operational] : g.label} <span className="count-pill">{g.entries.length}</span>
                      </div>
                    )}
                    <ul>
                      {g.entries.map((e) => {
                        const steps = (owns.owned.get(e.profile.id) ?? []).flatMap((a) => byId.get(a.id) ?? []);
                        const pick = (id: string) => () => select({ kind: "agent", id });
                        return (
                          <li key={e.profile.id}>
                            <Row
                              e={e}
                              on={e.profile.id === current?.profile.id}
                              onClick={pick(e.profile.id)}
                              group={steps.length ? rollupHealth([e.operational, ...steps.map((x) => x.operational)]) : undefined}
                              owner={kind === "automations" ? (owners.get(e.profile.id)?.title ?? (orphanIds.has(e.profile.id) ? null : undefined)) : undefined}
                              status={statuses.get(e.profile.id)?.status}
                            />
                            {steps.length > 0 && (
                              <ul className="reg-nested" aria-label={`Automations run by ${e.profile.title}`}>
                                {steps.map((x) => (
                                  <li key={x.profile.id}>
                                    <button className={`reg-step ${x.profile.id === current?.profile.id ? "on" : ""}`} onClick={pick(x.profile.id)}>
                                      <i className={`op-dot op-${x.operational}`} aria-hidden />
                                      <span className="grow">{x.profile.title}</span>
                                      <span className="muted small">{OPERATIONAL_LABEL[x.operational]}</span>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
              {current && <Inspector key={current.profile.id} entry={current} status={statuses.get(current.profile.id)} />}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** `group`: rolled-up health of an agent and the automations it owns. `owner`: for an automation,
 *  its owning agent's title, null when it has none (an orphan), undefined when not shown. */
function Row({ e, on, onClick, group, owner, status }: { e: RegistryEntry; on: boolean; onClick: () => void; group?: Operational; owner?: string | null; status?: IdentityStatus }) {
  const p = e.profile;
  const identity = identityFor(p.id, bundledCatalog.agents);
  const last = e.telemetry.lastVerifiedRun;
  return (
    <button data-id={p.id} className={`agent-row reg-row ${on ? "on" : ""}`} aria-current={on || undefined} onClick={onClick}>
      <i className="roof" style={{ background: CLASS_COLOR[p.classification] }} />
      <span className="grow">
        {identity.kind === "own" ? (
          <span className="title">
            <AgentIdentityLine identity={identity} status={status} size={34} />
          </span>
        ) : (
          <span className="title">{p.title}</span>
        )}
        <span className="meta">
          {p.project.name} · {CATEGORY_LABEL[p.category]}
        </span>
        <span className="reg-row-chips">
          <ClassBadge c={p.classification} />
          <span className="muted small">{p.framework}</span>
        </span>
        {owner === null && <span className="reg-row-owner"><span className="orphan-chip" title="No agent owns this automation yet">No owning agent</span></span>}
        {owner && <span className="reg-row-owner muted small">Run by {identity.kind === "owner" ? `${identity.name} (${owner})` : owner}</span>}
      </span>
      <span className="right">
        {group && (
          <span className="group-health" title={`Agent and its automations: ${OPERATIONAL_LABEL[group]}`}>
            <i className={`op-dot op-${group}`} aria-hidden /> Group: {OPERATIONAL_LABEL[group]}
          </span>
        )}
        <OperationalPill op={e.operational} />
        <span className="muted small" title={last ? formatDate(last.at) : undefined}>
          {last ? `Verified ${relative(last.at)}` : e.telemetry.source ? "No verified run" : "Not connected"}
        </span>
        <RiskPill risk={p.governance.risk} />
      </span>
    </button>
  );
}

function Select({ label, value, onChange, options, all = true }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; all?: boolean }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {all && <option value="">All</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The page tabs, read by the guide (Intel → Overview) so it lists the same tabs. */
export { SUBS as PAGE_TABS };
