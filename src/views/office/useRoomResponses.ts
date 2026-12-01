import { useMemo } from "react";
import { useCoreSnapshot } from "../../intelligenceCore/runtime";
import { currentMeeting, roomResponses, type RoomResponse } from "../../intelligenceCore/smartBuilding";
import { MISSION_UNIT_ID } from "../../realism/missionControlPlan";
import { STRATEGY_UNIT_ID } from "../../realism/strategyCenterPlan";
import { CC_DESK_ROOMS } from "./commandCenterInteriorPlan";

/** The Command Center rooms that answer to the Intelligence Core (Phase 5), by unit id. */
export const RESPONSIVE_UNITS = {
  mission: MISSION_UNIT_ID,
  strategy: STRATEGY_UNIT_ID,
  workstations: CC_DESK_ROOMS[1].unit,
  review: "F3-jewellery",
} as const;

/**
 * Each responsive room's line and tone from the Core's current snapshot. It reads the snapshot only:
 * the building's header chip already keeps the Core running while the interior is open.
 */
export function useRoomResponses(): Map<string, RoomResponse> {
  const core = useCoreSnapshot();
  return useMemo(() => {
    const meeting = core?.missions.state === "ready" ? currentMeeting(core.missions.value.missions) : null;
    return roomResponses(core?.state ?? null, meeting, RESPONSIVE_UNITS);
  }, [core]);
}
