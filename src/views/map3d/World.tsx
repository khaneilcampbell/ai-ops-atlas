// The 3D city scene inside the map canvas: camera rig, buildings, agents, links. Moved out of Map3D.tsx.
import { StationFerrisWheel } from "./StationFerrisWheel";
import { StationPlaza } from "./StationPlaza";
import Commons from "./Commons";
import AutomationPlaza from "./AutomationPlaza";
import { PLAZA_KEY } from "./plazaPlan";
import CommunityCafe from "./CommunityCafe";
import { COMMONS_KEY } from "./commonsPlan";
import { marinaFootprint, marinaSite } from "./marinaPlan";
import { planHarbourPlatform } from "./harbourPlatform";
import { TransitGateway } from "./TransitGatewayBuilding";
import { YACHT_KEY, YACHT_OFFICE_ID, yachtBerth, yachtFootprint } from "./yachtPlan";
import { yachtBoundsAt, yachtLivePose } from "./yachtRidePlan";
import { riding as rideActive } from "./yachtRide";
import { TRAIN_OFFICE_ID } from "./trainRide";
import { travelPlan } from "./travelLoops";
import { AtlasYacht } from "./AtlasYacht";
import { mapZoomLimits } from "./mapViewport";
import { flightClearance } from "./flightClearance";
import { DistrictLife } from "./DistrictLife";
import { StreetLights } from "./StreetLights";
import { CommunityRail } from "./HillsCommunity";
import { FinancialDistrict } from "./FinancialDistrict";
import { FINANCIAL } from "./financialPlan";
import { financialJunctions } from "./junctions";
import { Dealership } from "./Dealership";
import { DEALERSHIP_KEY } from "./dealershipPlan";
import { BohWaterfront, BusinessHq } from "./BusinessHq";
import { AiEngineeringCenter } from "./AiEngineeringCenter";
import { BUSINESS_STATION_KEY } from "./businessStationPlan";
import { VenueBridge } from "./VenueBridge";
import { Freight } from "./FreightModel";
import { Stadium, STADIUM_KEY } from "./Stadium";
import { MarketingAgency } from "./MarketingAgency";
import { AGENCY_KEY } from "./marketingAgencyPlan";
import { Mall } from "./Mall";
import { MALL_KEY } from "./mallPlan";
import { GalleriaLife } from "./GalleriaLife";
import { planGalleriaLife } from "./galleriaLifePlan";
import { Galleria } from "./Galleria";
import { GALLERIA_KEY } from "./galleriaPlan";
import { Airport } from "./LogisticsAirport";
import { AIRPORT_KEY } from "./airport";
import { GOLD_JET_KEY, goldJetBounds, goldJetLive, goldJetMapPose } from "./goldJetPlan";
import { GOLD_JET_OFFICE_ID } from "./goldJetIds";
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LEVELS, useQualityLevel } from "../../lib/governor";
import { MapControls } from "three/examples/jsm/controls/MapControls.js";
import type { Health } from "../../lib/derive";
import { fogRange } from "./fogRange";
import { depthRange, shadowBox } from "./viewFit";
import { MapRenderer, Sky, Traffic, Vehicles, type LightMode } from "./living";
import { OPERATIONS_DISTRICTS, placeLabels } from "../mapLayout";
import { focus as focusLevel, focusCount, focusRects, FOCUS_MAX, time } from "./materials";
import { Network, type NetLink } from "./network";
import { AtlasHq } from "./AtlasHq";
import { drawnElsewhere } from "./commandCenterMove";
import { RibbonTower } from "./RibbonTower";
import { isRibbonTower } from "./ribbonTowerPlan";
import { CommerceTower } from "./CommerceTower";
import { CommerceAnnexes } from "./CommerceAnnexes";
import { ANNEX, isCommerceAnnex } from "./commerceAnnexPlan";
import { COMMERCE_FLOOR, isCommerceTower } from "./commerceTowerPlan";
import { GithubTower } from "./GithubTower";
import { isGithubTower } from "./githubTowerPlan";
import { districtRect } from "./buildingExtent";
import { IntelligenceHub } from "./IntelligenceHub";
import { isIntelligenceHub } from "./intelligenceHubPlan";
import { PortfolioSite } from "./PortfolioSite";
import { isPortfolioSite } from "./portfolioSitePlan";
import { SocLab } from "./SocLab";
import { isSocLab } from "./socLabPlan";
import { FLOOR_BASE, Bridges, Houses, Kiosks, Landscape, Terrain, Towers, towerTop, useGeometries, useMaterials, type Pick, type PickHandlerSet } from "./models";
import { TERRACE_H, WATER_Y, type Scene3D } from "./scene";
import { type NamedAgentPlan } from "./namedAgentPlan";
import { NamedAgents } from "./NamedAgents";
import { CityRoutes, type CityPlaces } from "./routinePlaces";
import { agentPositions, followedAgent, setFollowedAgent } from "./agentFollow";
import { catalog as fullCatalog } from "../../catalog";
import { InnovationCenter } from "./InnovationCenter";
import { CenterCutaways } from "./CenterCutaways";
import { OPEN_CENTERS } from "./inside";
import { ENTER_MS, LEAVE_MS, useOffice } from "../office/store";
import { type Illumination } from "../office/activity";
import { ActivityGlow, WholeBuildingGlow } from "./activity";
import { wake, type PowerProfile } from "../../lib/power";
import { InsideView, insideRoof, type InsideOffice } from "./InsideView";
import { buildingsOf } from "../../buildings/buildingDefinition";
import { type InsideLimits } from "./inside";
import { type LabelSpec } from "./plaques";
import { getNavigationPrefs, speedFactor } from "../../lib/navigation";
import { HeldKeys, isStill, keyStep, navKeyOf } from "./keys";
import { clampRig, groundAt, likelyMacTrackpad, orbitRig, panRig, twistStep, twistToAzimuth, WheelClassifier, wheelIntent, zoomRigAt } from "./trackpad";
import type { Map3DApi, MapLink, PlazaProps } from "./Map3D";
import { anchorsOf } from "./anchors";
import { goldJetOutline, Outline, TerraceGlow, yachtOutline, type OutlineBox } from "./outlines";

