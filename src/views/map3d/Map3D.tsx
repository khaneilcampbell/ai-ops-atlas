import { InstancePool } from "./instancePool";
import {StationFerrisWheel} from "./StationFerrisWheel";
import {StationPlaza} from "./StationPlaza";
import Commons from './Commons';
import AutomationPlaza,{type PlazaView} from './AutomationPlaza';
import {PLAZA,PLAZA_KEY,PLAZA_NAME} from './plazaPlan';
import CommunityCafe from './CommunityCafe';
import {CAFE,CAFE_KEY,CAFE_NAME} from './cafePlan';
import {publishCafePlan} from './cafeVisits';
import type {PlazaEffects} from '../../plaza/usePlaza';
import {COMMONS_KEY,COMMONS_NAME} from './commonsPlan';
import {marinaFootprint,marinaSite} from './marinaPlan';
import {planHarbourPlatform} from './harbourPlatform';
import {TransitGateway} from './TransitGatewayBuilding';
import {YACHT_KEY,YACHT_NAME,YACHT_OFFICE_ID,yachtBerth,yachtBounds,yachtFootprint} from './yachtPlan';
import {YACHT_BOX,yachtBoundsAt,yachtLivePose} from './yachtRidePlan';
import {riding as rideActive,yachtRide} from './yachtRide';
import {travelPlan} from './travelLoops';
import {AtlasYacht} from './AtlasYacht';
import {mapLabelVisible} from "../mapPresentation";
import {mapZoomLimits} from "./mapViewport";
import {flightClearance} from './flightClearance';
import { groupLabels } from "./groupLabels";
import {DistrictLife} from './DistrictLife';
import {financialDimensions} from './financialArchitecture';
import {StreetLights} from './StreetLights';
import {CommunityRail} from './HillsCommunity';
import {ATLAS_STATION_KEY,COMMUNITY} from './hillsCommunityPlan';
import {FinancialDistrict} from "./FinancialDistrict";
import {FINANCIAL,FINANCIAL_PARK_KEY,financialKey} from "./financialPlan";
import {financialJunctions} from './junctions';
import {AIRPORT_BUILDINGS,airportBuildingKey} from "./airportBuildings";
import {Dealership} from "./Dealership";
import {DEALERSHIP_KEY} from "./dealershipPlan";
import {BOH_KEY,BOH_NAME,CLEARED_FOR_BOH,SUPPLIER_HUB_KEY,SUPPLIER_HUB_NAME,businessHqFootprints} from "./businessHqPlan";
import {BohWaterfront,BusinessHq} from "./BusinessHq";
import {AIENG_KEY,AIENG_NAME,CAMPUS_BUILDINGS,CLEARED_FOR_AIENG,aiEngFootprint} from "./aiEngineeringPlan";
import {AiEngineeringCenter} from "./AiEngineeringCenter";
import {BUSINESS_STATION_KEY,businessStationBox} from "./businessStationPlan";
import {hostOf} from "../../modules/workspace";
import {VenueBridge} from "./VenueBridge";
import {Freight} from "./FreightModel";
import {Stadium,STADIUM_KEY} from "./Stadium";
import {STADIUM_NAME} from "./stadiumPlan";
import {stadiumCrown} from "./stadiumGeometry";
import {MarketingAgency} from "./MarketingAgency";
import {CreativeCampus} from "./CreativeCampus";
import {CAMPUS,CAMPUS_KEY,CAMPUS_NAME,campusRoof} from "./creativeCampusPlan";
import {AGENCY,AGENCY_KEY,AGENCY_NAME} from "./marketingAgencyPlan";
import {currentBuildingName} from "../../modules/names";
import {Mall} from "./Mall";
import {MALL,MALL_KEY} from "./mallPlan";
import {GalleriaLife} from './GalleriaLife';
import {planGalleriaLife} from './galleriaLifePlan';
import {Galleria} from "./Galleria";
import {GALLERIA_KEY,GALLERIA_NAME} from "./galleriaPlan";
import { Airport } from "./LogisticsAirport";
import { AIRPORT_KEY, airportPoint, AIRPORT_LAYOUT } from "./airport";
import { GOLD_JET_BOX, GOLD_JET_GATE, GOLD_JET_KEY, goldJetBounds, goldJetLive, goldJetMapPose } from "./goldJetPlan";
import { GOLD_JET_OFFICE_ID, goldJetRide } from "./goldJetIds";
import { TOOL_OFFICE_TOP } from "./toolBrand";
import { Suspense, forwardRef, lazy, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useFlag } from "../../lib/flags";
import { LEVELS, resetGovernor, useQualityLevel } from "../../lib/governor";
import { MapControls } from "three/examples/jsm/controls/MapControls.js";
import { residentsLabel } from "../../catalog/roles";
import type { Status } from "../../catalog/types";
import type { Health, Verified } from "../../lib/derive";
import { fogRange } from "./fogRange";
import { depthRange, shadowBox } from "./viewFit";
import { MapRenderer, Sky, Traffic, Vehicles, type LightMode } from "./living";
import { statusLabel } from "../../components/bits";
import { OPERATIONS_DISTRICTS, groupLabelAnchor, placeLabels, type Layout } from "../mapLayout";
import { measure, SANS, wrap } from "../mapText";
import type { ConnectionStatus } from "../../lib/connections";
import type { ConnectionType } from "../../catalog/types";
import { focus as focusLevel, focusCount, focusRects, FOCUS_MAX, time } from "./materials";
import { Network, type NetLink } from "./network";
import { AtlasHq } from "./AtlasHq";
import { COMMAND_CENTER_KEY, drawnElsewhere } from "./commandCenterMove";
import { RibbonTower } from "./RibbonTower";
import { isRibbonTower } from "./ribbonTowerPlan";
import { CommerceTower } from "./CommerceTower";
import { CommerceAnnexes } from "./CommerceAnnexes";
import { ANNEX, isCommerceAnnex } from "./commerceAnnexPlan";
import { COMMERCE_FLOOR, isCommerceTower } from "./commerceTowerPlan";
import { GithubTower } from "./GithubTower";
import { isGithubTower } from "./githubTowerPlan";
import { districtRect, wholeBuilding, type Footprint } from "./buildingExtent";
import { IntelligenceHub } from "./IntelligenceHub";
import { isIntelligenceHub } from "./intelligenceHubPlan";
import { PortfolioSite } from "./PortfolioSite";
import { isPortfolioSite } from "./portfolioSitePlan";
import { SocLab } from "./SocLab";
import { isSocLab } from "./socLabPlan";
import { FLOOR_BASE, Bridges, Houses, Kiosks, Landscape, Terrain, Towers, towerTop, useGeometries, useMaterials, type Pick, type PickHandlerSet } from "./models";
import { TERRACE_H, WATER_Y, type Scene3D, type Tower } from "./scene";
import type { AgentJob } from "../../catalog/agentJobs";
import { planAgentCommutes } from "./agentCommutes";
import { planNamedAgents, type NamedAgentPlan } from "./namedAgentPlan";
import { NamedAgents } from "./NamedAgents";
import { CityRoutes, planCityPlaces, type CityPlaces } from "./routinePlaces";
import { agentPositions, followedAgent, setFollowedAgent, viewOffice } from "./agentFollow";
import { busiestFloor, insideNow, occupancySignature, officeBuildingOf, type InsideAgent } from "./occupancy";
import { occupancyMarker, useTick, type MarkerFace } from "./OccupancyMarker";
import { routineOverride, useRoutines } from "../../routine/useRoutineOps";
import { buildingDisplayName } from "../../modules/names";
import { catalog as fullCatalog } from "../../catalog";
import { mapScene } from "./mapScene";
import { ISC_KEY, ISC_NAME, iscFootprint } from "./innovationCenterPlan";
import { InnovationCenter } from "./InnovationCenter";
import { CenterCutaways } from "./CenterCutaways";
import { OPEN_CENTERS } from "./inside";
import { ENTER_MS, LEAVE_MS, useOffice } from "../office/store";
import { useBuildingActivity, type Illumination } from "../office/activity";
import { ActivityGlow, WholeBuildingGlow } from "./activity";
import { useIncidentLights } from "./incidentLights";
import { withIncidents } from "../../intelligenceCore/smartBuilding";
import { PHONE_QUERY, useMedia } from "../../lib/media";
import { useOnBattery, usePageVisible, usePowerMode, usePowerProfile, wake, type PowerProfile } from "../../lib/power";
import { InsideView, insideRoof, type InsideOffice } from "./InsideView";
import { buildingsOf } from "../../buildings/buildingDefinition";
import { setMapBuildings, useInsideFloors } from "../../buildings/insideFloors";
import { insideLimits, type InsideLimits } from "./inside";
import { useInsideOffices } from "./useInsideOffices";
import { FramePacer } from "./pacer";
import { MapGuard } from "./MapGuard";
import { buildingPlaque, PLANNED, PLAQUE, type LabelSpec, type PlaqueMark } from "./plaques";
import { getNavigationPrefs, speedFactor } from "../../lib/navigation";
import { HeldKeys, isStill, keyStep, navKeyOf } from "./keys";
import { clampRig, groundAt, likelyMacTrackpad, orbitRig, panRig, twistStep, twistToAzimuth, WheelClassifier, wheelIntent, zoomRigAt } from "./trackpad";
/** The gold jet cabin you ride in, loaded only when you enter the aircraft. */
const GoldJetRide = lazy(() => import("../office/GoldJetRide"));
/** The yacht's decks you ride on, loaded only when you enter the yacht. */
const YachtRide = lazy(() => import("../office/YachtRide"));

export interface PlazaProps {
  view: PlazaView;
  effects: PlazaEffects;
  automationProjects: ReadonlySet<string>;
}

export interface Map3DApi {
  zoom: (factor: number) => void;
  fit: () => void;
  /** Glide to a grid point, optionally zooming in to at least neighborhood level. */
  reveal: (gx: number, gz: number, closer?: boolean) => void;
  /** Turn the view around its center by this many degrees, counterclockwise seen from above. */
  rotate: (deg: number) => void;
  /** Glide to a world point at street distance (City agents "Locate"); instant with reduced motion. */
  locate: (x: number, y: number, z: number) => void;
}

type Sel = { kind: "repo" | "agent" | "project" | "service"; id: string };

/** A connection as the map needs it: the building keys and projects at both ends. */
export interface MapLink {
  id: string;
  type: ConnectionType;
  status: ConnectionStatus;
  directed: boolean;
  /** Building keys (project:…, repo:… for uncataloged resources, or agent:…) and the projects they belong to. */
  a: string;
  b: string;
  pa?: string;
  pb?: string;
}

interface Props {
  /** Keep the renderer warm while Projects is closed, without drawing hidden frames. */
  active?: boolean;
  layout: Layout;
  /** AI agents' jobs: each walks between its Circa apartment and its workplace on a simulated day. */
  jobs?: AgentJob[];
  /** Share of the view covered from below by a sheet; selections are framed above it. */
  cover?: number;
  displayNeighborhoods?: {key:string;label:string;count:number}[];
  selKey: string | null;
  selectedDistrict?: string;
  focus: string;
  showAgentLabels: boolean;
  reduced: boolean;
  onSelect: (sel: Sel, projectId?: string) => void;
  onFocus: (projectId: string) => void;
  tipFor: (key: string) => { title: string; sub: string } | null;
  /** Verified repository health, for the discreet mark on each nameplate. */
  healthFor: (repository: string) => { kind: Verified; label: string; stale: boolean; health: Health };
  /** Live status dots for landmark buildings whose telemetry answered, by selection key (landmarkMarks.ts). */
  landmarkMarks?: Readonly<Record<string, PlaqueMark>>;
  /** Day or night lighting. */
  light: LightMode;
  /** Atlas Automation Plaza: live status, short-lived effects, and the projects that run automations (paths). */
  plaza?: PlazaProps;
  /** Connections to draw, already filtered by the toolbar; empty when they are switched off. */
  links: MapLink[];
  linkSel: string | null;
  onLinkSelect: (id: string) => void;
  linkTip: (id: string) => { title: string; sub: string } | null;
  /** Selecting a building shows only its connections and fades the rest of the map. */
  linkFocus: boolean;
  /** Draw links inside one project even when zoomed out (the Agent network and Automation flow views). */
  showLocal?: boolean;
  /** Connection particles move; off when paused in the toolbar or for reduced motion. */
  linksMoving: boolean;
  /** Decorative vehicles on the districts' paths; the toolbar's Traffic toggle. */
  traffic: boolean;
  /** The toolbar's Inside toggle: nearby headquarters show their offices as cutaways (InsideView). */
  inside?: boolean;
}

