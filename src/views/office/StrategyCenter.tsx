import { useCoreDemand, useCoreSnapshot } from "../../intelligenceCore/runtime";
import { currentMeeting, meetingWall } from "../../intelligenceCore/smartBuilding";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { ContactShadows, Html, MeshReflectorMaterial, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { wake } from "../../lib/power";
import type { LightMode } from "../map3d/living";
import { night as cityNight } from "../map3d/materials";
import { GALLERIA_NAME } from "../map3d/galleriaPlan";
import { useAtlas } from "../../state";
import { identityFor } from "../../registry/identity";
import { useGraphics, type GraphicsSpec } from "../../realism/graphics";
import { GraphicsPicker, RealismCanvas, StudioEnvironment, useLiveAtlas, type Former } from "../../realism/stage";
import { buildMaterialLibrary, type MaterialLibrary } from "../../realism/materials";
import { RealismAsset, type Placement } from "../../realism/assets";
import { drawWall, WALL_TABS, wallModel, type WallTab } from "../../realism/presentationWall";
import { strategyLayout } from "../../realism/roomLayouts";
import { assignSeats, strategyUnit, STRATEGY_NAME, STRATEGY_OFFICE_ID, STRATEGY_PLAN as P, type SeatAssignment } from "../../realism/strategyCenterPlan";
import { useInteraction } from "../../interaction/store";
import { chairId, strategyNavigator, strategyObjects } from "../../interaction/strategyCenterObjects";
import type { ActionId } from "../../interaction/types";
import { AgentFigures, InteractionDriver } from "./interaction/AgentFigures";
import { ChairOutline } from "./interaction/ChairOutline";
import { ActionRing, ActivityQueue, ChairPanel } from "./interaction/InteractionUI";
import { centroid } from "./galleriaFitout";
import CityOutside from "./CityOutside";
import { useInteriorTrackpad, lookHint } from "./useInteriorTrackpad";
import { enterBuilding } from "./store";
import "../../styles/skyline.css";
import "../../styles/strategy-center.css";
import "../../styles/interaction.css";

const HX = P.room.width / 2, HZ = P.room.depth / 2, H = P.room.height;
/** The Strategy Center sits on Floor 2 of Atlas Command Center, 13 m above the street (galleriaPlan.ts section). */
export const STRATEGY_FLOOR_Y = 13;
const backToCommandCenter = () => enterBuilding("atlas-galleria", true, 3);

function Camera() {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera, invalidate, size } = useThree();
  const phone = size.width < size.height;
  useLayoutEffect(() => {
    wake(1000);
    // From behind the head chair, down the table to the presentation wall (the references' view).
    camera.position.set(phone ? 6.4 : 6.3, 1.7, phone ? 0 : 2.2);
    (camera as THREE.PerspectiveCamera).fov = phone ? 70 : 52;
    camera.updateProjectionMatrix();
    controls.current?.target.set(-3, 1.25, 0);
    controls.current?.update();
    invalidate();
  }, [camera, invalidate, phone]);
  useInteriorTrackpad(() => controls.current, { x: HX - 0.6, z: HZ - 0.6 });
  return <OrbitControls ref={controls} makeDefault enablePan minDistance={1.5} maxDistance={HX + 2} maxPolarAngle={Math.PI * 0.62} minPolarAngle={Math.PI * 0.18} />;
}

/**
 * The glass walls, floor to ceiling: the library's room glass (materials.ts), which reflects the studio environment
 * when it's on and the same code-drawn sky as the Command Center's exterior when it's off.
 */
function Glass({ lib }: { lib: MaterialLibrary }) {
  const mat = lib.get("glass");
  return (
    <group>
      <mesh position={[0, P.windows.head / 2, -HZ + 0.03]} material={mat}><planeGeometry args={[P.room.width, P.windows.head]} /></mesh>
      <mesh position={[HX - 0.03, P.windows.head / 2, 0]} rotation-y={Math.PI / 2} material={mat}><planeGeometry args={[P.room.depth, P.windows.head]} /></mesh>
    </group>
  );
}

