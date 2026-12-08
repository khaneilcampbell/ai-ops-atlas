import { catalog as fullCatalog } from "../catalog";
import { LEAVE_INSIDE_EVENT, VIEW_OFFICE_EVENT, agentPositions, setFollowedAgent, type ViewOfficeDetail } from "./map3d/agentFollow";
import { mapBuildings, pickFloor, setInsideShown } from "../buildings/insideFloors";
import { busiestOffice } from "../buildings/buildingDefinition";
import { districtHeadings } from "./mapPresentation";
import { toolBrand } from "./map3d/toolBrand";
import { projectRepositories } from "../catalog/projects";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { directoryItems, isAiAgent, residentsLabel } from "../catalog/roles";
import { agentJobs } from "../catalog/agentJobs";
import { usePresenceAssignments } from "../catalog/agentPresence";
import { CONNECTION_TYPES, type ConnectionType } from "../catalog/types";
import { ConnectionPanel } from "../components/ConnectionPanel";
import { DetailPanel } from "../components/DetailPanel";
import { Icon } from "../components/Icon";
import { statusLabel } from "../components/bits";
import { MapSelect } from "../components/MapSelect";
import { usePlazaEffects, usePlazaSnapshot } from "../plaza/usePlaza";
import { plazaSummary, signText } from "../plaza/plazaState";
import { n8nWorkflowIds } from "../n8n/runs";
import { PLAZA_KEY } from "./map3d/plazaPlan";
import type { PlazaProps } from "./map3d/Map3D";
import type { LightMode } from "./map3d/living";
import { buildConnections, liveLandmarkConnections, flowConnections, CONNECTION_LABEL, CONNECTION_STATUS_LABEL, endpointKey, projectOfEndpoint } from "../lib/connections";
import { useRuntimes } from "./office/activity";
import { effectiveLastRun, overallHealth, repoData, repoHealth, verifiedState } from "../lib/derive";
import { LENS_INFO, LENS_TYPES, lensLinks, lensNeeds3d, MAP_LENSES, type MapLens } from "../lib/lenses";
import { load, save } from "../lib/storage";
import { FLY_TO_BUSIEST, loadInside, saveInside } from "./map3d/inside";
import { buildingDisplayName } from "../modules/names";
import { relative } from "../lib/time";
import { useReducedMotion } from "../lib/motion";
import { useCityLife } from "../lifestyle/citySettings";
import { PHONE_QUERY, useMedia } from "../lib/media";
import { useAtlas } from "../state";
import { landmarkMarksOf, useLiveLandmarks } from "./map3d/landmarkMarks";
import { TH, iso, layoutMap, keepRemovedLots, OPERATIONS_DISTRICTS, placeLabels, treeSpots, type District, type GroupBy, type LabelBox, type Walk } from "./mapLayout";
import type { Map3DApi, MapLink } from "./map3d/Map3D";
import { ControlsHelp } from "./map3d/ControlsHelp";
import { webglAvailable } from "./map3d/webgl";
import { selectCityAgent, setCityAgentsPanel, useCityAgents } from "./map3d/cityAgentsStore";
import { rosterAgents } from "./map3d/cityRoster";
import { identityFor } from "../registry/identity";
import { leaveBuilding, useOffice } from "./office/store";
import { AGENCY_OFFICE_ID } from "./office/agencyInteriorPlan";
import { BOH_OFFICE_ID } from "./office/businessHqInteriorPlan";
import { STATION_OFFICE_ID } from "./office/stationInteriorPlan";
import { ISC_OFFICE_ID } from "./map3d/innovationCenterPlan";
import { AIENG_KEY, AIENG_NAME, campusOf } from "./map3d/aiEngineeringPlan";
import { WORKSPACE } from "../modules/workspace";
import { STADIUM_OFFICE_ID } from "./map3d/stadiumPlan";
import { YACHT_OFFICE_ID } from "./map3d/yachtPlan";
import { TRAIN_OFFICE_ID } from "./map3d/trainRide";
import { GOLD_JET_OFFICE_ID } from "./map3d/goldJetIds";
import { interiorFloors } from "./office/circaFloors";
import { closeLibrary, openLibrary, useLibraryOpen } from "../library/client";
import { STRATEGY_OFFICE_ID } from "../realism/strategyCenterPlan";
import { MISSION_OFFICE_ID } from "../realism/missionControlPlan";
import { type Pt, type Cam, Box, Tree, Bush, MapDefs, pillWidth, PILL_H, Label, plaque, DistrictLabel, short, repoShort, anchors } from "./map2d/shapes";
import { Meadows, Ground, Connections, ParkTile, NeighborhoodPlate, NeighborhoodLabel, ProjectBar } from "./map2d/ground";
import { type LinkPrefs, LINK_DEFAULTS, ConnectionsMenu } from "./map2d/ConnectionsMenu";

const CityAgentsPanel = lazy(() => import("./map3d/CityAgentsPanel").then((m) => ({ default: m.CityAgentsPanel })));

// three.js only loads when the 3D map is shown.
// Begin loading the default view while the app initializes, rather than after React mounts it.
const cityModule = import("./map3d/Map3D");
const Map3D = lazy(() => cityModule);
// The virtual office loads only when a building is entered.

import "../styles/library.css";

const OutputLibrary = lazy(() => import("./library/OutputLibrary").then((m) => ({ default: m.OutputLibrary })));
const SkylineInterior = lazy(() => import("./office/SkylineInterior"));
const AgencyInterior = lazy(() => import("./office/AgencyInterior"));
const BusinessHqInterior = lazy(() => import("./office/BusinessHqInterior"));
const StationInterior = lazy(() => import("./office/StationInterior"));
const AiEngineeringInterior = lazy(() => import("./office/AiEngineeringInterior"));
const InnovationInterior = lazy(() => import("./office/InnovationInterior"));
const OfficeLayer = lazy(() => import("./office/OfficeLayer"));
const MallInterior = lazy(() => import("./office/MallInterior"));
const GalleriaInterior = lazy(() => import("./office/GalleriaInterior"));
// Realism Engine pilot, behind Settings > Labs: its own chunk, so nothing of it loads until someone walks in.
const StrategyCenter = lazy(() => import("./office/StrategyCenter"));
const MissionControl = lazy(() => import("./office/MissionControl"));
const StadiumInterior = lazy(() => import("./office/StadiumInterior"));
const YachtInterior = lazy(() => import("./office/YachtInterior"));
const GoldJetInterior = lazy(() => import("./office/GoldJetInterior"));
const TrainInterior = lazy(() => import("./office/TrainInterior"));

