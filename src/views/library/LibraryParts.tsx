import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import "../../styles/library.css";
import { useAtlas } from "../../state";
import { Icon } from "../../components/Icon";
import { AgentAvatar } from "../../components/AgentIdentity";
import { identityFor } from "../../registry/identity";
import { formatDateTime } from "../../lib/timezone";
import { relative } from "../../lib/time";
import { archiveOutput, canChangeLibrary, canOpenOnMac, correctCategory, fetchOutput, fetchOutputs, fileUrl, libraryAvailability, libraryOpenedFor, libraryRequestedDocument, openOnMac, reconcileReportsOnce, restoreOutputVersion, retryOutput, saveOnMac, useRequestedDocument } from "../../library/client";
import { CATEGORIES, CATEGORY_LABEL, type ArtifactCategory } from "../../library/taxonomy";
import { categoryAccent } from "../../library/palette";
import { duplicateOf, groupBundles, renditionsOf, type Bundle } from "../../library/bundles";
import { markViewed, toggleFavorite, togglePin, updatePrefs, useLibraryPrefs } from "../../library/prefs";
import { viewerFor } from "../../library/viewers";
import { isHostedWeb, isTauri } from "../../lib/env";
import { libraryIntakeRequest } from "../../library/toKnowledge";
import { sendForReview } from "../../library/knowledgeReview";
import {
  APPROVAL_LABEL,
  FORMAT_LABEL,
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
const IntelligencePanel = lazy(() => import("./viewers/Intelligence").then((m) => ({ default: m.IntelligencePanel })));
const CompareVersions = lazy(() => import("./viewers/Intelligence").then((m) => ({ default: m.CompareVersions })));

// The Output Library drawer: every deliverable agents and workflows produced, kept in the site's
// database and private file storage (server/outputs.ts). It opens over the right side of the map
// (a bottom sheet on a phone) without moving the map, from the toolbar's Library button or the
// Atlas Library. Generated content is untrusted: text is drawn as React text, files
// are served inert by the site, and images/PDFs come only from the authorized same-origin route.

export type StatusFilter = "" | `approval:${Approval}` | `storage:${StorageState}`;
export type Scope = "" | "favorites" | "recent" | "archive";
export type Sort = "" | "produced" | "title" | "size";
export const SCOPES: [Scope, string][] = [["", "All"], ["favorites", "Favorites"], ["recent", "Recent"], ["archive", "Archive"]];
const FORMAT_GLYPH: Record<OutputFormat, string> = { report: "RPT", text: "TXT", image: "IMG", pdf: "PDF", spreadsheet: "XLS", document: "DOC", data: "JSON", other: "FILE" };

export function FormatIcon({ format, ext }: { format: OutputFormat; ext?: string }) {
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

export function ApprovalPill({ approval }: { approval: Approval }) {
  return <span className={`lib-pill a-${approval}`}>{APPROVAL_LABEL[approval]}</span>;
}

export function StorageBadge({ v }: { v: OutputVersion }) {
  if (v.storage === "saved" && v.verifiedAt) return <span className="lib-storage s-verified" title={`Read back and checksum matched ${formatDateTime(v.verifiedAt)}`}><Icon name="check" size={12} /> Retrieval verified</span>;
  if (v.storage === "saved") return <span className="lib-storage s-saved">Saved, not yet verified</span>;
  return <span className={`lib-storage s-${v.storage}`}><Icon name="alert" size={12} /> {STORAGE_LABEL[v.storage]}</span>;
}

/**
 * The Library's list: filters, the site's page of outputs, facets and run bundles. One hook shared by
 * the drawer and the full library, so both ask the site the same way and show the same results.
 */
export function useLibraryList() {
  const { catalog } = useAtlas();
  const availability = useMemo(libraryAvailability, []);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [format, setFormat] = useState<OutputFormat | "">("");
  const [category, setCategory] = useState<ArtifactCategory | "">("");
  const [agent, setAgent] = useState(libraryOpenedFor);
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
  const [selected, setSelected] = useState<string | null>(() => libraryRequestedDocument().id || null);
  const [tick, setTick] = useState(0);
  // A link elsewhere in Atlas asked for one document while the Library was already open.
  const requested = useRequestedDocument();
  useEffect(() => {
    if (requested.n && requested.id) setSelected(requested.id);
  }, [requested.n, requested.id]);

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
  const select = useCallback((id: string) => {
    setSelected(id);
    markViewed(id);
  }, []);
  const counts = data?.categories;
  const clearFilters = () => {
    setQ("");
    setFormat("");
    setCategory("");
    setAgent("");
    setProject("");
    setStatus("");
    setScope("");
    setCollection("");
  };
  const refresh = () => setTick((n) => n + 1);
  return { availability, q, setQ, query, format, setFormat, category, setCategory, agent, setAgent, project, setProject, status, setStatus, scope, setScope, collection, setCollection, sort, setSort, prefs, page, setPage, data, state, error, selected, setSelected, setTick, agents, projects, projectName, projectOf, total, from, to, filtered, entries, ordered, select, counts, clearFilters, refresh };
}
export type LibraryList = ReturnType<typeof useLibraryList>;


/**
 * One agent's outputs from one recorded workflow run, folded into one row (src/library/bundles.ts).
 * Opens to its files; formed only from a recorded run link or shared execution id, never guessed.
 */
export function BundleRow({ b, selected, onSelect, defaultOpen = false }: { b: Bundle; selected: string | null; onSelect: (id: string) => void; defaultOpen?: boolean }) {
  const { catalog } = useAtlas();
  const holdsSelected = b.outputs.some((o) => o.id === selected);
  const [open, setOpen] = useState(defaultOpen || holdsSelected);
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

export function OutputRow({ o, selected, onSelect, nested, favorite, pinned }: { o: OutputSummary; selected: boolean; onSelect: () => void; nested?: boolean; favorite?: boolean; pinned?: boolean }) {
  const { catalog } = useAtlas();
  const v = o.latest;
  const who = identityFor(v.agent, catalog.agents);
  return (
    <li>
      <button type="button" className={`lib-item ${selected ? "on" : ""}${nested ? " nested" : ""}`} aria-current={selected || undefined} onClick={onSelect}>
        <FormatIcon format={v.format} ext={v.extension} />
        <span className="lib-item-main">
          <span className="lib-item-title">{pinned && <span className="lib-pin-mark" title="Pinned"><Icon name="pin" size={12} /><span className="sr-only">Pinned </span></span>}{favorite && <span className="lib-fav-mark" aria-label="Favorite" title="Favorite">★ </span>}{v.title}</span>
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

export function OutputDetailPane({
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
  reader = false,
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
  /**
   * The full library's reading layout (Khaneil's pick A, Dec 13): the document fills the middle and
   * its details sit in a panel on the right that folds away (kept per device in library prefs).
   * The drawer keeps the stacked layout.
   */
  reader?: boolean;
}) {
  const { catalog } = useAtlas();
  const libPrefs = useLibraryPrefs();
  const contextOpen = !libPrefs.panelCollapsed;
  const [change, setChange] = useState<{ text: string; bad: boolean } | null>(null);
  const [changing, setChanging] = useState(false);
  const [comparing, setComparing] = useState(false);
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
  const previous = detail.history.find((h) => h.version < v.version) ?? null;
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

  const top = (
    <>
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
            {v.category && <span className={`lib-cat tinted ${categoryAccent(v.category)}`} title={v.categoryReason ? `Classified from: ${v.categoryReason}` : undefined}>{CATEGORY_LABEL[v.category]}</span>}
            {FORMAT_LABEL[v.format]} · {sizeLabel(v.size)} · version {v.version} of {detail.versions}{v.version === detail.latest.version ? " (latest)" : ""}
            {dupOf != null && <span className="lib-dup" title="Same SHA-256 checksum: the producer sent identical bytes again"> · same file as v{dupOf}</span>}
          </p>
        </div>
        {reader && (
          <button type="button" className={`lib-pin${libPrefs.pinned.includes(detail.id) ? " on" : ""}`} aria-pressed={libPrefs.pinned.includes(detail.id)} title={libPrefs.pinned.includes(detail.id) ? "Unpin from the top of the list (this device)" : "Pin to the top of the list (this device)"} onClick={() => togglePin(detail.id)}>
            <Icon name="pin" size={14} />
            {libPrefs.pinned.includes(detail.id) ? "Pinned" : "Pin"}
          </button>
        )}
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
        {!reader && (
          <button type="button" className="lib-btn" disabled={!canFile} aria-expanded={preview} onClick={() => setPreview(!preview)} title={choice.planned ? `${choice.planned.label} is coming later; this shows the file's details` : choice.viewer.label}>
          <Icon name="focus" size={14} /> {preview ? "Hide viewer" : "View"}
        </button>
        )}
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
        {reader && !contextOpen && (
          <button type="button" className="lib-btn" onClick={() => updatePrefs({ panelCollapsed: false })} title="Show this document's details, provenance and key points">
            <Icon name="expand" size={14} /> Details
          </button>
        )}
      </div>

      {macNote && <p className={`lib-sub lib-mac-note${macNote.bad ? " bad" : ""}`} role={macNote.bad ? "alert" : "status"}>{macNote.text}</p>}

      {(preview || reader) && canFile && (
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

    </>
  );

  const context = (
    <>
      {v.summary && <p className="lib-summary">{v.summary}</p>}
      {v.executiveSummary && v.executiveSummary !== v.summary && (
        <div className="lib-from-file">
          <b className="lib-sub">Executive summary, sent with the file</b>
          <p>{v.executiveSummary}</p>
        </div>
      )}
      {v.description && <p className="lib-sub">{v.description}</p>}
      {(v.tags?.length || (v.confidentiality && v.confidentiality !== "internal") || v.department) && (
        <p className="lib-tags">
          {v.confidentiality && v.confidentiality !== "internal" && <span className={`lib-conf c-${v.confidentiality}`}>{v.confidentiality[0].toUpperCase() + v.confidentiality.slice(1)}</span>}
          {v.department && <span className="lib-tag">{v.department}</span>}
          {v.tags?.map((t) => <span key={t} className="lib-tag">#{t}</span>)}
        </p>
      )}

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
        {/* Which mission and goal the file was made for (migration 0003); older files say none. */}
        <dt>Mission</dt>
        <dd>{v.missionCode ?? <span className="lib-sub">{v.missionCode === undefined ? "Not recorded yet" : "None"}</span>}</dd>
        <dt>Goal</dt>
        <dd>{v.goalCode ?? <span className="lib-sub">{v.goalCode === undefined ? "Not recorded yet" : "None"}</span>}</dd>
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

      <Suspense fallback={null}>
        <IntelligencePanel id={detail.id} v={v} siblings={siblings} onSelect={onSelect} />
      </Suspense>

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
        {(isHostedWeb() || isTauri()) && (
          <button
            type="button"
            className="lib-btn"
            disabled={changing}
            title="Screens this version's summary on this device and adds it to Knowledge review. Agents in its area can read it at once, marked unreviewed (a confidential report waits for you)."
            onClick={() =>
              act(async () => {
                const req = libraryIntakeRequest(detail.id, v);
                if ("error" in req) throw new Error(req.error);
                const r = await sendForReview(req.body, req.key);
                if (!r.ok) throw new Error(r.message);
                return { message: r.queued ? `${r.message} Approve it in Knowledge review.` : r.message };
              }, "Sent to Knowledge review.")
            }
          >
            Send to knowledge review
          </button>
        )}
      </div>
      <p id="lib-organize-note" className="lib-sub">
        {!web ? "Change these from the Atlas web page." : !intelligence ? "Category corrections and archiving turn on once the Library's database update (migration 0002) is applied." : "Corrections are kept with the output and recorded in its history."}
      </p>
      {change && <p className={`lib-sub lib-mac-note${change.bad ? " bad" : ""}`} role={change.bad ? "alert" : "status"}>{change.text}</p>}

      <h4 className="lib-h4">
        Version history
        {previous && !comparing && (
          <button type="button" className="lib-link lib-h4-action" onClick={() => setComparing(true)}>
            Compare v{v.version} with v{previous.version}
          </button>
        )}
      </h4>
      {comparing && previous && (
        <Suspense fallback={<p className="lib-empty">Comparing…</p>}>
          <CompareVersions id={detail.id} older={previous} newer={v} onClose={() => setComparing(false)} />
        </Suspense>
      )}
      <ol className="lib-versions">
        {detail.history.map((h) => (
          <li key={h.version}>
            <button type="button" className={h.version === v.version ? "on" : ""} aria-current={h.version === v.version || undefined} onClick={() => { setVersion(h.version); setMacNote(null); setComparing(false); }}>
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
    </>
  );

  if (!reader)
    return (
      <section className="lib-detail" aria-labelledby="lib-detail-title">
        {top}
        {context}
      </section>
    );
  return (
    <section className={`lib-detail lib-reading${contextOpen ? "" : " context-closed"}`} aria-labelledby="lib-detail-title">
      <div className="lib-reader">{top}</div>
      {contextOpen ? (
        <aside className="lib-context" aria-label="About this document">
          <div className="lib-context-head">
            <h4 className="lib-h4">About this document</h4>
            <button type="button" className="lib-icon-btn" onClick={() => updatePrefs({ panelCollapsed: true })} title="Hide details for more reading room">
              <Icon name="collapse" size={14} />
              <span className="sr-only">Hide details</span>
            </button>
          </div>
          {context}
        </aside>
      ) : null}
    </section>
  );
}
