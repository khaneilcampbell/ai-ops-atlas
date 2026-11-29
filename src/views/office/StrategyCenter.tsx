import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Html, Lightformer, MeshReflectorMaterial, OrbitControls } from "@react-three/drei";
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { usePageVisible, wake } from "../../lib/power";
import { useReducedMotion } from "../../lib/motion";
import { relative } from "../../lib/time";
import { FramePacer } from "../map3d/pacer";
import type { LightMode } from "../map3d/living";
import { night as cityNight } from "../map3d/materials";
import { GALLERIA_NAME } from "../map3d/galleriaPlan";
import { useAtlas } from "../../state";
import { useIntel } from "../../intel/state";
import { useN8nRuns } from "../../n8n/runs";
import { useTasks } from "../../tasks/store";
import { MISSION, MISSION_STATUS_LABEL, missionStatus } from "../../commandCenter/mission";
import { agentStatuses, IDENTITY_STATUS_LABEL, type IdentityStatus } from "../../registry/agentStatus";
import { buildRegistry } from "../../registry/registry";
import { identityFor } from "../../registry/identity";
import { AgentAvatar, useAgentIdentity } from "../../components/AgentIdentity";
import { GRAPHICS_PRESETS, setGraphicsPreset, useGraphics, type GraphicsSpec } from "../../realism/graphics";
import { buildMaterialLibrary, type MaterialLibrary } from "../../realism/materials";
import { RealismAsset, type Placement } from "../../realism/assets";
import { drawWall, WALL_TABS, wallModel, type WallTab } from "../../realism/presentationWall";
import { assignSeats, strategyUnit, STRATEGY_NAME, STRATEGY_PLAN as P, type SeatAssignment } from "../../realism/strategyCenterPlan";
import { centroid } from "./galleriaFitout";
import CityOutside from "./CityOutside";
import { useInteriorTrackpad, lookHint } from "./useInteriorTrackpad";
import { enterBuilding } from "./store";
import "../../styles/skyline.css";
import "../../styles/strategy-center.css";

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

/** The glass walls: barely tinted panes in the city's green-gray, which reflect the studio environment when it's on. */
function Glass({ night }: { night: boolean }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#a9c2b8", transparent: true, opacity: night ? 0.1 : 0.14, roughness: 0.04, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide }), [night]);
  useEffect(() => () => mat.dispose(), [mat]);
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
      {spec.environment && (
        <Environment resolution={256} frames={1} environmentIntensity={night ? 0.35 : 0.7}>
          <Lightformer form="rect" intensity={night ? 1.5 : 3.5} color="#ffffff" position={[0, 1.8, -8]} scale={[16, 3.4, 1]} />
          <Lightformer form="rect" intensity={night ? 1 : 2.4} color="#fff4e6" position={[9, 1.8, 0]} rotation-y={-Math.PI / 2} scale={[10, 3.4, 1]} />
          <Lightformer form="rect" intensity={2.2} color="#ffd29a" position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[10, 1, 1]} />
          <Lightformer form="rect" intensity={0.6} color="#7a5233" position={[0, 1.5, 8]} rotation-y={Math.PI} scale={[16, 3.4, 1]} />
        </Environment>
      )}
    </>
  );
}

function Room({ spec, night, seats, onSeat, wall, tab, onWall }: { spec: GraphicsSpec; night: boolean; seats: SeatAssignment[]; onSeat: (i: number) => void; wall: ReturnType<typeof wallModel>; tab: WallTab; onWall: () => void }) {
  const lib = useMemo(() => buildMaterialLibrary(spec, night), [spec, night]);
  useEffect(() => () => lib.dispose(), [lib]);
  useEffect(() => { (window as unknown as { __strategyCenter?: object }).__strategyCenter = { textureBytes: lib.textureBytes }; }, [lib]);
  const shadow = spec.shadowMap > 0;
  const chairs = useMemo<Placement[]>(() => seats.map((s) => ({ p: [s.seat.at[0], 0, s.seat.at[1]], yaw: s.seat.yaw })), [seats]);
  const origin = useMemo<Placement[]>(() => [{ p: [0, 0, 0] }], []);
  const frame = useMemo<Placement[]>(() => [{ p: [-HX + 0.12, 0, 0], yaw: Math.PI / 2 }], []);
  const trees = useMemo<Placement[]>(() => spec.decor === "all" ? [{ p: [HX - 0.9, 0, HZ - 0.9] }, { p: [-HX + 0.9, 0, -HZ + 0.9] }, { p: [-HX + 0.9, 0, HZ - 0.9] }] : [{ p: [HX - 0.9, 0, HZ - 0.9] }], [spec.decor]);
  return (
    <group>
      <RealismAsset name="shell" items={origin} lib={lib} cast={false} receive={shadow} />
      <RealismAsset name="table" items={origin} lib={lib} cast={shadow} receive={shadow} />
      {spec.decor === "all" && <RealismAsset name="table_planting" items={origin} lib={lib} cast={false} receive={false} />}
      <RealismAsset name={spec.lod === 0 ? "exec_chair" : "exec_chair_lod1"} items={chairs} lib={lib} cast={shadow} receive={shadow} onPick={onSeat} />
      <RealismAsset name="screen_frame" items={frame} lib={lib} cast={false} receive={shadow} />
      <RealismAsset name="planter_tree" items={trees} lib={lib} cast={shadow} receive={false} />
      {spec.floorReflection && <ReflectiveFloor lib={lib} />}
      {spec.contactShadows && <ContactShadows frames={1} position={[0, 0.016, 0]} scale={[P.room.width, P.room.depth]} resolution={512} blur={2.6} opacity={0.55} far={1.2} color="#000000" />}
      <Wall spec={spec} tab={tab} data={wall} onClick={onWall} />
    </group>
  );
}