export function MapView({active=true}:{active?:boolean}) {
  const { catalog, repos, uncataloged, select, selection: appSelection, setView } = useAtlas();
  const selection = active ? appSelection : null;
  // The same counts as the Agents button and the Automations directory: active agents (one per
  // identity, so Product Lab's skills count once, as Leila Haddad) and active automations. Retired
  // entries stay in the manifests as history only.
  const infrastructureMetrics = useMemo(() => [
    { label: "Projects", count: catalog.projects.length },
    { label: "AI Agents", count: rosterAgents(catalog.agents).length },
    { label: "Automations", count: directoryItems(catalog.agents, "automations").length },
  ], [catalog]);
  // Districts are the default layout; a new key so earlier saved groupings don't hide them.
  const [showNamesOnZoom, setShowNamesOnZoom] = useState(() => load<boolean>("mapNamesOnZoom", false));
  // District names are on unless "none" was saved (the old "No grouping"; visual tests still use it for
  // clean screenshots). By status and By tag drew the same names as By district, so they read as district.
  const [groupBy, setGroupByState] = useState<GroupBy>(() => (load<GroupBy>("mapProjectGrouping", "district") === "none" ? "none" : "district"));
  const layout = useMemo(() => layoutMap(keepRemovedLots(catalog, fullCatalog), uncataloged, "district"), [catalog, uncataloged]);
  const assignments = usePresenceAssignments();
  const jobs = useMemo(() => agentJobs(catalog, assignments), [catalog, assignments]);
  const where = useMemo(() => anchors(layout.districts, layout.parks), [layout]);
  const systemReduced = useReducedMotion();
  // Calm map (City life settings, Living City step 8) stops the animation the same way the system's Reduce motion does.
  const { calm } = useCityLife();
  const reduced = systemReduced || calm;
  // The 3D neighborhood is the default; the flat isometric map stays as a lighter fallback.
  const [mode, setModeState] = useState<"3d" | "2d">(() => (webglAvailable() ? load<"3d" | "2d">("mapMode", "3d") : "2d"));
  const [light, setLightState] = useState<LightMode>(() => load<LightMode>("mapLight", "day"));
  const setLight = (l: LightMode) => {
    setLightState(l);
    save("mapLight", l);
  };
  // Decorative vehicles on the 3D map; on unless switched off.
  const [traffic, setTrafficState] = useState(() => load<boolean>("mapTraffic", true));
  // Inside: nearby headquarters open as cutaways showing their offices, without entering.
  const [inside, setInsideState] = useState(loadInside);
  // Panels outside the map (the building summary) show the floor picker and "Back to city" while it's on.
  useEffect(() => {
    setInsideShown(inside && active);
    return () => setInsideShown(false);
  }, [inside, active]);
  const setInside = (on: boolean) => {
    setInsideState(on);
    saveInside(on);
  };
  // The Inside button (house icon) with nothing selected goes to where agents are working now: the
  // building and floor with the most agents at their desks (buildingDefinition.busiestOffice).
  const toggleInside = () => {
    if (inside) {
      setInside(false);
      return;
    }
    // Nov 28: the camera stays put unless FLY_TO_BUSIEST (inside.ts) is on; everything opens round the current view.
    const busy = !FLY_TO_BUSIEST || selection?.kind === "project" ? undefined : busiestOffice(mapBuildings(), agentPositions);
    if (busy) {
      pickFloor(busy.building.id, busy.floor);
      select({ kind: "project", id: busy.building.projectId });
    }
    setInside(true);
  };
  // "View office" on an agent's card: switch on Inside and frame its headquarters, so its desk shows.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<ViewOfficeDetail>).detail;
      setInsideState(true);
      saveInside(true);
      if (d?.towerKey && d.floor !== undefined) pickFloor(d.towerKey, d.floor);
      if (d?.projectId) select({ kind: "project", id: d.projectId });
      if (d?.service) {
        select({ kind: "service", id: d.service.replace(/^service:/, "") });
        window.setTimeout(() => map3d.current?.zoom(1.25 ** 2), 700);
      }
      // "Locate agent": once the building is framed, move in close and keep the agent in view.
      if (d?.personaId)
        window.setTimeout(() => {
          map3d.current?.zoom(1.25 ** 3);
          setFollowedAgent(d.personaId!);
        }, 700);
    };
    const off = () => {
      setInsideState(false);
      saveInside(false);
      setFollowedAgent(null);
    };
    window.addEventListener(VIEW_OFFICE_EVENT, on);
    window.addEventListener(LEAVE_INSIDE_EVENT, off);
    return () => {
      window.removeEventListener(VIEW_OFFICE_EVENT, on);
      window.removeEventListener(LEAVE_INSIDE_EVENT, off);
    };
  }, [select]);
  const setTraffic = (on: boolean) => {
    setTrafficState(on);
    save("mapTraffic", on);
  };
  const is3d = mode === "3d";
  const office = useOffice();
  useEffect(() => () => leaveBuilding(true), []);
  useEffect(() => { if (!active) leaveBuilding(true); }, [active]);
  const displayNeighborhoods = useMemo(() => districtHeadings(layout, groupBy), [layout, groupBy]);
  const map3d = useRef<Map3DApi>(null);
  const [controlsHelp, setControlsHelp] = useState(false);
  const phone = useMedia(PHONE_QUERY);
  // The Output Library drawer (views/library/OutputLibrary.tsx), opened here or from the Atlas Library.
  const libraryOpen = useLibraryOpen();
  useEffect(() => {
    if (!active && libraryOpen) closeLibrary();
  }, [active, libraryOpen]);

  // City agents: the roster panel beside the map (map3d/CityAgentsPanel.tsx). The count is the active
  // registry's named agents only: no automations, workflows, pedestrians or retired agents.
  const cityAgents = useCityAgents();
  const roster = useMemo(() => rosterAgents(catalog.agents), [catalog.agents]);
  const agentCount = roster.length;
  const agentsBtn = useRef<HTMLButtonElement>(null);
  const closeCityAgents = useCallback(() => {
    setCityAgentsPanel(false);
    // Nothing keeps tracking an agent behind a closed panel.
    setFollowedAgent(null);
    agentsBtn.current?.focus();
  }, []);
  const toggleCityAgents = () => (cityAgents.panelOpen ? closeCityAgents() : setCityAgentsPanel(true));
  useEffect(() => {
    if (!active && cityAgents.panelOpen) setCityAgentsPanel(false);
  }, [active, cityAgents.panelOpen]);
  // An agent picked anywhere on the map (labels, the flat map, search) becomes the roster's selection
  // while the panel is open, so the panel stays its only profile on the map.
  useEffect(() => {
    if (!cityAgents.panelOpen || selection?.kind !== "agent") return;
    const persona = identityFor(selection.id, catalog.agents).personaId;
    if (roster.some((r) => r.identity.personaId === persona)) {
      selectCityAgent(persona);
      select(null);
    }
  }, [cityAgents.panelOpen, selection, select, catalog.agents, roster]);

  // Connections between buildings, from catalog manifests and cached GitHub data only.
  const [linkPrefs, setLinkPrefsState] = useState<LinkPrefs>(() => {
    const saved = load<Partial<LinkPrefs>>("mapLinks3", {});
    return { ...LINK_DEFAULTS, ...saved, types: { ...LINK_DEFAULTS.types, ...saved.types } };
  });
  const setLinkPrefs = (p: Partial<LinkPrefs>) =>
    setLinkPrefsState((v) => {
      const next = { ...v, ...p };
      save("mapLinks3", next);
      return next;
    });
  const [linksMenu, setLinksMenu] = useState(false);
  const [linkSel, setLinkSel] = useState<string | null>(null);
  // Live landmarks drive both their status dots and their line to Atlas Command Center.
  const live = useLiveLandmarks();
  // Flow lines (feed reports, n8n workflows) carry their agents' live states, as their desks do.
  // Keyed by the states themselves, so a feed tick that changes nothing doesn't rebuild the lines.
  const runtimeMap = useRuntimes();
  const runtimeKey = [...runtimeMap].map(([id, r]) => `${id}:${r.state}:${r.basis?.at ?? ""}`).join("|");
  const runtimes = useMemo(() => runtimeMap, [runtimeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Atlas Automation Plaza: the same runtimes, plus Task Center tasks and n8n runs (plaza/plazaState.ts).
  const plazaSnap = usePlazaSnapshot(runtimes);
  const plazaPathProjects = useMemo(() => new Set(catalog.agents.filter((a) => a.observe?.githubWorkflow || a.observe?.agentFeed || n8nWorkflowIds(a).length).map((a) => a.projectId)), [catalog]);
  const plazaEffects = usePlazaEffects(plazaSnap, (key) => plazaPathProjects.has(key.replace(/^project:/, "")));
  const plazaSign = useMemo(() => signText(plazaSnap), [plazaSnap]);
  const plaza = useMemo<PlazaProps>(
    () => ({
      view: { connection: plazaSnap.connection, preview: plazaSnap.preview, running: plazaSnap.running.length, queued: plazaSnap.queued.length, attention: plazaSnap.attention.length, sign: plazaSign },
      effects: plazaEffects,
      automationProjects: plazaPathProjects,
    }),
    [plazaSnap, plazaSign, plazaEffects, plazaPathProjects],
  );
  const connections = useMemo(() => [...buildConnections(catalog, repos), ...flowConnections(catalog, runtimes), ...liveLandmarkConnections(catalog, live)], [catalog, repos, live, runtimes]);

  // Every connection placed on the map; the view (lens) below decides which are drawn.
  const allLinks = useMemo<MapLink[]>(
    () =>
      connections.flatMap((c) => {
        const a = endpointKey(catalog, c.source);
        const b = endpointKey(catalog, c.target);
        if (!a || !b) return [];
        return [{ id: c.id, type: c.type, status: c.status, directed: c.directed, a, b, pa: projectOfEndpoint(catalog, c.source)?.id, pb: projectOfEndpoint(catalog, c.target)?.id }];
      }),
    [connections, catalog],
  );
  const [lens, setLensState] = useState<MapLens>(() => {
    const saved = load<MapLens>("mapLens", "infrastructure");
    return MAP_LENSES.includes(saved) ? saved : "infrastructure";
  });
  // The flat map draws no connection lines, so it always reads as "By district"; the saved 3D view returns with 3D.
  const shownLens: MapLens = is3d ? lens : "infrastructure";
  const setLens = (l: MapLens) => {
    setLensState(l);
    save("mapLens", l);
    setLinkSel(null);
    setLinksMenu(false);
    setLinkPrefs({on:l!=="infrastructure"});
  };
  const automationIds = useMemo(() => new Set(catalog.agents.filter((a) => !isAiAgent(a)).map((a) => a.id)), [catalog]);
  const linkCounts=useMemo(()=>{const eligible=lensLinks(allLinks,lens,{showAll:true,types:LINK_DEFAULTS.types,selKey:null,automations:automationIds});return Object.fromEntries(CONNECTION_TYPES.map(t=>[t,eligible.filter(l=>l.type===t).length])) as Record<ConnectionType,number>;},[allLinks,lens,automationIds]);
  const pickedLink = linkSel && is3d && allLinks.some((l) => l.id === linkSel) ? connections.find((c) => c.id === linkSel) : undefined;
  // A building selection replaces a connection selection, wherever it was made.
  useEffect(() => {
    if (selection) setLinkSel(null);
  }, [selection]);
  useEffect(() => {
    if (!active || !pickedLink) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setLinkSel(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, pickedLink]);
  const linkTip = (id: string) => {
    const c = connections.find((x) => x.id === id);
    return c ? { title: c.relation, sub: `${CONNECTION_LABEL[c.type]} · ${CONNECTION_STATUS_LABEL[c.status]} · click to inspect` } : null;
  };
  const setMode = (m: "3d" | "2d") => {
    setModeState(m);
    setLinksMenu(false);
    setLinkSel(null);
    save("mapMode", m);
  };

  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [cam, setCam] = useState<Cam>({ x: 0, y: 0, k: 1 });
  const camRef = useRef(cam);
  const fitK = useRef(1);
  /** Once the person pans or zooms, resizes keep their view instead of refitting. */
  const touched = useRef(false);
  const anim = useRef<number | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; title: string; sub: string } | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [focus, setFocus] = useState<string>(catalog.projects[0]?.id ?? "");
  const [announce, setAnnounce] = useState("");
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  // Touch: every finger on the stage, and the two-finger pinch in progress.
  const fingers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ x: number; y: number; d: number } | null>(null);

  useEffect(() => {
    camRef.current = cam;
  }, [cam]);

  const stop = useCallback(() => {
    if (anim.current !== null) cancelAnimationFrame(anim.current);
    anim.current = null;
  }, []);
  useEffect(() => { if (!active) stop(); }, [active, stop]);

  const animateTo = useCallback(
    (to: Cam) => {
      stop();
      const from = camRef.current;
      if (reduced) {
        setCam(to);
        return;
      }
      const t0 = performance.now();
      const step = (t: number) => {
        const p = Math.min(1, (t - t0) / 380);
        const e = 1 - Math.pow(1 - p, 3);
        setCam({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e });
        anim.current = p < 1 ? requestAnimationFrame(step) : null;
      };
      anim.current = requestAnimationFrame(step);
    },
    [reduced, stop],
  );

  const fitCam = useCallback(
    (w: number, h: number): Cam => {
      const b = layout.bounds;
      // The intro text sits in the empty top-left corner of the diamond, so only a little is reserved.
      const top = 40;
      const bottom = 60;
      const k = Math.min((w - 60) / (b.maxX - b.minX), (h - top - bottom) / (b.maxY - b.minY), 1.4);
      fitK.current = k;
      return { k, x: (w - (b.maxX - b.minX) * k) / 2 - b.minX * k, y: top + (h - top - bottom - (b.maxY - b.minY) * k) / 2 - b.minY * k };
    },
    [layout],
  );

  const fit = useCallback(() => {
    const el = stage.current;
    if (!el) return;
    touched.current = false;
    const r = el.getBoundingClientRect();
    animateTo(fitCam(r.width, r.height));
  }, [animateTo, fitCam]);

  // Fit on first show and whenever the layout changes; afterwards keep the view centered on resize
  // (for example when the inspector opens) unless the person has not moved the camera yet.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let prev = { w: 0, h: 0 };
    touched.current = false;
    const onResize = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      if (!w || !h) return;
      setSize({ w, h });
      if (!touched.current || !prev.w) {
        stop();
        setCam(fitCam(w, h));
      } else {
        const dx = (w - prev.w) / 2;
        const dy = (h - prev.h) / 2;
        setCam((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      }
      prev = { w, h };
    };
    onResize();
    const ro = new ResizeObserver(onResize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitCam, stop]);

  useEffect(() => () => stop(), [stop]);

  const kMin = () => Math.min(0.3, fitK.current * 0.8);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const el = stage.current;
    if (!el) return;
    stop();
    touched.current = true;
    const r = el.getBoundingClientRect();
    const px = cx ?? r.width / 2;
    const py = cy ?? r.height / 2;
    setCam((v) => {
      const k = Math.min(3, Math.max(kMin(), v.k * factor));
      const f = k / v.k;
      return { k, x: px - (px - v.x) * f, y: py - (py - v.y) * f };
    });
  }, [stop]);

  const endPointer = (id: number) => {
    fingers.current.delete(id);
    if (fingers.current.size < 2) pinch.current = null;
    if (fingers.current.size === 0) {
      drag.current = null;
      setDragging(false);
    }
  };

  const panBy = (dx: number, dy: number) => {
    stop();
    touched.current = true;
    setCam((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };

  /** Bring a world point into the comfortable middle of the stage, zooming in a little if far out. */
  const reveal = useCallback(
    (p: Pt, minK = 0) => {
      const el = stage.current;
      if (!el) return;
      const { width: w, height: h } = el.getBoundingClientRect();
      const v = camRef.current;
      const sx = p.x * v.k + v.x;
      const sy = p.y * v.k + v.y;
      const inside = sx > w * 0.15 && sx < w * 0.85 && sy > h * 0.18 && sy < h * 0.85;
      if (inside && v.k >= minK) return;
      const k = Math.max(v.k, minK);
      touched.current = true;
      animateTo({ k, x: w / 2 - p.x * k, y: h / 2 - p.y * k });
    },
    [animateTo],
  );

  // Wheel zoom has to be a non-passive listener so it can stop the page from scrolling.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    // The 3D map's own controls handle the wheel.
    if (is3d) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
      else {
        touched.current = true;
        setCam((v) => ({ ...v, x: v.x - e.deltaX }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt, is3d]);

  // Follow selections made elsewhere (search, inspector links) so the building stays in view.
  const selectedProject = selection?.kind === "repo" ? catalog.projects.find(p => projectRepositories(p, catalog.agents).includes(selection.id)) : undefined;
  const selKey = selectedProject ? `project:${selectedProject.id}` : selection ? `${selection.kind}:${selection.id}` : null;
  useEffect(() => {
    if (!active || !selKey) return;
    const p = where.get(selKey);
    if (!p) return;
    if (p.district) setFocus(p.district);
    // Wait a frame so the docked inspector has taken its width before measuring.
    const id = requestAnimationFrame(() => reveal(p, 0.55));
    return () => cancelAnimationFrame(id);
  }, [active, selKey, where, reveal]);

  const showTip = (e: React.MouseEvent, title: string, sub: string) => {
    const r = stage.current!.getBoundingClientRect();
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, title, sub });
  };
  const enter = (key: string, title: string, sub: string) => (e: React.MouseEvent) => {
    setHover(key);
    showTip(e, title, sub);
  };
  const leave = () => {
    setHover(null);
    setTip(null);
  };

  const k = cam.k;
  // Agent labels need room: show them once zoomed in far enough, earlier if "always show" is on.
  const agentsShown = showNamesOnZoom && k >= 0.9;
  // Repository and district names grow as you zoom out so they stay readable.
  const nameScale = Math.min(2, Math.max(1, 0.85 / k));
  // Level of detail: windows, trees and footpaths only once there is room to see them.
  const detail = k >= 0.5 || layout.districts.length < 30;
  const focused = layout.districts.find((d) => d.project.id === focus) ?? layout.districts[0];
  // Nov 25: AI Engineering Center operates with a catalog project (workspace.yaml `project`): its bar shows that project
  // under the building's own name.
  const landmarkBar = selection?.kind === "service" && `service:${selection.id}` === AIENG_KEY ? WORKSPACE.landmarks.find(l => l.id === selection.id)?.project : undefined;
  const barProject = catalog.projects.find(p => p.id === (landmarkBar ?? (selection?.kind === "project" ? selection.id : focus))) ?? focused?.project;
  const barTitle = landmarkBar ? AIENG_NAME : undefined;
  const isSelected = (kind: "agent" | "repo" | "project", id: string) => selection?.kind === kind && selection.id === id;
  const selectedDistrict = selKey ? where.get(selKey)?.district : undefined;
  const selProject = selection?.kind === "project" ? selection.id : selectedProject?.id;
  const mapLinks = useMemo(
    () => lensLinks(allLinks, lens, { showAll: linkPrefs.on, types: linkPrefs.types, selKey, selProject, automations: automationIds }),
    [allLinks, lens, linkPrefs.on, linkPrefs.types, selKey, selProject, automationIds],
  );
  // Lines that appear only because a building is selected stay with it, without fading the rest of the map.
  const selectionOnly = lens === "infrastructure" && !linkPrefs.on;

  // Visible world rectangle, padded so tall buildings and labels do not pop at the edges.
  const vis = useMemo(() => {
    const m = 220 / k;
    return { x0: -cam.x / k - m, y0: -cam.y / k - m, x1: (size.w - cam.x) / k + m, y1: (size.h - cam.y) / k + m };
  }, [cam.x, cam.y, k, size.w, size.h]);
  const rectVisible = (ox: number, oy: number, w: number, h: number) =>
    iso(ox, oy + h).x <= vis.x1 && iso(ox + w, oy).x >= vis.x0 && iso(ox, oy).y - 140 <= vis.y1 && iso(ox + w, oy + h).y >= vis.y0;
  const ptVisible = (p: Pt) => p.x >= vis.x0 && p.x <= vis.x1 && p.y >= vis.y0 && p.y <= vis.y1;

  const lots = useMemo(() => layout.districts.flatMap((d) => d.lots.map((l) => ({ ...l, d }))), [layout]);
  const strays = useMemo(() => layout.parks.flatMap((p) => p.strays), [layout]);
  const drawables = useMemo(
    () =>
      [
        ...lots.map((l) => ({ depth: l.gx + l.gy + l.size * 2, kind: "lot" as const, l })),
        ...layout.districts.map((d) => ({ depth: d.hq.gx + d.hq.gy + d.hq.size * 2, kind: "hq" as const, d })),
        ...strays.map((s) => ({ depth: s.gx + s.gy + s.size * 2, kind: "stray" as const, s })),
      ].sort((a, b) => a.depth - b.depth),
    [lots, layout, strays],
  );

  // Islands back to front, so a nearer island's soil is never painted under a farther one.
  const islands = useMemo(
    () =>
      [
        ...layout.parks.map((p) => ({ kind: "park" as const, p, ox: p.ox, oy: p.oy, w: Math.max(p.w, p.h), depth: p.ox + p.oy + (p.w + p.h) / 2 })),
        ...layout.districts.map((d) => ({ kind: "district" as const, d, ox: d.ox, oy: d.oy, w: d.size, depth: d.ox + d.oy + d.size })),
      ].sort((a, b) => a.depth - b.depth),
    [layout],
  );
  // Where walkways leave an island (stairs down its visible faces) and where they meet each island's edge (inner paths).
  const { ramps, exits } = useMemo(() => {
    const ramps = new Map<string, Walk[]>();
    const exits = new Map<string, { gx: number; gy: number }[]>();
    const add = <T,>(m: Map<string, T[]>, k: string, v: T) => m.set(k, [...(m.get(k) ?? []), v]);
    for (const w of layout.walks) {
      add(ramps, w.from, w);
      add(exits, w.from, w.a);
      add(exits, w.to, w.b);
    }
    return { ramps, exits };
  }, [layout]);

  // Label geometry in world units, then greedy placement: a label moves up before it hides, so nothing overlaps.
  const labels = useMemo(() => {
    const out: (LabelBox & { draw: (dy: number) => React.ReactNode })[] = [];
    const urgent = (key: string, district?: string) =>
      key === selKey || key === hover || (district && hover === `district:${district}`) ? 0 : district && (district === selectedDistrict || district === focus) ? 2 : null;
    for (const d of layout.districts) {
      const c = iso(d.hq.gx + d.hq.size / 2, d.hq.gy + d.hq.size / 2);
      const key = `project:${d.project.id}`;
      const p = plaque(d.project.name, `${statusLabel(d.project.status)} · ${residentsLabel(d.crew.filter(isAiAgent).length, d.crew.filter(a => !isAiAgent(a)).length + d.lots.length)}`);
      // Pointer tip just above the tower's roof and mast.
      const y = c.y - d.hq.height - TH * d.hq.size * 0.5 - 14;
      const u = urgent(key, d.project.id);
      const h = (p.h + 7) * nameScale;
      const state = key === selKey || d.project.id === selectedDistrict ? "selected" : key === hover || hover === `district:${d.project.id}` ? "hover" : "idle";
      out.push({
        id: `hq:${d.project.id}`,
        x: c.x,
        top: y - h,
        bottom: y,
        w: p.w * nameScale,
        alts: [-h * 0.6, -h * 1.2],
        priority: u ?? 3 + (1 - Math.min(d.size, 15) / 15) * 0.5,
        draw: (dy) => (
          <g key={`n:${d.project.id}`}>
            {dy !== 0 && <line x1={c.x} y1={y + dy} x2={c.x} y2={y} stroke="rgba(29,43,34,0.45)" strokeWidth={1.2} strokeDasharray="2 3" />}
            <DistrictLabel
              x={c.x}
              y={y + dy}
              scale={nameScale}
              p={p}
              status={d.project.status}
              state={state}
              onClick={() => select({ kind: "project", id: d.project.id })}
              onEnter={() => setHover(key)}
              onLeave={() => setHover(null)}
            />
          </g>
        ),
      });
    }
    // A big lot of uncataloged repositories only gets names once you zoom toward it.
    const straysShown = strays.length <= 12 || k >= 0.4;
    for (const s of strays) {
      const key = `repo:${s.name}`;
      if (!straysShown && key !== selKey && key !== hover) continue;
      const c = iso(s.gx + s.size / 2, s.gy + s.size / 2);
      const text = short(repoShort(s.name), 30);
      const y = c.y - s.height - TH * s.size * 0.5 - 14 * nameScale;
      out.push({
        id: `stray:${s.name}`,
        x: c.x,
        top: y - (PILL_H / 2) * nameScale,
        bottom: y + (PILL_H / 2) * nameScale,
        w: pillWidth(text) * nameScale,
        alts: [-PILL_H * nameScale],
        priority: urgent(key) ?? 5,
        draw: (dy) => <Label key={`sl:${s.name}`} x={c.x} y={y + dy} scale={nameScale} text={text} tone="light" state={key === selKey ? "selected" : key === hover ? "hover" : "idle"} onClick={() => select({ kind: "repo", id: s.name })} />,
      });
    }
    for (const l of lots) {
      const a = l.agent;
      const key = `agent:${a.id}`;
      const u = urgent(key, l.d.project.id);
      if (!agentsShown && l.d.project.id !== selectedDistrict && key !== selKey && key !== hover) continue;
      const c = iso(l.gx + l.size / 2, l.gy + l.size / 2);
      const text = a.status === "attention" ? `${short(a.name, 22)} · needs attention` : short(a.name, 32);
      const y = c.y - l.height - TH * l.size * 0.5 - 16;
      out.push({
        id: key,
        x: c.x,
        top: y - PILL_H / 2,
        bottom: y + PILL_H / 2,
        w: pillWidth(text),
        alts: [-PILL_H - 2, PILL_H + 2],
        priority: u === 0 ? 0.5 : u === 2 ? 2.5 : 6,
        draw: (dy) => <Label key={`l:${a.id}`} x={c.x} y={y + dy} text={text} tone={a.status === "attention" ? "gold" : "light"} state={key === selKey ? "selected" : key === hover ? "hover" : "idle"} onClick={() => select({ kind: "agent", id: a.id })} />,
      });
    }
    const shown = placeLabels(out);
    // Draw back to front so the most important labels end up on top.
    return out
      .filter((b) => shown.has(b.id))
      .map((b) => ({ ...b, dy: shown.get(b.id)! }))
      .sort((a, b) => b.priority - a.priority);
  }, [layout, lots, strays, k, nameScale, agentsShown, selKey, hover, selectedDistrict, focus, select]);


  const setGroupBy = (g: GroupBy) => {
    setGroupByState(g);
    save("mapProjectGrouping", g);
  };

  /** Arrow keys move between districts in the direction pressed, measured on screen. */
  const moveFocus = (dx: number, dy: number) => {
    const cur = layout.districts.find((d) => d.project.id === focus) ?? layout.districts[0];
    if (!cur) return;
    const center = (d: District) => iso(d.ox + d.size / 2, d.oy + d.size / 2);
    const from = center(cur);
    let best: { d: District; score: number } | null = null;
    for (const d of layout.districts) {
      if (d === cur) continue;
      const p = center(d);
      const vx = p.x - from.x;
      const vy = (p.y - from.y) * 2; // undo the isometric squash so up/down feel as far as left/right
      const along = vx * dx + vy * dy;
      if (along <= 0) continue;
      const across = Math.abs(vx * dy - vy * dx);
      const score = along + across * 2;
      if (!best || score < best.score) best = { d, score };
    }
    if (!best) return;
    const d = best.d;
    setFocus(d.project.id);
    setAnnounce(`${d.project.name}. ${residentsLabel(d.crew.filter(isAiAgent).length, d.crew.filter(a => !isAiAgent(a)).length + d.lots.length)}. Press Enter to inspect.`);
    if (is3d) map3d.current?.reveal(d.ox + d.size / 2, d.oy + d.size / 2);
    else reveal(center(d));
  };

  const zoomBy = (f: number) => (is3d ? map3d.current?.zoom(f) : zoomAt(f));
  const fitAny = () => (is3d ? map3d.current?.fit() : fit());

  const landmarkMarks = useMemo(() => landmarkMarksOf(live), [live]);
  const healthFor = useCallback(
    (repository: string) => ({ ...verifiedState(repos[repository]), health: overallHealth(repoHealth(repoData(repos[repository]), 0)) }),
    [repos],
  );

  /** Hover text for a building, from the same live repository data the inspector uses. */
  const tipFor = (key: string) => {
    if (key.startsWith("agent:")) {
      const a = catalog.agents.find((x) => x.id === key.slice(6));
      return a ? { title: a.name, sub: `${a.framework} · ${statusLabel(a.status)} · last run ${relative(effectiveLastRun(a, repoData(repos[a.repository]))).toLowerCase()}` } : null;
    }
    if (key.startsWith("project:")) {
      const project = catalog.projects.find(p => p.id === key.slice(8));
      return project ? { title: project.name, sub: `Project · ${projectRepositories(project, catalog.agents).length} linked repositories` } : null;
    }
    // Nov 28 (one hover for every building): landmarks, tool buildings and the Centers get their own name, not repository text.
    if (!key.startsWith("repo:")) { const title = buildingDisplayName(key, ""); return title ? { title, sub: "Building · click to open" } : null; }
    const name = key.slice(5);
    const snap = repoData(repos[name]);
    if (!catalog.projects.some((p) => p.repository === name)) return { title: name, sub: snap?.pushedAt ? `Not in the catalog yet · pushed ${relative(snap.pushedAt)}` : "Not in the catalog yet" };
    return { title: name, sub: snap?.commits[0] ? `Latest commit ${relative(snap.commits[0].date)}: ${short(snap.commits[0].message, 40)}` : "Repository" };
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const dir = dirs[e.key];
    if (dir) {
      e.preventDefault();
      // Shift with an arrow moves the map. In 3D the map moves itself while the keys are held (keys.ts).
      if (e.shiftKey) {
        if (!is3d) panBy(-dir[0] * 120, -dir[1] * 120);
      } else moveFocus(dir[0], dir[1]);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (focused) select({ kind: "project", id: focused.project.id });
    } else if (e.key === "+" || e.key === "=") zoomBy(1.25);
    else if (e.key === "-" || e.key === "_") zoomBy(0.8);
    else if (e.key === "0") fitAny();
    else if (is3d && (e.key === "q" || e.key === "e")) map3d.current?.rotate(e.key === "q" ? 45 : -45);
    else if (is3d && e.key === "i") toggleInside();
    else if (is3d && e.key === "?") setControlsHelp((o) => !o);
  };

  return (
    <div className={`map-wrap ${!office.projectId&&(selection || pickedLink) ? "inspecting" : ""}`}>
      {active && office.projectId && (
        <Suspense fallback={null}>
          {office.projectId === STRATEGY_OFFICE_ID ? <StrategyCenter light={light} /> : office.projectId === MISSION_OFFICE_ID ? <MissionControl light={light} /> : office.projectId === "atlas-marketplace" ? <MallInterior light={light} /> : office.projectId === "atlas-galleria" || office.projectId === "ai-ops-atlas" ? <GalleriaInterior light={light} /> : office.projectId === AGENCY_OFFICE_ID ? <AgencyInterior light={light} key={office.projectId} /> : office.projectId === BOH_OFFICE_ID ? <BusinessHqInterior light={light} key={office.projectId} /> : office.projectId === STATION_OFFICE_ID ? <StationInterior light={light} key={office.projectId} /> : office.projectId === ISC_OFFICE_ID ? <InnovationInterior light={light} key={office.projectId} /> : campusOf(office.projectId) ? <AiEngineeringInterior light={light} officeId={office.projectId} key={office.projectId} /> : office.projectId === STADIUM_OFFICE_ID ? <StadiumInterior light={light} key={office.projectId} /> : office.projectId === YACHT_OFFICE_ID ? <YachtInterior light={light} key={office.projectId} /> : office.projectId === GOLD_JET_OFFICE_ID ? <GoldJetInterior light={light} key={office.projectId} /> : office.projectId === TRAIN_OFFICE_ID ? <TrainInterior light={light} key={office.projectId} /> : office.projectId.startsWith("skyline-business:") ? <SkylineInterior maxFloor={interiorFloors(office.projectId)} light={light} key={office.projectId} building={office.projectId.slice(17)} /> : <OfficeLayer light={light} />}
        </Suspense>
      )}
      <div className="map-col">
        <div
          ref={stage}
          className={`map-stage ${dragging ? "dragging" : ""} ${is3d && light === "night" ? "night" : ""}`}
          tabIndex={0}
          role="application"
          aria-roledescription="map"
          aria-label="Workspace map. Arrow keys move between projects, Enter inspects, plus and minus zoom, 0 fits, Shift and arrows or W A S D pan, Q and E turn, R and F tilt, I shows inside the buildings, question mark lists every control."
          onKeyDown={onKeyDown}
          onPointerDown={(e) => {
            if (e.button !== 0 || is3d) return;
            stop();
            fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (fingers.current.size === 2) {
              capture(e);
              drag.current = null;
              pinch.current = pinchOf([...fingers.current.values()]);
              touched.current = true;
              setDragging(true);
              setTip(null);
              return;
            }
            drag.current = { x: e.clientX, y: e.clientY, vx: cam.x, vy: cam.y, moved: false };
          }}
          onPointerMove={(e) => {
            if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const p = pinch.current;
            if (p && fingers.current.size >= 2) {
              const next = pinchOf([...fingers.current.values()].slice(0, 2));
              const r = e.currentTarget.getBoundingClientRect();
              const mx = next.x - r.left;
              const my = next.y - r.top;
              pinch.current = next;
              setCam((v) => {
                const k = Math.min(3, Math.max(kMin(), v.k * (next.d / p.d)));
                const f = k / v.k;
                return { k, x: mx - (mx - v.x - (next.x - p.x)) * f, y: my - (my - v.y - (next.y - p.y)) * f };
              });
              return;
            }
            const d = drag.current;
            if (!d) return;
            const dx = e.clientX - d.x;
            const dy = e.clientY - d.y;
            if (!d.moved && Math.hypot(dx, dy) < 4) return;
            if (!d.moved) {
              d.moved = true;
              touched.current = true;
              setDragging(true);
              capture(e);
            }
            setTip(null);
            setCam((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
          }}
          onPointerUp={(e) => endPointer(e.pointerId)}
          onPointerCancel={(e) => endPointer(e.pointerId)}
          onClickCapture={(e) => {
            // A drag that ends over a building must not count as a click on it.
            if (dragging) e.stopPropagation();
          }}
        >
          {is3d ? (
            <Suspense fallback={null}>
            <Map3D
              active={active}
              ref={map3d}
              layout={layout}
              jobs={jobs}
              displayNeighborhoods={displayNeighborhoods}
              // On a phone the inspector is a sheet over the lower half of the map (mobile.css).
              cover={phone && (selection || pickedLink) ? 0.4 : 0}
              selKey={selKey}
              selectedDistrict={selectedDistrict}
              focus={focus}
              showAgentLabels={showNamesOnZoom}
              reduced={reduced}
              tipFor={tipFor}
              healthFor={healthFor}
              landmarkMarks={landmarkMarks}
              light={light}
              plaza={plaza}
              onSelect={(sel, project) => {
                if (project) setFocus(project);
                select(sel);
              }}
              onFocus={setFocus}
              links={mapLinks}
              linkSel={pickedLink ? pickedLink.id : null}
              onLinkSelect={(id) => {
                select(null);
                setLinkSel(id);
              }}
              linkTip={linkTip}
              linkFocus={linkPrefs.focus && !selectionOnly}
              showLocal={lens !== "infrastructure"}
              traffic={traffic}
              inside={inside}
              linksMoving={!linkPrefs.paused}
            />
            </Suspense>
          ) : (
          <svg aria-hidden="true">
            <MapDefs />
            <g transform={`translate(${cam.x},${cam.y}) scale(${k})`}>
              {groupBy !== "none" && displayNeighborhoods.filter((n) => n.key !== "uncataloged").map((n) => <NeighborhoodPlate key={n.key} n={n} />)}
              <Meadows meadows={layout.meadows} walks={layout.walks} visible={rectVisible} texture={detail} />
              {islands.map((it) => {
                if (!rectVisible(it.ox, it.oy, it.w, it.w)) return null;
                if (it.kind === "park") return <ParkTile key={it.p.id} p={it.p} ramps={ramps.get(it.p.id)} textScale={nameScale} trees={detail} />;
                const d = it.d;
                return (
                  <Ground
                    key={d.project.id}
                    d={d}
                    ramps={ramps.get(d.project.id)}
                    focused={d === focused}
                    selected={isSelected("project", d.project.id) || (selection?.kind === "agent" && [...d.crew, ...d.lots.map((l) => l.agent)].some((a) => a.id === selection.id))}
                    hovered={!!hover && (hover === `district:${d.project.id}` || where.get(hover)?.district === d.project.id)}
                    detail={detail}
                    onFocus={() => { setFocus(d.project.id); if (OPERATIONS_DISTRICTS.has(d.project.id)) select({ kind: "project", id: d.project.id }); }}
                    onEnter={() => setHover(`district:${d.project.id}`)}
                    onLeave={() => setHover((h) => (h === `district:${d.project.id}` ? null : h))}
                  />
                );
              })}
              {detail &&
                layout.districts
                  .filter((d) => rectVisible(d.ox, d.oy, d.size, d.size))
                  .flatMap((d) => [
                  <Connections key={`c:${d.project.id}`} d={d} exits={exits.get(d.project.id)} />,
                  ...treeSpots(`${d.project.id}:bush`, d.ox, d.oy, d.size, Math.round(d.size * 1.2)).map((t, i) => <Bush key={`${d.project.id}:b${i}`} gx={t.gx} gy={t.gy} r={t.r * 0.7} />),
                  ...treeSpots(d.project.id, d.ox, d.oy, d.size, Math.round(d.size * 3)).map((t, i) => <Tree key={`${d.project.id}:${i}`} {...t} />),
                ])}
              {drawables.map((it) => {
                if (it.kind === "stray") {
                  const s = it.s;
                  if (!ptVisible(iso(s.gx, s.gy))) return null;
                  const snap = repoData(repos[s.name]);
                  const key = `repo:${s.name}`;
                  return (
                    <Box
                      key={`stray:${s.name}`}
                      id={s.name}
                      gx={s.gx}
                      gy={s.gy}
                      w={s.size}
                      h={s.height}
                      wall="#e4e1d4"
                      roof="#7f8a7c"
                      windows={detail}
                      selected={isSelected("repo", s.name)}
                      hovered={hover === key}
                      onClick={() => select({ kind: "repo", id: s.name })}
                      onEnter={enter(key, s.name, snap?.pushedAt ? `Not in the catalog yet · pushed ${relative(snap.pushedAt)}` : "Not in the catalog yet")}
                      onLeave={leave}
                    />
                  );
                }
                if (it.kind === "hq") {
                  const d = it.d;
                  if (!rectVisible(d.ox, d.oy, d.size, d.size)) return null;
                  const key = `project:${d.project.id}`;
                  return (
                    <Box
                      key={`hq:${d.project.id}`}
                      id={d.project.id}
                      kind="tower"
                      worker={d.crew.length > 0 ? "agent" : undefined}
                      gx={d.hq.gx}
                      gy={d.hq.gy}
                      w={d.hq.size}
                      h={d.hq.height}
                      wall="#ece5d2"
                      roof="#2f4535"
                      windows={detail}
                      selected={isSelected("project", d.project.id)}
                      hovered={hover === key}
                      onClick={() => {
                        setFocus(d.project.id);
                        select({ kind: "project", id: d.project.id });
                      }}
                      onEnter={enter(key, d.project.name, "Project building")}
                      onLeave={leave}
                    />
                  );
                }
                const { l } = it;
                if (!rectVisible(l.d.ox, l.d.oy, l.d.size, l.d.size)) return null;
                const a = l.agent;
                const key = `agent:${a.id}`;
                return (
                  <Box
                    key={a.id}
                    id={a.id}
                    kind="house"
                    worker="automation"
                    windows={detail}
                    gx={l.gx}
                    gy={l.gy}
                    w={l.size}
                    h={l.height}
                    wall={a.status === "retired" ? "#d4d6cc" : "#f2ecdc"}
                    roof="#58665f"
                    selected={isSelected("agent", a.id)}
                    hovered={hover === key}
                    onClick={() => {
                      setFocus(a.projectId);
                      select({ kind: "agent", id: a.id });
                    }}
                    onEnter={enter(key, a.name, `${a.framework} · ${statusLabel(a.status)} · last run ${relative(effectiveLastRun(a, repoData(repos[a.repository]))).toLowerCase()}`)}
                    onLeave={leave}
                  />
                );
              })}
              {labels.filter((b) => ptVisible({ x: b.x, y: b.top + b.dy })).map((b) => b.draw(b.dy))}
              {groupBy !== "none" && displayNeighborhoods.filter((n) => n.key !== "uncataloged").map((n) => <NeighborhoodLabel key={`nl:${n.key}`} n={n} scale={nameScale} />)}
            </g>
            {layout.districts.flatMap(d => d.kiosks.map(k => <Box key={`tool:${d.project.id}:${k.service.id}`} id={`tool:${d.project.id}:${k.service.id}`} kind="tower" gx={k.gx} gy={k.gy} w={k.size} h={88} wall={toolBrand(k.service.name).wall} roof={toolBrand(k.service.name).primary} windows={detail} onClick={() => { setFocus(d.project.id); select({ kind: "service", id: `${d.project.id}:${k.service.id}` }); }} selected={selection?.kind === "service" && selection.id === `${d.project.id}:${k.service.id}`} onEnter={() => { setHover(`service:${d.project.id}:${k.service.id}`); setTip(null); }} onLeave={leave} />))}
          </svg>
          )}

          <section className="map-intro selectable" aria-labelledby="workspace-map-title">
            <div className="eyebrow">WORKSPACE / INFRASTRUCTURE</div>
            <h1 id="workspace-map-title">Your Digital Infrastructure.</h1>
            <p className="map-intro-subheading">One connected ecosystem.</p>
            <p className="map-intro-description">Explore the projects, agents, and automated systems powering your digital environment.</p>
            <dl className="map-intro-metrics" aria-label="Infrastructure inventory">
              {infrastructureMetrics.map(({ label, count }) => (
                <div key={label}>
                  <dt><i aria-hidden="true" />{label}</dt>
                  <dd>{count.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* The plaza's text equivalent: one keyboard stop that announces its live status and opens its panel. */}
          {is3d && (
            <button type="button" className="plaza-a11y" onClick={() => select({ kind: "service", id: PLAZA_KEY.slice("service:".length) })} aria-describedby="plaza-a11y-status">
              Atlas Automation Plaza: {plazaSign.status}
              <span id="plaza-a11y-status" className="sr-only" aria-live="polite">{plazaSummary(plazaSnap)}</span>
            </button>
          )}
          {tip && (
            <div className="map-tip" style={{ left: tip.x, top: tip.y }}>
              <div className="t">{tip.title}</div>
              <div className="s">{tip.sub}</div>
            </div>
          )}

          <div className="map-controls">
            <button
              ref={agentsBtn}
              type="button"
              className={`icon-btn text map-agents-btn ${cityAgents.panelOpen ? "on" : ""}`}
              onClick={toggleCityAgents}
              aria-pressed={cityAgents.panelOpen}
              aria-label={`Agents, ${agentCount} active`}
              title={cityAgents.panelOpen ? "Close City agents" : "City agents: find and manage your team"}
            >
              <Icon name="people" size={16} />
              <span className="lbl">Agents</span>
              <span className="count">{agentCount}</span>
            </button>
            {/* The Output Library sits beside Agents: the team, then what the team produced. */}
            <button
              type="button"
              className={`icon-btn text map-library-btn ${libraryOpen ? "on" : ""}`}
              onClick={() => (libraryOpen ? closeLibrary() : openLibrary())}
              aria-pressed={libraryOpen}
              aria-label="Output Library"
              title={libraryOpen ? "Close the Output Library" : "Output Library: every report and file your agents produced"}
            >
              <Icon name="briefcase" size={16} />
              <span className="lbl">Library</span>
            </button>
            <span className="sep" />
            {/* One menu for the city's view. "By district" brings back the district names as well as the
                quiet infrastructure lines, so picking it always changes something you can see. */}
            <MapSelect label="Map view" value={shownLens} options={MAP_LENSES} text={(l) => LENS_INFO[l].label} short={(l) => LENS_INFO[l].short}
              onChange={(l) => { setLens(l); if (l === "infrastructure") setGroupBy("district"); }}
              optionDisabled={(l) => !is3d && lensNeeds3d(l)}
              title={is3d ? LENS_INFO[shownLens].hint : "The flat map shows the city by district. Agent network and Automation flow need the 3D map."} />
            <span className="sep" />
            {webglAvailable() && (
              <button className={`icon-btn text ${is3d ? "on" : ""}`} onClick={() => setMode(is3d ? "2d" : "3d")} aria-pressed={is3d} aria-label="3D map" title={is3d ? "Switch to the flat map" : "Switch to the 3D map"}>
                3D
              </button>
            )}
            {is3d && (
              <button
                className={`icon-btn ${inside ? "on" : ""}`}
                onClick={toggleInside}
                aria-pressed={inside}
                aria-label="Inside"
                aria-keyshortcuts="I"
                title={inside ? "Back to the city (I)" : "See agents working inside the buildings (I). Opens the office where most agents are at their desks, or the building you selected."}
              >
                <Icon name="cutaway" size={17} />
              </button>
            )}
            {is3d && (
              <button
                className={`icon-btn ${light === "night" ? "on" : ""}`}
                onClick={() => setLight(light === "night" ? "day" : "night")}
                aria-pressed={light === "night"}
                aria-label="Night mode"
                title={light === "night" ? "Switch to day" : "Switch to night"}
              >
                <Icon name={light === "night" ? "moon" : "sun"} size={17} />
              </button>
            )}
            {is3d && (
              <button className={`icon-btn ${traffic ? "on" : ""}`} onClick={() => setTraffic(!traffic)} aria-pressed={traffic} aria-label="Traffic" title={traffic ? "Hide road traffic" : "Show road traffic"}>
                <Icon name="car" size={17} />
              </button>
            )}
            {is3d && (
              <div className="map-menu-wrap">
                <button
                  className={`icon-btn ${linkPrefs.on || lens!=="infrastructure" ? "on" : ""}`}
                  onClick={() => setLinksMenu(!linksMenu)}
                  aria-expanded={linksMenu}
                  aria-haspopup="dialog"
                  aria-label="Connections"
                  title="Connections"
                >
                  <Icon name="network" size={17} />
                </button>
                {linksMenu && (
                  <ConnectionsMenu
                    prefs={{...linkPrefs,on:linkPrefs.on||lens!=="infrastructure"}}
                    counts={linkCounts}
                    types={LENS_TYPES[lens]}
                    picked={!!pickedLink}
                    onChange={p=>{setLinkPrefs(p);if(p.on===false){setLensState("infrastructure");save("mapLens","infrastructure");}setLinkSel(null);}}
                    onClear={() => setLinkSel(null)}
                    onClose={() => setLinksMenu(false)}
                  />
                )}
              </div>
            )}
            {is3d && !phone && (
              <div className="map-menu-wrap">
                <button
                  className={`icon-btn ${controlsHelp ? "on" : ""}`}
                  onClick={() => setControlsHelp(!controlsHelp)}
                  aria-expanded={controlsHelp}
                  aria-haspopup="dialog"
                  aria-label="Map controls"
                  aria-keyshortcuts="?"
                  title="Map controls for trackpad, mouse and keyboard (?)"
                >
                  <Icon name="keyboard" size={17} />
                </button>
                {controlsHelp && <ControlsHelp onClose={() => setControlsHelp(false)} />}
              </div>
            )}
            {is3d && (
              <button className="icon-btn" onClick={() => map3d.current?.rotate(-45)} aria-label="Rotate view" title="Rotate view (Q, E). Or drag with the right button, two fingers, or Shift held">
                <Icon name="rotate" size={17} />
              </button>
            )}
            <button className="icon-btn" onClick={fitAny} aria-label="Fit map" title="Fit map (0)">
              <Icon name="focus" size={17} />
            </button>
            <button className={`icon-btn ${showNamesOnZoom ? "on" : ""}`} onClick={() => { setShowNamesOnZoom(!showNamesOnZoom); save("mapNamesOnZoom", !showNamesOnZoom); }} aria-label="Show agent names when zoomed in" aria-pressed={showNamesOnZoom} title="Show agent and automation names when zoomed in. Selecting a project always reveals its names.">
              <Icon name="labels" size={17} />
            </button>
            <button className="icon-btn" onClick={() => zoomBy(1.25)} aria-label="Zoom in" title="Zoom in (+)">
              <Icon name="plus" size={17} />
            </button>
            <button className="icon-btn" onClick={() => zoomBy(0.8)} aria-label="Zoom out" title="Zoom out (−)">
              <Icon name="minus" size={17} />
            </button>
          </div>

          <div className="sr-only" aria-live="polite">
            {announce}
          </div>
          {cityAgents.panelOpen && (
            <Suspense fallback={<aside className={`city-agents ${phone ? "sheet" : ""}`} aria-busy="true"><p className="ca-fresh loading">Loading agents…</p></aside>}>
              <CityAgentsPanel mapOn={is3d} phone={phone} onClose={closeCityAgents} onLocate={(at) => map3d.current?.locate(at[0], at[1], at[2])} />
            </Suspense>
          )}
        </div>

        {libraryOpen && (
          <Suspense fallback={<aside className={`lib-drawer ${phone ? "sheet" : ""}`} aria-busy="true"><p className="lib-empty">Loading the Library…</p></aside>}>
            <OutputLibrary phone={phone} />
          </Suspense>
        )}

        {/* The drawing is decorative for assistive tech; this list carries the same content. */}
        <ul className="sr-only" aria-label="Projects on the map">
          {layout.districts.map((d) => (
            <li key={d.project.id}>
              <button tabIndex={-1} onClick={() => select({ kind: "project", id: d.project.id })}>
                {d.project.name}, {residentsLabel(d.crew.filter(isAiAgent).length, d.crew.filter(a => !isAiAgent(a)).length + d.lots.length)}
              </button>
            </li>
          ))}
        </ul>

        <ul className="sr-only" aria-label="Infrastructure tools">
          {layout.districts.flatMap(d => d.kiosks.map(k => <li key={`${d.project.id}:${k.service.id}`}><button onClick={() => select({ kind: "service", id: `${d.project.id}:${k.service.id}` })}>{k.service.name} · {d.project.name}</button></li>))}
        </ul>
        {is3d && mapLinks.length > 0 && (
          <ul className="sr-only" aria-label="Connections on the map">
            {mapLinks.map((l) => (
              <li key={l.id}>
                <button
                  tabIndex={-1}
                  onClick={() => {
                    select(null);
                    setLinkSel(l.id);
                  }}
                >
                  {linkTip(l.id)?.title} ({CONNECTION_STATUS_LABEL[l.status]})
                </button>
              </li>
            ))}
          </ul>
        )}

        {!office.projectId && barProject && selection && <ProjectBar d={{project:barProject,crew:catalog.agents.filter(a=>a.projectId===barProject.id),lots:[]}} title={barTitle} onOpenList={() => setView("agents")} />}
      </div>

      {!office.projectId && (pickedLink ? <ConnectionPanel c={pickedLink} onClose={() => setLinkSel(null)} /> : selection && <DetailPanel docked />)}
    </div>
  );
}

function capture(e: React.PointerEvent) {
  try {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  } catch {
    // The pointer may already be gone (a synthetic or cancelled touch).
  }
}

/** Midpoint and spread of two fingers. */
function pinchOf([a, b]: Pt[]) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
}