/** Cinematic only: a true mirror reflection in the polished stone, drawn as one extra blurred render of the room. */
function ReflectiveFloor({ lib }: { lib: MaterialLibrary }) {
  const map = useMemo(() => { const t = lib.stoneMap.clone(); t.repeat.set(P.room.width / 4, P.room.depth / 4); t.needsUpdate = true; return t; }, [lib]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, 0.004, 0]} receiveShadow>
      <planeGeometry args={[P.room.width, P.room.depth]} />
      <MeshReflectorMaterial map={map} blur={[300, 80]} resolution={1024} mixBlur={1} mixStrength={6} roughness={0.25} depthScale={0.8} minDepthThreshold={0.4} maxDepthThreshold={1.4} color="#9aa0a8" metalness={0.2} mirror={0.6} />
    </mesh>
  );
}

/** The presentation wall's live dashboard, drawn on a canvas that lights the screen. */
function Wall({ spec, tab, data, onClick }: { spec: GraphicsSpec; tab: WallTab; data: ReturnType<typeof wallModel>; onClick: () => void }) {
  const [w, h] = spec.wallPixels;
  const canvas = useMemo(() => Object.assign(document.createElement("canvas"), { width: w, height: h }), [w, h]);
  const texture = useMemo(() => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }, [canvas]);
  const { invalidate } = useThree();
  useEffect(() => { drawWall(canvas.getContext("2d")!, w, h, data, tab); texture.needsUpdate = true; invalidate(); }, [canvas, texture, data, tab, w, h, invalidate]);
  useEffect(() => () => texture.dispose(), [texture]);
  const sc = P.screen;
  return (
    <mesh position={[-HX + 0.11, sc.bottom + sc.height / 2, 0]} rotation-y={Math.PI / 2} onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <planeGeometry args={[sc.width, sc.height]} />
      <meshBasicMaterial map={texture} toneMapped={false} color="#e6e6e6" />
    </mesh>
  );
}

/** Where daylight and the coffer sit, as soft boxes for the studio environment's reflections. */
const FORMERS: Former[] = [
  { position: [0, 1.8, -8], scale: [16, 3.4, 1], color: "#ffffff", day: 3.5, night: 1.5 },
  { position: [9, 1.8, 0], rotation: [0, -Math.PI / 2, 0], scale: [10, 3.4, 1], color: "#fff4e6", day: 2.4, night: 1 },
  { position: [0, 5, 0], rotation: [Math.PI / 2, 0, 0], scale: [10, 1, 1], color: "#ffd29a", day: 2.2, night: 2.2 },
  { position: [0, 1.5, 8], rotation: [0, Math.PI, 0], scale: [16, 3.4, 1], color: "#7a5233", day: 0.6, night: 0.6 },
];

function Lights({ spec, night }: { spec: GraphicsSpec; night: boolean }) {
  const s = spec.shadowMap;
  // Without the studio environment (Performance) a brighter sky light stands in for its bounce.
  const fill = spec.environment ? 1 : 1.7;
  return (
    <>
      <hemisphereLight args={[night ? "#7d8db0" : "#f2f5f7", night ? "#2a2018" : "#6b5440", (night ? 0.35 : 0.95) * fill]} />
      {/* Daylight through the north and east glass. */}
      <directionalLight position={[12, 9, -10]} intensity={night ? 0.15 : 2.6} color={night ? "#9fb0d6" : "#fff2de"} castShadow={s > 0}
        shadow-mapSize={[s || 512, s || 512]} shadow-bias={-0.0004} shadow-normalBias={0.02}
        shadow-camera-left={-9} shadow-camera-right={9} shadow-camera-top={7} shadow-camera-bottom={-7} shadow-camera-near={1} shadow-camera-far={40} />
      {/* Warm architectural light: the coffer over the table, the presentation wall and a wash on the walnut walls. */}
      {[-3.2, 0, 3.2].map((x) => <pointLight key={x} position={[x, H - 0.4, 0]} color="#ffd29a" intensity={night ? 12 : 7} distance={10} decay={1.5} />)}
      <pointLight position={[-HX + 1.4, H - 0.5, 0]} color="#ffe0b0" intensity={night ? 7 : 4} distance={7} decay={1.6} />
      {[-4, 0, 4].map((x) => <pointLight key={`w${x}`} position={[x, H - 0.3, HZ - 0.7]} color="#ffc98a" intensity={night ? 6 : 3} distance={5} decay={1.7} />)}
      <StudioEnvironment spec={spec} night={night} formers={FORMERS} />
    </>
  );
}