// Camera looks down from +x+z, matching the isometric map, at a miniature-photography angle.
const ELEVATION = (42 * Math.PI) / 180;
const DIR = new THREE.Vector3(Math.cos(ELEVATION) * Math.SQRT1_2, Math.sin(ELEVATION), Math.cos(ELEVATION) * Math.SQRT1_2);
const DIR_UPRIGHT = new THREE.Vector3(0, Math.sin(ELEVATION), Math.cos(ELEVATION));
const FOV = 30;
/** Share of the remaining camera glide OrbitControls removes per frame at 60 Hz; scaled to the real frame time each frame. */
const DAMPING_60HZ = 0.14;
/**
 * Portrait views keep this width-to-height ratio's horizontal angle, so a change in height (Safari's
 * toolbar, the keyboard, a strip below the map) shows a little more or less sky and sea instead of
 * zooming the whole map in or out.
 */
const PORTRAIT_ASPECT = 0.75;

const STATUS_DOT: Record<Status, string> = { active: "#7fbf7a", idle: "#a9b4a0", paused: "#c4b07c", attention: "#e2b55a", retired: "#7d857a" };

const selOf = (key: string): Sel => {
  const i = key.indexOf(":");
  return { kind: key.slice(0, i) as Sel["kind"], id: key.slice(i + 1) };
};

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
  if(scene.campus){const f=scene.campus.footprint;m.set(CAMPUS_KEY,{x:f.x+f.w/2,z:f.z+f.d/2,y0:TERRACE_H,y1:TERRACE_H+CAMPUS.endBlock.h,w:f.w,d:f.d});}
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

/** How far the camera sits from an agent it follows (world units). */
const FOLLOW_DIST = 9;

