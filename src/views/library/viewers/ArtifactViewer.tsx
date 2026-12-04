import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../../components/Icon";
import { CopyButton as SharedCopy } from "../../../components/bits";
import { fetchTextPreview, fileUrl, imageSource } from "../../../library/client";
import { isTauri } from "../../../lib/env";
import { parseDelimited, sizeLabel, type OutputVersion } from "../../../library/model";
import { detectSections, jsonPaths, jsonPreview, sniffText, tableAt, tableColumns, viewerFor, type ViewerChoice } from "../../../library/viewers";
import { redact, safeUrl } from "../../../outputs/validate";

// The Intelligence Library's native viewers, chosen by the Artifact Viewer Registry
// (src/library/viewers.ts). Loaded on demand (React.lazy), so the map and the drawer don't carry
// them until a file is opened. Every file is untrusted: text is drawn as React text nodes (no
// innerHTML, nothing executed), links open only when https and in a new tab without a referrer,
// and bytes come only from the Library's authorized file route. Text viewers read at most the
// first 256 KB the site sends and say so.

type Loaded = { text: string; truncatedFrom: number | null };

export interface ArtifactViewerProps {
  id: string;
  v: OutputVersion;
  /** Mac app: open in the default app (PDFs, which its window can't frame). */
  onOpen?: () => void;
  /** Download link for the fallback (the web page); the Mac app passes onSave instead. */
  downloadHref?: string | null;
  onSave?: () => void;
}

export default function ArtifactViewer({ id, v, onOpen, downloadHref, onSave }: ArtifactViewerProps) {
  const choice = useMemo(() => viewerFor(v.mime, v.title), [v.mime, v.title]);
  const [full, setFull] = useState(false);
  const [text, setText] = useState<Loaded | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const readsText = choice.viewer.readsText;
  useEffect(() => {
    setText(null);
    setErr(null);
    if (!readsText) return;
    const ac = new AbortController();
    fetchTextPreview(id, v.version, ac.signal)
      .then(setText)
      .catch((e) => !ac.signal.aborted && setErr(e instanceof Error ? e.message : String(e)));
    return () => ac.abort();
  }, [id, v.version, readsText]);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setFull(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [full]);

  let body: ReactNode;
  if (err) body = <p className="lib-banner bad">Couldn't load the file: {err}</p>;
  else if (readsText && !text) body = <p className="lib-empty">Loading…</p>;
  else body = <ViewerBody id={id} v={v} choice={choice} text={text} onOpen={onOpen} downloadHref={downloadHref} onSave={onSave} />;

  return (
    <div className={`lib-viewer${full ? " full" : ""}`} role={full ? "dialog" : undefined} aria-modal={full || undefined} aria-label={full ? `${v.title}, full screen` : undefined}>
      <div className="lib-viewer-bar">
        <span className="lib-viewer-kind" title={choice.planned ? `${choice.planned.label} is coming in a later phase` : undefined}>
          {choice.viewer.label}
          {choice.ext ? <span className="lib-sub"> · .{choice.ext}</span> : null}
        </span>
        {full && <span className="lib-viewer-title">{v.title}</span>}
        <button type="button" className="lib-icon-btn" onClick={() => setFull(!full)} aria-pressed={full} title={full ? "Leave full screen (Esc)" : "Full screen"}>
          <Icon name={full ? "close" : "focus"} size={14} />
          <span className="sr-only">{full ? "Leave full screen" : "Full screen"}</span>
        </button>
      </div>
      {text?.truncatedFrom ? <p className="lib-sub lib-viewer-cut">Showing the first {sizeLabel(text.text.length)} of {sizeLabel(text.truncatedFrom)}. Download for the whole file.</p> : null}
      <div className="lib-viewer-body">{body}</div>
    </div>
  );
}

