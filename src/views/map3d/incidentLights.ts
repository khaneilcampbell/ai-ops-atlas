import { useMemo } from "react";
import { cityDirectory } from "../../intelligenceCore/city";
import { useCoreDemand, useCoreSnapshot } from "../../intelligenceCore/runtime";
import { incidentIllumination } from "../../intelligenceCore/smartBuilding";
import { useFlag } from "../../lib/flags";
import { workspaceBuildings } from "../../modules/instances";
import { useAtlas } from "../../state";
import type { Illumination } from "../office/activity";

const NONE: Map<string, Illumination> = new Map();

/**
 * Phase 5 city lighting: buildings the Intelligence Core's city directory marks critical or needing
 * attention, as map illumination. Behind the Labs switch `cityIncidentLights`, because it keeps the
 * Core running while the map is open; off, it adds nothing and starts nothing.
 */
export function useIncidentLights(): Map<string, Illumination> {
  const on = useFlag("cityIncidentLights");
  useCoreDemand(on);
  const core = useCoreSnapshot();
  const { catalog } = useAtlas();
  const buildings = useMemo(
    () => workspaceBuildings(catalog).map((b) => ({ id: b.id, name: b.name, moduleType: b.moduleType, enabled: b.enabled, projectId: b.projectId, ...("linked" in b && b.linked ? { linked: b.linked } : {}) })),
    [catalog],
  );
  return useMemo(() => {
    if (!on || !core) return NONE;
    const missions = core.missions.state === "ready" ? core.missions.value.missions : [];
    return incidentIllumination(cityDirectory(buildings, core.state, missions), buildings);
  }, [on, core, buildings]);
}
