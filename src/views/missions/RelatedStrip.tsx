import type { RelatedChip } from "../../commandCenter/related";
import { useAtlas } from "../../state";
import { revealIn } from "./overviewFolds";

/** One row of chips naming what a mission or decision connects to (mockup D). Each chip opens its record. */
export function RelatedStrip({ chips, label }: { chips: RelatedChip[]; label: string }) {
  const { setView } = useAtlas();
  const open = (c: RelatedChip) => {
    if (c.target === "compass") setView("life-strategy");
    else if (c.target === "agents") setView("agents");
    else if (c.target === "decisions") revealIn("work", "mc-decisions");
    else if (c.target === "missions") revealIn("work", "mc-missions");
  };
  return (
    <div className="related-strip" role="group" aria-label={label}>
      <span className="related-tag">Related</span>
      {chips.map((c) =>
        c.target ? (
          <button key={c.key} type="button" className={`chip related${c.warn ? " warn" : ""}`} title={c.title} onClick={() => open(c)}>
            {c.label}
          </button>
        ) : (
          <span key={c.key} className={`chip related${c.warn ? " warn" : ""}`} title={c.title}>
            {c.label}
          </span>
        ),
      )}
    </div>
  );
}