const Map3D = forwardRef<Map3DApi, Props>(function Map3D(props, ref) {
  const { layout, jobs, selKey, selectedDistrict, focus, showAgentLabels, onSelect, tipFor, healthFor, links, linkSel, linkFocus, showLocal } = props;
  // The drawn scene: Business Operations Center added, and the ground under Business District Rail Station's bridge cleared.
  const scene = useMemo(() => mapScene(layout), [layout]);
  // The café's panel (outside the canvas) reads its seats and rooms from the plan drawn here.
  useEffect(() => publishCafePlan(scene.cafe ?? null), [scene]);
  const agentCommutes = useMemo(() => (jobs ? planAgentCommutes(scene, jobs) : undefined), [scene, jobs]);
  // The named team, one character per identity at its real workplace (namedAgentPlan.ts).
  const namedAgents = useMemo(() => (jobs ? planNamedAgents(scene, fullCatalog.agents, jobs, agentCommutes) : undefined), [scene, jobs, agentCommutes]);
  // Where the named agents live their day: homes, offices, desks, outings and the streets between (routinePlaces.ts).
  const city = useMemo(() => {
    if (!jobs || !namedAgents) return undefined;
    try {
      const places = planCityPlaces(scene, namedAgents.agents, jobs, fullCatalog.projects, fullCatalog.agents);
      return { places, routes: new CityRoutes(places) };
    } catch (e) {
      console.warn("Agent routine places unavailable for this layout", e);
      return undefined;
    }
  }, [scene, jobs, namedAgents]);
  const anchors = useMemo(() => anchorsOf(scene, layout), [scene, layout]);
  const [hover, setHover] = useState<string | null>(null);
  // "Agents inside": which buildings have named agents inside right now, from their routines
  // (occupancy.ts explains the source of truth). Re-read every 10 seconds and whenever the routines change.
  const routines = useRoutines();
  const tick = useTick(10_000);
  const officeKeys = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of namedAgents?.agents ?? []) {
      const job = jobs?.find((j) => j.agentId === a.personaId);
      const key = job && officeBuildingOf(job.work, scene.towers, scene.agency ? { key: AGENCY_KEY, name: AGENCY_NAME } : null);
      if (key) m.set(a.personaId, key);
    }
    return m;
  }, [namedAgents, jobs, scene]);
  // Homes in Team Residence Towers (Financial District buildings), the same ones the routine walks agents into.
  const homeKeys = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of namedAgents?.agents ?? []) {
      const job = jobs?.find((j) => j.agentId === a.personaId);
      const b = job && scene.financial?.buildings.find((x) => x.id === job.home.building && x.approach.length > 0);
      if (b) m.set(a.personaId, financialKey(b.id));
    }
    return m;
  }, [namedAgents, jobs, scene]);
  // An agent whose office has a roof marker gets no facade badge as well while it works there (routinePose.ts).
  const roofMarked = useCallback((id: string) => officeKeys.has(id), [officeKeys]);
  const faces = useMemo(() => new Map<string, MarkerFace>((namedAgents?.agents ?? []).map((a) => [a.personaId, { name: a.identity.name, initials: a.identity.initials, accent: a.identity.accent, portrait: a.identity.portrait }])), [namedAgents]);
  const occupiedNow = useMemo(
    () =>
      insideNow(
        routines,
        Date.now(),
        (id, where) => (where.kind === "office" ? officeKeys.get(id) ?? null : where.kind === "home" ? homeKeys.get(id) ?? null : where.spot === "arena" && scene.stadium ? STADIUM_KEY : where.spot === "flight" && scene.airport ? AIRPORT_KEY : null),
        namedAgents?.agents.map((a) => a.personaId) ?? [],
        routineOverride,
        (spot) => city?.places.spots.get(spot),
        (id) => city?.places.agents.get(id)?.home.id ?? null,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick re-reads the clock
    [routines, officeKeys, homeKeys, namedAgents, city, scene, tick],
  );
  const occupiedSig = occupancySignature(occupiedNow);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only a real change in who is inside rebuilds the labels
  const occupied = useMemo<ReadonlyMap<string, InsideAgent[]>>(() => occupiedNow, [occupiedSig]);
  // A first tap on a marker on a touch screen shows who is inside; it closes on its own after a few seconds.
  const [peek, setPeek] = useState<string | null>(null);
  useEffect(() => {
    if (!peek) return;
    const id = window.setTimeout(() => setPeek(null), 5000);
    return () => window.clearTimeout(id);
  }, [peek]);
  const [tip, setTip] = useState<{ x: number; y: number; title: string; sub: string } | null>(null);
  const [near, setNear] = useState<"far" | "mid" | "near">("far");
  // Headquarters open in the Inside view: their nameplates sit on the open floor, not the old roof.
  const [opened, setOpened] = useState<string[]>([]);
  const openSet = useMemo(() => new Set(props.inside ? opened : []), [opened, props.inside]);
  // An open building's nameplate sits over its open floor (buildings/buildingDefinition.ts).
  const buildingDefs = useMemo(() => buildingsOf(scene.towers, fullCatalog.projects, fullCatalog.agents), [scene]);
  const floorPick = useInsideFloors();
  useEffect(() => setMapBuildings(buildingDefs), [buildingDefs]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- floorPick changes when a floor is picked
  const roofOf = useCallback((t: Tower) => (openSet.has(t.key) ? insideRoof(buildingDefs.get(t.key)) : towerTop(t)), [openSet, buildingDefs, floorPick]);
  const api = useRef<Map3DApi | null>(null);
  const wrapEl = useRef<HTMLDivElement>(null);
  const labelEls = useRef(new Map<string, HTMLDivElement>());

  useImperativeHandle(ref, () => ({
    zoom: (f) => api.current?.zoom(f),
    fit: () => api.current?.fit(),
    reveal: (x, z, c) => api.current?.reveal(x, z, c),
    rotate: (deg) => api.current?.rotate(deg),
    locate: (x, y, z) => api.current?.locate(x, y, z),
  }));

  const select = (raw: string) => {
    // The corner objects the HQ replaced (an old link, a search hit) land on the building that now houses them.
    // Nov 25: the four towers AI Engineering Center replaced land on it.
    // Nov 29: the Library building is Atlas Command Center; clicking it opens the Command Center.
    const key = raw === GALLERIA_KEY ? COMMAND_CENTER_KEY : scene.aiEngineering && CLEARED_FOR_AIENG.includes(raw) ? AIENG_KEY : CLEARED_FOR_BOH.includes(raw) ? (hostOf(raw) ?? BOH_KEY) : raw;
    const a = anchors.get(key);
    onSelect(selOf(key), a?.project);
  };
  const hoverDistrict = hover?.startsWith("district:") ? hover.slice(9) : hover ? anchors.get(hover)?.project : undefined;
  const [hoverLink, setHoverLink] = useState<string | null>(null);

  // Which connections show, and how strongly. A selected connection wins; then a selected
  // building, whose own connections light up while the rest fade or hide.
  const net = useMemo(() => {
    const touches = (l: MapLink) =>
      !!selKey && (l.a === selKey || l.b === selKey || (selKey.startsWith("project:") && !!selectedDistrict && (l.pa === selectedDistrict || l.pb === selectedDistrict)));
    // A link between a headquarters and an AI agent inside it has nowhere to run.
    const placed = links.filter((l) => anchors.has(l.a) && anchors.has(l.b) && anchors.get(l.a) !== anchors.get(l.b));
    const picked = linkSel ? placed.find((l) => l.id === linkSel) : undefined;
    const inHand = (p?: string) => !!p && p === focus;
    const shown: { l: MapLink; level: NetLink["level"] }[] = [];
    for (const l of placed) {
      if (picked) {
        if (l === picked) shown.push({ l, level: "selected" });
        else if (!linkFocus && near === "near") shown.push({ l, level: "dim" });
        continue;
      }
      if (selKey) {
        if (touches(l)) shown.push({ l, level: "strong" });
        else if (!linkFocus && near === "near") shown.push({ l, level: "dim" });
        continue;
      }
      // The overview belongs to the buildings. Reveal local connections only up close.
      if (!showLocal && (near !== "near" || (!inHand(l.pa) && !inHand(l.pb)))) continue;
      shown.push({ l, level: l.status === "unhealthy" ? "strong" : "weak" });
    }
    // Many links at once: keep only failures at full strength so the map stays readable.
    if (!picked && !selKey && shown.length > 24) for (const s of shown) if (s.level === "strong" && s.l.status !== "unhealthy") s.level = "weak";
    // The projects in focus: both ends of the picked link, or the selected building's project and its partners.
    let focusSet: Set<string> | null = null;
    if (picked) focusSet = new Set([picked.pa, picked.pb].filter((p): p is string => !!p));
    else if (selKey && linkFocus && links.length) {
      focusSet = new Set(selectedDistrict ? [selectedDistrict] : []);
      for (const s of shown) for (const p of [s.l.pa, s.l.pb]) if (p) focusSet.add(p);
    }
    return { shown, picked, focusSet };
  }, [links, anchors, linkSel, selKey, selectedDistrict, focus, near, linkFocus, showLocal]);

  // Labels: project plaques always, agent pills once zoomed in (or for the hovered or selected agent).
  const labels = useMemo(() => {
    const out: LabelSpec[] = [];
    // Selecting a project reveals its residents at any zoom. Otherwise names require a
    // close view; a district hover alone never expands a whole neighborhood of labels.
    const showResidents = (projectId: string) => projectId === selectedDistrict || (showAgentLabels && near === "near");
    for (const t of scene.towers) {
      const state = t.key === selKey || t.projectId === selectedDistrict ? "selected" : t.key === hover || hoverDistrict === t.projectId ? "hover" : "";
      const health = healthFor(t.repository);
      const mark = <b className={`hm hm-${health.kind}${health.stale ? " stale" : ""}`} title={health.label} aria-label={health.label} />;
      // A compact nameplate by default; the full name and details on hover or selection.
      if (state !== "selected") {
        out.push(buildingPlaque({ id: `hq:${t.projectId}`, key: t.key, select: t.key, name: t.name, x: t.x, roof: roofOf(t), z: t.z, priority: t.projectId === "ai-ops-atlas" ? 1 : t.projectId === focus ? 2 : 3 + 1 / (1 + t.agents), mark: { kind: health.kind, label: health.label, stale: health.stale }, title: `${t.name} · ${health.label}`, selKey, hover, state, dim: !!net.focusSet && !net.focusSet.has(t.projectId), onSelect: select }));
        continue;
      }
      const lines = wrap(t.name, 13, SANS, 230, 600);
      const sub = `${residentsLabel(t.agents, t.automations)} · ${statusLabel(t.status)}`;
      const w = Math.max(...lines.map((l) => measure(l, 13, SANS, 600)), measure(sub, 11, SANS) + 14, measure(health.label, 11, SANS) + 14) + 26;
      const h = lines.length * 17 + 48;
      out.push({
        id: `hq:${t.projectId}`,
        key: t.key,
        pos: new THREE.Vector3(t.x, roofOf(t) + PLAQUE.roofGap, t.z),
        w,
        h: h + 8,
        priority: 0,
        className: `m3-plaque ${state}`,
        onClick: () => select(t.key),
        node: (
          <>
            {lines.map((l, i) => (
              <div key={i} className="t">
                {l}
              </div>
            ))}
            <div className="s">
              <i className={t.status === "attention" ? "pulse" : undefined} style={{ background: STATUS_DOT[t.status] }} />
              {sub}
            </div>
            <div className="s">
              {mark}
              {health.label}
            </div>
          </>
        ),
      });
    }
    for (const h of scene.houses) {
      const urgent = h.key === selKey || h.key === hover;
      if (!urgent && !showResidents(h.projectId)) continue;
      const a = h.agent;
      const text = a.status === "attention" ? `${a.name} · needs attention` : a.name;
      out.push({
        id: h.key,
        key: h.key,
        pos: new THREE.Vector3(h.x, TERRACE_H + h.h + h.roofH + 0.12, h.z),
        w: measure(text, 11.5, SANS, 500) + 22,
        h: 28,
        priority: urgent ? 0.5 : h.projectId === hoverDistrict || h.projectId === selectedDistrict ? 2.5 : 6,
        className: `m3-pill ${a.status === "attention" ? "gold" : ""} ${h.key === selKey ? "selected" : h.key === hover ? "hover" : ""}${net.focusSet && !net.focusSet.has(h.projectId) ? " dim" : ""}`,
        onClick: () => select(h.key),
        node: text,
      });
    }
    for (const k of scene.kiosks) {
      const urgent = k.key === hover || k.key === selKey;
      if (!urgent && !showResidents(k.projectId)) continue;
      out.push({
        id: k.key,
        key: k.key,
        pos: new THREE.Vector3(k.x, TERRACE_H + (k.height ?? TOOL_OFFICE_TOP - 0.4) + 0.4, k.z),
        w: measure(k.name, 11.5, SANS, 500) + 22,
        h: 28,
        priority: urgent ? 0.5 : 6.5,
        className: `m3-pill quiet ${k.key === selKey ? "selected" : urgent ? "hover" : ""}${net.focusSet && !net.focusSet.has(k.projectId) ? " dim" : ""}`,
        onClick: () => select(k.key),
        node: k.name,
      });
    }
    for (const s of scene.strays) {
      const text = s.name.split("/")[1] ?? s.name;
      out.push({
        id: s.key,
        key: s.key,
        pos: new THREE.Vector3(s.x, Math.max(2, Math.round(s.height / 0.3)) * 0.3 + 0.3, s.z),
        w: measure(text, 11.5, SANS, 500) + 22,
        h: 28,
        priority: s.key === selKey || s.key === hover ? 0.5 : 5,
        className: `m3-pill ${s.key === selKey ? "selected" : s.key === hover ? "hover" : ""}`,
        onClick: () => select(s.key),
        node: text,
      });
    }
    // Group names when the map is grouped, behind the back-most building of each group (see fitNeighborhoods), one style for every
    // grouping (see groupLabels). Districts are a fixed set and outrank project names; tag and status
    // groups give way to the project plaques.
    const hoods = new Map(layout.neighborhoods.map((n) => [n.key, n]));
    const drawnTowers = new Set(scene.towers.map((t) => t.projectId));
    for (const g of groupLabels(props.displayNeighborhoods ?? layout.neighborhoods)) {
      const n = hoods.get(g.key)!;
      const at = groupLabelAnchor(n, layout.districts, drawnTowers);
      out.push({ id: `nb:${g.key}`, key: g.key, pos: new THREE.Vector3(at.x, 0.2, at.y - 1.2), w: measure(g.text, 11.5, SANS, 500) + 34, h: 20, priority: g.district ? 1.5 : 4, className: "m3-pill hood district", node: g.text, title: g.title });
    }
    // Every other building and place uses the same nameplate (see plaques.tsx): one size, one
    // gap above its roof, one look, and a status dot (planned places show the dashed one).
    // A landmark whose telemetry answered shows its real status instead of the planned dot.
    const plaque = (p: Omit<Parameters<typeof buildingPlaque>[0], "selKey" | "hover" | "onSelect">) => {
      const live = props.landmarkMarks?.[p.select];
      out.push(buildingPlaque({ ...p, ...(live ? { mark: live, title: `${p.name} · ${live.label}` } : {}), selKey, hover, onSelect: select }));
    };
    if(scene.financial){
      const f=scene.financial;
      for(const b of f.buildings)if(mapLabelVisible("building",near,selKey===financialKey(b.id),hover===financialKey(b.id)))plaque({id:financialKey(b.id),select:financialKey(b.id),name:b.name,x:f.x+b.x,roof:TERRACE_H+b.height+1.2,z:f.z+b.z,priority:3,mark:PLANNED,title:`${b.name} · Planned workspace`});
      if(near==="near"||selKey===FINANCIAL_PARK_KEY)plaque({id:FINANCIAL_PARK_KEY,select:FINANCIAL_PARK_KEY,name:"Financial Park",x:f.x+f.park.x+f.park.w/2,roof:TERRACE_H+1.2,z:f.z+f.park.z+f.park.d/2,priority:7,mark:PLANNED,title:"Financial Park · Planned public space"});
    }
    if(scene.communityRail?.loop)for(const stop of scene.communityRail.loop.stops)if(near==="near"||selKey===stop.id||stop.id===ATLAS_STATION_KEY){const [x,z]=stop.point;plaque({id:stop.id,select:stop.id,name:stop.name,x,roof:TERRACE_H+COMMUNITY.platformRise+1.2,z,priority:8,mark:PLANNED,title:`${stop.name} · ${currentBuildingName(stop.district)} · Visual simulation`});}
    if(scene.businessHq){const f=businessHqFootprints(scene.businessHq);plaque({id:BOH_KEY,select:BOH_KEY,name:BOH_NAME,x:scene.businessHq.x,roof:TERRACE_H+f.hq.y1+.1,z:scene.businessHq.z,priority:1.2,mark:PLANNED,title:`${BOH_NAME} · Planned`});
      if(mapLabelVisible("building",near,selKey===SUPPLIER_HUB_KEY,hover===SUPPLIER_HUB_KEY))plaque({id:SUPPLIER_HUB_KEY,select:SUPPLIER_HUB_KEY,name:SUPPLIER_HUB_NAME,x:f.annex.x,roof:TERRACE_H+f.annex.y1+.1,z:f.annex.z,priority:3,mark:PLANNED,title:`${SUPPLIER_HUB_NAME} · Part of ${BOH_NAME}`});}
    if(scene.aiEngineering)for(const b of CAMPUS_BUILDINGS){const f=aiEngFootprint(scene.aiEngineering,b.id),anchor=b.id==='anchor';if(anchor||mapLabelVisible("building",near,selKey===b.key,hover===b.key))plaque({id:b.key,select:b.key,name:b.name,x:f.x,roof:TERRACE_H+f.y1+(anchor?.5:.3),z:f.z,priority:anchor?1.2:3,mark:PLANNED,title:anchor?`${b.name} · Planned`:`${b.name} · Part of ${AIENG_NAME}`});}
    {const isc=scene.innovationCenter;if(isc){const f=iscFootprint(isc);plaque({id:ISC_KEY,select:ISC_KEY,name:ISC_NAME,x:f.x,roof:TERRACE_H+f.y1+.4,z:isc.z,priority:2,mark:PLANNED,title:`${ISC_NAME} · Planned`});}}
    if(scene.dealership)plaque({id:DEALERSHIP_KEY,select:DEALERSHIP_KEY,name:"Vantor Motors",x:scene.dealership.x+scene.dealership.showroom.cx,roof:TERRACE_H+scene.dealership.showroom.height+.2,z:scene.dealership.z+scene.dealership.showroom.cz,priority:2,mark:PLANNED,title:"Vantor Motors · Planned visual district"});
    if(scene.agency)plaque({id:AGENCY_KEY,select:AGENCY_KEY,name:AGENCY_NAME,x:scene.agency.cx,roof:TERRACE_H+AGENCY.eastHigh+.25,z:scene.agency.cz,priority:1.2,mark:PLANNED,title:`${AGENCY_NAME} · Planned`});
    if(scene.campus)plaque({id:CAMPUS_KEY,select:CAMPUS_KEY,name:CAMPUS_NAME,x:scene.campus.cx,roof:TERRACE_H+campusRoof()+CAMPUS.atrium.cone+.6,z:scene.campus.cz,priority:1.2,mark:PLANNED,title:`${CAMPUS_NAME} · Planned`});
    if(scene.mall)plaque({id:MALL_KEY,select:MALL_KEY,name:"Atlas Marketplace",x:scene.mall.cx,roof:TERRACE_H+MALL.levels*MALL.floor+.4,z:scene.mall.cz,priority:1.2,mark:PLANNED,title:"Atlas Marketplace · Planned"});
    if(scene.plaza){const v=props.plaza?.view;plaque({id:PLAZA_KEY,select:PLAZA_KEY,name:PLAZA_NAME,x:scene.plaza.cx,roof:TERRACE_H+PLAZA.rise+PLAZA.enclosureHeight+PLAZA.crownRise+.15,z:scene.plaza.cz,priority:1.3,mark:plazaMark(v),title:`${PLAZA_NAME} · ${v?.sign.status??'Status unavailable'}`});}
    if(scene.cafe){const c=scene.cafe,b=c.building;plaque({id:CAFE_KEY,select:CAFE_KEY,name:CAFE_NAME,x:b.x+b.w/2,roof:CAFE.floor+CAFE.ceiling+CAFE.slab+CAFE.fascia+CAFE.roofRise+.12,z:b.z+b.d/2,priority:2.5,mark:PLANNED,title:`${CAFE_NAME} · Simulated free-time destination`});}
    if(scene.commons){const r=scene.commons.rect;plaque({id:COMMONS_KEY,select:COMMONS_KEY,name:COMMONS_NAME,x:r.x+r.w/2,roof:TERRACE_H+1.4,z:r.z+r.d/2,priority:1.3,mark:PLANNED,title:"Atlas Commons · Planned public park"});}
    // Nov 29: the Library building carries Atlas Command Center's own nameplate (the tower loop above), not one of its own.
    if(scene.galleria&&!scene.towers.some(drawnElsewhere)){const gl=scene.galleria;plaque({id:GALLERIA_KEY,select:GALLERIA_KEY,name:GALLERIA_NAME,x:gl.column.x,roof:TERRACE_H+gl.column.top+.1,z:gl.column.z,priority:1.3,mark:PLANNED,title:`${GALLERIA_NAME} · Planned`});}
    {const yb=yachtBerth(marinaSite(scene,TERRACE_H)),bb=yachtBounds(yb);plaque({id:YACHT_KEY,select:YACHT_KEY,name:YACHT_NAME,x:bb.x,roof:bb.y1+.1,z:bb.z,priority:2,mark:PLANNED,title:`${YACHT_NAME} · Planned yacht`});
      // Her nameplate sails with her: it follows her out to sea and back instead of staying at the mooring.
      const label=out[out.length-1],y=label.pos.y;label.follow=(pos)=>{const p=yachtLivePose();if(p)pos.set(p.x,y,p.z);};}
    if(scene.stadium)plaque({id:STADIUM_KEY,select:STADIUM_KEY,name:STADIUM_NAME,x:scene.stadium.x+scene.stadium.w/2,roof:TERRACE_H+stadiumCrown(),z:scene.stadium.z+scene.stadium.d/2,priority:2,mark:PLANNED,title:`${STADIUM_NAME} · Planned venue`});
    if(scene.airport)for(const b of AIRPORT_BUILDINGS.filter(b=>mapLabelVisible("detail",near,selKey===airportBuildingKey(b.id),hover===airportBuildingKey(b.id),selKey===AIRPORT_KEY)))plaque({id:airportBuildingKey(b.id),select:airportBuildingKey(b.id),name:b.name,x:airportPoint(scene.airport,b.x,b.z)[0],roof:TERRACE_H+b.h,z:scene.airport.z+b.z,priority:7,mark:PLANNED,title:`${b.name} · Planned workspace`});
    if(scene.airport)plaque({id:AIRPORT_KEY,select:AIRPORT_KEY,name:"Atlas Airport",x:airportPoint(scene.airport,AIRPORT_LAYOUT.terminalX,AIRPORT_LAYOUT.terminalZ)[0],roof:TERRACE_H+3.4,z:scene.airport.z+AIRPORT_LAYOUT.terminalZ,priority:2,mark:PLANNED,title:"Atlas Airport · Planned visual district"});
    // "Agents inside" markers: one over each building with named agents inside right now, floating
    // just above its nameplate (occupancy.ts, OccupancyMarker.tsx). A building open in the Inside view
    // already shows them at their desks, so it has none.
    for (const [key, inside] of occupied) {
      if (openSet.has(key)) continue;
      const t = scene.towers.find((x) => x.key === key);
      // The same roof point as each building's own nameplate above.
      const fin = scene.financial, home = fin?.buildings.find((x) => financialKey(x.id) === key);
      const at = (name: string, x: number, roof: number, z: number) => ({ key, name: buildingDisplayName(key, name), x, roof, z });
      const b = t
        ? at(t.name, t.x, roofOf(t), t.z)
        : key === AGENCY_KEY && scene.agency
          ? at(AGENCY_NAME, scene.agency.cx, TERRACE_H + AGENCY.eastHigh + 0.25, scene.agency.cz)
          : key === STADIUM_KEY && scene.stadium
            ? at(STADIUM_NAME, scene.stadium.x + scene.stadium.w / 2, TERRACE_H + stadiumCrown(), scene.stadium.z + scene.stadium.d / 2)
            : key === AIRPORT_KEY && scene.airport
              ? at("Atlas Airport", airportPoint(scene.airport, AIRPORT_LAYOUT.terminalX, AIRPORT_LAYOUT.terminalZ)[0], TERRACE_H + 3.4, scene.airport.z + AIRPORT_LAYOUT.terminalZ)
              : home && fin
                ? at(home.name, fin.x + home.x, TERRACE_H + home.height + 1.2, fin.z + home.z)
                : null;
      if (!b) continue;
      const plate = out.find((l) => l.key === key && l.className.includes("m3-plaque"));
      out.push(
        occupancyMarker({
          building: b,
          ...(plate ? { plaqueId: plate.id } : {}),
          agents: inside,
          faces,
          plaqueH: plate?.h ?? 0,
          priority: plate?.priority ?? 2,
          peeking: peek === key,
          onPeek: () => setPeek(key),
          onEnter: () => {
            setPeek(null);
            // A headquarters opens in the Inside view on its busiest floor, the way "View office" does;
            // with one agent inside, Atlas also locates and follows it. Other buildings (homes, the
            // arena, the airport, the Marketing Agency) are selected, which opens their own panel.
            if (!t) return select(key);
            const floor = busiestFloor(inside.map((a) => city?.places.agents.get(a.personaId)?.desk?.floor));
            viewOffice({ towerKey: key, projectId: t.projectId, ...(inside.length === 1 ? { personaId: inside[0].personaId } : {}), ...(floor !== undefined ? { floor } : {}) });
          },
        }),
      );
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- select only reads anchors and onSelect
  }, [scene, layout, props.displayNeighborhoods, props.landmarkMarks, near, showAgentLabels, selKey, selectedDistrict, hover, hoverDistrict, focus, anchors, onSelect, healthFor, net.focusSet, roofOf, occupied, faces, peek, openSet, city]);

  // One hover for every building (Khaneil, Nov 28: "make it consistent for all building"): the same highlight box (its
  // whole-building anchor), the same tooltip where the building has one, and the pointer cursor, for headquarters,
  // landmarks, tool buildings and every part of a merged building alike. Hover and click resolve the same key.
  const pick: PickHandlerSet = {
    of: (keys) => ({
      keys,
      over: (k, e) => {
        setHover(k);
        if (wrapEl.current) wrapEl.current.style.cursor = "pointer";
        const r = wrapEl.current!.getBoundingClientRect();
        const t = tipFor(k);
        setTip(t ? { x: e.nativeEvent.clientX - r.left, y: e.nativeEvent.clientY - r.top, ...t } : null);
      },
      out: () => {
        setHover(null);
        setTip(null);
        if (wrapEl.current) wrapEl.current.style.cursor = "";
      },
      click: (k, e) => {
        if (e.delta > 4) return;
        select(k);
      },
    }),
  };
  // Tool buildings, landmarks and the Centers are selected like project buildings, and hover the same way (Nov 28: they
  // had no tooltip and no cursor of their own before).
  const kioskPick: PickHandlerSet = pick;
  const terracePick: Pick = {
    keys: scene.terraces.map((t) => t.id),
    over: (id) => !id.startsWith("park:") && setHover(`district:${id}`),
    out: () => setHover((h) => (h?.startsWith("district:") ? null : h)),
    click: (id, e) => {
      if (e.delta > 4 || id.startsWith("park:")) return;
      if (OPERATIONS_DISTRICTS.has(id)) select(`project:${id}`);
      else props.onFocus(id);
    },
  };

  // Health accents on each headquarters, from the same verified data as the inspector.
  const health = useMemo(() => new Map(scene.towers.map((t) => [t.key, healthFor(t.repository).health])), [scene, healthFor]);
  // Stop rendering while the window is hidden; nothing on the map needs to move then.
  const visible = usePageVisible();
  // The map is fully covered while a building's office is open, so it stops rendering then.
  const { phase: officePhase, projectId: officeId } = useOffice();
  // Phones get a lighter scene: fewer pixels and a smaller shadow map keep frames steady.
  const phone = useMedia(PHONE_QUERY);
  // Buildings light up while their agents are observed working.
  // Phase 5: with the Labs switch on, buildings with open Intelligence Core incidents glow amber too.
  const runs = useBuildingActivity();
  const incidents = useIncidentLights();
  const activity = useMemo(() => (incidents.size ? withIncidents(runs, incidents) : runs), [runs, incidents]);
  // Frame rate, pixels and shadow detail follow the Performance setting.
  const power = usePowerProfile();
  // Inside view: how many buildings open follows the device and the Performance setting.
  const powerMode = usePowerMode();
  const battery = useOnBattery();
  const insideCaps = useMemo(() => insideLimits(phone, powerMode, battery), [phone, powerMode, battery]);
  const insideOffices = useInsideOffices(!!props.inside, scene.towers);
  // When frames run slow the governor lowers pixel ratio, then shadow detail, to keep it smooth.
  const quality = LEVELS[useQualityLevel()];
  const maxDpr = Math.min(power.maxDpr, quality.maxDpr);
  // Inside the gold jet or the yacht the map keeps drawing: its camera rides with them (GoldJetRide, YachtRide).
  const drawing = props.active !== false && visible && (officePhase !== "inside" || officeId === GOLD_JET_OFFICE_ID || officeId === YACHT_OFFICE_ID);
  // If the graphics driver drops the WebGL context (a frame took too long, or the GPU reset) and the
  // browser doesn't hand it back, start a fresh canvas instead of leaving the map blank.
  const [glKey, setGlKey] = useState(0);
  // City realism builds its colour grade into the map's shaders, so the canvas starts afresh when it is switched.
  const cityReal = useFlag("cityRealism");
  const [readyKey, setReadyKey] = useState(-1);
  useEffect(() => resetGovernor(), [power, glKey]);
  const glCanvas = useRef<HTMLCanvasElement | null>(null);
  const restarts = useRef(0);
  const onGlCreated = useCallback(({ gl }: { gl: THREE.WebGLRenderer }) => {
    const c = gl.domElement;
    glCanvas.current = c;
    let timer = 0;
    c.addEventListener("webglcontextlost", () => {
      timer = window.setTimeout(() => {
        if (glCanvas.current !== c || restarts.current >= 3) return;
        restarts.current += 1;
        setGlKey((k) => k + 1);
      }, 2000);
    });
    c.addEventListener("webglcontextrestored", () => window.clearTimeout(timer));
  }, []);

  return (
    <div className="map3d" ref={wrapEl}>
      <MapGuard onRetry={() => setGlKey((k) => k + 1)}>
      <Canvas key={`${glKey}-${cityReal}`} onCreated={onGlCreated} shadows="percentage" dpr={readyKey !== glKey ? 1 : phone ? [1, Math.min(1.5, maxDpr)] : [1, maxDpr]} frameloop={drawing ? "demand" : "never"} camera={{ fov: FOV, near: 0.5, far: 800 }} gl={{ antialias: true }}>
        <FirstMapFrame key={glKey} ready={() => setReadyKey(glKey)}/>
        <FramePacer profile={power} running={drawing && !props.reduced} />
        <InstancePool>
        <World
          drawing={drawing}
          namedAgents={namedAgents}
          roofMarked={roofMarked}
          city={city}
          power={power}
          light={props.light}
          health={health}
          net={net}
          hoverLink={hoverLink}
          linksMoving={props.linksMoving}
          plaza={props.plaza}
          traffic={props.traffic}
          inside={!!props.inside}
          insideOffices={insideOffices}
          insideCaps={insideCaps}
          onInsideOpen={setOpened}
          insideOpen={openSet}
          onLinkHover={(id, e) => {
            setHoverLink(id);
            const t = id ? props.linkTip(id) : null;
            if (!t || !e) return setTip(null);
            const r = wrapEl.current!.getBoundingClientRect();
            setTip({ x: e.nativeEvent.clientX - r.left, y: e.nativeEvent.clientY - r.top, ...t });
          }}
          onLinkPick={props.onLinkSelect}
          hoods={layout.neighborhoods.length}
          scene={scene}
          anchors={anchors}
          labels={labels}
          labelEls={labelEls}
          hover={hover}
          selKey={selKey}
          hoverDistrict={hoverDistrict}
          selectedDistrict={selectedDistrict}
          api={api}
          pick={pick}
          kioskPick={kioskPick}
          terracePick={terracePick}
          reduced={props.reduced}
          activity={activity}
          onNear={setNear}
          onMoved={() => setTip(null)}
          phone={phone}
          cover={props.cover ?? 0}
          surface={wrapEl}
        />
        </InstancePool>
      </Canvas>
      </MapGuard>
      <div
        className="m3-labels"
        // Labels sit over the canvas; pass the wheel through so zooming works anywhere.
        onWheel={(e) => wrapEl.current?.querySelector("canvas")?.dispatchEvent(new WheelEvent("wheel", e.nativeEvent))}
      >
        {labels.map((l) => (
          <div
            key={l.id}
            ref={(el) => {
              if (el) labelEls.current.set(l.id, el);
              else labelEls.current.delete(l.id);
            }}
            className={l.className}
            title={l.title}
            style={{ width: l.w }}
            role={l.onClick?"button":undefined}
            aria-label={l.ariaLabel}
            tabIndex={l.onClick?0:undefined}
            onKeyDown={e=>{if(l.onClick&&(e.key==="Enter"||e.key===" ")){e.preventDefault();e.stopPropagation();l.onClick();}}}
            onClick={l.onClick ? (e) => l.onClick!(e) : undefined}
            onMouseEnter={l.onClick ? () => setHover(l.key) : undefined}
            onMouseLeave={l.onClick ? () => setHover(null) : undefined}
          >
            {l.node}
          </div>
        ))}
      </div>
      {tip && (
        <div className="map-tip" style={{ left: tip.x, top: tip.y }}>
          <div className="t">{tip.title}</div>
          <div className="s">{tip.sub}</div>
        </div>
      )}
    </div>
  );
});

/** The plaza's nameplate dot, from its live status only: never green without data that came back. */
function plazaMark(v: PlazaView | undefined): PlaqueMark {
  if (!v || v.connection === "unavailable") return { kind: "unverified", label: "Status unavailable" };
  if (v.preview) return { kind: "unverified", label: "Sample preview · not live data" };
  if (v.attention) return { kind: "failing", label: `${v.attention} need${v.attention === 1 ? "s" : ""} attention` };
  if (v.running) return { kind: "running", label: `${v.running} running` };
  return { kind: "passing", label: "Live · idle" };
}

/** A real drawn frame, not module loading, ends the first-visit loading state. */
function FirstMapFrame({ready}:{ready:()=>void}) {
  const scheduled=useRef(false);
  const frame=useRef(0);
  useFrame(()=>{
    if(scheduled.current)return;
    scheduled.current=true;
    frame.current=requestAnimationFrame(ready);
  });
  useEffect(()=>()=>{cancelAnimationFrame(frame.current);scheduled.current=false;},[]);
  return null;
}

function World({
  drawing,namedAgents,roofMarked,city,
  power,
  light: lightMode,
  health,
  net,
  hoverLink,
  linksMoving,
  plaza,
  traffic,
  inside,
  insideOffices,
  insideCaps,
  onInsideOpen,
  insideOpen,
  onLinkHover,
  onLinkPick,
  hoods,
  scene,
  anchors,
  labels,
  labelEls,
  hover,
  selKey,
  hoverDistrict,
  selectedDistrict,
  api,
  pick,
  kioskPick,
  terracePick,
  reduced,
  activity,
  onNear,
  onMoved,
  phone,
  cover,
  surface,
}: {
  drawing:boolean;namedAgents?: NamedAgentPlan;roofMarked?: (personaId: string) => boolean;city?: { places: CityPlaces; routes: CityRoutes };
  power: PowerProfile;
  light: LightMode;
  health: Map<string, Health>;
  net: { shown: { l: MapLink; level: NetLink["level"] }[]; picked?: MapLink; focusSet: Set<string> | null };
  hoverLink: string | null;
  linksMoving: boolean;
  plaza?: PlazaProps;
  traffic: boolean;
  inside: boolean;
  insideOffices: Map<string, InsideOffice>;
  insideCaps: InsideLimits;
  onInsideOpen: (keys: string[]) => void;
  insideOpen: Set<string>;
  onLinkHover: (id: string | null, e?: { nativeEvent: PointerEvent }) => void;
  onLinkPick: (id: string) => void;
  hoods: number;
  scene: Scene3D;
  anchors: ReturnType<typeof anchorsOf>;
  labels: LabelSpec[];
  labelEls: React.MutableRefObject<Map<string, HTMLDivElement>>;
  hover: string | null;
  selKey: string | null;
  hoverDistrict?: string;
  selectedDistrict?: string;
  api: React.MutableRefObject<Map3DApi | null>;
  pick: PickHandlerSet;
  kioskPick: PickHandlerSet;
  terracePick: Pick;
  reduced: boolean;
  activity: Map<string, Illumination>;
  onNear: (near: "far" | "mid" | "near") => void;
  onMoved: () => void;
  phone: boolean;
  cover: number;
  /** The map's whole area, labels included, for trackpad gestures. */
  surface: React.RefObject<HTMLDivElement>;
}) {
  const { camera, gl, size, scene: three, invalidate } = useThree();
  // Draw once after every update: much of what changes (labels, focus, day and night) is read in frames.
  useEffect(() => invalidate());
  // Before anything measures the view: in portrait, hold the horizontal angle steady (see PORTRAIT_ASPECT).
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(1, size.height);
    const t = Math.tan((FOV * Math.PI) / 360);
    cam.fov = aspect < PORTRAIT_ASPECT ? Math.min(60, (Math.atan((t * PORTRAIT_ASPECT) / aspect) * 360) / Math.PI) : FOV;
    cam.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  const g = useGeometries();
  const m = useMaterials();
  const financialJunctionSpans=useMemo(()=>financialJunctions(scene,{north:FINANCIAL.northWalkZ,south:FINANCIAL.promenadeZ}),[scene]);
  // The harbour marina's stair, pier and dock stay clear of rail viaduct supports.
  const marina=useMemo(()=>marinaSite(scene,TERRACE_H),[scene]),berth=useMemo(()=>yachtBerth(marina),[marina]);
  const harbourPlan=useMemo(()=>planHarbourPlatform(scene.communityRail?.loop,marina),[scene,marina]);
  const harbourStop=useMemo(()=>{const loop=scene.communityRail?.loop,h=harbourPlan;return h&&loop?loop.stops.findIndex(s=>s.id===h.stopId):undefined;},[scene,harbourPlan]);
  const railWalks=useMemo(()=>scene.walks.map(w=>[[w.x0,w.z0],[w.x1,w.z1]] as [[number,number],[number,number]]),[scene]);
  const railKeepClear=useMemo(()=>[marinaFootprint(marina),yachtFootprint(berth)],[marina,berth]);
  const businessStop=useMemo(()=>scene.communityRail?.loop?.stops.find((s)=>s.id===BUSINESS_STATION_KEY),[scene]);
  // Towers whose own model the map draws: not the Command Center, which the Library building draws since Nov 29.
  const drawnTowerModels=useMemo(()=>scene.towers.filter((t)=>!drawnElsewhere(t)),[scene]);
  const galleriaLife=useMemo(()=>planGalleriaLife(scene),[scene]),galleriaDrives=useMemo(()=>(galleriaLife?.driveways??[]).map(d=>[d.a,d.b] as [number,number][]),[galleriaLife]);
  // Decorative travel loops (train, shuttle cars, yacht) for the perimeter-loop layout: one plan shared by all three.
  const travel=useMemo(()=>travelPlan(scene),[scene]);
  const railRoads=useMemo(()=>[scene.freight?.highway??[],scene.freight?.route??[],scene.freight?.cityAccess??[],...(scene.freight?.access.flatMap(a=>[a.collector,...a.ramps])??[]),...scene.transportConnections.flatMap(c=>[c.road,...(c.frontage?[c.frontage]:[])]),...(scene.carBridges??[]).flatMap(b=>b.roads)],[scene]);
  // Desks whose named agent comes and goes by its routine: the Inside view leaves their chairs for the character.
  const controls = useMemo(() => {
    const c = new MapControls(camera, gl.domElement);
    // Turn all the way around (right drag, two fingers, or Shift with the left button), but stay
    // above the ground and short of straight down.
    c.enableRotate = true;
    c.rotateSpeed = 0.6;
    c.minPolarAngle = (12 * Math.PI) / 180;
    c.maxPolarAngle = (72 * Math.PI) / 180;
    c.enableDamping = true;
    c.dampingFactor = DAMPING_60HZ;
    c.zoomToCursor = true;
    c.screenSpacePanning = false;
    c.zoomSpeed = 1.2;
    return c;
  }, [camera, gl]);
  const touched = useRef(false);
  const fitDist = useRef(30);
  const anim = useRef<{ t0: number; ms: number; from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3] } | null>(null);
  /** The selection the camera is framing, until the person moves the camera themselves. */
  const framing = useRef<string | null>(null);
  const center = useMemo(() => {
    const b = scene.bounds;
    return new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
  }, [scene]);
  const ext = Math.max(scene.bounds.x1 - scene.bounds.x0, scene.bounds.z1 - scene.bounds.z0) / 2 + 4;

  const movedRef = useRef(onMoved);
  movedRef.current = onMoved;
  /** The person moved the camera themselves: stop any glide and stop following the selection. */
  const start = useCallback(() => {
    wake();
    touched.current = true;
    anim.current = null;
    framing.current = null;
    movedRef.current();
    // Moving the camera yourself lets go of a followed agent.
    setFollowedAgent(null);
  }, []);
  useEffect(() => {
    // Reconnect on every mount: React's development double-mount would otherwise leave them detached.
    controls.disconnect();
    controls.connect(gl.domElement);
    // Damping eases the camera on after a release; keep drawing every frame until it settles.
    const change = () => wake(200);
    controls.addEventListener("start", start);
    controls.addEventListener("change", change);
    return () => {
      controls.removeEventListener("start", start);
      controls.removeEventListener("change", change);
      controls.disconnect();
    };
  }, [controls, gl, start]);

  // Mac trackpad gestures (see trackpad.ts): scroll pans, pinch zooms, twist turns, Option with a
  // scroll turns and tilts. Listening on the whole map area in the capture phase sees the wheel
  // over the labels too, and keeps MapControls from also zooming. A mouse wheel passes through.
  const wheels = useMemo(() => new WheelClassifier(likelyMacTrackpad(typeof navigator === "undefined" ? undefined : navigator) ? "trackpad" : "mouse"), []);
  const boundsRef = useRef(scene.bounds);
  boundsRef.current = scene.bounds;
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const cam = camera as THREE.PerspectiveCamera;
    const rig = { target: controls.target, position: camera.position };
    const moved = () => {
      clampRig(rig, boundsRef.current);
      start();
      // Draw at full rate only while fingers (or the Mac's momentum) are moving.
      wake(250);
    };
    const zoomAt = (factor: number, x: number, y: number) => {
      const r = gl.domElement.getBoundingClientRect();
      const anchor = groundAt(camera, controls.target, ((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
      zoomRigAt(rig, anchor, factor, controls.minDistance, controls.maxDistance);
    };
    // WebKit pinches arrive as gesture events; a ctrl wheel close to one is the same pinch.
    let lastGesture = -Infinity;
    const gesturing = () => performance.now() - lastGesture < 200;
    const onWheel = (e: WheelEvent) => {
      // Copies the labels forward to the canvas are mouse wheels for MapControls.
      if (!e.isTrusted) return;
      const p = getNavigationPrefs();
      const intent = wheelIntent(e, wheels, p.scroll, speedFactor(p.speed), gesturing(), el.clientHeight);
      if (intent.kind === "pass") return;
      e.preventDefault();
      e.stopPropagation();
      if (intent.kind === "drop") return;
      if (intent.kind === "pan") panRig(rig, cam.fov, gl.domElement.clientHeight, intent.dx, intent.dy);
      else if (intent.kind === "zoom") zoomAt(intent.factor, e.clientX, e.clientY);
      else orbitRig(rig, intent.azimuth, intent.polar, controls.minPolarAngle, controls.maxPolarAngle);
      moved();
    };
    // Safari and the Mac app. Phones and iPads send these for touch pinches too, which MapControls
    // already turns into zoom, so only a pointer-only Mac uses them.
    const pointerOnly = typeof navigator !== "undefined" && (navigator.maxTouchPoints ?? 0) === 0;
    type Gesture = Event & { scale: number; rotation: number; clientX: number; clientY: number };
    let scale = 1;
    let twist = 0;
    const onGestureStart = (ev: Event) => {
      ev.preventDefault();
      lastGesture = performance.now();
      scale = 1;
      twist = 0;
      wheels.sawPinch();
    };
    const onGestureChange = (ev: Event) => {
      const e = ev as Gesture;
      e.preventDefault();
      lastGesture = performance.now();
      const speed = speedFactor(getNavigationPrefs().speed);
      const ratio = e.scale / scale;
      scale = e.scale;
      if (ratio > 0 && Math.abs(ratio - 1) > 1e-4) zoomAt(Math.pow(ratio, speed), e.clientX, e.clientY);
      const step = twistStep(twist, e.rotation);
      twist = e.rotation;
      if (step) orbitRig(rig, twistToAzimuth(step), 0, controls.minPolarAngle, controls.maxPolarAngle);
      moved();
    };
    const onGestureEnd = (ev: Event) => {
      ev.preventDefault();
      lastGesture = performance.now();
    };
    // A click or drag ends the trailing momentum of the last flick.
    const onPointerDown = () => wheels.interrupt();
    el.addEventListener("wheel", onWheel, { passive: false, capture: true });
    el.addEventListener("pointerdown", onPointerDown, { capture: true });
    if (pointerOnly) {
      el.addEventListener("gesturestart", onGestureStart);
      el.addEventListener("gesturechange", onGestureChange);
      el.addEventListener("gestureend", onGestureEnd);
    }
    return () => {
      el.removeEventListener("wheel", onWheel, { capture: true });
      el.removeEventListener("pointerdown", onPointerDown, { capture: true });
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
      el.removeEventListener("gestureend", onGestureEnd);
    };
  }, [surface, camera, controls, gl, start, wheels]);

  // Keyboard moves for a mouse and keyboard, as on an iMac (see keys.ts): W A S D or Shift with
  // the arrows move the map, R and F tilt, for as long as they are held. Only while the map has
  // focus (the map view's own keys need the same), so typing elsewhere never moves it.
  useEffect(() => {
    const stage = surface.current?.closest<HTMLElement>(".map-stage");
    if (!stage) return;
    const cam = camera as THREE.PerspectiveCamera;
    const rig = { target: controls.target, position: camera.position };
    const held = new HeldKeys((keys, dt) => {
      const s = keyStep(keys, dt, speedFactor(getNavigationPrefs().speed));
      if (isStill(s)) return;
      if (s.dx || s.dy) panRig(rig, cam.fov, gl.domElement.clientHeight, s.dx, s.dy);
      if (s.azimuth || s.polar) orbitRig(rig, s.azimuth, s.polar, controls.minPolarAngle, controls.maxPolarAngle);
      clampRig(rig, boundsRef.current);
      start();
      wake(250);
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target !== stage) return;
      const k = navKeyOf(e, "map");
      if (!k) return;
      e.preventDefault();
      wheels.interrupt();
      held.press(k, performance.now());
    };
    // Released whatever has focus now, and whatever modifiers are down.
    const onKeyUp = (e: KeyboardEvent) => {
      const k = navKeyOf({ key: e.key, code: e.code, shiftKey: true, altKey: false, metaKey: false, ctrlKey: false }, "map");
      if (k) held.release(k);
    };
    const release = () => held.releaseAll();
    stage.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", release);
    stage.addEventListener("blur", release);
    return () => {
      held.releaseAll();
      stage.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", release);
      stage.removeEventListener("blur", release);
    };
  }, [surface, camera, controls, gl, start, wheels]);

  /**
   * The angle the map is first seen from. A tall phone screen looks along the island's side
   * instead of across its corner, so the island spans the narrow width side to side rather than
   * corner to corner and draws about a third larger.
   */
  const homeDir = () => (phone && size.width < size.height ? DIR_UPRIGHT : DIR);

  /** Distance from the target at which the whole landmass fits the view, by bisection on its corners. */
  const computeFit = () => {
    // Fit actual ground and building envelopes, not empty elevated corners of a bounding box.
    const corners = scene.land.flatMap(r=>[r.x,r.x+r.w].flatMap(x=>[r.z,r.z+r.d].map(z=>new THREE.Vector3(x,WATER_Y,z))));
    for(const [x,z]of [...(scene.freight?.highway??[]),...(scene.communityRail?.loop?.route??[])])corners.push(new THREE.Vector3(x,TERRACE_H+.5,z));
    // The Creative Campus island stands off the west shore; the home view keeps framing the city's island.
    for(const [key,a] of anchors)if(key!==CAMPUS_KEY)for(const x of [a.x-a.w/2,a.x+a.w/2])for(const z of [a.z-a.d/2,a.z+a.d/2])corners.push(new THREE.Vector3(x,a.y1+.3,z));
    const cam = (camera as THREE.PerspectiveCamera).clone();
    cam.aspect = size.width / Math.max(1, size.height);
    cam.updateProjectionMatrix();
    let lo = 2;
    let hi = 600;
    const v = new THREE.Vector3();
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      cam.position.copy(center).addScaledVector(homeDir(), mid);
      cam.lookAt(center);
      cam.updateMatrixWorld();
      const ok = corners.every((c) => {
        v.copy(c).project(cam);
        return Math.abs(v.x) <= 0.97 && v.y <= 0.84 && v.y >= -0.9;
      });
      if (ok) hi = mid;
      else lo = mid;
    }
    return hi;
  };

  /** The way the camera looks from, so moves keep whatever angle the person turned to. */
  const viewDir = () => camera.position.clone().sub(controls.target).normalize();

  const goto = (target: THREE.Vector3, dist: number, instant = false, ms = 420, dir = viewDir()) => {
    const to: [THREE.Vector3, THREE.Vector3] = [target.clone(), target.clone().addScaledVector(dir, dist)];
    wake(ms + 100);
    if (instant || reduced) {
      controls.target.copy(to[0]);
      camera.position.copy(to[1]);
      anim.current = null;
      return;
    }
    anim.current = { t0: performance.now(), ms, from: [controls.target.clone(), camera.position.clone()], to };
    // A glide wins over the trailing momentum of a flick that came before it.
    wheels.interrupt();
  };

  const fitNow = (instant = false) => {
    fitDist.current = computeFit();
    const limits = mapZoomLimits(fitDist.current);
    controls.maxDistance = limits.max;
    controls.minDistance = limits.min;
    // Expanded cities include every transport corner; retain the original crop for small maps.
    goto(center, fitDist.current * (scene.communityRail ? 1 : hoods > 1 ? 0.9 : homeDir() === DIR_UPRIGHT ? 0.8 : 0.7), instant, 420, homeDir());
  };

  // Fit on first show and when the layout changes; refit on resize until the person moves the camera.
  useEffect(() => {
    touched.current = false;
    fitNow(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);
  const lastSize = useRef(size);
  useEffect(() => {
    const prev = lastSize.current;
    lastSize.current = size;
    // Only the height changed (Safari's toolbar or the keyboard on a phone): the horizontal angle
    // holds, so leave the camera where it is rather than jump to a new fit.
    const heightOnly = phone && prev !== size && Math.abs(prev.width - size.width) < 2;
    // A selected-building framing path also needs fresh limits after a resize.
    if (framing.current) fitDist.current = computeFit();
    if (heightOnly) fitDist.current = computeFit();
    else if (framing.current) frame(framing.current);
    else if (!touched.current) fitNow(true);
    else fitDist.current = computeFit();
    // Viewport changes must update the same wheel/pinch/button limits even after manual movement.
    const limits = mapZoomLimits(fitDist.current);
    controls.minDistance = limits.min;
    controls.maxDistance = limits.max;
    const distance = camera.position.distanceTo(controls.target);
    if (distance > limits.max) goto(controls.target, limits.max, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height]);

  api.current = {
    zoom: (f) => {
      touched.current = true;
      const d = camera.position.distanceTo(controls.target);
      goto(controls.target, THREE.MathUtils.clamp(d / f, controls.minDistance, controls.maxDistance));
    },
    fit: () => {
      touched.current = false;
      fitNow();
    },
    rotate: (deg) => {
      touched.current = true;
      const d = camera.position.distanceTo(controls.target);
      goto(controls.target, d, false, 520, viewDir().applyAxisAngle(new THREE.Vector3(0, 1, 0), (deg * Math.PI) / 180));
    },
    reveal: (x, z, closer) => {
      touched.current = true;
      const d = camera.position.distanceTo(controls.target);
      goto(new THREE.Vector3(x, TERRACE_H, z), closer ? Math.min(d, fitDist.current * 0.5) : d);
    },
    locate: (x, y, z) => {
      touched.current = true;
      framing.current = null;
      const d = camera.position.distanceTo(controls.target);
      goto(new THREE.Vector3(x, y, z), THREE.MathUtils.clamp(Math.min(d, FOLLOW_DIST * 1.2), controls.minDistance, controls.maxDistance), false, 900);
    },
  };

  /** Glide to a selected building, close enough to read its signs, with the whole building in view. */
  function frame(key: string) {
    const b = anchors.get(key);
    // The gold jet and the yacht move: frame them where they are now, not at the gate or mooring they start from.
    const live = key === GOLD_JET_KEY && scene.airport && goldJetMapPose(scene.airport, goldJetLive.clock, goldJetLive.circuit);
    const sailing = key === YACHT_KEY && yachtLivePose();
    const a = live ? { ...goldJetBounds(live, scene.airport?.west), y0: TERRACE_H + live.y } : sailing ? yachtBoundsAt(sailing) : b && { ...b, ...b.whole };
    if (!a) return;
    touched.current = true;
    const h = a.y1 - a.y0;
    const dist = THREE.MathUtils.clamp(Math.max(h * 3.4, Math.max(a.w, a.d) * 5) + 3, controls.minDistance, fitDist.current * 0.45);
    const target = new THREE.Vector3(a.x, a.y0 + h * 0.42, a.z);
    const dir = viewDir();
    if (cover > 0 && dir.y > 0.2) {
      // Raise the building into the middle of the part a sheet leaves uncovered, by sliding the
      // point the camera looks at toward the viewer along the ground.
      const lift = cover * dist * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360);
      target.addScaledVector(new THREE.Vector3(dir.x, 0, dir.z).normalize(), lift / dir.y);
    }
    goto(target, dist, false, 900, dir);
  }

  // Frame every selection, wherever it was made (map, search, inspector). The docked inspector
  // resizes the canvas a moment later, so the resize handler frames it again.
  useEffect(() => {
    framing.current = selKey && anchors.has(selKey) ? selKey : null;
    if (framing.current) frame(framing.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey, anchors, cover]);

  // Entering a building: remember the view, glide in toward its headquarters, and glide back to
  // the same view on the way out.
  const office = useOffice();
  const aboard = office.phase === "entering" || office.phase === "inside";
  const riding = office.projectId === GOLD_JET_OFFICE_ID && aboard;
  const ridingYacht = office.projectId === YACHT_OFFICE_ID && aboard;
  const saved = useRef<[THREE.Vector3, THREE.Vector3] | null>(null);
  useEffect(() => {
    const { phase, projectId } = office;
    if ((phase === "entering" || phase === "inside") && projectId && !saved.current) {
      saved.current = [controls.target.clone(), camera.position.clone()];
      framing.current = null;
      const t = scene.towers.find((x) => x.projectId === projectId);
      const a = t && anchors.get(t.key);
      if (a && phase === "entering") {
        const h = a.y1 - a.y0;
        goto(new THREE.Vector3(a.x, a.y0 + h * 0.35, a.z), Math.max(h * 1.3, a.w * 2.4), false, ENTER_MS);
      }
    } else if ((phase === "leaving" || !phase) && saved.current) {
      const to = saved.current;
      saved.current = null;
      if (reduced || !phase) {
        controls.target.copy(to[0]);
        camera.position.copy(to[1]);
        anim.current = null;
      } else anim.current = { t0: performance.now(), ms: LEAVE_MS + 300, from: [controls.target.clone(), camera.position.clone()], to };
      wake(LEAVE_MS + 400);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [office.phase, office.projectId]);

  // Light and shadows sized to the whole map; zoomed in, the shadow box follows the view (steady()).
  const light = useRef<THREE.DirectionalLight>(null);
  // A camera, not a plain Object3D: lookAt turns cameras to face down -z, as the shadow camera does.
  const sunView = useMemo(() => new THREE.OrthographicCamera(), []);
  const shadowKey = useRef("");
  useEffect(() => {
    const l = light.current;
    if (!l) return;
    // A lower late-afternoon sun from the west-south-west: longer, softer shadows across the lawns.
    l.position.copy(center).add(new THREE.Vector3(-ext * 0.85, ext * 0.85, ext * 0.4));
    l.target.position.copy(center);
    three.add(l.target);
    const c = l.shadow.camera;
    c.left = -ext * 1.2;
    c.right = ext * 1.2;
    c.top = ext * 1.2;
    c.bottom = -ext * 1.2;
    c.near = 1;
    c.far = ext * 5;
    c.updateProjectionMatrix();
    // The sun's own view, to place the close-up shadow box in (see shadowBox).
    sunView.position.copy(l.position);
    sunView.lookAt(center);
    sunView.updateMatrixWorld();
    shadowKey.current = "";
    return () => {
      three.remove(l.target);
    };
  }, [center, ext, three, sunView]);

  // Three keeps the old shadow texture when the size changes; drop it so the next frame makes one.
  const quality = LEVELS[useQualityLevel()];
  const shadowSize = Math.min(phone ? 2048 : power.shadowMap, quality.shadowMap);
  const firstShadow = useRef(true);
  useEffect(() => {
    if (firstShadow.current) return void (firstShadow.current = false);
    const l = light.current;
    if (!l?.shadow.map) return;
    l.shadow.map.dispose();
    l.shadow.map = null;
    gl.shadowMap.needsUpdate = true;
    wake();
  }, [shadowSize, gl]);

  const fog = useMemo(() => new THREE.Fog("#dde2d3", 40, 120), []);
  useEffect(() => {
    three.fog = fog;
    return () => {
      three.fog = null;
    };
  }, [fog, three]);

  const lastSig = useRef("");
  const labelSig = useRef(0);
  useEffect(() => {
    labelSig.current++;
  }, [labels]);
  const nearRef = useRef<"far" | "mid" | "near">("far");
  const v = useMemo(() => new THREE.Vector3(), []);
  const ahead = useMemo(() => new THREE.Vector3(), []);
  // Last frame's label placement, so labels hold their spots while the camera moves (placeLabels).
  const lastShown = useRef<Map<string, number>>(new Map());
  const sunInverse = useMemo(() => new THREE.Matrix4(), []);

  /**
   * Keeps depth and shadows precise at this camera distance (see viewFit.ts). Riding the jet or the
   * yacht, the camera hugs a cabin far from the controls' target, so it keeps the wide defaults.
   */
  const steady = (dist: number, fogFar: number, riding: boolean) => {
    const cam = camera as THREE.PerspectiveCamera;
    const { near, far } = riding ? { near: 0.5, far: 800 } : depthRange(dist, fogFar);
    if (Math.abs(near - cam.near) > cam.near * 0.02 || Math.abs(far - cam.far) > cam.far * 0.02) {
      cam.near = near;
      cam.far = far;
      cam.updateProjectionMatrix();
    }
    const l = light.current;
    if (!l) return;
    // Cover more of the ground ahead of the target, where the view reaches, than behind it.
    ahead.copy(controls.target).sub(camera.position).setY(0);
    if (ahead.lengthSq() > 1e-6) ahead.setLength(dist * 0.6);
    ahead.add(controls.target).applyMatrix4(sunInverse.copy(sunView.matrixWorld).invert());
    const box = shadowBox(riding ? Infinity : dist, ahead, ext * 1.2, shadowSize);
    const key = `${box.left},${box.top},${box.texel}`;
    if (key === shadowKey.current) return;
    const resized = !shadowKey.current.endsWith(`,${box.texel}`);
    shadowKey.current = key;
    const c = l.shadow.camera;
    c.left = box.left;
    c.right = box.right;
    c.top = box.top;
    c.bottom = box.bottom;
    c.updateProjectionMatrix();
    // About two texels of normal offset clears acne on faces turned away from the sun without
    // lifting small shadows off the ground; it shrinks with the texels close up.
    l.shadow.normalBias = Math.min(0.03, box.texel * 2);
    // A new size redraws now, so a zoom never shows the old box stretched. A pan just moves the
    // box, and the paced shadow updates catch up: the old map still lines up with its own box.
    if (resized) gl.shadowMap.needsUpdate = true;
  };

  useFrame((state, delta) => {
    if (!reduced) time.value = state.clock.elapsedTime;
    const a = anim.current;
    if (a) {
      wake(100);
      const p = Math.min(1, (performance.now() - a.t0) / a.ms);
      // Ease in and out so long glides start and land gently.
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      controls.target.lerpVectors(a.from[0], a.to[0], e);
      camera.position.lerpVectors(a.from[1], a.to[1], e);
      if (p >= 1) anim.current = null;
    }
    // Following an agent: the view glides after it, keeping the same angle and distance.
    const followed = followedAgent(), fp = followed ? agentPositions.get(followed) : null;
    if (fp && !rideActive()) {
      wake(100);
      const k = 1 - Math.pow(0.04, Math.min(delta, 0.1));
      const dx = (fp[0] - controls.target.x) * k, dz = (fp[2] - controls.target.z) * k;
      controls.target.x += dx;
      controls.target.z += dz;
      camera.position.x += dx;
      camera.position.z += dz;
      // Close enough to see the agent: ease in to a street-level distance, keeping the angle.
      const off = camera.position.clone().sub(controls.target), len = off.length();
      if (len > FOLLOW_DIST) camera.position.copy(controls.target).addScaledVector(off, (len - (len - FOLLOW_DIST) * k) / len);
    }
    // Riding the gold jet or the yacht: the ride places the camera every frame, so the map's own controls stand aside.
    // OrbitControls eases by a fixed share per frame, so the glide after a drag lasted half as long
    // on a 120 Hz display as at 60 Hz, and dragged on when frames ran slow. Scale it to frame time.
    controls.dampingFactor = 1 - Math.pow(1 - DAMPING_60HZ, Math.min(delta, 0.1) * 60);
    if (!rideActive()) controls.update();
    const dist = camera.position.distanceTo(controls.target);
    // Haze follows the camera but stops short of the neighbourhood you zoomed into (fogRange.ts).
    // Riding the camera hugs the cabin or decks, so haze as if looking over a district, not one building.
    const haze = fogRange(rideActive() ? fitDist.current * 0.5 : dist, ext);
    fog.near = haze.near;
    fog.far = haze.far;
    steady(dist, haze.far, rideActive());
    const isNear = dist < fitDist.current * 0.4 ? "near" : dist < fitDist.current * 0.62 ? "mid" : "far";
    if (isNear !== nearRef.current) {
      nearRef.current = isNear;
      onNear(isNear);
    }

    // Re-place labels only when the view, the label set or a travelling label (the yacht's) changed.
    let moved = "";
    for (const l of labels) if (l.follow) { l.follow(l.pos); moved += `${l.pos.x.toFixed(3)},${l.pos.z.toFixed(3)},`; }
    const e = camera.matrixWorld.elements;
    const sig = `${moved}${e.map((n) => n.toFixed(3)).join(",")},${camera.projectionMatrix.elements.join(",")},${size.width},${size.height},${labelSig.current},${labelEls.current.size}`;
    if (sig === lastSig.current) return;
    lastSig.current = sig;
    const boxes = [];
    const screen = new Map<string, { x: number; y: number }>();
    for (const l of labels) {
      v.copy(l.pos).project(camera);
      if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) continue;
      const x = ((v.x + 1) / 2) * size.width;
      const y = ((1 - v.y) / 2) * size.height - (l.lift ?? 0);
      screen.set(l.id, { x, y });
      boxes.push({ id: l.id, x, top: y - l.h, bottom: y, w: l.w, priority: l.priority, alts: [-(l.h * 0.55), -(l.h + 6)], ...(l.over ? { over: { id: l.over, drop: l.lift ?? 0 } } : {}) });
    }
    const shown = placeLabels(boxes, 10, lastShown.current);
    lastShown.current = shown;
    for (const l of labels) {
      const el = labelEls.current.get(l.id);
      if (!el) continue;
      const s = screen.get(l.id);
      const dy = shown.get(l.id);
      if (!s || dy === undefined) {
        el.style.visibility = "hidden";
        continue;
      }
      el.style.visibility = "visible";
      el.style.transform = `translate(${Math.round(s.x - l.w / 2)}px, ${Math.round(s.y + dy - l.h)}px)`;
      el.style.setProperty("--stem", `${Math.max(0, -dy)}px`);
      // A label with a tooltip (the "agents inside" marker) keeps it inside the map: below the label
      // near the top edge, and nudged in from the sides.
      if (l.lift !== undefined) {
        const top = s.y + dy - l.h, half = Math.min(130, size.width / 2 - 8);
        el.toggleAttribute("data-tip-below", top < 190);
        el.style.setProperty("--tip-x", `${Math.round(THREE.MathUtils.clamp(s.x, half + 8, size.width - half - 8) - s.x)}px`);
      }
    }
  });

  // Focus mode fades everything outside the terraces in focus; the shader reads these rectangles.
  const focusTarget = net.focusSet ? 1 : 0;
  useEffect(() => {
    const ts = net.focusSet ? scene.terraces.filter((t) => net.focusSet!.has(t.id)).slice(0, FOCUS_MAX) : [];
    ts.forEach((t, i) => focusRects.value[i].set(t.x - 0.2, t.z - 0.2, t.x + t.w + 0.2, t.z + t.d + 0.2));
    if (ts.length) focusCount.value = ts.length;
  }, [net.focusSet, scene]);
  useEffect(() => () => void (focusLevel.value = 0), []);
  useFrame((_, delta) => {
    const f = focusLevel.value;
    if (f === focusTarget) return;
    wake(100);
    focusLevel.value = reduced ? focusTarget : THREE.MathUtils.clamp(f + Math.sign(focusTarget - f) * delta * 3.5, 0, 1);
  });

  const netLinks = useMemo<NetLink[]>(() => {
    const at = (k: string) => {
      const a = anchors.get(k)!;
      return new THREE.Vector3(a.x, a.y1 + 0.04, a.z);
    };
    // Highest headquarters roof near the straight line between the ends, for the arc to clear.
    const clearance = (p: THREE.Vector3, q: THREE.Vector3) => {
      let h = 0;
      const seg = new THREE.Line3(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(q.x, 0, q.z));
      const c = new THREE.Vector3();
      for (const t of scene.towers) {
        const o = new THREE.Vector3(t.x, 0, t.z);
        if (o.distanceTo(seg.start) < 0.1 || o.distanceTo(seg.end) < 0.1) continue;
        seg.closestPointToPoint(o, true, c);
        if (c.distanceTo(o) < t.size * 0.8) h = Math.max(h, towerTop(t) + 0.6);
      }
      return Math.round(h * 100) / 100;
    };
    return net.shown.map(({ l, level }) => {
      const from = at(l.a);
      const to = at(l.b);
      return { id: l.id, type: l.type, status: l.status, from, to, clear: clearance(from, to), level, flow: l.directed && l.status === "active" && level !== "dim" };
    });
  }, [net, anchors, scene]);

  // Frame both ends of a selected connection.
  useEffect(() => {
    const l = net.picked;
    const a = l && anchors.get(l.a);
    const b = l && anchors.get(l.b);
    if (!a || !b) return;
    framing.current = null;
    touched.current = true;
    const span = Math.hypot(a.x - b.x, a.z - b.z);
    const dist = THREE.MathUtils.clamp(span * 1.7 + Math.max(a.y1, b.y1) * 2, controls.minDistance, fitDist.current * 0.8);
    goto(new THREE.Vector3((a.x + b.x) / 2, TERRACE_H + 0.5, (a.z + b.z) / 2), dist, false, 900);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [net.picked?.id]);

  // The plaza's gold paths lead only to buildings whose projects run automations.
  const plazaProjects = plaza?.automationProjects;
  const plazaPaths = useMemo(() => (scene.plaza?.paths ?? []).filter((q) => plazaProjects?.has(q.projectId)), [scene.plaza, plazaProjects]);
  // Let the core city draw before mounting expanded districts and decorative simulations.
  const [detailsReady, setDetailsReady] = useState(false);
  const detailFrame = useRef(0);
  useFrame(() => {
    if (detailsReady || detailFrame.current) return;
    detailFrame.current = requestAnimationFrame(() => setDetailsReady(true));
  });
  useEffect(() => () => cancelAnimationFrame(detailFrame.current), []);
  const safeFlight=useMemo(()=>flightClearance(scene),[scene]);
  // An open building's outline hugs its office, not the shell that was cut away.
  const hl = (key: string | null): OutlineBox | undefined => {
    // The gold jet's outline rides with the jet (see Outline's `track`) instead of staying at its gate.
    if (key === GOLD_JET_KEY && scene.airport) return goldJetOutline(scene.airport);
    // The yacht's outline sails with her too.
    if (key === YACHT_KEY) return yachtOutline();
    const a = key ? anchors.get(key) : undefined;
    if (a?.project && OPERATIONS_DISTRICTS.has(a.project) && key && !insideOpen.has(key)) return undefined;
    return a && key && insideOpen.has(key) ? { ...a, y1: insideRoof(buildingsOf(scene.towers, fullCatalog.projects, fullCatalog.agents).get(key)) } : a && { ...a, ...a.whole };
  };
  const terraceOf = (id?: string) => (id ? districtRect(scene, id) : undefined);
  return (
    <>
      <Sky mode={lightMode} reduced={reduced} m={m} sun={light} fog={fog} />
      <MapRenderer />
      {detailsReady && <Traffic scene={scene} g={g} m={m} moving={!reduced} />}
      {detailsReady && traffic && <Vehicles scene={scene} g={g} m={m} moving={!reduced} />}
      <directionalLight ref={light} castShadow intensity={2.85} color="#ffdcaa" shadow-mapSize={[shadowSize, shadowSize]} shadow-bias={-0.0004} />
      <Terrain scene={scene} g={g} m={m} onTerrace={terracePick} />
      <Bridges scene={scene} g={g} m={m} />
      {detailsReady && <><StationFerrisWheel plaza={scene.stationPlaza} reduced={reduced} /><StationPlaza plan={scene.stationPlaza} g={g} m={m} night={lightMode==="night"}/></>}
      <VenueBridge scene={scene} g={g} m={m} clearRoads={galleriaDrives}/>
      {detailsReady && <DistrictLife scene={scene} g={g} m={m} moving={!reduced&&traffic&&office.phase===null}/>}
      {detailsReady && <FinancialDistrict ghost={!!inside && OPEN_CENTERS} plan={scene.financial} junctions={financialJunctionSpans} g={g} m={m} night={lightMode==="night"} pick={kioskPick} moving={!reduced}/>}
      {detailsReady && <CommunityRail stationOpen={!!inside && OPEN_CENTERS} businessHq={scene.businessHq} aiEngineering={scene.aiEngineering} plan={scene.communityRail} travel={travel} community={scene.community} financial={scene.financial} roads={railRoads} clearRoads={galleriaDrives} keepClear={railKeepClear} land={scene.land} walks={railWalks} bothSides={harbourStop} g={g} m={m} pick={kioskPick} moving={drawing&&!reduced&&traffic} night={lightMode==="night"}/>}
      {detailsReady && namedAgents && <NamedAgents plan={namedAgents} places={city?.places} routes={city?.routes} open={insideOpen} moving={!reduced} drawing={drawing} roofMarked={roofMarked} />}
      {/* Inside on (Nov 28): the two Centers give way to their own interiors at map scale (CenterCutaways); the tunnel x-ray stays. */}
      {detailsReady && !(inside && OPEN_CENTERS) && <BusinessHq plan={scene.businessHq} night={lightMode==="night"} pick={kioskPick}/>}
      {detailsReady && !(inside && OPEN_CENTERS) && <BohWaterfront plan={scene.businessHq} g={g} m={m} night={lightMode==="night"} pick={kioskPick}/>}
      {detailsReady && <InnovationCenter plan={scene.innovationCenter} g={g} m={m} night={lightMode==="night"} pick={kioskPick}/>}
      {detailsReady && <AiEngineeringCenter plan={scene.aiEngineering} g={g} m={m} night={lightMode==="night"} inside={!!inside} hidden={!!inside && OPEN_CENTERS} pick={kioskPick}/>}
      {detailsReady && OPEN_CENTERS && <CenterCutaways on={!!inside} boh={scene.businessHq} ai={scene.aiEngineering} station={businessStop} agency={scene.agency} mall={scene.mall} galleria={scene.galleria} stadium={scene.stadium} financial={scene.financial} agents={fullCatalog.agents} base={TERRACE_H} nearDist={insideCaps.nearDist} g={g} m={m} night={lightMode==="night"} pick={kioskPick}/>}
      {detailsReady && <Dealership night={lightMode==="night"} traffic={traffic} reduced={reduced} plan={scene.dealership} g={g} m={m} pick={kioskPick.of([DEALERSHIP_KEY])}/>}
      {detailsReady && <Freight plan={scene.freight} g={g} m={m} moving={!reduced&&traffic} visible={traffic}/>}
      {detailsReady && <StreetLights scene={scene} g={g} m={m} night={lightMode==="night"}/>}
      {detailsReady && <MarketingAgency building={!(inside && OPEN_CENTERS)} night={lightMode==="night"} plan={scene.agency} g={g} m={m} pick={kioskPick.of([AGENCY_KEY])}/>}
      {detailsReady && <CreativeCampus night={lightMode==="night"} plan={scene.campus} g={g} m={m} pick={kioskPick.of([CAMPUS_KEY])}/>}
      {detailsReady && harbourPlan && <TransitGateway plan={harbourPlan.gateway} g={g} m={m} pick={kioskPick} night={lightMode==="night"}/>}
      {detailsReady && <AtlasYacht berth={berth} marina={marina} travel={travel} night={lightMode==="night"} g={g} m={m} pick={kioskPick.of([YACHT_KEY])} moving={!reduced&&traffic&&(office.phase===null||ridingYacht)} exclusion={scene.pedestrianExclusion}/>}
      {detailsReady && ridingYacht && <Suspense fallback={null}><YachtRide night={lightMode==="night"} controls={controls} city={{ x: center.x, z: center.z }} /></Suspense>}
      {detailsReady && <Stadium building={!(inside && OPEN_CENTERS)} night={lightMode==="night"} plan={scene.stadium} site={scene.stadiumSite} g={g} m={m} pick={kioskPick.of([STADIUM_KEY])}/>}
      {detailsReady && <CommunityCafe plan={scene.cafe} g={g} m={m} pick={kioskPick} night={lightMode==="night"} inside={inside}/>}
      {detailsReady && plaza && <AutomationPlaza plan={scene.plaza} night={lightMode==="night"} g={g} m={m} pick={kioskPick.of([PLAZA_KEY])} view={plaza.view} effects={plaza.effects} paths={plazaPaths} reduced={reduced}/>}
      {detailsReady && <Commons plan={scene.commons} night={lightMode==="night"} g={g} m={m} pick={kioskPick.of([COMMONS_KEY])}/>}
      {detailsReady && <Mall building={!(inside && OPEN_CENTERS)} night={lightMode==="night"} plan={scene.mall} g={g} m={m} pick={kioskPick.of([MALL_KEY])}/>}
      {detailsReady && <Galleria building={!(inside && OPEN_CENTERS)} night={lightMode==="night"} plan={scene.galleria} g={g} m={m} pick={kioskPick.of([GALLERIA_KEY])}/>}
      {detailsReady && <GalleriaLife scene={scene} plan={galleriaLife} g={g} m={m} night={lightMode==="night"} moving={!reduced&&traffic&&office.phase===null}/>}
      {detailsReady && riding && scene.airport && <Suspense fallback={null}><GoldJetRide plan={scene.airport} night={lightMode==="night"} controls={controls} /></Suspense>}
      {detailsReady && <Airport night={lightMode==="night"} flightAltitude={safeFlight.altitude} obstacles={safeFlight.obstacles} bounds={scene.bounds} plan={scene.airport} g={g} m={m} moving={!reduced&&traffic} pick={kioskPick.of([AIRPORT_KEY,GOLD_JET_KEY])} />}
      {detailsReady && <Landscape scene={scene} g={g} m={m} night={lightMode==="night"} />}
      <Houses houses={scene.houses} g={g} m={m} pick={pick} />
      <Kiosks kiosks={scene.kiosks.filter((k) => !isCommerceAnnex(k))} g={g} m={m} pick={kioskPick} night={lightMode==="night"} />
      <CommerceAnnexes kiosks={scene.kiosks.filter(isCommerceAnnex)} tower={scene.towers.find((t) => isCommerceTower(t.projectId))} base={TERRACE_H + ANNEX.plinthH} g={g} pick={kioskPick} night={lightMode === "night"} />
      <Towers towers={drawnTowerModels} strays={scene.strays} health={health} g={g} m={m} pick={pick} />
      {drawnTowerModels.filter((t) => t.identity.landmark).map((t) => <WholeBuildingGlow key={t.key} state={activity.get(t.key) ?? "idle"} reduced={reduced}><AtlasHq tower={t} base={FLOOR_BASE} g={g} m={m} pick={pick.of([t.key])} night={lightMode === "night"} /></WholeBuildingGlow>)}
      {scene.towers.filter((t) => isRibbonTower(t.projectId)).map((t) => <WholeBuildingGlow key={t.key} state={activity.get(t.key) ?? "idle"} reduced={reduced}><RibbonTower tower={t} base={FLOOR_BASE} g={g} m={m} pick={pick.of([t.key])} night={lightMode === "night"} /></WholeBuildingGlow>)}
      {scene.towers.filter((t) => isCommerceTower(t.projectId)).map((t) => <WholeBuildingGlow key={t.key} state={activity.get(t.key) ?? "idle"} reduced={reduced}><CommerceTower tower={t} base={TERRACE_H + COMMERCE_FLOOR} g={g} m={m} pick={pick.of([t.key])} night={lightMode === "night"} /></WholeBuildingGlow>)}
      {scene.towers.filter((t) => isGithubTower(t.projectId)).map((t) => <WholeBuildingGlow key={t.key} state={activity.get(t.key) ?? "idle"} reduced={reduced}><GithubTower tower={t} annex={scene.githubAnnex} base={FLOOR_BASE} g={g} m={m} pick={pick.of([t.key])} night={lightMode === "night"} /></WholeBuildingGlow>)}
      {scene.towers.filter((t) => isIntelligenceHub(t.projectId)).map((t) => <WholeBuildingGlow key={t.key} state={activity.get(t.key) ?? "idle"} reduced={reduced}><IntelligenceHub tower={t} base={FLOOR_BASE} g={g} m={m} pick={pick.of([t.key])} night={lightMode === "night"} /></WholeBuildingGlow>)}
      {scene.towers.filter((t) => isPortfolioSite(t.projectId)).map((t) => <WholeBuildingGlow key={t.key} state={activity.get(t.key) ?? "idle"} reduced={reduced}><PortfolioSite tower={t} base={FLOOR_BASE} g={g} m={m} pick={pick.of([t.key])} night={lightMode === "night"} /></WholeBuildingGlow>)}
      {scene.towers.filter((t) => isSocLab(t.projectId)).map((t) => <WholeBuildingGlow key={t.key} state={activity.get(t.key) ?? "idle"} reduced={reduced}><SocLab tower={t} base={FLOOR_BASE} g={g} m={m} pick={pick.of([t.key])} night={lightMode === "night"} /></WholeBuildingGlow>)}
      <InsideView on={inside} towers={drawnTowerModels} offices={insideOffices} limits={insideCaps} reduced={reduced} night={lightMode === "night"} selected={selKey} onOpen={onInsideOpen} />
      <ActivityGlow towers={drawnTowerModels} houses={scene.houses} states={activity} g={g} m={m} reduced={reduced} />
      <Outline a={hl(hover !== selKey ? hover : null)} color="#fff6d8" />
      <Outline a={hl(selKey)} color="#c9a35a" ring />
      {net.picked && <Outline a={hl(net.picked.a)} color="#c9a35a" />}
      {net.picked && <Outline a={hl(net.picked.b)} color="#c9a35a" />}
      {netLinks.length > 0 && <Network links={netLinks} hover={hoverLink} moving={linksMoving && !reduced} onHover={onLinkHover} onPick={onLinkPick} />}
      <TerraceGlow t={terraceOf(selectedDistrict)} strong />
      {hoverDistrict !== selectedDistrict && <TerraceGlow t={terraceOf(hoverDistrict)} />}
    </>
  );
}

/** A slightly larger back-faced shell behind a building, which reads as an outline. */
const BOX_EDGES = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));

/** An outline box; `track` moves and turns it every frame for something that travels (the gold jet). */
type OutlineBox = { x: number; z: number; y0: number; y1: number; w: number; d: number; track?: (g: THREE.Object3D) => void };

/** The gold jet's box in its own frame, carried each frame to where the jet is, turned to its heading. */
function goldJetOutline(airport: { x: number; z: number; west?: boolean }): OutlineBox {
  const B = GOLD_JET_BOX;
  return {
    x: airport.west ? -B.x : B.x, z: B.z, y0: 0, y1: B.h, w: B.w, d: B.d,
    track: (g) => {
      const p = goldJetMapPose(airport, goldJetLive.clock, goldJetLive.circuit);
      g.position.set(p.x, TERRACE_H + 0.06 + p.y, p.z);
      g.rotation.set(0, p.yaw, 0);
      // Hidden while it is off the loop, and while you ride inside it.
      g.visible = p.visible && !goldJetRide.active;
    },
  };
}

/** The yacht's box in her own frame (bow +x), carried each frame to where she is on her cruise, turned to her heading. */
function yachtOutline(): OutlineBox {
  const B = YACHT_BOX;
  return {
    x: 0, z: 0, y0: WATER_Y, y1: WATER_Y + B.h, w: B.w, d: B.d,
    track: (g) => {
      const p = yachtLivePose();
      if (p) { g.position.set(p.x, 0, p.z); g.rotation.set(0, p.yaw, 0); }
      // Hidden while you ride inside her.
      g.visible = !!p && !yachtRide.active;
    },
  };
}

function Outline({ a, color, ring }: { a?: OutlineBox; color: string; ring?: boolean }) {
  const ringRef = useRef<THREE.Mesh>(null);
  const groupRef = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (a?.track && groupRef.current) a.track(groupRef.current);
    const r = ringRef.current;
    if (!r) return;
    const t = (clock.elapsedTime % 1.8) / 1.8;
    r.scale.setScalar(0.85 + t * 0.45);
    (r.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - t);
  });
  if (!a) return null;
  const pad = 0.12;
  return (
    // A tracked outline moves its own group each frame; any other is drawn in place (and a reused group is put back).
    <group ref={groupRef} {...(a.track ? {} : { position: [0, 0, 0] as const, rotation: [0, 0, 0] as const, visible: true })}>
      {/* Crisp edges rather than a solid silhouette, so the facade stays visible. */}
      <lineSegments position={[a.x, (a.y0 + a.y1) / 2, a.z]} scale={[a.w + pad, a.y1 - a.y0 + pad, a.d + pad]} geometry={BOX_EDGES} raycast={() => null}>
        <lineBasicMaterial color={color} />
      </lineSegments>
      <mesh position={[a.x, (a.y0 + a.y1) / 2, a.z]} scale={[a.w + pad * 2, a.y1 - a.y0 + pad * 2, a.d + pad * 2]} raycast={() => null}>
        <boxGeometry />
        {/* A faint glaze; kept light so the building's signs and details stay readable. */}
        <meshBasicMaterial color={color} transparent opacity={ring ? 0.05 : 0.1} depthWrite={false} />
      </mesh>
      {ring && (
        <mesh ref={ringRef} position={[a.x, a.y0 + 0.05, a.z]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <ringGeometry args={[Math.max(a.w, a.d) * 0.75, Math.max(a.w, a.d) * 0.75 + 0.08, 48]} />
          <meshBasicMaterial color="#c9a35a" transparent depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

/** A warm rim around a terrace when its project is hovered or selected. */
function TerraceGlow({ t, strong }: { t?: { x: number; z: number; w: number; d: number }; strong?: boolean }) {
  if (!t) return null;
  const y = TERRACE_H + 0.035;
  const k = 0.07;
  const bars: [number, number, number, number][] = [
    [t.x + t.w / 2, t.z, t.w, k],
    [t.x + t.w / 2, t.z + t.d, t.w, k],
    [t.x, t.z + t.d / 2, k, t.d],
    [t.x + t.w, t.z + t.d / 2, k, t.d],
  ];
  return (
    <group>
      {bars.map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, y, z]} raycast={() => null}>
          <boxGeometry args={[w, 0.03, d]} />
          <meshBasicMaterial color={strong ? "#e2c27a" : "#fff3cf"} transparent opacity={strong ? 1 : 0.8} />
        </mesh>
      ))}
    </group>
  );
}

export default Map3D;
