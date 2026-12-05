import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import "../../styles/library.css";
import { useAtlas } from "../../state";
import { Icon } from "../../components/Icon";
import { AgentAvatar } from "../../components/AgentIdentity";
import { identityFor } from "../../registry/identity";
import { focusTasks } from "../../tasks/focus";
import { formatDateTime } from "../../lib/timezone";
import { relative } from "../../lib/time";
import { archiveOutput, canChangeLibrary, canOpenOnMac, closeLibrary, correctCategory, fetchOutput, fetchOutputs, fileUrl, libraryAvailability, openOnMac, reconcileReportsOnce, restoreOutputVersion, retryOutput, saveOnMac } from "../../library/client";
import { CATEGORIES, CATEGORY_LABEL, type ArtifactCategory } from "../../library/taxonomy";
import { duplicateOf, groupBundles, renditionsOf, type Bundle } from "../../library/bundles";
import { SMART_COLLECTIONS } from "../../library/collections";
import { markViewed, toggleFavorite, useLibraryPrefs } from "../../library/prefs";
import { viewerFor } from "../../library/viewers";
import { isTauri } from "../../lib/env";
import {
  APPROVAL_LABEL,
  FORMAT_LABEL,
  FORMATS,
  LIBRARY_BUILDING_NAME,
  safeFilename,
  sizeLabel,
  STORAGE_LABEL,
  type Approval,
  type ListPage,
  type OutputDetail,
  type OutputFormat,
  type OutputSummary,
  type OutputVersion,
  type StorageState,
} from "../../library/model";

// The native viewers load only when a file is opened, so the map never carries them.
const ArtifactViewer = lazy(() => import("./viewers/ArtifactViewer"));

// The Output Library drawer: every deliverable agents and workflows produced, kept in the site's
// database and private file storage (server/outputs.ts). It opens over the right side of the map
// (a bottom sheet on a phone) without moving the map, from the toolbar's Library button or the
// Atlas Library. Generated content is untrusted: text is drawn as React text, files
// are served inert by the site, and images/PDFs come only from the authorized same-origin route.

type StatusFilter = "" | `approval:${Approval}` | `storage:${StorageState}`;
type Scope = "" | "favorites" | "recent" | "archive";
type Sort = "" | "produced" | "title" | "size";
const SCOPES: [Scope, string][] = [["", "All"], ["favorites", "Favorites"], ["recent", "Recent"], ["archive", "Archive"]];
const FORMAT_GLYPH: Record<OutputFormat, string> = { report: "RPT", text: "TXT", image: "IMG", pdf: "PDF", spreadsheet: "XLS", document: "DOC", data: "JSON", other: "FILE" };

function FormatIcon({ format, ext }: { format: OutputFormat; ext?: string }) {
  const glyph = ext && ext.length <= 4 ? ext.toUpperCase() : FORMAT_GLYPH[format];
  return (
    <span className={`lib-format f-${format}`} aria-hidden>
      <svg viewBox="0 0 24 30" width="24" height="30">
        <path d="M2 2h13l7 7v19H2z" fill="currentColor" opacity="0.16" />
        <path d="M2 2h13l7 7v19H2zM15 2v7h7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
      <b>{glyph}</b>
    </span>
  );
}

function ApprovalPill({ approval }: { approval: Approval }) {
  return <span className={`lib-pill a-${approval}`}>{APPROVAL_LABEL[approval]}</span>;
}

function StorageBadge({ v }: { v: OutputVersion }) {
  if (v.storage === "saved" && v.verifiedAt) return <span className="lib-storage s-verified" title={`Read back and checksum matched ${formatDateTime(v.verifiedAt)}`}><Icon name="check" size={12} /> Retrieval verified</span>;
  if (v.storage === "saved") return <span className="lib-storage s-saved">Saved, not yet verified</span>;
  return <span className={`lib-storage s-${v.storage}`}><Icon name="alert" size={12} /> {STORAGE_LABEL[v.storage]}</span>;
}

