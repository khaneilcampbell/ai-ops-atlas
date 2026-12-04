// Where each clickable thing on the 3D map sits and how big it is. Moved out of Map3D.tsx.
import { PLAZA, PLAZA_KEY } from "./plazaPlan";
import { CAFE, CAFE_KEY } from "./cafePlan";
import { COMMONS_KEY } from "./commonsPlan";
import { marinaSite } from "./marinaPlan";
import { YACHT_KEY, yachtBerth, yachtBounds } from "./yachtPlan";
import { financialDimensions } from "./financialArchitecture";
import { ATLAS_STATION_KEY, COMMUNITY } from "./hillsCommunityPlan";
import { FINANCIAL_PARK_KEY, financialKey } from "./financialPlan";
import { AIRPORT_BUILDINGS, airportBuildingKey } from "./airportBuildings";
import { DEALERSHIP_KEY } from "./dealershipPlan";
import { BOH_KEY, CLEARED_FOR_BOH, SUPPLIER_HUB_KEY, businessHqFootprints } from "./businessHqPlan";
import { AIENG_KEY, CAMPUS_BUILDINGS, CLEARED_FOR_AIENG, aiEngFootprint } from "./aiEngineeringPlan";
import { BUSINESS_STATION_KEY, businessStationBox } from "./businessStationPlan";
import { hostOf } from "../../modules/workspace";
import { STADIUM_KEY } from "./Stadium";
import { stadiumCrown } from "./stadiumGeometry";
import { AGENCY, AGENCY_KEY } from "./marketingAgencyPlan";
import { MALL, MALL_KEY } from "./mallPlan";
import { GALLERIA_KEY } from "./galleriaPlan";
import { AIRPORT_KEY, airportPoint, AIRPORT_LAYOUT } from "./airport";
import { GOLD_JET_GATE, GOLD_JET_KEY } from "./goldJetPlan";
import { TOOL_OFFICE_TOP } from "./toolBrand";
import { type Layout } from "../mapLayout";
import { isGithubTower } from "./githubTowerPlan";
import { wholeBuilding, type Footprint } from "./buildingExtent";
import { towerTop } from "./models";
import { TERRACE_H, type Scene3D } from "./scene";
import { ISC_KEY, iscFootprint } from "./innovationCenterPlan";

