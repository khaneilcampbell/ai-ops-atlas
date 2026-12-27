import { MISSION_STATE_LABEL } from "../missions/types";
import { useReceipts } from "../missions/useReceipts";
import { missionLine, type CardMission } from "../strategy/goalCard";

// A mission's truth word with its one-line reason (UX-003 status words, design A, Khaneil 2026-12-24).
// "Verified successful" only when the mission's receipt says so; the exact engine state stays in the
// tooltip. Presentation only: nothing here changes a state or an approval.
export function MissionTruth({ m, className = "status" }: { m: CardMission; className?: string }) {
  const receipts = useReceipts(m.state === "COMPLETED" ? [m.id] : []);
  const line = missionLine(m, m.state === "COMPLETED" ? (receipts[m.id] ?? { state: "loading" }) : undefined);
  return (
    <span className="truth">
      <span className={`${className} tw-${line.tone}`} title={`Exact state: ${MISSION_STATE_LABEL[m.state] ?? m.state}`}>
        {line.word}
      </span>
      {line.detail && <span className="truth-why">{line.detail}</span>}
    </span>
  );
}