function Room({ spec, night, onSeat, wall, tab, onWall }: { spec: GraphicsSpec; night: boolean; seats: SeatAssignment[]; onSeat: (i: number) => void; wall: ReturnType<typeof wallModel>; tab: WallTab; onWall: () => void }) {
  const lib = useMemo(() => buildMaterialLibrary(spec, night, undefined, true), [spec, night]);
  // The photographic textures arrive after the first frame; redraw once they have.
  const { invalidate: redraw } = useThree();
  useEffect(() => { let live = true; lib.ready.then(() => { if (live) redraw(); }); return () => { live = false; }; }, [lib, redraw]);
  useEffect(() => () => lib.dispose(), [lib]);
  useEffect(() => { (window as unknown as { __strategyCenter?: object }).__strategyCenter = { textureBytes: lib.textureBytes }; }, [lib]);
  const shadow = spec.shadowMap > 0;
  // One layout for this room and the building cutaway (realism/roomLayouts.ts); the chairs keep their seat order for picking.
  const layout = useMemo(() => strategyLayout(spec.decor === "all" ? "all" : "some"), [spec.decor]);
  const piece = (name: string) => layout.pieces.find((q) => q.name === name)!.items as Placement[];
  const origin = useMemo<Placement[]>(() => [{ p: [0, 0, 0] }], []);
  return (
    <group>
      <RealismAsset name="shell" items={origin} lib={lib} cast={false} receive={shadow} />
      <RealismAsset name="table" items={piece("table")} lib={lib} cast={shadow} receive={shadow} />
      {spec.decor === "all" && <RealismAsset name="table_planting" items={piece("table_planting")} lib={lib} cast={false} receive={false} />}
      <RealismAsset name={spec.lod === 0 ? "exec_chair" : "exec_chair_lod1"} items={piece("exec_chair")} lib={lib} cast={shadow} receive={shadow} onPick={onSeat} />
      <RealismAsset name="screen_frame" items={piece("screen_frame")} lib={lib} cast={false} receive={shadow} />
      <RealismAsset name="planter_tree" items={piece("planter_tree")} lib={lib} cast={shadow} receive={false} />
      {/* The room's walls, glazing and linear lights, from the shared architectural kit (assets/atlas-kit). */}
      <RealismAsset name="wall_panel" dir="atlas-kit" items={piece("wall_panel")} lib={lib} cast={false} receive={shadow} />
      <RealismAsset name="window_bay" dir="atlas-kit" items={piece("window_bay")} lib={lib} cast={false} receive={shadow} />
      <RealismAsset name="ceiling_light" dir="atlas-kit" items={piece("ceiling_light")} lib={lib} cast={false} receive={false} />
      {spec.floorReflection && <ReflectiveFloor lib={lib} />}
      {spec.contactShadows && <ContactShadows frames={1} position={[0, 0.016, 0]} scale={[P.room.width, P.room.depth]} resolution={512} blur={2.6} opacity={0.55} far={1.2} color="#000000" />}
      <Wall spec={spec} tab={tab} data={wall} onClick={onWall} />
      <Glass lib={lib} />
    </group>
  );
}

