import { useEffect, useMemo, useState, type ReactNode } from "react";
import { fetchFileBytes, MAX_PARSE_BYTES } from "../../../library/client";
import { langOf, sandboxedDocument, tokenize, type CodeLang } from "../../../library/codeTokens";
import { MAX_SHEET_ROWS, readDocument, readWorkbook, type DocBlock, type DocRun, type Workbook } from "../../../library/officeFiles";
import { sizeLabel, type OutputVersion } from "../../../library/model";
import { redact } from "../../../outputs/validate";
import { CopyButton, highlight, SearchBox, Seg, SortableTable } from "./parts";

// Phase 3 viewers: Excel workbooks, Word documents, code and logs, HTML (sandboxed) and SVG.
// Office files are read in the page by src/library/officeFiles.ts (no new dependency, nothing
// executed: formulas show their stored value, macros are never read). HTML is drawn in a frame with
// no permissions at all behind a policy that blocks scripts and network; SVG is drawn as an image,
// which browsers never let run script. Every viewer also shows the source as plain text.

/** Loads a whole file once for the parsers, with a size guard and an abort on close. */
/** A file's whole bytes for a viewer that parses them in the page, with the size limit applied first. */
export function useBytes(id: string, v: OutputVersion) {
  const [state, setState] = useState<{ bytes: Uint8Array | null; err: string | null }>({ bytes: null, err: null });
  useEffect(() => {
    setState({ bytes: null, err: null });
    if (v.size > MAX_PARSE_BYTES) {
      setState({ bytes: null, err: `This file is ${sizeLabel(v.size)}, larger than the ${sizeLabel(MAX_PARSE_BYTES)} the preview reads. Download it instead.` });
      return;
    }
    const ac = new AbortController();
    fetchFileBytes(id, v.version, ac.signal)
      .then((bytes) => setState({ bytes, err: null }))
      .catch((e) => !ac.signal.aborted && setState({ bytes: null, err: e instanceof Error ? e.message : String(e) }));
    return () => ac.abort();
  }, [id, v.version, v.size]);
  return state;
}