function SeatTags({ seats, picked, onSeat }: { seats: SeatAssignment[]; picked: number | null; onSeat: (i: number) => void }) {
  const { catalog } = useAtlas();
  return (
    <>
      {seats.map((s, i) => {
        const label = s.holder.kind === "owner" ? s.holder.label : s.holder.kind === "agent" ? identityFor(s.holder.agentId, catalog.agents).name : "Open seat";
        return (
          <Html key={i} position={[s.seat.at[0], 1.62, s.seat.at[1]]} center zIndexRange={[20, 0]}>
            <button className={`sc-tag ${s.holder.kind}`} aria-pressed={picked === i} onClick={() => onSeat(i)}>{label}</button>
          </Html>
        );
      })}
    </>
  );
}

function SeatCard({ s, status, openTasks, onClose }: { s: SeatAssignment; status: IdentityStatus; openTasks: number; onClose: () => void }) {
  const { setView, select } = useAtlas();
  const agentId = s.holder.kind === "agent" ? s.holder.agentId : "";
  const who = useAgentIdentity(agentId);
  if (s.holder.kind === "owner") return <aside className="sc-card"><button className="sc-x" onClick={onClose} aria-label="Close">×</button><b>Khaneil</b><span>Head of the table. The presentation wall faces this chair.</span></aside>;
  if (s.holder.kind === "open") return <aside className="sc-card"><button className="sc-x" onClick={onClose} aria-label="Close">×</button><b>Open seat</b><span>No agent is assigned here yet. Seats follow the essential roles and the Command Center team.</span></aside>;
  return (
    <aside className="sc-card">
      <button className="sc-x" onClick={onClose} aria-label="Close">×</button>
      <div className="sc-who"><AgentAvatar identity={who} size={48} status={status} /><div><b className="selectable">{who.name}</b><span>{s.holder.role}</span><small>{IDENTITY_STATUS_LABEL[status]} · {openTasks} open task{openTasks === 1 ? "" : "s"}</small></div></div>
      <div className="sc-actions">
        <button onClick={() => { select({ kind: "agent", id: agentId }); setView("agents"); }}>Open agent</button>
        <button onClick={() => setView("tasks")}>Open Task Center</button>
      </div>
    </aside>
  );
}

/**
 * Atlas Strategy Center (Realism Engine pilot, behind Settings > Labs): an executive boardroom on Floor 2 of
 * Atlas Command Center. Blender-built furniture and architecture with baked light, physically based materials,
 * the live city outside the glass, each agent's assigned chair (named, as in a real boardroom) and a business intelligence wall fed by the
 * Command Center mission, the Task Center and the agent registry. Read-only: its buttons open the existing tabs.
 */