function ViewerBody({ id, v, choice, text, onOpen, downloadHref, onSave }: { id: string; v: OutputVersion; choice: ViewerChoice; text: Loaded | null } & Pick<ArtifactViewerProps, "onOpen" | "downloadHref" | "onSave">) {
  const t = text?.text ?? "";
  switch (choice.viewer.id) {
    case "json": {
      let parsed: unknown;
      try {
        parsed = JSON.parse(t);
      } catch {
        return (
          <>
            <p className="lib-banner warn">{text?.truncatedFrom ? "Only the start of this JSON file was loaded, so it can't be read as a tree." : "This file isn't valid JSON, so it's shown as text."}</p>
            <TextViewer text={t} mode="text" />
          </>
        );
      }
      return <JsonViewer value={parsed} raw={t} />;
    }
    case "markdown":
      return <MarkdownViewer text={t} />;
    case "report":
    case "text": {
      const sniff = sniffText(t);
      if (sniff === "binary") return <FallbackViewer v={v} choice={choice} note="This file isn't readable text (it may use a proprietary report format), so it isn't shown here." downloadHref={downloadHref} onSave={onSave} />;
      if (sniff === "json") {
        try {
          return <JsonViewer value={JSON.parse(t)} raw={t} />;
        } catch {
          // fall through to text
        }
      }
      return <TextViewer text={t} mode={choice.viewer.id === "report" || detectSections(t).length >= 3 ? "report" : "text"} />;
    }
    case "table":
      return <DelimitedViewer text={t} tab={v.mime.includes("tab-separated") || choice.ext === "tsv"} />;
    case "pdf":
      if (isTauri())
        return (
          <div className="lib-preview lib-preview-mac">
            <p>PDFs open in Preview on your Mac.</p>
            {onOpen && <button type="button" className="lib-btn" onClick={onOpen}><Icon name="external" size={14} /> Open in Preview</button>}
          </div>
        );
      // The browser's own PDF viewer gives pages, zoom, thumbnails and search.
      return <figure className="lib-preview pdf"><iframe src={fileUrl(id, v.version, "inline")} title={`Preview of ${v.title}`} /></figure>;
    case "image":
      return <ImageViewer id={id} v={v} />;
    default:
      return <FallbackViewer v={v} choice={choice} downloadHref={downloadHref} onSave={onSave} />;
  }
}

/** Marks every match of `q` (case-insensitive) in `s`. */
function highlight(s: string, q: string): ReactNode {
  if (!q) return s;
  const lower = s.toLowerCase();
  const needle = q.toLowerCase();
  const out: ReactNode[] = [];
  let at = 0;
  let i = lower.indexOf(needle);
  while (i !== -1 && out.length < 200) {
    if (i > at) out.push(s.slice(at, i));
    out.push(<mark key={i}>{s.slice(i, i + q.length)}</mark>);
    at = i + q.length;
    i = lower.indexOf(needle, at);
  }
  out.push(s.slice(at));
  return out;
}

function SearchBox({ value, onChange, label, count }: { value: string; onChange: (s: string) => void; label: string; count?: number }) {
  return (
    <label className="lib-viewer-search">
      <Icon name="search" size={13} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} />
      {value && count !== undefined && <span className="lib-sub" aria-live="polite">{count} match{count === 1 ? "" : "es"}</span>}
    </label>
  );
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="lib-seg" role="group" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" className={k === value ? "on" : ""} aria-pressed={k === value} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** The shared copy button (src/components/bits.tsx), icon-only in viewer toolbars. */
function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  return <SharedCopy text={() => value} title={label} compact />;
}

// --- JSON ---

const SUMMARY_KEYS = ["executive_summary", "executiveSummary", "summary", "headline", "overview"];

