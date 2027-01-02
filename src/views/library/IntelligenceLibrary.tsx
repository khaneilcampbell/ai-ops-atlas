import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useAtlas } from "../../state";
import { Icon } from "../../components/Icon";
import { AgentAvatar } from "../../components/AgentIdentity";
import { identityFor } from "../../registry/identity";
import { dayKey, formatDateTime, formatDay } from "../../lib/timezone";
import { relative } from "../../lib/time";
import { CATEGORIES, CATEGORY_LABEL, type ArtifactCategory } from "../../library/taxonomy";
import { SMART_COLLECTIONS } from "../../library/collections";
import { categoryAccent, collectionAccent } from "../../library/palette";
import { groupBundles } from "../../library/bundles";
import { removeCollection, saveCollection, splitPinned, updatePrefs, VIEW_MODES, type ViewMode } from "../../library/prefs";
import { FORMAT_LABEL, FORMATS, sizeLabel, STORAGE_LABEL, type OutputFormat, type OutputSummary } from "../../library/model";
import { ReportCoverage } from "./ReportCoverage";
import { KnowledgeReview } from "./KnowledgeReview";
import { useVaultSync, vaultLine } from "../../lib/obsidianSync";
import { ApprovalPill, BundleRow, FormatIcon, OutputDetailPane, OutputRow, type LibraryList, type Sort, type StatusFilter } from "./LibraryParts";
import { HowItWorks } from "../../components/HowItWorks";

// The full-screen Intelligence Library, opened from the Output Library drawer's "Full library"
// button (no new tab or navigation entry). Three panels: navigation (scopes, categories, smart
// collections, agents), the results in Khaneil's chosen view (kept on this device), and the
// selected output's viewer and details. It shares the drawer's list (useLibraryList), so filters
// carry over both ways, and every number shown comes from the site's answer for the current filters.

const VIEW_LABEL: Record<ViewMode, string> = { list: "List", grid: "Grid", table: "Table", timeline: "Timeline", collection: "Collections", execution: "By run" };

interface Props {
  lib: LibraryList;
  phone: boolean;
  onClose: () => void;
  onOpenTask: (taskId: string) => void;
  /** As the sidebar's Library page (ATLAS-UX-004B): it fills the page instead of covering the app, and has no close button. */
  asPage?: boolean;
}

