import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import "../../styles/library.css";
import { useAtlas } from "../../state";
import { Icon } from "../../components/Icon";
import { focusTasks } from "../../tasks/focus";
import { closeLibrary } from "../../library/client";
import { CATEGORIES, CATEGORY_LABEL } from "../../library/taxonomy";
import { SMART_COLLECTIONS } from "../../library/collections";
import { FORMAT_LABEL, FORMATS, LIBRARY_BUILDING_NAME, type OutputFormat } from "../../library/model";
import { BundleRow, OutputDetailPane, OutputRow, SCOPES, useLibraryList, type Sort, type StatusFilter } from "./LibraryParts";

// The full-screen Intelligence Library loads only when it's opened from the drawer.
const IntelligenceLibrary = lazy(() => import("./IntelligenceLibrary"));

// The Output Library drawer: every deliverable agents and workflows produced, kept in the site's
// database and private file storage (server/outputs.ts). It opens over the right side of the map
// (a bottom sheet on a phone) without moving the map, from the toolbar's Library button or the
// Atlas Library. Generated content is untrusted: text is drawn as React text, files
// are served inert by the site, and images/PDFs come only from the authorized same-origin route.
// "Full library" opens the same list full screen (IntelligenceLibrary.tsx); no new tab.

export function OutputLibrary({ phone }: { phone: boolean }) {
  const { setView } = useAtlas();
  const lib = useLibraryList();
  const { availability, q, setQ, format, setFormat, category, setCategory, agent, setAgent, project, setProject, status, setStatus, scope, setScope, collection, setCollection, sort, setSort, prefs, page, setPage, data, state, error, selected, setSelected, agents, projects, projectName, projectOf, total, from, to, filtered, entries, select, counts, clearFilters, refresh } = lib;
  const [full, setFull] = useState(false);
  const root = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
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

  const showDetail = !!selected;
  const openTask = (taskId: string) => {
    focusTasks({}, taskId);
    closeLibrary();
    setView("tasks");
  };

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
        {availability.ok && (
          <button type="button" className="lib-btn lib-full-btn" onClick={() => setFull(true)} title="Open the full-screen Intelligence Library">
            <Icon name="expand" size={14} /> Full library
          </button>
        )}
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
                  <button type="button" className="lib-link" onClick={refresh}>Try again</button>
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
                      <button type="button" className="lib-link" onClick={clearFilters}>Clear filters</button>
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

            {selected && !full && (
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
                onOpenTask={openTask}
                onChanged={refresh}
                onSelect={select}
                siblings={data?.outputs ?? []}
                intelligence={!!data?.intelligence}
                favorite={prefs.favorites.includes(selected)}
              />
            )}
          </div>
        </>
      )}
      {full && (
        <Suspense fallback={null}>
          <IntelligenceLibrary lib={lib} phone={phone} onClose={() => { setFull(false); requestAnimationFrame(() => search.current?.focus({ preventScroll: true })); }} onOpenTask={openTask} />
        </Suspense>
      )}
    </aside>
  );
}