function useParsed<T>(bytes: Uint8Array | null, parse: (b: Uint8Array) => Promise<T>) {
  const [out, setOut] = useState<{ value: T | null; err: string | null }>({ value: null, err: null });
  useEffect(() => {
    if (!bytes) return;
    let live = true;
    parse(bytes)
      .then((value) => live && setOut({ value, err: null }))
      .catch((e) => live && setOut({ value: null, err: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [bytes, parse]);
  return out;
}

// --- Spreadsheet ---

export function SpreadsheetViewer({ id, v }: { id: string; v: OutputVersion }) {
  const { bytes, err } = useBytes(id, v);
  const parsed = useParsed<Workbook>(bytes, readWorkbook);
  const [sheet, setSheet] = useState(0);
  const [q, setQ] = useState("");
  const [header, setHeader] = useState(true);
  if (err || parsed.err) return <p className="lib-banner warn">{err ?? `This workbook couldn't be previewed: ${parsed.err}`} Download it to open in Excel or Numbers.</p>;
  if (!parsed.value) return <p className="lib-empty">Reading workbook…</p>;
  const s = parsed.value.sheets[Math.min(sheet, parsed.value.sheets.length - 1)];
  const width = Math.max(1, s.columns);
  const grid = s.rows.map((r) => Array.from({ length: width }, (_, i) => redact(r[i]?.text ?? "")));
  const colName = (i: number) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : "") + String.fromCharCode(65 + (i % 26));
  const head = header && grid.length ? grid[0].map((h, i) => h || colName(i)) : Array.from({ length: width }, (_, i) => colName(i));
  const body = header ? grid.slice(1) : grid;
  const matching = q ? body.filter((r) => r.some((c) => c.toLowerCase().includes(q.toLowerCase()))) : body;
  const formulas = s.rows.reduce((n, r) => n + r.filter((c) => c?.formula).length, 0);
  return (
    <div className="lib-sheet">
      {parsed.value.sheets.length > 1 && (
        <div className="lib-sheet-tabs" role="tablist" aria-label="Sheets">
          {parsed.value.sheets.map((x, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === sheet} className={i === sheet ? "on" : ""} onClick={() => setSheet(i)}>
              {x.name}
            </button>
          ))}
        </div>
      )}
      <div className="lib-viewer-tools">
        <SearchBox value={q} onChange={setQ} label="Filter rows" count={q ? matching.length : undefined} />
        <Seg value={header ? "on" : "off"} options={[["on", "First row is headers"], ["off", "No headers"]]} onChange={(k) => setHeader(k === "on")} label="Headers" />
      </div>
      <p className="lib-sub">
        {s.name} · {body.length} row{body.length === 1 ? "" : "s"} · {width} column{width === 1 ? "" : "s"}
        {s.truncated ? ` · first ${MAX_SHEET_ROWS} rows shown of ${MAX_SHEET_ROWS + s.truncated}` : ""}
        {formulas ? ` · ${formulas} formula cell${formulas === 1 ? "" : "s"} show their saved values` : ""} · read-only
      </p>
      {body.length ? <SortableTable head={head} rows={matching} q={q} limit={100} /> : <p className="lib-empty">This sheet is empty.</p>}
    </div>
  );
}

// --- Word document ---

function runsNode(runs: DocRun[], q: string): ReactNode[] {
  return runs.map((r, i) => {
    const t = highlight(redact(r.text), q);
    return r.bold && r.italic ? <strong key={i}><em>{t}</em></strong> : r.bold ? <strong key={i}>{t}</strong> : r.italic ? <em key={i}>{t}</em> : <span key={i}>{t}</span>;
  });
}

export function DocxViewer({ id, v }: { id: string; v: OutputVersion }) {
  const { bytes, err } = useBytes(id, v);
  const parsed = useParsed(bytes, readDocument);
  const [q, setQ] = useState("");
  if (err || parsed.err) return <p className="lib-banner warn">{err ?? `This document couldn't be previewed: ${parsed.err}`} Download it to open in Word or Pages.</p>;
  if (!parsed.value) return <p className="lib-empty">Reading document…</p>;
  const blocks = parsed.value.blocks;
  const headings = blocks.filter((b): b is Extract<DocBlock, { kind: "heading" }> => b.kind === "heading");
  const text = blocks.map((b) => (b.kind === "table" ? b.rows.map((r) => r.join("\t")).join("\n") : b.runs.map((r) => r.text).join(""))).join("\n\n");
  let h = 0;
  return (
    <div className="lib-docx">
      <div className="lib-viewer-tools">
        <SearchBox value={q} onChange={setQ} label="Search document" count={q ? (text.toLowerCase().split(q.toLowerCase()).length - 1) : undefined} />
        <CopyButton value={redact(text)} label="Copy text" />
      </div>
      <p className="lib-sub">Preview of the document's text, headings, emphasis and tables. Layout, images, comments and tracked changes are left out; download for the original.{parsed.value.truncated ? " Long document: the start is shown." : ""}</p>
      {headings.length >= 2 && (
        <nav className="lib-outline" aria-label="Contents">
          {headings.map((x, i) => (
            <button key={i} type="button" className={`l${Math.min(x.level, 2)}`} onClick={() => document.getElementById(`lib-docx-h${i}`)?.scrollIntoView({ block: "start", behavior: "smooth" })}>
              {x.runs.map((r) => r.text).join("")}
            </button>
          ))}
        </nav>
      )}
        <article className="lib-md-body lib-docx-body">
          {blocks.map((b, i) => {
            if (b.kind === "heading") {
              const Tag = (`h${Math.min(6, b.level + 1)}`) as "h2";
              return <Tag key={i} id={`lib-docx-h${h++}`}>{runsNode(b.runs, q)}</Tag>;
            }
            if (b.kind === "table")
              return (
                <div key={i} className="lib-preview table">
                  <table>
                    <tbody>
                      {b.rows.map((r, j) => (
                        <tr key={j}>{r.map((c, k) => (j === 0 ? <th key={k}>{highlight(redact(c), q)}</th> : <td key={k}>{highlight(redact(c), q)}</td>))}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            return b.list ? <p key={i} className="lib-docx-li">• {runsNode(b.runs, q)}</p> : <p key={i}>{runsNode(b.runs, q)}</p>;
          })}
        </article>
    </div>
  );
}

// --- Code and logs ---

const MAX_CODE_LINES = 5000;

export function CodeViewer({ text, ext, mime }: { text: string; ext: string; mime: string }) {
  const [q, setQ] = useState("");
  const [wrap, setWrap] = useState(false);
  const lang: CodeLang = useMemo(() => langOf(ext, mime), [ext, mime]);
  const safe = useMemo(() => redact(text), [text]);
  const lines = useMemo(() => {
    const all = safe.split(/\r?\n/).slice(0, MAX_CODE_LINES);
    let open = false;
    return all.map((l) => {
      const r = tokenize(l, lang, open);
      open = r.inBlock;
      return r.tokens;
    });
  }, [safe, lang]);
  const total = safe.split(/\r?\n/).length;
  const hits = q ? lines.filter((t) => t.some((x) => x.text.toLowerCase().includes(q.toLowerCase()))).length : undefined;
  return (
    <div className="lib-code-viewer">
      <div className="lib-viewer-tools">
        <SearchBox value={q} onChange={setQ} label="Search code" count={hits} />
        <Seg value={wrap ? "wrap" : "nowrap"} options={[["nowrap", "No wrap"], ["wrap", "Wrap"]]} onChange={(k) => setWrap(k === "wrap")} label="Line wrap" />
        <CopyButton value={safe} label="Copy all" />
      </div>
      <p className="lib-sub">{lang === "plain" ? "Plain text" : lang.toUpperCase()} · {total} line{total === 1 ? "" : "s"}{total > MAX_CODE_LINES ? ` · first ${MAX_CODE_LINES} shown` : ""} · shown as text, never run</p>
      <pre className={`lib-code${wrap ? " wrap" : ""}`}>
        {lines.map((tokens, i) => (
          <span key={i} className="lib-code-line">
            <span className="lib-ln" aria-hidden>{i + 1}</span>
            <span>
              {tokens.map((t, j) => (t.kind === "plain" ? <span key={j}>{highlight(t.text, q)}</span> : <span key={j} className={`tk-${t.kind}`}>{highlight(t.text, q)}</span>))}
              {"\n"}
            </span>
          </span>
        ))}
      </pre>
    </div>
  );
}

// --- HTML (sandboxed) ---

export function HtmlViewer({ text, title, truncated }: { text: string; title: string; truncated: boolean }) {
  const [mode, setMode] = useState<"page" | "source">(truncated ? "source" : "page");
  return (
    <div className="lib-html-viewer">
      <div className="lib-viewer-tools">
        <Seg value={mode} options={[["page", "Page (sandboxed)"], ["source", "Source"]]} onChange={setMode} label="Show" />
      </div>
      {mode === "page" ? (
        <>
          <p className="lib-sub">Drawn with scripts, forms, pop-ups and network requests blocked. Outside images and styles don't load.</p>
          {/* sandbox="" grants nothing: no scripts, no same-origin, no forms, no navigation. */}
          <iframe className="lib-html-frame" sandbox="" referrerPolicy="no-referrer" srcDoc={sandboxedDocument(text)} title={`Sandboxed preview of ${title}`} />
        </>
      ) : (
        <CodeViewer text={text} ext="html" mime="text/html" />
      )}
    </div>
  );
}

// --- SVG ---

export function SvgViewer({ text, title, truncated }: { text: string; title: string; truncated: boolean }) {
  const [mode, setMode] = useState<"image" | "source">(truncated ? "source" : "image");
  // An SVG drawn through <img> can't run script or fetch anything; the bytes stay in the page.
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`, [text]);
  return (
    <div className="lib-svg-viewer">
      <div className="lib-viewer-tools">
        <Seg value={mode} options={[["image", "Image"], ["source", "Source"]]} onChange={setMode} label="Show" />
      </div>
      {mode === "image" ? (
        <figure className="lib-preview image">
          <img src={src} alt={title} />
        </figure>
      ) : (
        <CodeViewer text={text} ext="svg" mime="image/svg+xml" />
      )}
      {truncated && <p className="lib-sub">Only the start of this file was loaded, so it's shown as source.</p>}
    </div>
  );
}