export function JsonViewer({ value, raw }: { value: unknown; raw: string }) {
  const [mode, setMode] = useState<"tree" | "table" | "raw">("tree");
  const [q, setQ] = useState("");
  const [path, setPath] = useState("");
  const paths = useMemo(() => jsonPaths(value), [value]);
  const matches = useMemo(() => {
    if (!q.trim()) return null;
    const n = q.trim().toLowerCase();
    return new Set(paths.filter((p) => p.path.toLowerCase().includes(n) || (p.value !== null && typeof p.value !== "object" && String(p.value).toLowerCase().includes(n))).map((p) => p.path));
  }, [paths, q]);
  const summary = value && typeof value === "object" && !Array.isArray(value) ? SUMMARY_KEYS.map((k) => (value as Record<string, unknown>)[k]).find((s) => typeof s === "string" && s.trim()) : undefined;
  const tableRoot = tableColumns(value) ? value : null;
  const pretty = useMemo(() => JSON.stringify(value, null, 2), [value]);
  return (
    <div className="lib-json">
      <div className="lib-viewer-tools">
        <Seg value={mode} onChange={setMode} label="JSON view" options={[["tree", "Tree"], ...(tableRoot ? ([["table", "Table"]] as ["table", string][]) : []), ["raw", "Raw"]]} />
        {mode !== "raw" && <SearchBox value={q} onChange={setQ} label="Search keys and values" count={matches?.size} />}
        {mode === "raw" && <CopyButton value={raw} label="Copy raw JSON" />}
      </div>
      {typeof summary === "string" && (
        <div className="lib-from-file">
          <span className="lib-eyebrow">Summary, from the file</span>
          <p>{redact(summary)}</p>
        </div>
      )}
      {path && mode === "tree" && (
        <p className="lib-json-path">
          <span className="lib-mono">{path}</span> <CopyButton value={path} label="Copy field path" />
        </p>
      )}
      {mode === "raw" && <pre className="lib-code">{redact(pretty)}</pre>}
      {mode === "table" && tableRoot ? <JsonTable rows={tableRoot as Record<string, unknown>[]} q={q} /> : null}
      {mode === "tree" && (
        <ul className="lib-json-tree" role="tree" aria-label="JSON fields">
          <JsonNode name={null} value={value} path="" depth={0} matches={matches} q={q.trim()} onPick={setPath} picked={path} />
        </ul>
      )}
    </div>
  );
}

function JsonNode({ name, value, path, depth, matches, q, onPick, picked }: { name: string | null; value: unknown; path: string; depth: number; matches: Set<string> | null; q: string; onPick: (p: string) => void; picked: string }) {
  const branch = value !== null && typeof value === "object";
  const hasMatchInside = useMemo(() => !!matches && [...matches].some((m) => m !== path && (path === "" || m.startsWith(path + ".") || m.startsWith(path + "["))), [matches, path]);
  const [open, setOpen] = useState(depth < 2);
  const expanded = open || hasMatchInside;
  const entries: [string, unknown][] = branch ? (Array.isArray(value) ? value.map((x, i) => [String(i), x]) : Object.entries(value as object)) : [];
  const childPath = (k: string) => {
    if (Array.isArray(value)) return `${path}[${k}]`;
    const name = /^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k);
    return path ? `${path}.${name}` : name;
  };
  const hit = matches?.has(path);
  if (matches && !hit && !hasMatchInside && path !== "") return null;
  const label = name === null ? null : <span className="k">{highlight(name, q)}</span>;
  const scalar = typeof value === "string" ? redact(value) : jsonPreview(value);
  return (
    <li role="treeitem" aria-expanded={branch ? expanded : undefined} aria-selected={picked === path} className={hit ? "hit" : undefined}>
      <div className="lib-json-row">
        {branch ? (
          <button type="button" className="lib-json-toggle" onClick={() => setOpen(!expanded)} aria-label={expanded ? "Collapse" : "Expand"}>
            {expanded ? "▾" : "▸"}
          </button>
        ) : (
          <span className="lib-json-toggle" aria-hidden="true" />
        )}
        <button type="button" className="lib-json-key" onClick={() => onPick(path)} title={path || "(root)"}>
          {label ?? <span className="k root">{Array.isArray(value) ? "array" : branch ? "object" : "value"}</span>}
        </button>
        {branch ? (
          <span className="lib-json-meta">{jsonPreview(value)}</span>
        ) : (
          <>
            <span className={`v t-${value === null ? "null" : typeof value}`}>{typeof value === "string" ? <>&ldquo;{highlight(scalar, q)}&rdquo;</> : highlight(scalar, q)}</span>
            <CopyButton value={typeof value === "string" ? value : JSON.stringify(value)} label="Copy value" />
          </>
        )}
      </div>
      {branch && expanded && entries.length > 0 && (
        <ul role="group">
          {entries.slice(0, 500).map(([k, x]) => (
            <JsonNode key={k} name={k} value={x} path={childPath(k)} depth={depth + 1} matches={matches} q={q} onPick={onPick} picked={picked} />
          ))}
          {entries.length > 500 && <li className="lib-sub">{entries.length - 500} more not shown. Use Raw to see everything.</li>}
        </ul>
      )}
    </li>
  );
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