export default function StrategyCenter({ light }: { light: LightMode }) {
  const night = light === "night";
  const reduced = useReducedMotion();
  const visible = usePageVisible();
  const { spec, preset, chosen, power } = useGraphics();
  const { catalog, repos } = useAtlas();
  const { telemetry } = useIntel();
  const n8n = useN8nRuns();
  const tasks = useTasks();
  const [now] = useState(() => Date.now());
  const [tab, setTab] = useState<WallTab>("overview");
  const [picked, setPicked] = useState<number | null>(null);
  const [wallOpen, setWallOpen] = useState(false);
  useEffect(() => { cityNight.value = night ? 1 : 0; }, [night]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); backToCommandCenter(); } }; window.addEventListener("keydown", k, true); return () => window.removeEventListener("keydown", k, true); }, []);

  const seats = useMemo(() => assignSeats(catalog.agents), [catalog.agents]);
  const statuses = useMemo(() => agentStatuses(catalog.agents, new Map(buildRegistry(catalog, repos, telemetry).map((e) => [e.profile.id, e.telemetry]))), [catalog, repos, telemetry]);
  const ms = missionStatus(n8n, now);
  const lastRun = ms.workflow?.runs.find((r) => r.stoppedAt)?.stoppedAt ?? null;
  const wall = useMemo(() => wallModel({
    mission: ms.status === "not-connected" || ms.status === "loading" ? null : { name: MISSION.name, status: ms.status, statusLabel: MISSION_STATUS_LABEL[ms.status], lastRun: lastRun ? relative(lastRun) : null },
    tasks: tasks.map((t) => ({ title: t.title, status: t.status, agentName: t.agentName, createdAt: t.createdAt })),
    statuses: catalog.agents.filter((a) => a.status !== "retired").map((a) => statuses.get(a.id)?.status ?? "unknown"),
    seated: seats.filter((s) => s.holder.kind === "agent").length,
    asOf: new Date(now).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
  }), [ms.status, lastRun, tasks, catalog.agents, statuses, seats, now]);
  const pickedSeat = picked === null ? null : seats[picked];
  const seatStatus = pickedSeat?.holder.kind === "agent" ? statuses.get(pickedSeat.holder.agentId)?.status ?? "unknown" : "unknown";
  const openTasks = pickedSeat?.holder.kind === "agent" ? tasks.filter((t) => t.agentId === (pickedSeat.holder as { agentId: string }).agentId && !["completed", "cancelled"].includes(t.status)).length : 0;
  const unit = strategyUnit();
  const anchor = centroid(unit.poly);
  const dpr = Math.min(power.maxDpr, preset === "performance" ? 1 : preset === "balanced" ? 1.5 : 2);

  return (
    <section className={`skyline-interior strategy-center ${night ? "night" : "day"}`} aria-label={`${STRATEGY_NAME} interior`} data-preset={preset}>
      <Canvas
        style={{ position: "absolute", inset: 0, zIndex: 0 }}
        frameloop={visible ? "demand" : "never"}
        dpr={[1, dpr]}
        shadows={spec.shadowMap > 0}
        camera={{ position: [6.3, 1.7, 2.2], fov: 52, near: 0.1, far: 900 }}
        gl={{ antialias: !spec.post, powerPreference: "high-performance" }}
        onCreated={({ gl }) => { gl.toneMapping = spec.post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping; gl.toneMappingExposure = night ? 1.0 : 1.15; }}
      >
        <FramePacer profile={power} running={!reduced} />
        <color attach="background" args={[night ? "#0d1626" : "#cfdce6"]} />
        <fog attach="fog" args={[night ? "#0d1626" : "#cfdce6", 120, 700]} />
        <Camera />
        <Lights spec={spec} night={night} />
        <Suspense fallback={null}>
          <Room spec={spec} night={night} seats={seats} onSeat={(i) => { setPicked(i); setWallOpen(false); }} wall={wall} tab={tab} onWall={() => { setWallOpen(true); setPicked(null); }} />
        </Suspense>
        <Glass night={night} />
        <SeatTags seats={seats} picked={picked} onSeat={(i) => { setPicked(i); setWallOpen(false); }} />
        {/* The live city outside, from this room's own place on Floor 2 (the Command Center's map footprint). */}
        <CityOutside building={GALLERIA_NAME} span={P.room.width} clearSpan={70} elevation={STRATEGY_FLOOR_Y}
          scaleOverride={(s) => (s.galleria ? 1 / s.galleria.s : undefined)}
          anchorAt={(s) => { if (!s.galleria) return; const [x, z] = s.galleria.toMap(anchor as [number, number]); return { x, z }; }} />
        {spec.post && (
          <EffectComposer multisampling={4}>
            <N8AO aoRadius={0.6} intensity={1.4} distanceFalloff={0.6} quality="medium" />
            <Bloom luminanceThreshold={0.92} intensity={0.35} mipmapBlur />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            <SMAA />
          </EffectComposer>
        )}
      </Canvas>
      <header className="skyline-interior-head">
        <button onClick={backToCommandCenter} aria-label="Back to Atlas Command Center, Floor 2">← Command Center</button>
        <div><small>ATLAS COMMAND CENTER · FLOOR 2</small><strong>{STRATEGY_NAME}</strong></div>
      </header>
      <nav className="sc-wall-tabs" aria-label="Presentation wall">
        <strong>Presentation wall</strong>
        {WALL_TABS.map((t) => <button key={t.tab} aria-pressed={tab === t.tab} onClick={() => { setTab(t.tab); setWallOpen(true); setPicked(null); }}>{t.label}</button>)}
        <label className="sc-preset">Graphics
          <select value={chosen} onChange={(e) => setGraphicsPreset(e.target.value as typeof chosen)} aria-label="Graphics preset">
            {GRAPHICS_PRESETS.map((g) => <option key={g.preset} value={g.preset}>{g.label}</option>)}
          </select>
          {preset !== chosen && <small>Drawing {GRAPHICS_PRESETS.find((g) => g.preset === preset)!.label} to keep Atlas smooth</small>}
        </label>
      </nav>
      {pickedSeat && <SeatCard s={pickedSeat} status={seatStatus} openTasks={openTasks} onClose={() => setPicked(null)} />}
      {wallOpen && !pickedSeat && <WallCard tab={tab} onClose={() => setWallOpen(false)} />}
      {!pickedSeat && !wallOpen && <aside className="skyline-interior-note">{STRATEGY_NAME}<span>Tap a chair to see who sits there, or the presentation wall for live missions, tasks and agents. {lookHint()}</span></aside>}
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
