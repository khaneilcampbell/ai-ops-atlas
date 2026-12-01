import "../../styles/intelligence-core.css";
import { TONE_COLOR, TONE_LABEL } from "../../intelligenceCore/atrium";
import { openCore, useAtriumTone, useCoreDemand } from "../../intelligenceCore/runtime";

/** "Intelligence Core" with the atrium's current colour; opens the dashboard. */
export function IntelligenceCoreChip() {
  useCoreDemand();
  const tone = useAtriumTone();
  return (
    <button type="button" className="icore-chip" onClick={openCore} title={`Intelligence Core · ${TONE_LABEL[tone]}`} aria-label={`Open Intelligence Core: ${TONE_LABEL[tone]}`}>
      <i style={{ background: TONE_COLOR[tone] }} aria-hidden />
      Intelligence Core
    </button>
  );
}
