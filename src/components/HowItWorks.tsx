import { lazy, Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { ErrorBoundary } from "./ErrorBoundary";
import { markSeen, shouldAutoOpen, TOOL_TOURS, type ToolId } from "../tutorial/tools";
import "../styles/tutorial.css";

const Tutorial = lazy(() => import("../views/tutorial/Tutorial").then((m) => ({ default: m.Tutorial })));

// The "How it works" button beside a tool's title (Khaneil, 2027-01-02, layout A). It runs the tool's
// short tour on the Atlas walkthrough card, and opens it by itself the first time the tool is used on
// this device. It only shows things; it never writes anything but the "seen" mark on this device.
export function HowItWorks({ tool, compact = false }: { tool: ToolId; compact?: boolean }) {
  const tour = TOOL_TOURS[tool];
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!shouldAutoOpen(tool)) return;
    // Let the tool draw first, so the first lit part is on screen.
    const t = window.setTimeout(() => { markSeen(tool); setOpen(true); }, 600);
    return () => window.clearTimeout(t);
  }, [tool]);

  const start = () => { markSeen(tool); setOpen(true); };
  return (
    <>
      <button type="button" className={`how-it-works${compact ? " compact" : ""}`} onClick={start} aria-label={`How ${tour.name} works: a short tutorial`} title="A short tutorial of this tool">
        <Icon name="help" size={14} />
        {!compact && <span>How it works</span>}
      </button>
      {open && createPortal(
        // The card renders outside the tool, but React still bubbles its events through the tool:
        // keep Escape and clicks from also closing or changing the tool underneath.
        <div onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
        <ErrorBoundary>
          <Suspense fallback={null}>
            <Tutorial steps={tour.steps} label={tour.name} finishLabel="Done" onClose={() => setOpen(false)} />
          </Suspense>
        </ErrorBoundary>
        </div>,
        document.body,
      )}
    </>
  );
}