export function OutputLibrary({ phone }: { phone: boolean }) {
  const { catalog, setView } = useAtlas();
  const availability = useMemo(libraryAvailability, []);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [format, setFormat] = useState<OutputFormat | "">("");
  const [category, setCategory] = useState<ArtifactCategory | "">("");
  const [agent, setAgent] = useState("");
  const [project, setProject] = useState("");
  const [status, setStatus] = useState<StatusFilter>("");
  const [scope, setScope] = useState<Scope>("");
  const [collection, setCollection] = useState("");
  const [sort, setSort] = useState<Sort>("");
  const prefs = useLibraryPrefs();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListPage | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const root = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Typing settles for a moment before asking the site.
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [query, format, category, agent, project, status, scope, collection, sort]);
  // Favorites and recent are lists of ids kept on this device; the site returns just those outputs.
  const scopeIds = scope === "favorites" ? prefs.favorites.join(",") : scope === "recent" ? prefs.recent.map((r) => r.id).join(",") : undefined;

  const projectAgents = useMemo(() => (project ? catalog.agents.filter((a) => a.projectId === project).map((a) => a.id) : []), [catalog.agents, project]);
  useEffect(() => {
    if (!availability.ok) return;
    const ac = new AbortController();
    setState("loading");
    const [kind, value] = status ? status.split(":") : ["", ""];
    fetchOutputs({ q: query, format, category, agent, project, page, projectAgents, approval: kind === "approval" ? (value as Approval) : "", storage: kind === "storage" ? (value as StorageState) : "", collection, sort, archived: scope === "archive" ? "only" : "", ids: scopeIds }, ac.signal)
      .then((d) => {
        setData(d);
        setState("ready");
        setError(null);
      })
      .catch((e) => {
        if (ac.signal.aborted) return;
        setState("error");
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => ac.abort();
  }, [availability.ok, query, format, category, agent, project, status, page, projectAgents, tick, collection, sort, scope, scopeIds]);

  // Reports stored before the Library existed (or while storage was off) are archived automatically
  // the first time the Library opens with storage connected.
  const storageReady = !!data?.configured && !!data.storageConnected && data.environment !== "development";
  useEffect(() => {
    if (!storageReady) return;
    let live = true;
    void reconcileReportsOnce().then((r) => {
      if (live && r && r.created > 0) setTick((t) => t + 1);
    });
    return () => {
      live = false;
    };
  }, [storageReady]);

  // Focus lands in the drawer on open; Escape closes from anywhere inside it.
  useEffect(() => {
    search.current?.focus({ preventScroll: true });
  }, []);
  const onKeyDown = (e: ReactKeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      if (selected && phone) setSelected(null);
      else closeLibrary();
    }
  };
  const onListKey = (e: ReactKeyboardEvent<HTMLUListElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const items = [...(listRef.current?.querySelectorAll<HTMLButtonElement>("button.lib-item") ?? [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : Math.max(0, Math.min(items.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
    items[next].focus();
  };

  const agents = useMemo(() => {
    const ids = new Set([...(data?.facets.agents ?? []), ...(agent ? [agent] : [])]);
    return [...ids].map((id) => ({ id, name: identityFor(id, catalog.agents).name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [data?.facets.agents, agent, catalog.agents]);
  const projectName = useCallback((id: string | null) => (id ? (catalog.projects.find((p) => p.id === id)?.name ?? id) : null), [catalog.projects]);
  const projectOf = useCallback((v: OutputVersion) => v.project ?? catalog.agents.find((a) => a.id === v.agent)?.projectId ?? null, [catalog.agents]);
  const projects = useMemo(() => {
    const ids = new Set<string>(data?.facets.projects ?? []);
    for (const id of data?.facets.agents ?? []) {
      const p = catalog.agents.find((a) => a.id === id)?.projectId;
      if (p) ids.add(p);
    }
    if (project) ids.add(project);
    return [...ids].map((id) => ({ id, name: projectName(id)! })).sort((a, b) => a.name.localeCompare(b.name));
  }, [data?.facets, project, catalog.agents, projectName]);

  const total = data?.total ?? 0;
  const from = total ? (page - 1) * (data?.pageSize ?? 20) + 1 : 0;
  const to = Math.min(total, page * (data?.pageSize ?? 20));
  const filtered = !!(query || format || category || agent || project || status || scope || collection);
  // Recent keeps the order things were opened in; everything else keeps the site's order.
  const ordered = useMemo(() => {
    const list = data?.outputs ?? [];
    if (scope !== "recent") return list;
    const at = new Map(prefs.recent.map((r, i) => [r.id, i]));
    return [...list].sort((a, b) => (at.get(a.id) ?? 999) - (at.get(b.id) ?? 999));
  }, [data?.outputs, scope, prefs.recent]);
  const entries = useMemo(() => (scope === "recent" ? ordered.map((o) => ({ kind: "single" as const, output: o })) : groupBundles(ordered)), [ordered, scope]);
  const select = (id: string) => {
    setSelected(id);
    markViewed(id);
  };
  const counts = data?.categories;
  const showDetail = !!selected;

  return (
    <aside
      ref={root}
      className={`lib-drawer ${phone ? "sheet" : ""} ${showDetail ? "has-detail" : ""}`}
      role="dialog"
      aria-modal="false"
      aria-labelledby="lib-title"
      onKeyDown={onKeyDown}
      onWheel={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <header className="lib-head">
        <div>
          <div className="lib-eyebrow">{LIBRARY_BUILDING_NAME}</div>
          <h2 id="lib-title">Output Library</h2>
          {availability.ok && data && <p className="lib-sub">{total} output{total === 1 ? "" : "s"}{filtered ? " match" : " kept"}{data.storageConnected ? "" : " · file storage not connected"}</p>}
        </div>
        <button type="button" className="lib-close" onClick={closeLibrary} aria-label="Close Output Library" title="Close (Esc)">
          <Icon name="close" size={18} />
        </button>
      </header>

      {!availability.ok ? (
        <p className="lib-banner info">{availability.message}</p>
      ) : (
        <>
          {data?.environment === "development" && (
            <p className="lib-banner dev" role="note">
              <b>Development examples.</b> This local preview stores files in memory, not in Atlas storage. Nothing here is production data.
            </p>
          )}
          {data && !data.configured && <p className="lib-banner warn">The Library's database isn't connected on the site (the LIVE D1 binding is missing).</p>}
          {data?.configured && !data.storageConnected && (
            <p className="lib-banner warn" role="status">
              <b>File storage isn't connected.</b> Outputs are recorded, but their files can't be saved until the site's private R2 bucket (OUTPUTS) is bound.
            </p>
          )}

          <div className="lib-body">
            <section className={`lib-list-pane ${phone && showDetail ? "hidden" : ""}`} aria-label="Outputs">
              <div className="lib-search">
                <Icon name="search" size={15} />
                <input ref={search} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, agent, task or text" aria-label="Search outputs by title, agent, task or text" />
              </div>
              <div className="lib-scopes" role="group" aria-label="Show">
                {SCOPES.map(([s2, label]) => (
                  <button type="button" key={s2 || "all"} className={scope === s2 ? "on" : ""} aria-pressed={scope === s2} onClick={() => setScope(s2)}>
                    {label}
                    {s2 === "favorites" && prefs.favorites.length ? <span className="lib-chip-n">{prefs.favorites.length}</span> : null}
                  </button>
                ))}
              </div>
              <div className="lib-chips" role="group" aria-label="Category">
                <button type="button" className={category === "" ? "on" : ""} aria-pressed={category === ""} onClick={() => setCategory("")}>All</button>
                {CATEGORIES.filter((c) => (counts ? (counts[c] ?? 0) > 0 || category === c : c !== "archived")).map((c) => (
                  <button type="button" key={c} className={category === c ? "on" : ""} aria-pressed={category === c} onClick={() => setCategory(category === c ? "" : c)}>
                    {CATEGORY_LABEL[c]}
                    {counts?.[c] ? <span className="lib-chip-n">{counts[c]}</span> : null}
                  </button>
                ))}
              </div>
              <div className="lib-filters">
                <label>
                  <span className="sr-only">File type</span>
                  <select value={format} onChange={(e) => setFormat(e.target.value as OutputFormat | "")} aria-label="Filter by file type">
                    <option value="">Any file type</option>
                    {FORMATS.filter((f) => f !== "other").map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
                  </select>
                </label>
                <label>
                  <span className="sr-only">Agent</span>
                  <select value={agent} onChange={(e) => setAgent(e.target.value)} aria-label="Filter by agent">
                    <option value="">All agents</option>
                    {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <label>
                  <span className="sr-only">Project</span>
                  <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Filter by project">
                    <option value="">All projects</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <label>
                  <span className="sr-only">Status</span>
                  <select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} aria-label="Filter by status">
                    <option value="">Any status</option>
                    <option value="approval:awaiting">Awaiting approval</option>
                    <option value="approval:approved">Approved</option>
                    <option value="approval:rejected">Rejected</option>
                    <option value="storage:failed">File not saved</option>
                    <option value="storage:pending">Saving</option>
                  </select>
                </label>
                <label>
                  <span className="sr-only">Collection</span>
                  <select value={collection} onChange={(e) => setCollection(e.target.value)} aria-label="Smart collection">
                    <option value="">Any collection</option>
                    {SMART_COLLECTIONS.map((c) => <option key={c.id} value={c.id} title={c.description}>{c.name}</option>)}
                  </select>
                </label>
                <label>
                  <span className="sr-only">Sort</span>
                  <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort by">
                    <option value="">Newest first</option>
                    <option value="produced">Produced date</option>
                    <option value="title">Name</option>
                    <option value="size">Largest first</option>
                  </select>
                </label>
              </div>
              {scope === "archive" && data && !data.intelligence && <p className="lib-banner info" role="note">Archiving turns on once the Library's database update (migration 0002) is applied. Nothing is archived yet.</p>}

              {state === "error" && (
                <div className="lib-banner bad" role="alert">
                  Couldn't load the Library: {error}{" "}
                  <button type="button" className="lib-link" onClick={() => setTick((n) => n + 1)}>Try again</button>
                </div>
              )}
              <ul ref={listRef} className="lib-list" aria-label="Outputs" aria-busy={state === "loading"} onKeyDown={onListKey}>
                {entries.map((e) =>
                  e.kind === "single" ? (
                    <OutputRow key={e.output.id} o={e.output} selected={e.output.id === selected} onSelect={() => select(e.output.id)} favorite={prefs.favorites.includes(e.output.id)} />
                  ) : (
                    <BundleRow key={e.key} b={e} selected={selected} onSelect={select} />
                  ),
                )}
              </ul>
              {state === "ready" && data && data.outputs.length === 0 && (
                <div className="lib-empty">
                  {filtered ? (
                    <>
                      <p>{scope === "favorites" && !prefs.favorites.length ? "No favorites yet. Star an output to keep it here." : scope === "recent" && !prefs.recent.length ? "Nothing opened yet on this device." : "No outputs match these filters."}</p>
                      <button type="button" className="lib-link" onClick={() => { setQ(""); setFormat(""); setCategory(""); setAgent(""); setProject(""); setStatus(""); setScope(""); setCollection(""); }}>Clear filters</button>
                    </>
                  ) : (
                    <p>No outputs yet. Reports and files appear here as agents and workflows save them.</p>
                  )}
                </div>
              )}
              {state === "loading" && !data && <p className="lib-empty">Loading outputs…</p>}
              {total > 0 && (
                <nav className="lib-pager" aria-label="Pages">
                  <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page">‹</button>
                  <span aria-live="polite">{from}–{to} of {total}</span>
                  <button type="button" disabled={to >= total} onClick={() => setPage(page + 1)} aria-label="Next page">›</button>
                </nav>
              )}
            </section>

            {selected && (
              <OutputDetailPane
                key={selected}
                id={selected}
                phone={phone}
                projectOf={projectOf}
                projectName={projectName}
                onBack={() => {
                  setSelected(null);
                  requestAnimationFrame(() => listRef.current?.querySelector<HTMLButtonElement>("button.lib-item")?.focus());
                }}
                onOpenTask={(taskId) => {
                  focusTasks({}, taskId);
                  closeLibrary();
                  setView("tasks");
                }}
                onChanged={() => setTick((n) => n + 1)}
                onSelect={select}
                siblings={data?.outputs ?? []}
                intelligence={!!data?.intelligence}
                favorite={prefs.favorites.includes(selected)}
              />
            )}
          </div>
        </>
      )}
    </aside>
  );
}

/**
 * One agent's outputs from one recorded workflow run, folded into one row (src/library/bundles.ts).
 * Opens to its files; formed only from a recorded run link or shared execution id, never guessed.
 */
function BundleRow({ b, selected, onSelect }: { b: Bundle; selected: string | null; onSelect: (id: string) => void }) {
  const { catalog } = useAtlas();
  const holdsSelected = b.outputs.some((o) => o.id === selected);
  const [open, setOpen] = useState(holdsSelected);
  const who = identityFor(b.agent, catalog.agents);
  const id = b.task ?? b.workflow;
  const title = id ? id.replace(/[-_]+/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "Workflow run";
  return (
    <li className={`lib-bundle${open ? " open" : ""}`}>
      <button type="button" className={`lib-item lib-bundle-head${holdsSelected && !open ? " on" : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="lib-bundle-glyph" aria-hidden="true">
          <Icon name="layers" size={16} />
          <b>{b.outputs.length}</b>
        </span>
        <span className="lib-item-main">
          <span className="lib-item-title">{title}</span>
          <span className="lib-item-meta">
            <AgentAvatar identity={who} size={18} />
            <span>{who.name} · {b.outputs.length} files</span>
            <span aria-hidden>·</span>
            <time dateTime={b.producedAt} title={`${formatDateTime(b.producedAt)} · ${b.runLabel}`}>{relative(b.producedAt)}</time>
          </span>
        </span>
        <span className="lib-item-side">
          {b.awaiting > 0 && <span className="lib-pill a-awaiting">{b.awaiting} awaiting</span>}
          <span className="lib-bundle-caret" aria-hidden="true">{open ? "▾" : "▸"}</span>
        </span>
      </button>
      {open && (
        <ul className="lib-bundle-items" aria-label={`Files from ${b.runLabel}`}>
          {b.outputs.map((o) => <OutputRow key={o.id} o={o} selected={o.id === selected} onSelect={() => onSelect(o.id)} nested />)}
          {b.runUrl && (
            <li className="lib-bundle-run">
              <a href={b.runUrl} target="_blank" rel="noreferrer noopener">Open {b.runLabel} <Icon name="external" size={11} /></a>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

function OutputRow({ o, selected, onSelect, nested, favorite }: { o: OutputSummary; selected: boolean; onSelect: () => void; nested?: boolean; favorite?: boolean }) {
  const { catalog } = useAtlas();
  const v = o.latest;
  const who = identityFor(v.agent, catalog.agents);
  return (
    <li>
      <button type="button" className={`lib-item ${selected ? "on" : ""}${nested ? " nested" : ""}`} aria-current={selected || undefined} onClick={onSelect}>
        <FormatIcon format={v.format} ext={v.extension} />
        <span className="lib-item-main">
          <span className="lib-item-title">{favorite && <span className="lib-fav-mark" aria-label="Favorite" title="Favorite">★ </span>}{v.title}</span>
          <span className="lib-item-meta">
            {!nested && <AgentAvatar identity={who} size={18} />}
            <span>{nested ? (v.category ? CATEGORY_LABEL[v.category] : FORMAT_LABEL[v.format]) : who.name}</span>
            <span aria-hidden>·</span>
            <time dateTime={v.producedAt} title={formatDateTime(v.producedAt)}>{relative(v.producedAt)}</time>
            {o.versions > 1 && <span className="lib-ver" title={`Latest of ${o.versions} versions`}>v{v.version}</span>}
            {v.sample && <span className="lib-sample">Example</span>}
          </span>
        </span>
        <span className="lib-item-side">
          {v.approval !== "not_required" && <ApprovalPill approval={v.approval} />}
          {v.storage !== "saved" && <span className={`lib-storage s-${v.storage}`}><Icon name="alert" size={11} /> {STORAGE_LABEL[v.storage]}</span>}
        </span>
      </button>
    </li>
  );
}

function OutputDetailPane({
  id,
  phone,
  projectOf,
  projectName,
  onBack,
  onOpenTask,
  onChanged,
  onSelect,
  siblings,
  intelligence,
  favorite,
}: {
  id: string;
  phone: boolean;
  projectOf: (v: OutputVersion) => string | null;
  projectName: (id: string | null) => string | null;
  onBack: () => void;
  onOpenTask: (taskId: string) => void;
  onChanged: () => void;
  onSelect: (id: string) => void;
  siblings: readonly OutputSummary[];
  intelligence: boolean;
  favorite: boolean;
}) {
  const { catalog } = useAtlas();
  const [change, setChange] = useState<{ text: string; bad: boolean } | null>(null);
  const [changing, setChanging] = useState(false);
  const [detail, setDetail] = useState<OutputDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [preview, setPreview] = useState(true);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [macBusy, setMacBusy] = useState(false);
  const [macNote, setMacNote] = useState<{ text: string; bad: boolean } | null>(null);
  const mac = useMemo(isTauri, []);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const ac = new AbortController();
    fetchOutput(id, ac.signal)
      .then((d) => {
        setDetail(d);
        setErr(null);
      })
      .catch((e) => !ac.signal.aborted && setErr(e instanceof Error ? e.message : String(e)));
    return () => ac.abort();
  }, [id, tick]);
  useEffect(() => {
    if (phone) heading.current?.focus({ preventScroll: true });
  }, [phone, detail?.id]);

  if (err) return <section className="lib-detail"><p className="lib-banner bad" role="alert">Couldn't load this output: {err}</p></section>;
  if (!detail) return <section className="lib-detail" aria-busy="true"><p className="lib-empty">Loading…</p></section>;
  const v = detail.history.find((h) => h.version === (version ?? detail.latest.version)) ?? detail.latest;
  const who = identityFor(v.agent, catalog.agents);
  const project = projectOf(v);
  const canFile = v.storage === "saved";
  const choice = viewerFor(v.mime, v.title);
  const building = v.building ? (catalog.projects.find((p) => p.id === v.building)?.name ?? v.building) : null;
  const fileName = safeFilename(v.title, v.mime);
  const renditions = renditionsOf(detail, siblings);
  const dupOf = duplicateOf(v, detail.history);
  const web = canChangeLibrary();
  // Library changes (category, archive, restore) go to the site, then the list and this pane reload.
  const act = async (fn: () => Promise<{ message?: string } | unknown>, done: string) => {
    setChanging(true);
    setChange(null);
    try {
      const r = (await fn()) as { message?: string } | null;
      setChange({ text: r?.message ?? done, bad: false });
      setTick((n) => n + 1);
      onChanged();
    } catch (e) {
      setChange({ text: e instanceof Error ? e.message : String(e), bad: true });
    }
    setChanging(false);
  };
  // The Mac app opens files in their default app or saves them where Khaneil picks.
  const onMac = async (action: "open" | "save") => {
    setMacBusy(true);
    setMacNote(null);
    try {
      if (action === "open") await openOnMac(detail.id, v.version, fileName);
      else if (await saveOnMac(detail.id, v.version, fileName)) setMacNote({ text: `Saved ${fileName}.`, bad: false });
    } catch (e) {
      setMacNote({ text: e instanceof Error ? e.message : String(e), bad: true });
    }
    setMacBusy(false);
  };

  return (
    <section className="lib-detail" aria-labelledby="lib-detail-title">
      {phone && (
        <button type="button" className="lib-link lib-back" onClick={onBack}>
          ‹ All outputs
        </button>
      )}
      <div className="lib-detail-head">
        <FormatIcon format={v.format} ext={v.extension} />
        <div>
          <h3 id="lib-detail-title" ref={heading} tabIndex={-1}>{v.title}</h3>
          {v.archivedAt && <span className="lib-cat archived">Archived</span>}
          <p className="lib-sub">
            {v.category && <span className="lib-cat" title={v.categoryReason ? `Classified from: ${v.categoryReason}` : undefined}>{CATEGORY_LABEL[v.category]}</span>}
            {FORMAT_LABEL[v.format]} · {sizeLabel(v.size)} · version {v.version} of {detail.versions}{v.version === detail.latest.version ? " (latest)" : ""}
            {dupOf != null && <span className="lib-dup" title="Same SHA-256 checksum: the producer sent identical bytes again"> · same file as v{dupOf}</span>}
          </p>
        </div>
        <button type="button" className={`lib-star${favorite ? " on" : ""}`} aria-pressed={favorite} aria-label={favorite ? "Remove from favorites" : "Add to favorites"} title={favorite ? "Remove from favorites (this device)" : "Add to favorites (this device)"} onClick={() => toggleFavorite(detail.id)}>
          {favorite ? "★" : "☆"}
        </button>
      </div>
      {v.sample && <p className="lib-banner dev">Development example, not production data.</p>}
      {v.storage !== "saved" && (
        <div className="lib-banner bad" role="alert">
          <b>{v.storage === "pending" ? "The file is still being saved." : "The file for this output wasn't saved."}</b> {v.storageError ?? ""}
          {v.via === "agent_report" && v.storage === "failed" && !canChangeLibrary() && <span className="lib-sub"> Retry it from the Atlas web page.</span>}
          {v.via === "agent_report" && v.storage === "failed" && canChangeLibrary() && (
            <>
              {" "}
              <button
                type="button"
                className="lib-link"
                disabled={retrying === "busy"}
                onClick={async () => {
                  setRetrying("busy");
                  try {
                    const r = await retryOutput(detail.id, v.version);
                    setRetrying(r.message ?? (r.storage === "saved" ? "Saved." : "Still not saved."));
                  } catch (e) {
                    setRetrying(e instanceof Error ? e.message : String(e));
                  }
                  setTick((n) => n + 1);
                  onChanged();
                }}
              >
                Retry from the stored report
              </button>
            </>
          )}
          {retrying && retrying !== "busy" && <span className="lib-sub"> {retrying}</span>}
        </div>
      )}

      <div className="lib-actions">
        <button type="button" className="lib-btn" disabled={!canFile} aria-expanded={preview} onClick={() => setPreview(!preview)} title={choice.planned ? `${choice.planned.label} is coming later; this shows the file's details` : choice.viewer.label}>
          <Icon name="focus" size={14} /> {preview ? "Hide viewer" : "View"}
        </button>
        {canFile && mac ? (
          <>
            {canOpenOnMac(fileName) && (
              <button type="button" className="lib-btn primary" disabled={macBusy} onClick={() => onMac("open")}>
                <Icon name="external" size={14} /> Open
              </button>
            )}
            <button type="button" className={`lib-btn${canOpenOnMac(fileName) ? "" : " primary"}`} disabled={macBusy} onClick={() => onMac("save")}>
              <Icon name="download" size={14} /> Save to Mac…
            </button>
          </>
        ) : canFile ? (
          <a className="lib-btn primary" href={fileUrl(detail.id, v.version, "download")} download>
            <Icon name="download" size={14} /> Download
          </a>
        ) : (
          <button type="button" className="lib-btn primary" disabled>
            <Icon name="download" size={14} /> Download
          </button>
        )}
        <button type="button" className="lib-btn" disabled={!v.task} onClick={() => v.task && onOpenTask(v.task)} title={v.task ? `Open ${v.task} in the Task Center` : "No source task was recorded"}>
          <Icon name="tasks" size={14} /> Open source task
        </button>
      </div>

      {macNote && <p className={`lib-sub lib-mac-note${macNote.bad ? " bad" : ""}`} role={macNote.bad ? "alert" : "status"}>{macNote.text}</p>}

      {preview && canFile && (
        <Suspense fallback={<p className="lib-empty">Opening viewer…</p>}>
          <ArtifactViewer
            id={detail.id}
            v={v}
            onOpen={mac && canOpenOnMac(fileName) ? () => onMac("open") : undefined}
            downloadHref={mac ? null : fileUrl(detail.id, v.version, "download")}
            onSave={mac ? () => onMac("save") : undefined}
          />
        </Suspense>
      )}

      {v.summary && <p className="lib-summary">{v.summary}</p>}

      {renditions.length > 0 && (
        <p className="lib-renditions">
          Also as{" "}
          {renditions.map((r, i) => (
            <span key={r.id}>
              {i > 0 && ", "}
              <button type="button" className="lib-link" onClick={() => onSelect(r.id)}>{(r.latest.extension ?? FORMAT_LABEL[r.latest.format]).toUpperCase()}</button>
            </span>
          ))}
        </p>
      )}

      <dl className="lib-facts">
        <dt>Agent</dt>
        <dd className="lib-agent">
          <AgentAvatar identity={who} size={22} />
          <span>{who.name}{who.via ? <span className="lib-sub"> via {who.via}</span> : null}</span>
        </dd>
        <dt>Source task</dt>
        <dd>{v.task ?? <span className="lib-sub">Not recorded</span>}</dd>
        <dt>Workflow / run</dt>
        <dd>
          {v.workflow ? <span>{v.workflow} · </span> : null}
          <span className="lib-mono">{v.execution}</span>
          {v.runUrl && (
            <>
              {" · "}
              <a href={v.runUrl} target="_blank" rel="noreferrer noopener">Open run <Icon name="external" size={11} /></a>
            </>
          )}
        </dd>
        <dt>Project</dt>
        <dd>{projectName(project) ?? <span className="lib-sub">Not recorded</span>}{!v.project && project ? <span className="lib-sub"> (agent's project)</span> : null}</dd>
        {building && (
          <>
            <dt>Building</dt>
            <dd>{building}</dd>
          </>
        )}
        <dt>Produced</dt>
        <dd>{formatDateTime(v.producedAt)}</dd>
        <dt>Approval</dt>
        <dd><ApprovalPill approval={v.approval} /></dd>
        <dt>Storage</dt>
        <dd className="lib-storage-cell">
          <StorageBadge v={v} />
          <span className="lib-sub">
            {v.storageAttempts} attempt{v.storageAttempts === 1 ? "" : "s"}
            {v.checksum ? <> · SHA-256 <span className="lib-mono" title={v.checksum}>{v.checksum.slice(0, 12)}…</span></> : null}
          </span>
          {v.storage === "saved" && v.storageError && <span className="lib-sub">{v.storageError}</span>}
        </dd>
        <dt>Provenance</dt>
        <dd>{v.via ? `Sent by ${v.via === "agent_report" ? "the agent's report" : v.via}` : "Sent through the Library hook"}{v.sourceUrl ? <> · <a href={v.sourceUrl} target="_blank" rel="noreferrer noopener">source</a></> : null}</dd>
      </dl>

      <h4 className="lib-h4">Organize</h4>
      <div className="lib-organize">
        <label>
          <span>Category</span>
          <select
            value={v.categoryOverride ?? ""}
            disabled={!web || !intelligence || changing}
            onChange={(e) => act(() => correctCategory(detail.id, e.target.value || null), e.target.value ? `Filed under ${CATEGORY_LABEL[e.target.value as ArtifactCategory]}.` : "Back to the automatic category.")}
            aria-describedby="lib-organize-note"
          >
            <option value="">Automatic{v.category && !v.categoryOverride ? ` (${CATEGORY_LABEL[v.category]})` : ""}</option>
            {CATEGORIES.filter((c) => c !== "archived").map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </label>
        <button type="button" className="lib-btn" disabled={!web || !intelligence || changing} onClick={() => act(() => archiveOutput(detail.id, !v.archivedAt), v.archivedAt ? "Back in the Library." : "Archived. Find it under Archive; nothing was deleted.")}>
          {v.archivedAt ? "Unarchive" : "Archive"}
        </button>
      </div>
      <p id="lib-organize-note" className="lib-sub">
        {!web ? "Change these from the Atlas web page." : !intelligence ? "Category corrections and archiving turn on once the Library's database update (migration 0002) is applied." : "Corrections are kept with the output and recorded in its history."}
      </p>
      {change && <p className={`lib-sub lib-mac-note${change.bad ? " bad" : ""}`} role={change.bad ? "alert" : "status"}>{change.text}</p>}

      <h4 className="lib-h4">Version history</h4>
      <ol className="lib-versions">
        {detail.history.map((h) => (
          <li key={h.version}>
            <button type="button" className={h.version === v.version ? "on" : ""} aria-current={h.version === v.version || undefined} onClick={() => { setVersion(h.version); setMacNote(null); }}>
              <span>v{h.version}</span>
              <span className="lib-sub">{formatDateTime(h.producedAt)} · {sizeLabel(h.size)}</span>
              <span className={`lib-dot s-${h.storage === "saved" && h.verifiedAt ? "verified" : h.storage}`} aria-label={h.storage === "saved" && h.verifiedAt ? "Retrieval verified" : STORAGE_LABEL[h.storage]} />
            </button>
            {h.version === v.version && h.version !== detail.latest.version && web && h.storage === "saved" && (
              <button type="button" className="lib-link lib-restore" disabled={changing} onClick={() => act(() => restoreOutputVersion(detail.id, h.version), `Restored v${h.version} as a new version.`)} title="Copies this version's file into a new latest version. Nothing is overwritten.">
                Restore as new version
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
