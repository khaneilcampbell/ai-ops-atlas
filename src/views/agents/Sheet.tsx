import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import { load, save } from "../../lib/storage";
import { relative } from "../../lib/time";
import { useTimeZone } from "../../lib/timezone";
import { REGISTRY_SHEET_URL } from "../../n8n/registryRefresh";
import { SHEET_TABS, type SheetTab, type SheetTabName } from "../../registry/sheet";
import { useRegistrySheet } from "../../registry/sheetClient";
import { bandOf, BAND_COLS, chipColumns, FRONT_COLS, HIDDEN_BY_DEFAULT, keyOf, kindOf, labelOf, linksOf, summarizeTab, timeText, toneOf, viewRows, type SortState } from "../../registry/sheetView";
import { RegistryRefresh } from "./RegistryRefresh";
import "../../styles/sheet.css";

// Agents > Sheet: the Google Sheet "Atlas Agent Registry", as n8n last sent it to the site, laid out
// like a spreadsheet. Read-only: editing happens in Google Sheets (and n8n rewrites most of it).

interface SheetPrefs {
  tab: SheetTabName;
  /** Per tab: header names the reader switched on or off against the default. */
  shown: Record<string, string[]>;
  hidden: Record<string, string[]>;
}
const PREFS_KEY = "agent-sheet-prefs";
const NAME_COL = /^(name|agent|agent_name)$/i;
const DEFAULT: SheetPrefs = { tab: "Registry", shown: {}, hidden: {} };
/** Excel-style light fill for a status or health cell: green, amber, red or grey by its value. */
const fillOf = (header: string, value: string) =>
  !value.trim() ? "" : kindOf(header) === "status" ? ` fill fill-${toneOf(value)}` : BAND_COLS.test(keyOf(header)) ? ` band band-${bandOf(value)}` : "";
const letter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));