/** Where each clickable thing sits and how big it is, for highlights, labels and camera moves. */
export function anchorsOf(scene: Scene3D, layout: Layout) {
  // `whole` is the full footprint a click selects when a building spreads past its tower's lot;
  // the outline and the camera use it, connection lines keep the tower's own centre.
  const m = new Map<string, { x: number; z: number; y0: number; y1: number; w: number; d: number; project?: string; whole?: Footprint }>();
  for (const t of scene.towers) m.set(t.key, { x: t.x, z: t.z, y0: TERRACE_H, y1: towerTop(t), w: t.size, d: t.size, project: t.projectId });
  // Profile Tower's GitHub podium and skybridge are part of the same building.
  const gh = scene.githubAnnex && scene.towers.find((t) => isGithubTower(t.projectId));
  if (gh && scene.githubAnnex) {
    const a = m.get(gh.key)!;
    m.set(gh.key, { ...a, whole: wholeBuilding(a, [...scene.githubAnnex.tiers, scene.githubAnnex.skybridge]) });
  }
  if(scene.airport)for(const b of AIRPORT_BUILDINGS)m.set(airportBuildingKey(b.id),{x:airportPoint(scene.airport,b.x,b.z)[0],z:scene.airport.z+b.z,y0:TERRACE_H,y1:TERRACE_H+b.h,w:b.w,d:b.d});
  // The Financial District is no longer one selectable building (Khaneil, 2026-11-24): its towers now belong to different core
  // buildings, so only each tower and Financial Park can be selected.
  if(scene.financial){const f=scene.financial;for(const b of f.buildings)m.set(financialKey(b.id),{x:f.x+b.x,z:f.z+b.z,y0:TERRACE_H,y1:TERRACE_H+b.height+1.2,w:financialDimensions(b.id).w,d:financialDimensions(b.id).d});m.set(FINANCIAL_PARK_KEY,{x:f.x+f.park.x+f.park.w/2,z:f.z+f.park.z+f.park.d/2,y0:TERRACE_H,y1:TERRACE_H+1.5,w:f.park.w,d:f.park.d});}
  if(scene.communityRail?.loop)for(const stop of scene.communityRail.loop.stops){const [x,z]=stop.point;if(stop.id===BUSINESS_STATION_KEY){const b=businessStationBox(stop);m.set(stop.id,{x:b.x,z:b.z,y0:TERRACE_H,y1:TERRACE_H+b.top,w:b.w,d:b.d});continue;}m.set(stop.id,{x,z,y0:TERRACE_H,y1:TERRACE_H+COMMUNITY.platformRise+1.5,w:8,d:8});}
  else if(scene.communityRail){for(const [key,[x,z]]of [[ATLAS_STATION_KEY,scene.communityRail.hills],["service:financial-station",scene.communityRail.financial]] as const)m.set(key,{x,z,y0:TERRACE_H,y1:TERRACE_H+COMMUNITY.platformRise+1.5,w:8,d:8});}
  if(scene.airport)m.set(AIRPORT_KEY,{x:airportPoint(scene.airport,AIRPORT_LAYOUT.terminalX,AIRPORT_LAYOUT.terminalZ)[0],z:scene.airport.z+AIRPORT_LAYOUT.terminalZ,y0:TERRACE_H,y1:TERRACE_H+3.4,w:3.8,d:10.5});
  // The gold jet moves round the loop; selecting it frames its gate, where it boards (goldJetPlan).
  if(scene.airport)m.set(GOLD_JET_KEY,{x:airportPoint(scene.airport,GOLD_JET_GATE.x+.3,GOLD_JET_GATE.z)[0],z:scene.airport.z+GOLD_JET_GATE.z,y0:TERRACE_H,y1:TERRACE_H+1.2,w:3.6,d:3.8});
  if(scene.agency)m.set(AGENCY_KEY,{x:scene.agency.cx,z:scene.agency.cz,y0:TERRACE_H,y1:TERRACE_H+AGENCY.eastHigh,w:scene.agency.w,d:scene.agency.d});
  if(scene.mall)m.set(MALL_KEY,{x:scene.mall.cx,z:scene.mall.cz,y0:TERRACE_H,y1:TERRACE_H+MALL.levels*MALL.floor+.4,w:scene.mall.rx*2,d:scene.mall.rz*2});
  if(scene.cafe){const c=scene.cafe;m.set(CAFE_KEY,{x:c.lot.x+c.lot.w/2,z:c.lot.z+c.lot.d/2,y0:TERRACE_H,y1:CAFE.floor+CAFE.ceiling+CAFE.slab+CAFE.fascia+CAFE.roofRise,w:c.lot.w,d:c.lot.d});}
  if(scene.plaza)m.set(PLAZA_KEY,{x:scene.plaza.cx,z:scene.plaza.cz,y0:TERRACE_H,y1:TERRACE_H+PLAZA.rise+PLAZA.enclosureHeight+PLAZA.crownRise,w:PLAZA.stepsOuter*2,d:PLAZA.stepsOuter*2});
  if(scene.commons){const r=scene.commons.rect;m.set(COMMONS_KEY,{x:r.x+r.w/2,z:r.z+r.d/2,y0:TERRACE_H,y1:TERRACE_H+1.3,w:r.w,d:r.d});}
  if(scene.galleria){const f=scene.galleria.footprint;m.set(GALLERIA_KEY,{x:f.x+f.w/2,z:f.z+f.d/2,y0:TERRACE_H,y1:TERRACE_H+scene.galleria.column.top+.2,w:f.w,d:f.d});}
  {const b=yachtBounds(yachtBerth(marinaSite(scene,TERRACE_H)));m.set(YACHT_KEY,b);}
  if(scene.stadium)m.set(STADIUM_KEY,{x:scene.stadium.x+scene.stadium.w/2,z:scene.stadium.z+scene.stadium.d/2,y0:TERRACE_H,y1:TERRACE_H+stadiumCrown(),w:scene.stadium.w,d:scene.stadium.d});
  if(scene.businessHq){const f=businessHqFootprints(scene.businessHq),w=f.whole;m.set(BOH_KEY,{x:w.x,z:w.z,y0:TERRACE_H,y1:TERRACE_H+w.y1,w:w.w,d:w.d});m.set(SUPPLIER_HUB_KEY,{x:f.annex.x,z:f.annex.z,y0:TERRACE_H,y1:TERRACE_H+f.annex.y1,w:f.annex.w,d:f.annex.d});}
  if(scene.aiEngineering){for(const b of CAMPUS_BUILDINGS){const f=aiEngFootprint(scene.aiEngineering,b.id);m.set(b.key,{x:f.x,z:f.z,y0:TERRACE_H,y1:TERRACE_H+f.y1,w:f.w,d:f.d});}for(const k of CLEARED_FOR_AIENG)m.set(k,m.get(AIENG_KEY)!);}
  // Nov 29: Atlas Agent Innovation & Simulation Center's hover and pick box: the pavilion with its plaza.
  if(scene.innovationCenter){const f=iscFootprint(scene.innovationCenter);m.set(ISC_KEY,{x:f.x,z:f.z,y0:TERRACE_H,y1:TERRACE_H+f.y1,w:f.w,d:f.d});}
  if(scene.dealership){const d=scene.dealership,r=d.showroom;m.set(DEALERSHIP_KEY,{x:d.x+r.cx,z:d.z+r.cz,y0:TERRACE_H,y1:TERRACE_H+r.height+.15,w:r.w+.25,d:r.d+.25});}
  // AI agents work inside their headquarters, so they share its anchor.
  for (const d of layout.districts) {
    const hq = m.get(`project:${d.project.id}`);
    if(hq)for(const a of d.crew)m.set(`agent:${a.id}`,hq);
  }
  for (const h of scene.houses) m.set(h.key, { x: h.x, z: h.z, y0: TERRACE_H, y1: TERRACE_H + h.h + h.roofH + 0.03, w: h.w + 0.14, d: h.d + 0.16, project: h.projectId });
  for (const k of scene.kiosks) m.set(k.key, { x: k.x, z: k.z, y0: TERRACE_H, y1: TERRACE_H + (k.height ?? TOOL_OFFICE_TOP - 0.4) + 0.4, w: k.size, d: k.size * 0.8, project: k.projectId });
  for (const s of scene.strays) m.set(s.key, { x: s.x, z: s.z, y0: 0, y1: Math.max(2, Math.round(s.height / 0.3)) * 0.3 + 0.06, w: s.size, d: s.size });
  // The corner objects Business Operations HQ replaced have no model of their own: links, search and the
  // camera use the building that houses them (workspace.yaml `merged`).
  if(scene.businessHq)for(const k of CLEARED_FOR_BOH)if(!m.has(k)){const h=m.get(hostOf(k)??BOH_KEY)??m.get(BOH_KEY);if(h)m.set(k,h);}
  return m;
}
