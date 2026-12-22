import { OFF_MAP_PROJECTS } from "../catalog/projects";
import { identityFor } from "../registry/identity";
import { AgentAvatar, AiAgentLabel } from "../components/AgentIdentity";
import { useMemo, useState } from "react";
import { Icon, type IconName } from "../components/Icon";
import { ExternalLink } from "../components/bits";
import { filterEvents, workspaceEvents, type AtlasEvent, type EventKind, type EventResult } from "../lib/activity";
import { load, save } from "../lib/storage";
import { relative } from "../lib/time";
import { useAtlas } from "../state";
import { WorkspaceNumbers } from "./WorkspaceNumbers";
import { useIntel } from "../intel/state";
import { useActions } from "../actions/state";
import { dayKey, formatDateTime, formatDay, formatTime, useTimeZone } from "../lib/timezone";

const KINDS: { kind: EventKind; label: string; icon: IconName }[] = [
  { kind: "commit", label: "Commits", icon: "commit" },
  { kind: "ci", label: "CI runs", icon: "play" },
  { kind: "agent", label: "Agent runs", icon: "agents" },
  { kind: "intel", label: "Intelligence runs", icon: "spark" },
  { kind: "action", label: "Actions", icon: "refresh" },
  { kind: "manifest", label: "Manifest history", icon: "tag" },
];
const RANGES: { label: string; ms: number | null }[] = [
  { label: "24 hours", ms: 86_400_000 },
  { label: "7 days", ms: 7 * 86_400_000 },
  { label: "30 days", ms: 30 * 86_400_000 },
  { label: "All time", ms: null },
];
const RESULT_LABEL: Record<EventResult, string> = { success: "Succeeded", failure: "Failed", running: "Running", other: "Other" };
const PAGE = 80;

/** Today, Yesterday or the date, counted in the chosen time zone. */
function dayHeading(iso: string, zone: string, now = Date.now()) {
  const day = dayKey(iso, zone);
  if (day === dayKey(now, zone)) return "Today";
  if (day === dayKey(now - 86_400_000, zone)) return "Yesterday";
  const sameYear = day.slice(0, 4) === dayKey(now, zone).slice(0, 4);
  return formatDay(iso, { weekday: "long", month: "long", day: "numeric", year: sameYear ? undefined : "numeric" }, zone);
}