/** The gold jet cabin you ride in, loaded only when you enter the aircraft. */
export const GoldJetRide = lazy(() => import("../office/GoldJetRide"));
/** The yacht's decks you ride on, loaded only when you enter the yacht. */
export const YachtRide = lazy(() => import("../office/YachtRide"));
export const TrainRide = lazy(() => import("../office/TrainRide"));

// Camera looks down from +x+z, matching the isometric map, at a miniature-photography angle.
const ELEVATION = (42 * Math.PI) / 180;
const DIR = new THREE.Vector3(Math.cos(ELEVATION) * Math.SQRT1_2, Math.sin(ELEVATION), Math.cos(ELEVATION) * Math.SQRT1_2);
const DIR_UPRIGHT = new THREE.Vector3(0, Math.sin(ELEVATION), Math.cos(ELEVATION));
export const FOV = 30;
/** Share of the remaining camera glide OrbitControls removes per frame at 60 Hz; scaled to the real frame time each frame. */
const DAMPING_60HZ = 0.14;
/**
 * Portrait views keep this width-to-height ratio's horizontal angle, so a change in height (Safari's
 * toolbar, the keyboard, a strip below the map) shows a little more or less sky and sea instead of
 * zooming the whole map in or out.
 */
const PORTRAIT_ASPECT = 0.75;

/** How far the camera sits from an agent it follows (world units). */
const FOLLOW_DIST = 9;

export function World({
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
    for(const a of anchors.values())for(const x of [a.x-a.w/2,a.x+a.w/2])for(const z of [a.z-a.d/2,a.z+a.d/2])corners.push(new THREE.Vector3(x,a.y1+.3,z));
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
  const ridingTrain = office.projectId === TRAIN_OFFICE_ID && aboard;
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
      {detailsReady && harbourPlan && <TransitGateway plan={harbourPlan.gateway} g={g} m={m} pick={kioskPick} night={lightMode==="night"}/>}
      {detailsReady && <AtlasYacht berth={berth} marina={marina} travel={travel} night={lightMode==="night"} g={g} m={m} pick={kioskPick.of([YACHT_KEY])} moving={!reduced&&traffic&&(office.phase===null||ridingYacht)} exclusion={scene.pedestrianExclusion}/>}
      {detailsReady && ridingTrain && <Suspense fallback={null}><TrainRide night={lightMode==="night"} controls={controls} /></Suspense>}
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