export function Sheet() {
  const { data, reload } = useRegistrySheet();
  const zone = useTimeZone();
  const [prefs, setPrefs] = useState<SheetPrefs>(() => ({ ...DEFAULT, ...load<Partial<SheetPrefs>>(PREFS_KEY, {}) }));
  useEffect(() => save(PREFS_KEY, prefs), [prefs]);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Record<number, string>>({});
  const [sort, setSort] = useState<SortState | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);

  const tabs = data.state === "ready" ? data.snapshot.tabs : [];
  const tab: SheetTab | undefined = tabs.find((t) => t.name === prefs.tab) ?? tabs[0];
  const pickTab = (name: SheetTabName) => {
    setPrefs((p) => ({ ...p, tab: name }));
    setFilters({});
    setSort(null);
    setOpen(null);
  };

  const visible = useMemo(() => {
    if (!tab) return [];
    const on = new Set(prefs.shown[tab.name] ?? []);
    const off = new Set(prefs.hidden[tab.name] ?? []);
    const cols = tab.header.map((h, i) => ({ h, i })).filter(({ h }) => (on.has(h) ? true : off.has(h) ? false : !HIDDEN_BY_DEFAULT.test(h.trim())));
    // The row's name goes first, so it stays pinned while scrolling sideways; letters keep the sheet's order.
    // Status and health come right after it, so their colours show without scrolling.
    const pick = ["name", "agent", "agent_name"].map((n) => cols.find(({ h }) => keyOf(h) === n)).find(Boolean);
    const first = pick ? [pick] : [];
    const front = cols.filter(({ h }) => FRONT_COLS.test(keyOf(h)));
    return [...first, ...front, ...cols.filter((c) => !first.includes(c) && !front.includes(c))];
  }, [tab, prefs]);
  const rows = useMemo(() => (tab ? viewRows(tab, query, filters, sort) : []), [tab, query, filters, sort]);
  const summary = useMemo(() => (tab ? summarizeTab(tab, zone) : []), [tab, zone]);
  const chips = useMemo(() => (tab ? chipColumns(tab) : []), [tab]);

  const toggleColumn = (h: string, isOn: boolean) =>
    setPrefs((p) => {
      if (!tab) return p;
      const def = !HIDDEN_BY_DEFAULT.test(h.trim());
      const shown = new Set(p.shown[tab.name] ?? []);
      const hidden = new Set(p.hidden[tab.name] ?? []);
      shown.delete(h);
      hidden.delete(h);
      if (!isOn && def) hidden.add(h);
      if (isOn && !def) shown.add(h);
      return { ...p, shown: { ...p.shown, [tab.name]: [...shown] }, hidden: { ...p.hidden, [tab.name]: [...hidden] } };
    });
  const sortBy = (col: number) => setSort((s) => (s?.col !== col ? { col, desc: false } : s.desc ? null : { col, desc: true }));

  // In the grid a status cell is filled like an Excel conditional format (fillOf); the row panel shows a pill.
  const cell = (header: string, value: string, inGrid = false) => {
    const kind = kindOf(header);
    if (!value.trim()) return <span className="sheet-blank">—</span>;
    if (kind === "status") return inGrid ? <span>{value}</span> : <span className={`sheet-pill ${toneOf(value)}`}>{value}</span>;
    if (kind === "link") {
      const links = linksOf(value);
      return links.length ? (
        <span className="sheet-links">
          {links.slice(0, 3).map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
              {l.label}
            </a>
          ))}
          {links.length > 3 && <span className="muted">+{links.length - 3}</span>}
        </span>
      ) : (
        value
      );
    }
    if (kind === "time") return <span title={value}>{timeText(value, zone)}</span>;
    return <span title={value.length > 60 ? value : undefined}>{value}</span>;
  };

  if (data.state !== "ready") {
    return (
      <div className="sheet-page">
        <SheetHead updated={null} reload={reload} />
        <div className="card sheet-empty" role="status">
          <Icon name="grid" size={22} />
          <div>
            <strong>{data.state === "loading" ? "Loading the sheet copy…" : data.state === "error" ? "Couldn't load the sheet copy" : "No sheet copy in Atlas yet"}</strong>
            {data.state !== "loading" && <p className="muted">{data.message}</p>}
            <p className="muted">
              The sheet itself is always in Google Sheets:{" "}
              <a href={REGISTRY_SHEET_URL} target="_blank" rel="noreferrer">
                open Atlas Agent Registry
              </a>
              .
            </p>
          </div>
        </div>
      </div>
    );
  }

  const openRow = open != null ? rows[open] : undefined;
  return (
    <div className="sheet-page">
      <SheetHead updated={data.snapshot.sentAt} reload={reload} />

      {tab && (
        <div className="sheet-strip" aria-label={`${tab.name} summary`}>
          {summary.map((s) => (
            <div key={s.label} className={s.tone === "bad" ? "bad" : ""}>
              <div className="k">{s.label}</div>
              <div className={`n ${s.tone ?? ""}`}>{s.value}</div>
              <div className="s">{s.sub}</div>
            </div>
          ))}
        </div>
      )}

      <div className="sheet-tools">
        <label className="field">
          <Icon name="search" size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${tab?.name ?? "the sheet"}`} aria-label="Search the sheet" />
        </label>
        {chips.map((c) => (
          <div key={c.col} className="sheet-chips" role="group" aria-label={`Filter by ${c.label}`}>
            {c.values.map((v) => {
              const on = filters[c.col] === v.value;
              return (
                <button key={v.value} className={`sheet-chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => setFilters((f) => ({ ...f, [c.col]: on ? "" : v.value }))}>
                  {v.value} <span>{v.count}</span>
                </button>
              );
            })}
          </div>
        ))}
        <div className="sheet-menu-wrap">
          <button className="btn small" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            <Icon name="layers" size={12} /> Columns {visible.length}/{tab?.header.length ?? 0}
          </button>
          {menu && tab && (
            <div className="card sheet-menu" role="dialog" aria-label="Columns">
              {tab.header.map((h) => {
                const on = visible.some((v) => v.h === h);
                return (
                  <label key={h}>
                    <input type="checkbox" checked={on} onChange={() => toggleColumn(h, !on)} /> {labelOf(h)}
                  </label>
                );
              })}
            </div>
          )}
        </div>
        <span className="muted small sheet-count">
          {rows.length === tab?.rows.length ? `${rows.length} rows` : `${rows.length} of ${tab?.rows.length} rows`}
        </span>
      </div>

      <div className={`sheet-body${openRow ? " with-panel" : ""}`}>
        <div className="sheet-grid-wrap card" role="region" aria-label={`${tab?.name} grid`} tabIndex={0}>
          <table className="sheet-grid">
            <thead>
              <tr className="letters">
                <th className="rn" aria-hidden />
                {visible.map(({ i }) => (
                  <th key={i} aria-hidden>
                    {letter(i)}
                  </th>
                ))}
              </tr>
              <tr>
                <th className="rn" aria-label="Row" />
                {visible.map(({ h, i }) => (
                  <th key={i} aria-sort={sort?.col === i ? (sort.desc ? "descending" : "ascending") : "none"}>
                    <button onClick={() => sortBy(i)}>
                      {labelOf(h)}
                      <span className="arrow">{sort?.col === i ? (sort.desc ? "▼" : "▲") : ""}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, n) => (
                <tr key={n} className={open === n ? "on" : ""} onClick={() => setOpen(open === n ? null : n)}>
                  <td className="rn">{n + 2}</td>
                  {visible.map(({ h, i }) => (
                    <td key={i} className={`k-${kindOf(h)}${fillOf(h, r[i])}`}>
                      {cell(h, r[i], true)}
                    </td>
                  ))}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td className="rn" />
                  <td colSpan={visible.length} className="muted">
                    No rows match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {openRow && tab && (
          <aside className="card sheet-panel" aria-label="Row details">
            <div className="sheet-panel-head">
              <strong>{openRow[tab.header.findIndex((h) => NAME_COL.test(h.trim()))] || `Row ${open! + 2}`}</strong>
              <button className="icon-btn" aria-label="Close" onClick={() => setOpen(null)}>
                <Icon name="close" size={14} />
              </button>
            </div>
            <dl>
              {tab.header.map((h, i) => (
                <div key={i}>
                  <dt>{labelOf(h)}</dt>
                  <dd>{kindOf(h) === "link" ? cell(h, openRow[i]) : kindOf(h) === "status" ? cell(h, openRow[i]) : openRow[i].trim() ? (kindOf(h) === "time" ? timeText(openRow[i], zone) : openRow[i]) : <span className="sheet-blank">—</span>}</dd>
                </div>
              ))}
            </dl>
          </aside>
        )}
      </div>

      <div className="sheet-tabs" role="tablist" aria-label="Sheet tabs">
        {SHEET_TABS.filter((n) => tabs.some((t) => t.name === n)).map((n) => (
          <button key={n} role="tab" aria-selected={tab?.name === n} className={tab?.name === n ? "on" : ""} onClick={() => pickTab(n)}>
            {n} <span>{tabs.find((t) => t.name === n)?.rows.length}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function SheetHead({ updated, reload }: { updated: string | null; reload: () => void }) {
  return (
    <div className="sheet-head">
      <div className="sheet-title">
        <span className="sheet-icon" aria-hidden>
          <Icon name="grid" size={16} />
        </span>
        <div>
          <strong>Atlas Agent Registry</strong>
          <div className="muted small">{updated ? `Copy from n8n, updated ${relative(updated)} · read-only here, edit in Google Sheets` : "Read-only copy of your Google Sheet"}</div>
        </div>
      </div>
      <RegistryRefresh onDone={reload} />
    </div>
  );
}