function SeatTags({ seats, picked, onSeat }: { seats: SeatAssignment[]; picked: number | null; onSeat: (i: number) => void }) {
  const { catalog } = useAtlas();
  const e = useInteraction();
  return (
    <>
      {seats.map((s, i) => {
        // A chair someone is using or walking to shows that agent's own tag over its figure instead.
        // The selected chair shows its action ring instead.
        if (e.holders(chairId(s.seat.index)).length || picked === i) return null;
        const label = s.holder.kind === "owner" ? s.holder.label : s.holder.kind === "agent" ? identityFor(s.holder.agentId, catalog.agents).name : "Open seat";
        return (
          <Html key={i} position={[s.seat.at[0], 1.62, s.seat.at[1]]} center zIndexRange={[20, 0]}>
            <button className={`sc-tag ${s.holder.kind}`} aria-pressed={picked === i} onClick={() => onSeat(i)} title={s.holder.kind === "agent" ? "Assigned seat" : undefined}>{label}</button>
          </Html>
        );
      })}
    </>
  );
}


/**
 * Atlas Strategy Center (Realism Engine pilot, behind Settings > Labs): an executive boardroom on Floor 2 of
 * Atlas Command Center. Blender-built furniture and architecture with baked light, physically based materials,
 * the live city outside the glass, each agent's assigned chair (named, as in a real boardroom) and a business intelligence wall fed by the
 * Command Center mission, the Task Center and the agent registry.
 *
 * Its chairs are the Agent Interaction Engine's first objects (Khaneil, Nov 30): tap a chair for the gold outline
 * and the action ring, choose an agent, and it walks in from the door, around the table, and sits. Work files a
 * real Task Center task; the agent shows Working only while that task runs.
 */
