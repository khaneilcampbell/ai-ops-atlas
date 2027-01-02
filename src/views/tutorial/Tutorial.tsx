import { useCallback, useEffect, useLayoutEffect, useState, type CSSProperties } from "react";
import { Icon } from "../../components/Icon";
import { useAtlas } from "../../state";
import { TUTORIAL_STEPS, type TutorialStep } from "../../tutorial/steps";
import "../../styles/tutorial.css";

// The Atlas tutorial (2026-12-21): a walkthrough over the real screens. It opens each step's page,
// lights up the part the step is about and explains it. It reads the page only; it never writes.
// The same card runs each tool's short "How it works" tour (Khaneil, 2027-01-02, layout A): pass the
// tool's steps, its name for the tag and the last button's words.

interface Rect { top: number; left: number; width: number; height: number }

const PAD = 8;
const CARD_W = 360;

/** The first of the selectors that is on screen, as a padded rectangle, or null. */
function findTarget(selectors: readonly string[] | undefined): { el: Element; rect: Rect } | null {
  for (const sel of selectors ?? []) {
    for (const el of Array.from(document.querySelectorAll(sel))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { el, rect: { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 } };
    }
  }
  return null;
}

interface TutorialProps {
  onClose: () => void;
  onFinish?: () => void;
  /** The steps to walk through; the whole-app walkthrough when left out. */
  steps?: readonly TutorialStep[];
  /** The card's tag, such as "Knowledge review". */
  label?: string;
  /** The last step's button. */
  finishLabel?: string;
}

export function Tutorial({ onClose, onFinish, steps = TUTORIAL_STEPS, label = "Tutorial", finishLabel = "Create my first mission" }: TutorialProps) {
  const { view, setView } = useAtlas();
  const [at, setAt] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const step = steps[at];
  const last = steps.length - 1;
  const go = useCallback((n: number) => setAt(Math.max(0, Math.min(last, n))), [last]);

  // Open the step's page first; the next effect finds its part once the page has drawn.
  useEffect(() => {
    if (step.view && step.view !== view) setView(step.view);
    // Only when the step changes: the reader may move on by hand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);

  useLayoutEffect(() => {
    if (!step.target) {
      setRect(null);
      return;
    }
    let frame = 0;
    let tries = 0;
    const measure = () => {
      const found = findTarget(step.target);
      if (found) {
        setRect(found.rect);
      } else if (tries++ < 30) {
        // Lazy pages draw a moment later.
        frame = window.setTimeout(measure, 100);
      } else setRect(null);
    };
    const narrow = window.innerWidth < 640;
    const first = findTarget(step.target);
    if (first && (narrow || first.rect.top < 0 || first.rect.top + first.rect.height > window.innerHeight)) {
      // A tall part, or any part on a phone (the card sits below it), starts at the top; a short one is centred.
      first.el.scrollIntoView({ block: narrow || first.rect.height > window.innerHeight * 0.5 ? "start" : "center" });
    }
    measure();
    const again = () => {
      const f = findTarget(step.target);
      setRect((old) => (f ? (same(old, f.rect) ? old : f.rect) : null));
    };
    // Pages settle after they draw (banners, lazy parts), so keep the light on the part as it moves.
    const settle = window.setInterval(again, 250);
    window.addEventListener("resize", again);
    window.addEventListener("scroll", again, true);
    return () => {
      window.clearInterval(settle);
      window.clearTimeout(frame);
      window.removeEventListener("resize", again);
      window.removeEventListener("scroll", again, true);
    };
  }, [at, step.target, view]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(at + 1);
      else if (e.key === "ArrowLeft") go(at - 1);
    };
    // Capture: a tool's tour renders in a portal that stops its keys reaching the tool underneath.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [at, go, onClose]);

  const finish = () => {
    onClose();
    onFinish?.();
  };

  return (
    <div className="tutorial" role="dialog" aria-modal="true" aria-labelledby="tutorial-title">
      {rect ? (
        <div className="tutorial-spot" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} aria-hidden />
      ) : (
        <div className="tutorial-dim" aria-hidden />
      )}
      <div className={`tutorial-card${rect ? "" : " centred"}`} style={rect ? cardPlace(rect) : undefined}>
        <div className="tutorial-head">
          <span className="tutorial-tag">{label} · {at + 1} of {steps.length}</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close the tutorial"><Icon name="close" size={14} /></button>
        </div>
        <h2 id="tutorial-title">{step.title}</h2>
        <p>{step.body}</p>
        <div className="tutorial-dots" aria-hidden>
          {steps.map((s, i) => <span key={s.id} className={i === at ? "on" : i < at ? "done" : undefined} />)}
        </div>
        <div className="tutorial-nav">
          {at === 0 ? (
            <button type="button" className="tutorial-skip" onClick={onClose}>Skip</button>
          ) : (
            <button type="button" className="tutorial-back" onClick={() => go(at - 1)}>Back</button>
          )}
          {at < last ? (
            <button type="button" className="tutorial-next" onClick={() => go(at + 1)} autoFocus>{at === 0 ? "Start" : "Next"}</button>
          ) : (
            <button type="button" className="tutorial-next" onClick={finish} autoFocus>{finishLabel}</button>
          )}
        </div>
      </div>
    </div>
  );
}

const same = (a: Rect | null, b: Rect) => !!a && Math.abs(a.top - b.top) < 1 && Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;

/** Put the card beside the lit part: below it if there's room, else above; on a phone, at whichever end the part isn't. */
function cardPlace(r: Rect): CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (vw < 640) {
    // Above the iPhone tab bar, or at the top when the part is in the lower half (the tab bar itself).
    return r.top + r.height / 2 > vh / 2 ? { top: 12 } : { bottom: 84 };
  }
  const w = Math.min(CARD_W, vw - 24);
  const room = 230;
  const left = Math.max(12, Math.min(vw - w - 12, r.left));
  if (r.top + r.height + room < vh) return { top: r.top + r.height + 12, left, width: w };
  if (r.top - room > 0) return { bottom: vh - r.top + 12, left, width: w };
  // A narrow, tall part (the left pane): beside it.
  if (r.width < vw / 3 && r.left + r.width + w + 24 < vw) return { top: Math.max(12, Math.min(vh - room - 12, r.top + 40)), left: r.left + r.width + 12, width: w };
  // A wide, tall part (the briefing): the bottom-right corner, over the part's lower edge.
  return { bottom: 16, right: 16, width: w };
}