/** One timeline of everything Atlas has read: commits, CI results and agent runs, with filters. */
export function ActivityView() {
  const zone = useTimeZone();
  const { catalog, repos, uncataloged, select } = useAtlas();
  const [kinds, setKinds] = useState<EventKind[]>([]);
  const [project, setProject] = useState("");
  const [result, setResult] = useState<"" | EventResult>("");
  const [range, setRangeState] = useState<number>(() => load<number>("activityRange", 1));
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const setRange = (i: number) => {
    setRangeState(i);
    save("activityRange", i);
  };

  const intelRuns = useIntel().status?.runs;
  const actionLog = useActions().audit;
  const all = useMemo(() => workspaceEvents(catalog, repos, uncataloged, intelRuns, actionLog), [catalog, repos, uncataloged, intelRuns, actionLog]);
  const events = useMemo(() => filterEvents(all, { kinds, project, result, sinceMs: RANGES[range]?.ms ?? null, query }), [all, kinds, project, result, range, query]);
  const counts = useMemo(() => {
    const c: Record<EventKind, number> = { commit: 0, ci: 0, agent: 0, intel: 0, action: 0, manifest: 0 };
    for (const e of filterEvents(all, { kinds: [], project, result: "", sinceMs: RANGES[range]?.ms ?? null, query })) c[e.kind]++;
    return c;
  }, [all, project, range, query]);

  const groups = useMemo(() => {
    const out: { day: string; items: AtlasEvent[] }[] = [];
    for (const e of events.slice(0, shown)) {
      const day = dayHeading(e.at, zone);
      if (out[out.length - 1]?.day !== day) out.push({ day, items: [] });
      out[out.length - 1].items.push(e);
    }
    return out;
  }, [events, shown, zone]);

  const toggleKind = (k: EventKind) => setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]));
  const anyFilter = kinds.length || project || result || query;

  return (
    <div className="page">
      <div className="page-head">
        <div className="grow">
          <div className="eyebrow">Intel · Activity</div>
          <h1>What happened, and when.</h1>
          <p className="lede">Commits and CI results read from GitHub, runs of the workflows your agents report through, repository intelligence runs, approval-required actions, and history written in manifests.</p>
        </div>
      </div>

      {/* The workspace numbers, moved here from Mission Control's Numbers fold (2026-12-22). */}
      <WorkspaceNumbers />

      <div className="filters" role="search">
        <label className="field">
          <Icon name="search" size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search events" aria-label="Search events" />
        </label>
        <label className="field">
          <span>Project</span>
          <select value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">All</option>
            {catalog.projects.filter((p) => !OFF_MAP_PROJECTS.has(p.id)).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Result</span>
          <select value={result} onChange={(e) => setResult(e.target.value as "" | EventResult)}>
            <option value="">Any</option>
            {(Object.keys(RESULT_LABEL) as EventResult[]).map((r) => (
              <option key={r} value={r}>
                {RESULT_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <div className="seg-ctl" role="group" aria-label="Time range">
          {RANGES.map((r, i) => (
            <button key={r.label} className={range === i ? "on" : ""} aria-pressed={range === i} onClick={() => setRange(i)}>
              {r.label}
            </button>
          ))}
        </div>
        {anyFilter ? (
          <button
            className="text-btn"
            onClick={() => {
              setKinds([]);
              setProject("");
              setResult("");
              setQuery("");
            }}
          >
            Clear filters
          </button>
        ) : null}
        <span className="count">{events.length} events</span>
      </div>

      <div className="kind-chips" role="group" aria-label="Event types">
        {KINDS.map((k) => (
          <button key={k.kind} className={`chip kind-chip ${kinds.includes(k.kind) ? "on" : ""}`} aria-pressed={kinds.includes(k.kind)} onClick={() => toggleKind(k.kind)}>
            <Icon name={k.icon} size={12} /> {k.label} <span className="muted">{counts[k.kind]}</span>
          </button>
        ))}
      </div>

      <div className="card feed">
        {events.length === 0 ? (
          <div className="empty">
            {all.length === 0 ? "Nothing loaded yet. Refresh to read activity from GitHub." : "No events match these filters. Try a longer time range."}
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.day} aria-label={g.day}>
              <h3 className="feed-day">{g.day}</h3>
              <ul className="feed-list">
                {g.items.map((e) => (
                  <li key={e.id} className={`feed-row k-${e.kind}`}>
                    <time dateTime={e.at} title={formatDateTime(e.at)}>
                      {e.kind === "manifest" ? "" : formatTime(e.at, { hour: "2-digit", minute: "2-digit" })}
                    </time>
                    <span className={`feed-icon ${e.result ?? ""}`} aria-hidden>
                      <Icon name={KINDS.find((k) => k.kind === e.kind)!.icon} size={12} />
                    </span>
                    <span className="grow">
                      <span className="title">{e.url ? <ExternalLink href={e.url}>{e.title}</ExternalLink> : e.title}</span>
                      <span className="meta">
                        {e.agentId && <ActivityAgent id={e.agentId} />}
                        <button className="text-btn inline" onClick={() => select(e.agentId ? { kind: "agent", id: e.agentId } : e.repo ? { kind: "repo", id: e.repo } : null)}>
                          {e.detail}
                        </button>
                      </span>
                    </span>
                    {e.result && <span className={`result r-${e.result}`}>{RESULT_LABEL[e.result]}</span>}
                    <span className="muted small nowrap">{relative(e.at)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
        {events.length > shown && (
          <div className="feed-more">
            <button className="btn" onClick={() => setShown((n) => n + PAGE)}>
              Show {Math.min(PAGE, events.length - shown)} more
            </button>
          </div>
        )}
      </div>
      <p className="muted small" style={{ marginTop: 12 }}>
        GitHub keeps the latest 10 commits and 10 default-branch runs per repository in Atlas. Live run logs from n8n and CrewAI arrive with their adapters.
      </p>
    </div>
  );
}

/** Who a run belongs to: the agent's identity, or the owning agent's for one of its automations. */
function ActivityAgent({ id }: { id: string }) {
  const { catalog } = useAtlas();
  const identity = identityFor(id, catalog.agents);
  if (identity.kind === "none") return null;
  return (
    <span className="activity-agent">
      <AgentAvatar identity={identity} size={18} />
      <span>{identity.name}</span>
      <AiAgentLabel />
      {identity.via ? <span className="muted"> via {identity.via} ·</span> : <span className="muted"> ·</span>}
    </span>
  );
}
