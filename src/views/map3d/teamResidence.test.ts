import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { layoutMap, type GroupBy } from "../mapLayout";
import { buildScene } from "./scene";
import { presentBusinessHq } from "./businessHqPlan";
import { presentAiEngineering } from "./aiEngineeringPlan";
import { clearForBusinessStation } from "./businessStationPlan";
import { presentTeamResidence, teamResidenceFits } from "./teamResidence";
import { financialDimensions } from "./financialArchitecture";
import { airportPoint } from "./airport";
import { AIRPORT_BUILDINGS } from "./airportBuildings";
import { fleetPose, FLIGHT_SCHEDULE } from "./flightSchedule";
import { airportFlightCircuit, flightClearance, privateJetPose, FLIGHT_CLEARANCE as C } from "./flightClearance";
import { CIRCA_LOT } from "./circaPlan";

const finished = (g: GroupBy) => presentTeamResidence(presentAiEngineering(clearForBusinessStation(presentBusinessHq(buildScene(layoutMap(catalog, [], g))))));

// Khaneil, Nov 29: "move team residence building here on the map", then "Open block just east of it".
describe("Team Residence Towers on the old Benjaire HQ lot", () => {
  const s = finished("district"), f = s.financial!, c = f.buildings.find((b) => b.id === "circa")!, dim = financialDimensions("circa");
  const at = { x: f.x + c.x, z: f.z + c.z, w: dim.w, d: dim.d }, lot = s.terraces.find((t) => t.id === CIRCA_LOT.terrace)!;
  it("stand on the lot (the app's By district grouping), clear of every street, walk, tower and Center", () => {
    expect(at.x).toBeCloseTo(lot.x + CIRCA_LOT.dx, 6); expect(at.z).toBeCloseTo(lot.z + CIRCA_LOT.dz, 6);
    expect(teamResidenceFits(s, at)).toBe(true);
    expect([...s.trees, ...s.bushes].filter((p) => Math.abs(p.x - at.x) < at.w / 2 && Math.abs(p.z - at.z) < at.d / 2)).toEqual([]);
  });
  it("keep every aircraft and the private jet clear, with the corridor raised over them", () => {
    const a = s.airport!, safe = flightClearance(s), circuit = airportFlightCircuit(a, s.bounds, safe.altitude, safe.obstacles);
    const h = c.height + dim.top, towers = { x: at.x, z: at.z, w: dim.w, d: dim.d, h };
    expect(safe.altitude).toBeGreaterThan(h + 2);
    for (let t = 0; t < 75; t += .1) expect(privateJetPose(s.bounds, safe.altitude, t).y - .2).toBeGreaterThan(h + 2);
    for (let t = 0; t < FLIGHT_SCHEDULE.cycle; t += .05) {
      const p = fleetPose(t, 0, circuit); if (!p.visible || p.y <= .05) continue;
      const [x, z] = airportPoint(a, p.x, p.z);
      expect(Math.abs(x - towers.x) < towers.w / 2 + C.aircraftRadius && Math.abs(z - towers.z) < towers.d / 2 + C.aircraftRadius && p.y - .2 < towers.h, `aircraft at t=${t.toFixed(2)}`).toBe(false);
    }
    // And the airport's own buildings and the take-off zone are untouched by the move.
    for (const b of AIRPORT_BUILDINGS) { const [x, z] = airportPoint(a, b.x, b.z); expect(Math.abs(x - at.x) < (b.w + at.w) / 2 && Math.abs(z - at.z) < (b.d + at.d) / 2).toBe(false); }
  });
  it("stay where they were in groupings where the lot doesn't fit them, so the map never loses them", () => {
    for (const g of ["none", "status", "tag"] as GroupBy[]) {
      const raw = presentAiEngineering(clearForBusinessStation(presentBusinessHq(buildScene(layoutMap(catalog, [], g))))), moved = presentTeamResidence(raw);
      expect(moved.financial?.buildings.some((b) => b.id === "circa")).toBe(raw.financial?.buildings.some((b) => b.id === "circa"));
    }
  });
});
