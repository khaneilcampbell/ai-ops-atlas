import { InstancePool } from "./instancePool";
import { type PlazaView } from "./AutomationPlaza";
import { PLAZA, PLAZA_KEY, PLAZA_NAME } from "./plazaPlan";
import { CAFE, CAFE_KEY, CAFE_NAME } from "./cafePlan";
import { publishCafePlan } from "./cafeVisits";
import type { PlazaEffects } from "../../plaza/usePlaza";
import { COMMONS_KEY, COMMONS_NAME } from "./commonsPlan";
import { marinaSite } from "./marinaPlan";
import { YACHT_KEY, YACHT_NAME, YACHT_OFFICE_ID, yachtBerth, yachtBounds } from "./yachtPlan";
import { yachtLivePose } from "./yachtRidePlan";
import { mapLabelVisible } from "../mapPresentation";
import { groupLabels } from "./groupLabels";
import { ATLAS_STATION_KEY, COMMUNITY } from "./hillsCommunityPlan";
import { FINANCIAL_PARK_KEY, financialKey } from "./financialPlan";
import { AIRPORT_BUILDINGS, airportBuildingKey } from "./airportBuildings";
import { DEALERSHIP_KEY } from "./dealershipPlan";
import { BOH_KEY, BOH_NAME, CLEARED_FOR_BOH, SUPPLIER_HUB_KEY, SUPPLIER_HUB_NAME, businessHqFootprints } from "./businessHqPlan";
import { AIENG_KEY, AIENG_NAME, CAMPUS_BUILDINGS, CLEARED_FOR_AIENG, aiEngFootprint } from "./aiEngineeringPlan";
import { hostOf } from "../../modules/workspace";
import { STADIUM_KEY } from "./Stadium";
import { STADIUM_NAME } from "./stadiumPlan";
import { stadiumCrown } from "./stadiumGeometry";
import { AGENCY, AGENCY_KEY, AGENCY_NAME } from "./marketingAgencyPlan";
import { currentBuildingName } from "../../modules/names";
import { MALL, MALL_KEY } from "./mallPlan";
import { GALLERIA_KEY, GALLERIA_NAME } from "./galleriaPlan";
import { AIRPORT_KEY, airportPoint, AIRPORT_LAYOUT } from "./airport";
import { GOLD_JET_OFFICE_ID } from "./goldJetIds";
import { TRAIN_OFFICE_ID } from "./trainRide";
import { TOOL_OFFICE_TOP } from "./toolBrand";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useFlag } from "../../lib/flags";
import { LEVELS, resetGovernor, useQualityLevel } from "../../lib/governor";
import { residentsLabel } from "../../catalog/roles";
import type { Status } from "../../catalog/types";
import type { Health, Verified } from "../../lib/derive";
import { type LightMode } from "./living";
import { statusLabel } from "../../components/bits";
import { OPERATIONS_DISTRICTS, groupLabelAnchor, type Layout } from "../mapLayout";
import { measure, SANS, wrap } from "../mapText";
import type { ConnectionStatus } from "../../lib/connections";
import type { ConnectionType } from "../../catalog/types";
import { type NetLink } from "./network";
import { COMMAND_CENTER_KEY, drawnElsewhere } from "./commandCenterMove";
import { towerTop, type Pick, type PickHandlerSet } from "./models";
import { TERRACE_H, type Tower } from "./scene";
import type { AgentJob } from "../../catalog/agentJobs";
import { planAgentCommutes } from "./agentCommutes";
import { planNamedAgents } from "./namedAgentPlan";
import { CityRoutes, planCityPlaces } from "./routinePlaces";
import { viewOffice } from "./agentFollow";
import { busiestFloor, insideNow, occupancySignature, officeBuildingOf, type InsideAgent } from "./occupancy";
import { occupancyMarker, useTick, type MarkerFace } from "./OccupancyMarker";
import { routineOverride, useRoutines } from "../../routine/useRoutineOps";
import { buildingDisplayName } from "../../modules/names";
import { catalog as fullCatalog } from "../../catalog";
import { mapScene } from "./mapScene";
import { ISC_KEY, ISC_NAME, iscFootprint } from "./innovationCenterPlan";
import { useOffice } from "../office/store";
import { useBuildingActivity } from "../office/activity";
import { useIncidentLights } from "./incidentLights";
import { withIncidents } from "../../intelligenceCore/smartBuilding";
import { PHONE_QUERY, useMedia } from "../../lib/media";
import { useOnBattery, usePageVisible, usePowerMode, usePowerProfile } from "../../lib/power";
import { insideRoof } from "./InsideView";
import { buildingsOf } from "../../buildings/buildingDefinition";
import { setMapBuildings, useInsideFloors } from "../../buildings/insideFloors";
import { insideLimits } from "./inside";
import { useInsideOffices } from "./useInsideOffices";
import { FramePacer } from "./pacer";
import { MapGuard } from "./MapGuard";
import { buildingPlaque, PLANNED, PLAQUE, type LabelSpec, type PlaqueMark } from "./plaques";
import { anchorsOf } from "./anchors";
import { FOV, World } from "./World";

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

const STATUS_DOT: Record<Status, string> = { active: "#7fbf7a", idle: "#a9b4a0", paused: "#c4b07c", attention: "#e2b55a", retired: "#7d857a" };

const selOf = (key: string): Sel => {
  const i = key.indexOf(":");
  return { kind: key.slice(0, i) as Sel["kind"], id: key.slice(i + 1) };
};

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
  const drawing = props.active !== false && visible && (officePhase !== "inside" || officeId === GOLD_JET_OFFICE_ID || officeId === YACHT_OFFICE_ID || officeId === TRAIN_OFFICE_ID);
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

export default Map3D;

export { anchorsOf };