function JsonTable({ rows, q }: { rows: Record<string, unknown>[]; q: string }) {
  const cols = tableColumns(rows) ?? [];
  const shown = q ? rows.filter((r) => cols.some((c) => cellText(r[c]).toLowerCase().includes(q.toLowerCase()))) : rows;
  return <SortableTable head={cols} rows={shown.map((r) => cols.map((c) => redact(cellText(r[c]))))} q={q} />;
}

// --- Tables (CSV, JSON arrays, report tables) ---

function SortableTable({ head, rows, q = "", limit = 200 }: { head: string[]; rows: string[][]; q?: string; limit?: number }) {
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const [max, setMax] = useState(limit);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const num = (s: string) => (s.trim() !== "" && !Number.isNaN(Number(s.replace(/[$,%]/g, ""))) ? Number(s.replace(/[$,%]/g, "")) : null);
    return [...rows].sort((a, b) => {
      const x = a[sort.col] ?? "";
      const y = b[sort.col] ?? "";
      const nx = num(x);
      const ny = num(y);
      return (nx !== null && ny !== null ? nx - ny : x.localeCompare(y)) * sort.dir;
    });
  }, [rows, sort]);
  return (
    <div className="lib-preview table">
      <table>
        <thead>
          <tr>
            {head.map((c, i) => (
              <th key={i} aria-sort={sort?.col === i ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                <button type="button" onClick={() => setSort(sort?.col === i ? { col: i, dir: sort.dir === 1 ? -1 : 1 } : { col: i, dir: 1 })}>
                  {c}
                  {sort?.col === i ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, max).map((r, i) => (
            <tr key={i}>
              {head.map((_, j) => (
                <td key={j} className={/^-?[$]?[\d,.]+%?$/.test((r[j] ?? "").trim()) ? "num" : undefined}>{highlight(r[j] ?? "", q)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {sorted.length > max && (
        <button type="button" className="lib-link" onClick={() => setMax(max + limit)}>
          Show {Math.min(limit, sorted.length - max)} more of {sorted.length - max} rows
        </button>
      )}
    </div>
  );
}

function DelimitedViewer({ text, tab }: { text: string; tab: boolean }) {
  const [q, setQ] = useState("");
  const rows = useMemo(() => parseDelimited(redact(text), tab ? "\t" : ",", 5001), [text, tab]);
  const [head = [], ...body] = rows;
  const shown = q ? body.filter((r) => r.some((c) => c.toLowerCase().includes(q.toLowerCase()))) : body;
  return (
    <>
      <div className="lib-viewer-tools">
        <SearchBox value={q} onChange={setQ} label="Search rows" count={q ? shown.length : undefined} />
        <span className="lib-sub">{body.length >= 5000 ? "First 5,000 rows" : `${body.length} rows`} · {head.length} columns</span>
      </div>
      <SortableTable head={head} rows={shown} q={q} />
    </>
  );
}

// --- Text and structured text reports (TXT, RPT, LOG-like) ---

const MAX_LINES = 4000;

export function TextViewer({ text, mode: initial }: { text: string; mode: "text" | "report" }) {
  const safe = useMemo(() => redact(text), [text]);
  const lines = useMemo(() => safe.split(/\r?\n/), [safe]);
  const sections = useMemo(() => detectSections(safe), [safe]);
  const [mode, setMode] = useState<"text" | "report">(initial);
  const [wrap, setWrap] = useState(true);
  const [numbers, setNumbers] = useState(initial === "text" && lines.length > 40);
  const [q, setQ] = useState("");
  const [max, setMax] = useState(MAX_LINES);
  const box = useRef<HTMLDivElement>(null);
  const hits = useMemo(() => (q ? lines.reduce((n, l) => n + (l.toLowerCase().includes(q.toLowerCase()) ? 1 : 0), 0) : 0), [lines, q]);
  const jump = (line: number) => {
    if (line >= max) setMax(line + 200);
    requestAnimationFrame(() => box.current?.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };
  const summary = sections.find((s) => s.kind === "summary");
  return (
    <div className="lib-text">
      <div className="lib-viewer-tools">
        {sections.length > 0 && <Seg value={mode} onChange={setMode} label="Text view" options={[["report", "Formatted"], ["text", "Plain"]]} />}
        <SearchBox value={q} onChange={setQ} label="Search in text" count={q ? hits : undefined} />
        <label className="lib-check"><input type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} /> Wrap</label>
        {mode === "text" && <label className="lib-check"><input type="checkbox" checked={numbers} onChange={(e) => setNumbers(e.target.checked)} /> Line numbers</label>}
        <CopyButton value={text} label="Copy all text" />
      </div>
      {sections.length > 1 && (
        <nav className="lib-outline" aria-label="Sections in this file">
          {sections.map((s) => (
            <button key={s.line} type="button" className={`l${s.level} k-${s.kind}`} onClick={() => jump(s.line)}>
              {s.title}
            </button>
          ))}
        </nav>
      )}
      <div ref={box} className={`lib-text-body${wrap ? " wrap" : ""}`}>
        {mode === "report" ? <ReportBody lines={lines.slice(0, max)} sections={sections} q={q} summaryLine={summary?.line} /> : (
          <pre className={`lib-code${numbers ? " numbered" : ""}`}>
            {lines.slice(0, max).map((l, i) => (
              <span key={i} data-line={i} className={q && l.toLowerCase().includes(q.toLowerCase()) ? "hit" : undefined}>
                {numbers && <span className="ln" aria-hidden="true">{i + 1}</span>}
                {highlight(l, q)}
                {"\n"}
              </span>
            ))}
          </pre>
        )}
        {lines.length > max && (
          <button type="button" className="lib-link" onClick={() => setMax(max + MAX_LINES)}>
            Show {Math.min(MAX_LINES, lines.length - max)} more lines
          </button>
        )}
      </div>
    </div>
  );
}

/** A structured-text report drawn from its detected sections; the bytes are never changed. */
function ReportBody({ lines, sections, q, summaryLine }: { lines: string[]; sections: ReturnType<typeof detectSections>; q: string; summaryLine?: number }) {
  const heads = new Map(sections.map((s) => [s.line, s]));
  const blocks: ReactNode[] = [];
  let para: { start: number; text: string[] } | null = null;
  const flush = () => {
    // Wrapped prose reads as one paragraph; list-like lines keep their own line. Display only.
    if (para) blocks.push(<p key={`p${para.start}`} data-line={para.start} className="lib-report-p">{highlight(para.text.reduce((acc, l, i) => (i === 0 ? l.trim() : /^\s*([-*•]|\d+[.)])\s/.test(l) ? `${acc}\n${l.trim()}` : `${acc} ${l.trim()}`), ""), q)}</p>);
    para = null;
  };
  let inSummary = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const h = heads.get(i);
    if (h) {
      flush();
      inSummary = i === summaryLine;
      blocks.push(h.level === 1 ? <h4 key={`h${i}`} data-line={i} className={`lib-report-h1 k-${h.kind}`}>{highlight(h.title, q)}</h4> : <h5 key={`h${i}`} data-line={i} className={`lib-report-h2 k-${h.kind}`}>{highlight(h.title, q)}</h5>);
      if (/^[=-]{3,}$/.test((lines[i + 1] ?? "").trim())) i++;
      continue;
    }
    const table = tableAt(lines, i);
    if (table) {
      flush();
      const [head, ...rows] = table.rows;
      blocks.push(<div key={`t${i}`} data-line={i}><SortableTable head={head} rows={rows} q={q} limit={100} /></div>);
      i = table.end - 1;
      continue;
    }
    if (!l.trim()) {
      flush();
      continue;
    }
    para ??= { start: i, text: [] };
    para.text.push(l);
    if (inSummary && para.text.length === 1) para.start = i;
  }
  flush();
  return <div className="lib-report">{blocks}</div>;
}

// --- Markdown ---

const slug = (s: string, used: Map<string, number>) => {
  const base = s.toLowerCase().replace(/[^\w]+/g, "-").replace(/^-|-$/g, "") || "section";
  const n = used.get(base) ?? 0;
  used.set(base, n + 1);
  return n ? `${base}-${n}` : base;
};

/** Inline markdown as React text: **bold**, _em_, `code`, [text](https://link). Links are https only. */
function mdInline(s: string, q: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|(?<![\w])_[^_]+_(?![\w]))/g;
  let last = 0;
  let k = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(<span key={k++}>{highlight(s.slice(last, m.index), q)}</span>);
    const t = m[0];
    if (t.startsWith("**")) out.push(<b key={k++}>{highlight(t.slice(2, -2), q)}</b>);
    else if (t.startsWith("`")) out.push(<code key={k++}>{t.slice(1, -1)}</code>);
    else if (t.startsWith("_")) out.push(<em key={k++}>{highlight(t.slice(1, -1), q)}</em>);
    else {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t)!;
      const url = safeUrl(lm[2]);
      out.push(url ? <a key={k++} href={url} target="_blank" rel="noreferrer noopener" title={url}>{highlight(lm[1], q)}</a> : <span key={k++}>{highlight(lm[1], q)}</span>);
    }
    last = m.index + t.length;
  }
  if (last < s.length) out.push(<span key={k}>{highlight(s.slice(last), q)}</span>);
  return out;
}

export function MarkdownViewer({ text }: { text: string }) {
  const [mode, setMode] = useState<"read" | "raw">("read");
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const safe = useMemo(() => redact(text), [text]);
  const { blocks, toc } = useMemo(() => renderMarkdown(safe, q), [safe, q]);
  return (
    <div className="lib-md">
      <div className="lib-viewer-tools">
        <Seg value={mode} onChange={setMode} label="Markdown view" options={[["read", "Formatted"], ["raw", "Raw"]]} />
        <SearchBox value={q} onChange={setQ} label="Search in document" />
        <CopyButton value={text} label="Copy Markdown" />
      </div>
      {mode === "read" && toc.length > 1 && (
        <nav className="lib-outline" aria-label="Contents">
          {toc.map((h) => (
            <button key={h.id} type="button" className={`l${Math.min(h.level, 2)}`} onClick={() => box.current?.querySelector(`#${CSS.escape(h.id)}`)?.scrollIntoView({ block: "start", behavior: "smooth" })}>
              {h.title}
            </button>
          ))}
        </nav>
      )}
      {mode === "raw" ? <pre className="lib-code wrap">{safe}</pre> : <div ref={box} className="lib-md-body">{blocks}</div>}
    </div>
  );
}

export function renderMarkdown(src: string, q = ""): { blocks: ReactNode[]; toc: { id: string; title: string; level: number }[] } {
  const lines = src.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  const toc: { id: string; title: string; level: number }[] = [];
  const used = new Map<string, number>();
  let i = 0;
  const key = () => `b${blocks.length}`;
  while (i < lines.length) {
    const l = lines[i];
    const fence = /^\s*```\s*([\w+-]*)/.exec(l);
    if (fence) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      i++;
      blocks.push(
        <div key={key()} className="lib-md-code">
          {fence[1] && <span className="lib-sub">{fence[1]}</span>}
          <CopyButton value={code.join("\n")} label="Copy code" />
          <pre className="lib-code">{code.join("\n")}</pre>
        </div>,
      );
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l);
    if (h) {
      const id = `md-${slug(h[2], used)}`;
      const level = h[1].length;
      toc.push({ id, title: h[2].replace(/[*_`]/g, ""), level });
      const Tag = (`h${Math.min(level + 2, 6)}`) as "h3" | "h4" | "h5" | "h6";
      blocks.push(<Tag key={key()} id={id} className={`lib-md-h l${level}`}>{mdInline(h[2], q)}</Tag>);
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? "")) {
      const t = tableAt(lines, i);
      if (t) {
        const [head, ...rows] = t.rows;
        blocks.push(<SortableTable key={key()} head={head} rows={rows} q={q} limit={100} />);
        i = t.end;
        continue;
      }
    }
    if (/^\s*>/.test(l)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push(<blockquote key={key()}>{mdInline(quote.join(" "), q)}</blockquote>);
      continue;
    }
    const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(l);
    if (item) {
      const ordered = /\d/.test(item[2]);
      const items: string[] = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (!m || /\d/.test(m[2]) !== ordered) break;
        items.push((m[1].length >= 2 ? "  " : "") + m[3]);
        i++;
      }
      const lis = items.map((x, j) => {
        const task = /^\[( |x)\]\s+(.*)$/i.exec(x.trim());
        return (
          <li key={j} className={x.startsWith("  ") ? "nested" : undefined}>
            {task ? <><input type="checkbox" checked={task[1] !== " "} readOnly disabled aria-label={task[1] !== " " ? "Done" : "Not done"} /> {mdInline(task[2], q)}</> : mdInline(x.trim(), q)}
          </li>
        );
      });
      blocks.push(ordered ? <ol key={key()}>{lis}</ol> : <ul key={key()}>{lis}</ul>);
      continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l)) {
      blocks.push(<hr key={key()} />);
      i++;
      continue;
    }
    if (!l.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*```|\s*>|\s*([-*+]|\d+[.)])\s)/.test(lines[i]) && !/^\s*\|.*\|\s*$/.test(lines[i])) para.push(lines[i++]);
    if (para.length === 0) para.push(lines[i++]);
    blocks.push(<p key={key()}>{mdInline(para.join(" "), q)}</p>);
  }
  return { blocks, toc };
}

// --- Media ---

function ImageViewer({ id, v }: { id: string; v: OutputVersion }) {
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fit, setFit] = useState(true);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const ac = new AbortController();
    imageSource(id, v.version, ac.signal).then(setSrc).catch((e) => !ac.signal.aborted && setErr(e instanceof Error ? e.message : String(e)));
    return () => ac.abort();
  }, [id, v.version]);
  if (err) return <p className="lib-banner bad">Couldn't load the image: {err}</p>;
  if (!src) return <p className="lib-empty">Loading image…</p>;
  return (
    <>
      <div className="lib-viewer-tools">
        <Seg value={fit ? "fit" : "actual"} onChange={(x) => setFit(x === "fit")} label="Image size" options={[["fit", "Fit"], ["actual", "Actual size"]]} />
        {size && <span className="lib-sub">{size.w} × {size.h} px · {sizeLabel(v.size)}</span>}
      </div>
      <figure className={`lib-preview lib-image${fit ? " fit" : ""}`}>
        <img src={src} alt={`Preview of ${v.title}`} onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
      </figure>
    </>
  );
}

// --- Fallback ---

function FallbackViewer({ v, choice, note, downloadHref, onSave }: { v: OutputVersion; choice: ViewerChoice; note?: string } & Pick<ArtifactViewerProps, "downloadHref" | "onSave">) {
  return (
    <div className="lib-fallback">
      <div className="lib-fallback-glyph" aria-hidden="true">{(choice.ext || "file").toUpperCase().slice(0, 4)}</div>
      <p>
        {note ??
          (choice.planned
            ? `${choice.planned.label} is coming in a later phase of the Intelligence Library. The file is kept as it was made; download it to open it.`
            : "Atlas doesn't preview this kind of file. It's kept as it was made; download it to open it.")}
      </p>
      <dl className="lib-facts compact">
        <dt>Type</dt>
        <dd>{v.mime}</dd>
        <dt>Size</dt>
        <dd>{sizeLabel(v.size)}</dd>
        {v.checksum && (
          <>
            <dt>SHA-256</dt>
            <dd className="lib-mono">{v.checksum.slice(0, 16)}…</dd>
          </>
        )}
      </dl>
      {v.summary && <p className="lib-sub">{v.summary}</p>}
      {v.storage === "saved" && (downloadHref ? (
        <a className="lib-btn primary" href={downloadHref} download>
          <Icon name="download" size={14} /> Download original
        </a>
      ) : onSave ? (
        <button type="button" className="lib-btn primary" onClick={onSave}>
          <Icon name="download" size={14} /> Save to Mac
        </button>
      ) : null)}
    </div>
  );
}
