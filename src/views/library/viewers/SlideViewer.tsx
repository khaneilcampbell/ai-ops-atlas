import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "../../../components/Icon";
import { presentationMedia, readPresentation, type Slide, type SlideShape } from "../../../library/officeFiles";
import { sizeLabel, type OutputVersion } from "../../../library/model";
import { sniffBinary } from "../../../library/signatures";
import { clampSlide, findInSlides, imageDataUrl, MAX_SLIDE_IMAGE, nextMatch, slideImageMime, slideText } from "../../../library/slides";
import { redact } from "../../../outputs/validate";
import { CopyButton, highlight } from "./parts";
import { useBytes } from "./MoreViewers";

// The Library's PowerPoint viewer: a rail of slides, the current slide, its speaker notes, Find and
// copying. It is an approximate preview: each slide's title, text, tables and pictures are read from
// the deck (src/library/officeFiles.ts readPresentation) and laid out simply; the deck's own layout,
// fonts, charts, animations, embedded objects, macros and links to outside files are never used.
// Pictures are drawn only when their bytes are PNG, JPEG, GIF or WebP, and only for the slide shown.

type Deck = { slides: Slide[]; truncated: boolean };

export function SlideViewer({ id, v }: { id: string; v: OutputVersion }) {
  const { bytes, err } = useBytes(id, v);
  const [deck, setDeck] = useState<{ value: Deck | null; err: string | null }>({ value: null, err: null });
  useEffect(() => {
    setDeck({ value: null, err: null });
    if (!bytes) return;
    if (sniffBinary(bytes) !== "zip") {
      setDeck({ value: null, err: "This file isn't a PowerPoint deck." });
      return;
    }
    let live = true;
    readPresentation(bytes)
      .then((value) => live && setDeck({ value, err: null }))
      .catch((e) => live && setDeck({ value: null, err: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [bytes]);

  if (err || deck.err) return <p className="lib-banner warn">{err ?? `This deck couldn't be previewed: ${deck.err}`} Download it to open in PowerPoint or Keynote.</p>;
  if (!bytes || !deck.value) return <p className="lib-empty">Reading slides…</p>;
  if (!deck.value.slides.length) return <p className="lib-banner warn">This deck has no slides to show. Download it to check it in PowerPoint or Keynote.</p>;
  return <Slides bytes={bytes} deck={deck.value} v={v} />;
}

function Slides({ bytes, deck, v }: { bytes: Uint8Array; deck: Deck; v: OutputVersion }) {
  const { slides } = deck;
  const [index, setIndex] = useState(0);
  const [notes, setNotes] = useState(true);
  const [q, setQ] = useState("");
  const stage = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLOListElement>(null);
  const slide = slides[clampSlide(index, slides.length)];
  const query = q.trim().length >= 2 ? q.trim() : "";
  const matches = useMemo(() => findInSlides(slides, q), [slides, q]);
  const allText = useMemo(() => redact(slides.map((s) => `${s.title}\n${slideText(s, false)}${s.notes ? `\nNotes: ${s.notes}` : ""}`).join("\n\n")), [slides]);

  const goTo = (i: number) => setIndex(clampSlide(i, slides.length));
  useEffect(() => {
    rail.current?.querySelector<HTMLElement>(`[data-slide="${slide.number}"]`)?.scrollIntoView({ block: "nearest" });
  }, [slide.number]);

  const jump = (dir: 1 | -1) => {
    const n = nextMatch(matches, slide.number, dir);
    if (n != null) goTo(slides.findIndex((s) => s.number === n));
  };
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown") goTo(index + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp") goTo(index - 1);
    else if (e.key === "Home") goTo(0);
    else if (e.key === "End") goTo(slides.length - 1);
    else return;
    e.preventDefault();
  };

  return (
    <div className="lib-slides" onKeyDown={onKey}>
      <div className="lib-pdf-tools" role="toolbar" aria-label="Slide controls">
        <span className="lib-pdf-pager">
          <button type="button" className="lib-icon-btn" disabled={index <= 0} onClick={() => goTo(index - 1)} title="Previous slide (←)">‹<span className="sr-only">Previous slide</span></button>
          <span className="lib-sub" aria-live="polite">Slide {slide.number} of {slides.length}</span>
          <button type="button" className="lib-icon-btn" disabled={index >= slides.length - 1} onClick={() => goTo(index + 1)} title="Next slide (→)">›<span className="sr-only">Next slide</span></button>
        </span>
        <label className="lib-viewer-search lib-pdf-find">
          <Icon name="search" size={13} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find in slides" aria-label="Find in slides and notes" onKeyDown={(e) => e.key === "Enter" && jump(e.shiftKey ? -1 : 1)} />
          {query && <span className="lib-sub" aria-live="polite">{matches.length ? `On ${matches.length} slide${matches.length === 1 ? "" : "s"}` : "No matches"}</span>}
        </label>
        {matches.length > 1 && (
          <span className="lib-pdf-matchnav">
            <button type="button" className="lib-icon-btn" onClick={() => jump(-1)} title="Previous match (Shift+Enter)">↑<span className="sr-only">Previous match</span></button>
            <button type="button" className="lib-icon-btn" onClick={() => jump(1)} title="Next match (Enter)">↓<span className="sr-only">Next match</span></button>
          </span>
        )}
        <button type="button" className="lib-btn lib-slides-notes-btn" aria-pressed={notes} onClick={() => setNotes(!notes)}>{notes ? "Hide notes" : "Show notes"}</button>
        <CopyButton value={allText} label="Copy all slide text" />
      </div>
      {deck.truncated && <p className="lib-sub lib-viewer-cut">Showing the first {slides.length} slides. Download for the rest.</p>}
      <div className="lib-slides-body">
        <ol ref={rail} className="lib-slides-rail" aria-label="Slides">
          {slides.map((s, i) => (
            <li key={s.number}>
              <button type="button" data-slide={s.number} className={`${i === index ? "on" : ""}${s.hidden ? " hidden" : ""}${query && matches.includes(s.number) ? " hit" : ""}`} aria-current={i === index || undefined} onClick={() => goTo(i)}>
                <span className="n">{s.number}</span>
                <span className="t">{s.title}</span>
                {s.hidden && <span className="lib-sub">Hidden</span>}
              </button>
            </li>
          ))}
        </ol>
        <div ref={stage} className="lib-slides-stage" tabIndex={0} aria-label={`${v.title}, ${slides.length} slide${slides.length === 1 ? "" : "s"}, ${sizeLabel(v.size)}`}>
          <SlideCard key={slide.number} bytes={bytes} slide={slide} q={query} />
          {slide.hidden && <p className="lib-sub">This slide is hidden in the deck, so it isn't shown in a slideshow.</p>}
          {notes && (
            <section className="lib-slides-notes" aria-label="Speaker notes">
              <h4>Speaker notes</h4>
              {slide.notes ? <p>{highlight(redact(slide.notes), query)}</p> : <p className="lib-sub">No notes on this slide.</p>}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function SlideCard({ bytes, slide, q }: { bytes: Uint8Array; slide: Slide; q: string }) {
  const title = slide.shapes.find((s) => s.kind === "title");
  const rest = slide.shapes.filter((s) => s !== title);
  const images = rest.filter((s) => s.kind === "image");
  const content = rest.filter((s) => s.kind !== "image");
  return (
    <article className={`lib-slide${images.length && content.length ? " split" : ""}`} aria-label={`Slide ${slide.number}: ${slide.title}`}>
      <h3>{highlight(redact(title?.paragraphs?.join(" ") ?? slide.title), q)}</h3>
      <div className="lib-slide-content">
        {content.length > 0 && <div className="lib-slide-text">{content.map((s, i) => <ShapeView key={i} s={s} q={q} />)}</div>}
        {images.length > 0 && (
          <div className="lib-slide-pics">
            {images.slice(0, 4).map((s, i) => <SlidePicture key={i} bytes={bytes} shape={s} />)}
          </div>
        )}
        {!content.length && !images.length && <p className="lib-sub">This slide has no text, table or picture Atlas can read (it may hold a chart or a drawing). Download the deck to see it.</p>}
      </div>
    </article>
  );
}

function ShapeView({ s, q }: { s: SlideShape; q: string }) {
  if (s.kind === "table" && s.rows)
    return (
      <div className="lib-preview table">
        <table>
          <tbody>
            {s.rows.map((r, j) => (
              <tr key={j}>{r.map((c, k) => (j === 0 ? <th key={k}>{highlight(redact(c), q)}</th> : <td key={k}>{highlight(redact(c), q)}</td>))}</tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  const ps = s.paragraphs ?? [];
  if (ps.length === 1) return <p>{highlight(redact(ps[0]), q)}</p>;
  return (
    <ul>
      {ps.map((p, i) => <li key={i}>{highlight(redact(p), q)}</li>)}
    </ul>
  );
}

function SlidePicture({ bytes, shape }: { bytes: Uint8Array; shape: SlideShape }) {
  const [src, setSrc] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!shape.media) return;
    presentationMedia(bytes, shape.media)
      .then((b) => {
        if (!live) return;
        const mime = slideImageMime(b);
        if (!mime) setNote("A picture in a format the preview doesn't draw");
        else if (b.length > MAX_SLIDE_IMAGE) setNote(`A ${sizeLabel(b.length)} picture, too large to draw here`);
        else setSrc(imageDataUrl(b, mime));
      })
      .catch((e) => live && setNote(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [bytes, shape.media]);
  if (note) return <figure className="lib-slide-pic missing"><figcaption>{note}{shape.alt ? `: ${shape.alt}` : ""}</figcaption></figure>;
  if (!src) return <figure className="lib-slide-pic missing" aria-busy="true"><figcaption>Loading picture…</figcaption></figure>;
  return (
    <figure className="lib-slide-pic">
      <img src={src} alt={shape.alt || "Picture from the deck"} />
    </figure>
  );
}