export default function StrategyCenter({ light }: { light: LightMode }) {
  const night = light === "night";
  const { spec, preset, chosen, power } = useGraphics();
  const { catalog } = useAtlas();
  const [tab, setTab] = useState<WallTab>("overview");
  const [picked, setPicked] = useState<number | null>(null);
  const [wallOpen, setWallOpen] = useState(false);
  const [agent, setAgent] = useState<string | null>(null);
  const [panel, setPanel] = useState<"menu" | "work" | "inspect">("menu");
  const engine = useInteraction();
  useEffect(() => { cityNight.value = night ? 1 : 0; }, [night]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); backToCommandCenter(); } }; window.addEventListener("keydown", k, true); return () => window.removeEventListener("keydown", k, true); }, []);

  const seats = useMemo(() => assignSeats(catalog.agents), [catalog.agents]);
  const nav = useMemo(() => strategyNavigator(), []);
  const objects = useMemo(() => strategyObjects(catalog.agents, seats), [catalog.agents, seats]);
  // The room registers its chairs with the engine while it is open; agents waiting for them carry on.
  useEffect(() => {
    const off = engine.registerRoom(STRATEGY_OFFICE_ID, nav, objects);
    engine.resume(STRATEGY_OFFICE_ID);
    return off;
  }, [engine, nav, objects]);
  const pickSeat = (i: number) => { setPicked(i); setWallOpen(false); setPanel("menu"); };
  // Tapping an agent selects it (its activity queue opens) and, when it is seated, opens its chair's menu.
  const pickAgent = (id: string) => {
    setAgent(id);
    const held = engine.agents.get(id)?.objectId;
    const i = held ? seats.findIndex((x) => chairId(x.seat.index) === held) : -1;
    if (i >= 0) pickSeat(i);
  };
  const chair = picked === null ? null : objects.find((o) => o.id === chairId(seats[picked].seat.index)) ?? null;
  const act = (a: ActionId) => {
    if (!chair) return;
    if (a === "inspect") return setPanel("inspect");
    if (a === "work") return setPanel("work");
    if (!agent) return;
    const r = engine.request(agent, chair.id, a);
    if (r.ok) setPicked(null);
  };
  // Phase 5: the wall's Meeting tab shows the current meeting mission from the Intelligence Core's own missions read.
  useCoreDemand();
  const core = useCoreSnapshot();
  const meeting = useMemo(() => meetingWall(core?.missions.state === "ready" ? currentMeeting(core.missions.value.missions) : null), [core?.missions]);
  const live = useLiveAtlas(seats.filter((s) => s.holder.kind === "agent").length, meeting);
  const wall = live.wall;
  const unit = strategyUnit();
  const anchor = centroid(unit.poly);

  return (
    <section className={`skyline-interior strategy-center ${night ? "night" : "day"}${chair ? " ix-menu-open" : ""}`} aria-label={`${STRATEGY_NAME} interior`} data-preset={preset}>
      <RealismCanvas night={night} spec={spec} preset={preset} power={power} camera={{ position: [6.3, 1.7, 2.2], fov: 52 }}>
        <Camera />
        <Lights spec={spec} night={night} />
        <Suspense fallback={null}>
          <Room spec={spec} night={night} seats={seats} onSeat={pickSeat} wall={wall} tab={tab} onWall={() => { setWallOpen(true); setPicked(null); }} />
          {chair && <ChairOutline object={chair} model={spec.lod === 0 ? "exec_chair" : "exec_chair_lod1"} />}
          <AgentFigures roomId={STRATEGY_OFFICE_ID} picked={agent} onPick={pickAgent} />
        </Suspense>
        <InteractionDriver />
        {chair && panel === "menu" && <ActionRing object={chair} agentId={agent} onAction={act} />}
        {/* The room's glass is drawn inside Room from the shared kit (PR #565), not here. */}
        <SeatTags seats={seats} picked={picked} onSeat={pickSeat} />
        {/* The live city outside, from this room's own place on Floor 2 (the Command Center's map footprint). */}
        <CityOutside building={GALLERIA_NAME} span={P.room.width} clearSpan={70} elevation={STRATEGY_FLOOR_Y}
          scaleOverride={(s) => (s.galleria ? 1 / s.galleria.s : undefined)}
          anchorAt={(s) => { if (!s.galleria) return; const [x, z] = s.galleria.toMap(anchor as [number, number]); return { x, z }; }} />
      </RealismCanvas>
      <header className="skyline-interior-head">
        <button onClick={backToCommandCenter} aria-label="Back to Atlas Command Center, Floor 2">← Command Center</button>
        <div><small>ATLAS COMMAND CENTER · FLOOR 2</small><strong>{STRATEGY_NAME}</strong></div>
      </header>
      <nav className="sc-wall-tabs" aria-label="Presentation wall">
        <strong>Presentation wall</strong>
        {WALL_TABS.map((t) => <button key={t.tab} aria-pressed={tab === t.tab} onClick={() => { setTab(t.tab); setWallOpen(true); setPicked(null); }}>{t.label}</button>)}
        <GraphicsPicker chosen={chosen} preset={preset} />
      </nav>
      {chair && <ChairPanel object={chair} agentId={agent} onAgent={setAgent} mode={panel} onMode={setPanel} onClose={() => setPicked(null)} onDone={() => setPicked(null)} />}
      {agent && <ActivityQueue agentId={agent} onClose={() => setAgent(null)} />}
      {wallOpen && !chair && <WallCard tab={tab} onClose={() => setWallOpen(false)} />}
      {!chair && !wallOpen && !agent && <aside className="skyline-interior-note">{STRATEGY_NAME}<span>Tap a chair to send an agent there: sit, work on a real task, attend a meeting or relax. Or tap the presentation wall for live missions, tasks and agents. {lookHint()}</span></aside>}
    </section>
  );
}

function WallCard({ tab, onClose }: { tab: WallTab; onClose: () => void }) {
  const { setView } = useAtlas();
  const text: Record<WallTab, string> = {
    overview: "Open tasks, approvals, agents that need attention and the Command Center mission, live from Atlas.",
    tasks: "Every task by status and the latest five, from the Task Center.",
    agents: "Every agent's status from the agent registry, and who is seated here.",
    mission: "The Command Center's daily System Health Check mission and its last n8n run.",
    meeting: "The current strategy meeting: each agent's agenda item and status, and the findings they hand in, from the meeting mission's own records.",
  };
  return (
    <aside className="sc-card">
      <button className="sc-x" onClick={onClose} aria-label="Close">×</button>
      <b>{WALL_TABS.find((t) => t.tab === tab)!.label}</b>
      <span>{text[tab]}</span>
      <div className="sc-actions">
        <button onClick={() => setView("tasks")}>Open Task Center</button>
        <button onClick={() => setView("command-center")}>Open Command Center</button>
      </div>
    </aside>
  );
}