export default function IntelligenceLibrary({ lib, phone, onClose, onOpenTask, asPage = false }: Props) {
  const { catalog } = useAtlas();
  const { q, setQ, format, setFormat, category, setCategory, agent, setAgent, project, setProject, status, setStatus, scope, setScope, collection, setCollection, sort, setSort, prefs, page, setPage, data, state, error, selected, setSelected, agents, projects, projectName, projectOf, total, from, to, filtered, entries, ordered, select, counts, clearFilters, refresh } = lib;
  const view = prefs.view;
  const [home, setHome] = useState(!filtered);
  // Knowledge review (Intelligence Evolution Phase 2): its own page in the results panel, not a filter.
  const [knowledge, setKnowledge] = useState(false);
  // Obsidian vault refresh (KNOW-001, option B): Mac app only; setup details live in Settings.
  const vault = useVaultSync();
  // On a phone the navigation is a panel opened from the header; on a desktop it stays open unless hidden.
  const [phoneNav, setPhoneNav] = useState(false);
  const navOpen = phone ? phoneNav : !prefs.navCollapsed;
  const toggleNav = () => (phone ? setPhoneNav(!phoneNav) : updatePrefs({ navCollapsed: !prefs.navCollapsed }));
  const search = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!asPage) search.current?.focus({ preventScroll: true });
  }, [asPage]);
  // Any filter leaves Home for the results.
  useEffect(() => {
    if (filtered) {
      setHome(false);
      setKnowledge(false);
    }
  }, [filtered]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    // Full screen it keeps keys from the map below; as a page, global shortcuts (⌘K) still work.
    if (!asPage) e.stopPropagation();
    if (e.key === "Escape" && !(e.target as HTMLElement).closest(".lib-viewer.full")) {
      e.preventDefault();
      if (selected && (phone || asPage)) setSelected(null);
      else if (!asPage) onClose();
    }
  };

  const go = (change: () => void) => {
    clearFilters();
    change();
    setHome(false);
    setKnowledge(false);
    setPhoneNav(false);
  };
  const navOn = (on: boolean) => (on && !home && !knowledge ? "on" : "");
  const custom = prefs.collections;
  const canSave = filtered && !scope && !collection;

  const results = (() => {
    if (state === "error") return null;
    if (view === "grid") return <GridView items={ordered} selected={selected} onSelect={select} favorites={prefs.favorites} />;
    if (view === "table") return <TableView items={ordered} selected={selected} onSelect={select} sort={sort} setSort={setSort} favorites={prefs.favorites} />;
    if (view === "timeline") return <TimelineView items={ordered} selected={selected} onSelect={select} favorites={prefs.favorites} />;
    if (view === "collection") return <CollectionView items={ordered} selected={selected} onSelect={select} favorites={prefs.favorites} />;
    const list = view === "execution" ? groupBundles(ordered) : entries;
    // Pinned group (layout A, picked Dec 13): pinned documents in this list sit on top, in pin order.
    const pins = view === "execution" ? { pinned: [], rest: ordered } : splitPinned(ordered, prefs.pinned);
    const pinnedIds = new Set(pins.pinned.map((o) => o.id));
    const rest = pins.pinned.length ? list.filter((e) => e.kind !== "single" || !pinnedIds.has(e.output.id)) : list;
    return (
      <ul className="lib-list" aria-label="Outputs" aria-busy={state === "loading"}>
        {pins.pinned.length > 0 && <li className="lib-list-group" role="presentation">Pinned</li>}
        {pins.pinned.map((o) => <OutputRow key={`pin-${o.id}`} o={o} selected={o.id === selected} onSelect={() => select(o.id)} favorite={prefs.favorites.includes(o.id)} pinned />)}
        {pins.pinned.length > 0 && rest.length > 0 && <li className="lib-list-group" role="presentation">{scope === "favorites" ? "Favorites" : scope === "recent" ? "Recent" : "All outputs"}</li>}
        {rest.map((e) =>
          e.kind === "single" ? (
            view === "execution" ? null : <OutputRow key={e.output.id} o={e.output} selected={e.output.id === selected} onSelect={() => select(e.output.id)} favorite={prefs.favorites.includes(e.output.id)} />
          ) : (
            <BundleRow key={e.key} b={e} selected={selected} onSelect={select} defaultOpen={view === "execution"} />
          ),
        )}
        {view === "execution" && !list.some((e) => e.kind === "bundle") && state === "ready" && <li className="lib-empty">No recorded runs with more than one file on this page.</li>}
      </ul>
    );
  })();

  const ui = (
    <div ref={root} className={`ilib${asPage ? " as-page" : ""}${phone ? " phone" : ""}${navOpen ? "" : " nav-collapsed"}${selected ? " has-detail reading" : ""}`} role={asPage ? "region" : "dialog"} aria-modal={asPage ? undefined : true} aria-labelledby="ilib-title" onKeyDown={onKeyDown}>
      <header className="ilib-head">
        <button type="button" className="lib-icon-btn ilib-nav-toggle" onClick={toggleNav} aria-pressed={navOpen} title={navOpen ? "Hide navigation" : "Show navigation"}>
          <Icon name="more" size={16} />
          <span className="sr-only">{navOpen ? "Hide navigation" : "Show navigation"}</span>
        </button>
        <div className="ilib-titles">
          <div className="lib-eyebrow">Atlas Library</div>
          <div className="tool-title"><h2 id="ilib-title">Intelligence Library</h2>{!knowledge && <HowItWorks tool="library" compact={phone} />}</div>
          {vault.available && <div className="ilib-vault-line" role="status">{vault.error ?? vaultLine(vault.status)}</div>}
        </div>
        <div className="lib-search ilib-search">
          <Icon name="search" size={15} />
          <input ref={search} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles, agents, tasks, runs and text" aria-label="Search the library" />
        </div>
        <div className="lib-seg ilib-views" role="group" aria-label="View">
          {VIEW_MODES.map((m) => (
            <button key={m} type="button" className={m === view ? "on" : ""} aria-pressed={m === view} onClick={() => updatePrefs({ view: m })}>
              {VIEW_LABEL[m]}
            </button>
          ))}
        </div>
        {vault.available && vault.status?.installed && (
          <button type="button" className="lib-btn primary ilib-vault-refresh" onClick={() => void vault.refresh()} disabled={vault.busy || vault.status.running} title="Starts your daily Obsidian sync now. Your own notes are never changed.">
            <Icon name="refresh" size={14} />
            {vault.status.running ? "Refreshing…" : "Refresh vault"}
          </button>
        )}
        {!asPage && <button type="button" className="lib-close" onClick={onClose} aria-label="Close the full library" title="Back to the drawer (Esc)">
          <Icon name="close" size={18} />
        </button>}
      </header>

      {data?.environment === "development" && (
        <p className="lib-banner dev ilib-banner" role="note">
          <b>Development examples.</b> This local preview stores files in memory, not in Atlas storage. Nothing here is production data.
        </p>
      )}

      <div className="ilib-body">
        {navOpen && !(phone && selected) && (
          <nav className="ilib-nav" aria-label="Library">
            <ul>
              <li><button type="button" className={home && !knowledge ? "on" : ""} onClick={() => go(() => setHome(true))}>Home</button></li>
              <li><button type="button" className={navOn(!filtered)} onClick={() => go(() => undefined)}>All outputs <span className="lib-chip-n">{data && !filtered ? total : ""}</span></button></li>
              <li><button type="button" className={navOn(scope === "recent")} onClick={() => go(() => setScope("recent"))}>Recent</button></li>
              <li><button type="button" className={navOn(scope === "favorites")} onClick={() => go(() => setScope("favorites"))}>Favorites {prefs.favorites.length ? <span className="lib-chip-n">{prefs.favorites.length}</span> : null}</button></li>
              <li><button type="button" className={navOn(scope === "archive")} onClick={() => go(() => setScope("archive"))}>Archive</button></li>
            </ul>
            <h3>Knowledge</h3>
            <ul>
              <li><button type="button" className={knowledge ? "on" : ""} onClick={() => { go(() => undefined); setKnowledge(true); setSelected(null); }}>Knowledge review</button></li>
            </ul>
            <h3>Categories</h3>
            <ul>
              {CATEGORIES.filter((c) => c !== "archived" && (counts?.[c] ?? 0) > 0).map((c) => (
                <li key={c}><button type="button" className={navOn(category === c)} onClick={() => go(() => setCategory(c))}><span className={`ilib-dot ${categoryAccent(c)}`} aria-hidden />{CATEGORY_LABEL[c]} <span className="lib-chip-n">{counts?.[c]}</span></button></li>
              ))}
            </ul>
            <h3>Smart collections</h3>
            <ul>
              {SMART_COLLECTIONS.map((c) => (
                <li key={c.id}><button type="button" className={navOn(collection === c.id)} title={c.description} onClick={() => go(() => setCollection(c.id))}><span className={`ilib-dot ${collectionAccent(c.id)}`} aria-hidden />{c.name}</button></li>
              ))}
              {custom.map((c) => (
                <li key={c.id} className="ilib-custom">
                  <button type="button" onClick={() => go(() => { if (c.query.q) setQ(c.query.q); if (c.query.category) setCategory(c.query.category); if (c.query.format) setFormat(c.query.format); if (c.query.agent) setAgent(c.query.agent); if (c.query.project) setProject(c.query.project); })}>{c.name}</button>
                  <button type="button" className="lib-link" aria-label={`Remove ${c.name}`} title="Remove this saved collection" onClick={() => removeCollection(c.id)}>×</button>
                </li>
              ))}
            </ul>
            <h3>By agent</h3>
            <ul className="ilib-agents">
              {agents.map((a) => (
                <li key={a.id}>
                  <button type="button" className={navOn(agent === a.id)} onClick={() => go(() => setAgent(a.id))}>
                    <AgentAvatar identity={identityFor(a.id, catalog.agents)} size={18} /> {a.name}
                  </button>
                </li>
              ))}
            </ul>
            {projects.length > 0 && (
              <>
                <h3>By project</h3>
                <ul>
                  {projects.map((p) => (
                    <li key={p.id}><button type="button" className={navOn(project === p.id)} onClick={() => go(() => setProject(p.id))}>{p.name}</button></li>
                  ))}
                </ul>
              </>
            )}
          </nav>
        )}

        {!(phone && selected) && (
          <section className="ilib-main" aria-label="Results">
            {knowledge ? (
              <KnowledgeReview />
            ) : home && !filtered ? (
              <HomeView counts={counts} total={total} onCategory={(c) => go(() => setCategory(c))} onCollection={(id) => go(() => setCollection(id))} recent={prefs.recent.length} favorites={prefs.favorites.length} onScope={(s) => go(() => setScope(s))} onAgent={(a) => go(() => setAgent(a))} />
            ) : (
              <>
                <div className="lib-filters ilib-filters">
                  <select value={format} onChange={(e) => setFormat(e.target.value as OutputFormat | "")} aria-label="Filter by file type">
                    <option value="">Any file type</option>
                    {FORMATS.filter((f) => f !== "other").map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
                  </select>
                  <select value={category} onChange={(e) => setCategory(e.target.value as ArtifactCategory | "")} aria-label="Filter by category">
                    <option value="">Any category</option>
                    {CATEGORIES.filter((c) => c !== "archived").map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                  </select>
                  <select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} aria-label="Filter by status">
                    <option value="">Any status</option>
                    <option value="approval:awaiting">Awaiting approval</option>
                    <option value="approval:approved">Approved</option>
                    <option value="approval:rejected">Rejected</option>
                    <option value="storage:failed">File not saved</option>
                  </select>
                  <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort by">
                    <option value="">Newest first</option>
                    <option value="produced">Produced date</option>
                    <option value="title">Name</option>
                    <option value="size">Largest first</option>
                  </select>
                </div>
                <div className="ilib-count">
                  <span aria-live="polite">{data ? `${total} output${total === 1 ? "" : "s"}${filtered ? " match" : ""}` : "Loading…"}</span>
                  {filtered && <button type="button" className="lib-link" onClick={() => { clearFilters(); setHome(false); }}>Clear filters</button>}
                  {canSave && (
                    <button
                      type="button"
                      className="lib-link"
                      onClick={() => {
                        const name = (q || (category ? CATEGORY_LABEL[category] : "") || (agent ? identityFor(agent, catalog.agents).name : "") || "My collection").slice(0, 40);
                        saveCollection({ id: `c${Date.now().toString(36)}`, name, query: { q, category, format, agent, project } });
                      }}
                      title="Keep these filters as a collection on this device"
                    >
                      Save as collection
                    </button>
                  )}
                </div>
                {scope === "archive" && data && !data.intelligence && <p className="lib-banner info" role="note">Archiving turns on once the Library's database update (migration 0002) is applied. Nothing is archived yet.</p>}
                {state === "error" && (
                  <div className="lib-banner bad" role="alert">
                    Couldn't load the Library: {error} <button type="button" className="lib-link" onClick={refresh}>Try again</button>
                  </div>
                )}
                {results}
                {state === "ready" && data && data.outputs.length === 0 && <p className="lib-empty">{scope === "favorites" ? "No favorites yet. Star an output to keep it here." : scope === "recent" ? "Nothing opened yet on this device." : "No outputs match these filters."}</p>}
                {total > 0 && (
                  <nav className="lib-pager" aria-label="Pages">
                    <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page">‹</button>
                    <span>{from}–{to} of {total}</span>
                    <button type="button" disabled={to >= total} onClick={() => setPage(page + 1)} aria-label="Next page">›</button>
                  </nav>
                )}
              </>
            )}
          </section>
        )}

        {selected ? (
          <OutputDetailPane
            key={selected}
            id={selected}
            phone={phone}
            projectOf={projectOf}
            projectName={projectName}
            onBack={() => setSelected(null)}
            onOpenTask={onOpenTask}
            onChanged={refresh}
            onSelect={select}
            siblings={data?.outputs ?? []}
            intelligence={!!data?.intelligence}
            favorite={prefs.favorites.includes(selected)}
            reader
          />
        ) : null}
      </div>
    </div>
  );
  // Above the map and the app's own panels, so the library has the whole window.
  // Full screen it covers the whole app from the body; as a page it stays where the page puts it.
  return asPage ? ui : createPortal(ui, document.body);
}

function HomeView({ counts, total, onCategory, onCollection, recent, favorites, onScope, onAgent }: { counts?: Partial<Record<ArtifactCategory, number>>; total: number; onCategory: (c: ArtifactCategory) => void; onCollection: (id: string) => void; recent: number; favorites: number; onScope: (s: "recent" | "favorites") => void; onAgent: (agent: string) => void }) {
  const cats = CATEGORIES.filter((c) => c !== "archived" && (counts?.[c] ?? 0) > 0);
  return (
    <div className="ilib-home">
      <p className="lib-sub">{total} output{total === 1 ? "" : "s"} kept. Pick a category or collection, or search above.</p>
      <div className="ilib-quick">
        <button type="button" className="ilib-tile" onClick={() => onScope("recent")}><b>Recent</b><span>{recent ? `${recent} opened on this device` : "Nothing opened yet"}</span></button>
        <button type="button" className="ilib-tile" onClick={() => onScope("favorites")}><b>Favorites</b><span>{favorites ? `${favorites} starred` : "Star outputs to keep them here"}</span></button>
      </div>
      <h3>Categories</h3>
      <div className="ilib-tiles">
        {cats.map((c) => (
          <button key={c} type="button" className={`ilib-tile accented ${categoryAccent(c)}`} onClick={() => onCategory(c)}>
            <b>{CATEGORY_LABEL[c]}</b>
            <span>{counts?.[c]} output{counts?.[c] === 1 ? "" : "s"}</span>
          </button>
        ))}
      </div>
      <h3>Smart collections</h3>
      <div className="ilib-tiles">
        {SMART_COLLECTIONS.map((c) => (
          <button key={c.id} type="button" className={`ilib-tile accented ${collectionAccent(c.id)}`} onClick={() => onCollection(c.id)}>
            <b>{c.name}</b>
            <span>{c.description}</span>
          </button>
        ))}
      </div>
      <ReportCoverage onAgent={onAgent} />
    </div>
  );
}

interface ViewProps {
  items: OutputSummary[];
  selected: string | null;
  onSelect: (id: string) => void;
  favorites: string[];
}

function Who({ agent }: { agent: string }) {
  const { catalog } = useAtlas();
  const who = identityFor(agent, catalog.agents);
  return (
    <span className="ilib-who">
      <AgentAvatar identity={who} size={18} /> {who.name}
    </span>
  );
}

function GridView({ items, selected, onSelect, favorites }: ViewProps) {
  return (
    <ul className="ilib-grid" aria-label="Outputs">
      {items.map((o) => (
        <li key={o.id}>
          <button type="button" className={`ilib-card accented ${categoryAccent(o.latest.category)}${o.id === selected ? " on" : ""}`} aria-current={o.id === selected || undefined} onClick={() => onSelect(o.id)}>
            <FormatIcon format={o.latest.format} ext={o.latest.extension} />
            <span className="ilib-card-title">{favorites.includes(o.id) && <span className="lib-fav-mark" aria-label="Favorite">★ </span>}{o.latest.title}</span>
            {o.latest.category && <span className={`lib-cat tinted ${categoryAccent(o.latest.category)}`}>{CATEGORY_LABEL[o.latest.category]}</span>}
            <Who agent={o.latest.agent} />
            <span className="lib-sub"><time dateTime={o.latest.producedAt} title={formatDateTime(o.latest.producedAt)}>{relative(o.latest.producedAt)}</time>{o.versions > 1 ? ` · v${o.latest.version}` : ""}</span>
            {o.latest.approval !== "not_required" && <ApprovalPill approval={o.latest.approval} />}
          </button>
        </li>
      ))}
    </ul>
  );
}

function TableView({ items, selected, onSelect, sort, setSort, favorites }: ViewProps & { sort: Sort; setSort: (s: Sort) => void }) {
  const head: [string, Sort | null][] = [["Name", "title"], ["Type", null], ["Category", null], ["Agent", null], ["Version", null], ["Status", null], ["Size", "size"], ["Updated", ""]];
  return (
    <div className="lib-preview table ilib-table">
      <table>
        <thead>
          <tr>
            {head.map(([label, key]) => (
              <th key={label} aria-sort={key !== null && sort === key ? (key === "title" ? "ascending" : "descending") : undefined}>
                {key === null ? label : <button type="button" onClick={() => setSort(key)}>{label}{sort === key ? (key === "title" ? " ▲" : " ▼") : ""}</button>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((o) => {
            const v = o.latest;
            return (
              <tr key={o.id} className={o.id === selected ? "on" : undefined}>
                <td>
                  <button type="button" className="lib-link ilib-row-link" onClick={() => onSelect(o.id)} aria-current={o.id === selected || undefined}>
                    {favorites.includes(o.id) && <span className="lib-fav-mark" aria-label="Favorite">★ </span>}
                    {v.title}
                  </button>
                </td>
                <td>{(v.extension ?? FORMAT_LABEL[v.format]).toUpperCase()}</td>
                <td>{v.category ? CATEGORY_LABEL[v.category] : ""}</td>
                <td><Who agent={v.agent} /></td>
                <td className="num">v{v.version}</td>
                <td>{v.storage !== "saved" ? STORAGE_LABEL[v.storage] : v.approval !== "not_required" ? <ApprovalPill approval={v.approval} /> : "Saved"}</td>
                <td className="num">{sizeLabel(v.size)}</td>
                <td><time dateTime={o.updatedAt} title={formatDateTime(o.updatedAt)}>{relative(o.updatedAt)}</time></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function TimelineView({ items, selected, onSelect, favorites }: ViewProps) {
  const days = useMemo(() => {
    const m = new Map<string, OutputSummary[]>();
    for (const o of [...items].sort((a, b) => b.latest.producedAt.localeCompare(a.latest.producedAt))) {
      const k = dayKey(o.latest.producedAt);
      m.set(k, [...(m.get(k) ?? []), o]);
    }
    return [...m.entries()];
  }, [items]);
  return (
    <div className="ilib-timeline">
      {days.map(([k, list]) => (
        <section key={k}>
          <h3>{formatDay(list[0].latest.producedAt, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</h3>
          <ul className="lib-list">
            {list.map((o) => <OutputRow key={o.id} o={o} selected={o.id === selected} onSelect={() => onSelect(o.id)} favorite={favorites.includes(o.id)} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CollectionView({ items, selected, onSelect, favorites }: ViewProps) {
  const groups = useMemo(() => {
    const out = SMART_COLLECTIONS.map((c) => ({ c, list: items.filter((o) => c.match({ ...o.latest, outputKey: o.outputKey })) })).filter((g) => g.list.length);
    const placed = new Set(out.flatMap((g) => g.list.map((o) => o.id)));
    const rest = items.filter((o) => !placed.has(o.id));
    return { out, rest };
  }, [items]);
  return (
    <div className="ilib-timeline">
      <p className="lib-sub">This page's outputs by smart collection. An output can sit in more than one.</p>
      {groups.out.map(({ c, list }) => (
        <section key={c.id}>
          <h3>{c.name} <span className="lib-chip-n">{list.length}</span></h3>
          <ul className="lib-list">
            {list.map((o) => <OutputRow key={o.id} o={o} selected={o.id === selected} onSelect={() => onSelect(o.id)} favorite={favorites.includes(o.id)} />)}
          </ul>
        </section>
      ))}
      {groups.rest.length > 0 && (
        <section>
          <h3>In no collection <span className="lib-chip-n">{groups.rest.length}</span></h3>
          <ul className="lib-list">
            {groups.rest.map((o) => <OutputRow key={o.id} o={o} selected={o.id === selected} onSelect={() => onSelect(o.id)} favorite={favorites.includes(o.id)} />)}
          </ul>
        </section>
      )}
    </div>
  );
}
