import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Icon } from "../../../components/Icon";
import { sizeLabel, type OutputVersion } from "../../../library/model";
import { clampPage, findInPages, fitWidth, MAX_PDF_PAGES, MAX_SEARCH_PAGES, nextMatchPage, PDF_OPTIONS, pagesToDraw, pdfProblem, stepZoom, type PageMatches } from "../../../library/pdf";
import { sniffBinary } from "../../../library/signatures";
import { useBytes } from "./MoreViewers";

// The in-app PDF reader: pages, thumbnails, zoom, Find, text selection and copying, the same in the
// web page and the Mac app (both hand it the file's bytes; nothing is framed or fetched by URL).
// pdf.js is loaded only here, the first time a PDF opens. Pages are drawn as they scroll into view
// and give their canvas back when far away, so a long report never holds every page in memory.
// Rules and limits: src/library/pdf.ts.

type Pdfjs = typeof import("pdfjs-dist");
let pdfjsLoad: Promise<Pdfjs> | null = null;
function loadPdfjs(): Promise<Pdfjs> {
  pdfjsLoad ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = workerUrl;
    return m;
  });
  return pdfjsLoad;
}

interface Size {
  w: number;
  h: number;
}

/** Narrow screens (an iPhone) start without thumbnails, so the page gets the whole width. */
const narrow = () => typeof window !== "undefined" && window.matchMedia?.("(max-width: 700px)").matches === true;

