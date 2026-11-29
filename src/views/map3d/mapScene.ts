import type { Layout } from "../mapLayout";
import { buildScene } from "./scene";
import { presentBusinessHq } from "./businessHqPlan";
import { clearForBusinessStation } from "./businessStationPlan";
import { presentAiEngineering } from "./aiEngineeringPlan";
import { presentTeamResidence } from "./teamResidence";
import { presentCommunityCafe } from "./cafeSite";
import { presentInnovationCenter } from "./innovationCenterPlan";
import { presentCommandCenterMove } from "./commandCenterMove";

/**
 * The scene the 3D map draws: the planned city, then each checked step on it (Business Operations Center, the rail
 * station's clearance, AI Engineering Center, the Team Residence Towers' move, the café's move, the Innovation & Simulation Center on the lot the towers left, Atlas Command Center moving into the Library building). One function, so the
 * map, its travellers and commuters, and every test that checks them read the same places.
 */
export function mapScene(layout: Layout) {
  return presentCommandCenterMove(presentInnovationCenter(presentCommunityCafe(presentTeamResidence(presentAiEngineering(clearForBusinessStation(presentBusinessHq(buildScene(layout))))))));
}