export function PdfViewer({ id, v, phone = narrow() }: { id: string; v: OutputVersion; phone?: boolean }) {
  const { bytes, err } = useBytes(id, v);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [base, setBase] = useState<Size | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [thumbs, setThumbs] = useState(!phone);
  const [q, setQ] = useState("");
  const [matches, setMatches] = useState<PageMatches[]>([]);
  const [searching, setSearching] = useState(false);
  const texts = useRef<string[] | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const visible = useRef(new Set<number>());
  const [drawSet, setDrawSet] = useState<Set<number>>(new Set([1]));

  // Open the document. The bytes are checked as a PDF before pdf.js sees them.
  useEffect(() => {
    if (!bytes) return;
    if (sniffBinary(bytes) !== "pdf") {
      setProblem("This file isn't a real PDF, so it isn't shown. Download it to inspect it.");
      return;
    }
    let live = true;
    // pdf.js takes ownership of the buffer it's given, so it gets a copy. Destroying the loading task
    // ends the document and its worker when the reader closes or moves to another file.
    let loading: { destroy(): Promise<void> } | null = null;
    loadPdfjs()
      .then((pdfjs) => {
        const t = pdfjs.getDocument({ ...PDF_OPTIONS, data: bytes.slice() });
        loading = t;
        if (!live) void t.destroy();
        return t.promise;
      })
      .then(async (d) => {
        const first = await d.getPage(1);
        const vp = first.getViewport({ scale: 1 });
        if (!live) return;
        setBase({ w: vp.width, h: vp.height });
        setDoc(d);
      })
      .catch((e) => live && setProblem(pdfProblem(e).text));
    return () => {
      live = false;
      texts.current = null;
      setDoc(null);
      void loading?.destroy();
    };
  }, [bytes]);

  const pages = doc ? Math.min(doc.numPages, MAX_PDF_PAGES) : 0;
  const fit = useCallback(() => {
    const w = scroller.current?.clientWidth ?? 0;
    if (base && w) setZoom(fitWidth(base.w, w - 48));
  }, [base]);
  useEffect(() => {
    if (zoom == null) fit();
  }, [fit, zoom]);
  const scale = zoom ?? 1;

  // Which pages are on screen decides which get drawn.
  useEffect(() => {
    const root = scroller.current;
    if (!root || !pages) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const n = Number((e.target as HTMLElement).dataset.page);
          if (e.isIntersecting) visible.current.add(n);
          else visible.current.delete(n);
        }
        const shown = [...visible.current].sort((a, b) => a - b);
        if (shown.length) {
          setPage(shown[0]);
          setPageInput(String(shown[0]));
        }
        setDrawSet(pagesToDraw(shown, pages));
      },
      { root, rootMargin: "200px 0px" },
    );
    root.querySelectorAll<HTMLElement>("[data-page]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [pages, scale]);

  const goTo = (n: number) => {
    const p = clampPage(n, pages);
    setPage(p);
    setPageInput(String(p));
    scroller.current?.querySelector<HTMLElement>(`[data-page="${p}"]`)?.scrollIntoView({ block: "start" });
  };

  // Find: page text is read once, the first time a search runs.
  useEffect(() => {
    if (!doc) return;
    const needle = q.trim();
    if (needle.length < 2) {
      setMatches([]);
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      if (!texts.current) {
        setSearching(true);
        const out: string[] = [];
        for (let i = 1; i <= Math.min(pages, MAX_SEARCH_PAGES) && live; i++) {
          const content = await (await doc.getPage(i)).getTextContent();
          out.push(content.items.map((it) => ("str" in it ? it.str : "")).join(" "));
        }
        if (!live) return;
        texts.current = out;
        setSearching(false);
      }
      const found = findInPages(texts.current, needle);
      setMatches(found);
      if (found.length && !found.some((m) => m.page === page)) goTo(found[0].page);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // goTo and page are read at search time on purpose; re-running on scroll would jump around.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, q, pages]);
  const total = matches.reduce((n, m) => n + m.count, 0);

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    if (e.key === "PageDown" || e.key === "ArrowRight") goTo(page + 1);
    else if (e.key === "PageUp" || e.key === "ArrowLeft") goTo(page - 1);
    else if (e.key === "+" || e.key === "=") setZoom(stepZoom(scale, 1));
    else if (e.key === "-") setZoom(stepZoom(scale, -1));
    else return;
    e.preventDefault();
  };

  if (err) return <p className="lib-banner warn">{err}</p>;
  if (problem) return <p className="lib-banner warn">{problem}</p>;
  if (!doc || !base) return <p className="lib-empty">Opening PDF…</p>;

  return (
    <div className="lib-pdf" onKeyDown={onKey}>
      <div className="lib-pdf-tools" role="toolbar" aria-label="PDF controls">
        {!phone && (
          <button type="button" className="lib-icon-btn" aria-pressed={thumbs} onClick={() => setThumbs(!thumbs)} title={thumbs ? "Hide page thumbnails" : "Show page thumbnails"}>
            <Icon name="layers" size={14} />
            <span className="sr-only">Page thumbnails</span>
          </button>
        )}
        <span className="lib-pdf-pager">
          <button type="button" className="lib-icon-btn" disabled={page <= 1} onClick={() => goTo(page - 1)} title="Previous page (Page Up)">‹<span className="sr-only">Previous page</span></button>
          <label>
            <span className="sr-only">Page</span>
            <input inputMode="numeric" value={pageInput} onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => e.key === "Enter" && goTo(Number(pageInput))} onBlur={() => goTo(Number(pageInput))} aria-label={`Page, 1 to ${pages}`} />
          </label>
          <span className="lib-sub">of {pages}</span>
          <button type="button" className="lib-icon-btn" disabled={page >= pages} onClick={() => goTo(page + 1)} title="Next page (Page Down)">›<span className="sr-only">Next page</span></button>
        </span>
        <span className="lib-pdf-zoom">
          <button type="button" className="lib-icon-btn" onClick={() => setZoom(stepZoom(scale, -1))} title="Zoom out (−)"><Icon name="minus" size={13} /><span className="sr-only">Zoom out</span></button>
          <button type="button" className="lib-pdf-pct" onClick={fit} title="Fit to width">{Math.round(scale * 100)}%</button>
          <button type="button" className="lib-icon-btn" onClick={() => setZoom(stepZoom(scale, 1))} title="Zoom in (+)"><Icon name="plus" size={13} /><span className="sr-only">Zoom in</span></button>
        </span>
        <label className="lib-viewer-search lib-pdf-find">
          <Icon name="search" size={13} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find in document" aria-label="Find in document" onKeyDown={(e) => { if (e.key === "Enter") { const n = nextMatchPage(matches, page, e.shiftKey ? -1 : 1); if (n) goTo(n); } }} />
          {q.trim().length >= 2 && (
            <span className="lib-sub" aria-live="polite">{searching ? "Reading pages…" : total ? `${total} match${total === 1 ? "" : "es"} on ${matches.length} page${matches.length === 1 ? "" : "s"}` : "No matches"}</span>
          )}
        </label>
        {matches.length > 1 && (
          <span className="lib-pdf-matchnav">
            <button type="button" className="lib-icon-btn" onClick={() => { const n = nextMatchPage(matches, page, -1); if (n) goTo(n); }} title="Previous match (Shift+Enter)">↑<span className="sr-only">Previous match</span></button>
            <button type="button" className="lib-icon-btn" onClick={() => { const n = nextMatchPage(matches, page, 1); if (n) goTo(n); }} title="Next match (Enter)">↓<span className="sr-only">Next match</span></button>
          </span>
        )}
      </div>
      {doc.numPages > MAX_PDF_PAGES && <p className="lib-sub lib-viewer-cut">Showing the first {MAX_PDF_PAGES} of {doc.numPages} pages. Download for the rest.</p>}
      <div className="lib-pdf-body">
        {thumbs && !phone && <Thumbnails doc={doc} pages={pages} base={base} current={page} onPick={goTo} />}
        <div ref={scroller} className="lib-pdf-pages" tabIndex={0} aria-label={`${v.title}, ${pages} page${pages === 1 ? "" : "s"}, ${sizeLabel(v.size)}`}>
          {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
            <PdfPage key={n} doc={doc} n={n} scale={scale} base={base} draw={drawSet.has(n)} q={q.trim().length >= 2 ? q.trim() : ""} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** One page: a canvas for the picture and pdf.js's text layer on top, so text can be selected and copied. */
function PdfPage({ doc, n, scale, base, draw, q }: { doc: PDFDocumentProxy; n: number; scale: number; base: Size; draw: boolean; q: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ w: base.w * scale, h: base.h * scale });
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    if (!draw) {
      // Far from view: give the canvas memory back and clear the text layer.
      if (canvas.current) {
        canvas.current.width = 0;
        canvas.current.height = 0;
      }
      layer.current?.replaceChildren();
      setDrawn(false);
      return;
    }
    let live = true;
    let task: RenderTask | null = null;
    let text: { cancel(): void } | null = null;
    (async () => {
      const p: PDFPageProxy = await doc.getPage(n);
      if (!live || !canvas.current || !layer.current) return;
      const vp = p.getViewport({ scale });
      setSize({ w: vp.width, h: vp.height });
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const c = canvas.current;
      c.width = Math.floor(vp.width * ratio);
      c.height = Math.floor(vp.height * ratio);
      task = p.render({ canvas: c, viewport: vp, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
      await task.promise;
      if (!live) return;
      const { TextLayer } = await loadPdfjs();
      layer.current.replaceChildren();
      const tl = new TextLayer({ textContentSource: p.streamTextContent(), container: layer.current, viewport: vp });
      text = tl;
      await tl.render();
      if (live) setDrawn(true);
    })().catch((e) => {
      if ((e as { name?: string })?.name !== "RenderingCancelledException" && live) setDrawn(false);
    });
    return () => {
      live = false;
      task?.cancel();
      text?.cancel();
    };
  }, [doc, n, scale, draw]);

  // Find: mark the text-layer pieces that contain the search words.
  useEffect(() => {
    const spans = layer.current?.querySelectorAll<HTMLElement>("span") ?? [];
    const needle = q.toLowerCase();
    spans.forEach((s) => s.classList.toggle("lib-pdf-hit", !!needle && (s.textContent ?? "").toLowerCase().includes(needle)));
  }, [q, drawn]);

  const w = draw ? size.w : base.w * scale;
  const h = draw ? size.h : base.h * scale;
  return (
    <div className="lib-pdf-page" data-page={n} style={{ width: w, height: h, ["--scale-factor" as string]: scale, ["--total-scale-factor" as string]: scale }} aria-label={`Page ${n}`} role="group">
      <canvas ref={canvas} style={{ width: w, height: h }} aria-hidden="true" />
      <div ref={layer} className="textLayer" />
      {!drawn && draw && <span className="lib-pdf-loading">Drawing page {n}…</span>}
    </div>
  );
}

const THUMB_W = 96;

function Thumbnails({ doc, pages, base, current, onPick }: { doc: PDFDocumentProxy; pages: number; base: Size; current: number; onPick: (n: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<Set<number>>(new Set([1, 2, 3, 4, 5, 6]));
  const scale = THUMB_W / base.w;
  useEffect(() => {
    const root = box.current;
    if (!root) return;
    const io = new IntersectionObserver((es) => setShown((prev) => {
      const next = new Set(prev);
      for (const e of es) if (e.isIntersecting) next.add(Number((e.target as HTMLElement).dataset.thumb));
      return next;
    }), { root, rootMargin: "300px 0px" });
    root.querySelectorAll<HTMLElement>("[data-thumb]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [pages]);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>(`[data-thumb="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);
  const list = useMemo(() => Array.from({ length: pages }, (_, i) => i + 1), [pages]);
  return (
    <div ref={box} className="lib-pdf-thumbs" aria-label="Pages">
      {list.map((n) => (
        <button key={n} type="button" data-thumb={n} className={n === current ? "on" : ""} aria-current={n === current || undefined} onClick={() => onPick(n)} title={`Page ${n}`}>
          <Thumb doc={doc} n={n} scale={scale} show={shown.has(n)} h={base.h * scale} />
          <span>{n}</span>
        </button>
      ))}
    </div>
  );
}

function Thumb({ doc, n, scale, show, h }: { doc: PDFDocumentProxy; n: number; scale: number; show: boolean; h: number }) {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!show) return;
    let live = true;
    let task: RenderTask | null = null;
    doc.getPage(n).then((p) => {
      if (!live || !c.current) return;
      const vp = p.getViewport({ scale });
      c.current.width = Math.floor(vp.width);
      c.current.height = Math.floor(vp.height);
      task = p.render({ canvas: c.current, viewport: vp });
      return task.promise;
    }).catch(() => {});
    return () => {
      live = false;
      task?.cancel();
    };
  }, [doc, n, scale, show]);
  return <canvas ref={c} style={{ width: THUMB_W, height: h }} aria-hidden="true" />;
}
