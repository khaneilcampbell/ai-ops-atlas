import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { wake } from "../../lib/power";
import type { LightMode } from "../map3d/living";
import { night as cityNight } from "../map3d/materials";
import { GALLERIA_NAME } from "../map3d/galleriaPlan";
import { useAtlas } from "../../state";
import { IDENTITY_STATUS_LABEL, type IdentityStatus } from "../../registry/agentStatus";
import { identityFor } from "../../registry/identity";
import { useGraphics, type GraphicsSpec } from "../../realism/graphics";
import { buildMaterialLibrary, type MaterialLibrary } from "../../realism/materials";
import { RealismAsset, type Placement } from "../../realism/assets";
import { drawWall, WALL_TABS, type WallTab, type wallModel } from "../../realism/presentationWall";
import { AgentCard, GraphicsPicker, RealismCanvas, StudioEnvironment, useLiveAtlas, type Former } from "../../realism/stage";
import { drawDeskScreens, atlasSize, tileUv, type DeskScreen } from "../../realism/deskScreens";
import { ATRIUM_X, MISSION_NAME, MISSION_PLAN as P, MISSION_POLY, deskLocal as local, deskMonitors, missionDesks, missionUnit, opsWall, opsWallPanels, workstations, insideRoom, type DeskHolder } from "../../realism/missionControlPlan";
import { centroid } from "./galleriaFitout";
import CityOutside from "./CityOutside";
import { useInteriorTrackpad, lookHint } from "./useInteriorTrackpad";
import { enterBuilding } from "./store";
import "../../styles/skyline.css";
import "../../styles/strategy-center.css";

/**
 * Atlas Mission Control (Khaneil, 2026-11-30): the Command Center's agent workspace on Floor 2, the first room of the
 * Command Center realism upgrade after the Strategy Center. Real-scale walnut workstations on a graphite floor under
 * the building's own glass, the Command Center's agents at the desks the cutaway shows, monitors drawn from each
 * agent's live status and open tasks, and the operations wall on the atrium side. Read-only: no workflow runs here.
 */
const H = P.room.height, HEAD = P.windows.head;
const backToCommandCenter = () => enterBuilding("atlas-galleria", true, 3);
const WS = P.workstation;
const zs = MISSION_POLY.map((p) => p[1]), xs = MISSION_POLY.map((p) => p[0]);
const ZMIN = Math.min(...zs), ZMAX = Math.max(...zs), XMIN = Math.min(...xs);

function Camera() {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera, invalidate, size } = useThree();
  const phone = size.width < size.height;
  useLayoutEffect(() => {
    wake(1000);
    // From the outer glass at the north end, across the workstations to the operations wall on the atrium side.
    camera.position.set(phone ? -5.2 : -5.6, 1.75, phone ? 13 : 12.5);
    (camera as THREE.PerspectiveCamera).fov = phone ? 72 : 56;
    camera.updateProjectionMatrix();
    controls.current?.target.set(ATRIUM_X - 2, 1.35, -3);
    controls.current?.update();
    invalidate();
  }, [camera, invalidate, phone]);
  useInteriorTrackpad(() => controls.current, { x: (ATRIUM_X - XMIN) / 2, z: (ZMAX - ZMIN) / 2 - 1 });
  return <OrbitControls ref={controls} makeDefault enablePan minDistance={1.5} maxDistance={26} maxPolarAngle={Math.PI * 0.62} minPolarAngle={Math.PI * 0.16} />;
}

/**
 * Glass on every edge of the room up to the window head: the curtain wall outside, the partition to the atrium. The
 * material is the library's floor-to-ceiling glass (materials.ts), which reflects the same code-drawn sky as the
 * Command Center's exterior.
 */
function Glass({ lib }: { lib: MaterialLibrary }) {
  const w = P.opsWall;
  const panes = useMemo(() => {
    const out: { x: number; z: number; len: number; yaw: number }[] = [];
    MISSION_POLY.forEach((a, i) => {
      const b = MISSION_POLY[(i + 1) % MISSION_POLY.length];
      const atrium = Math.abs(a[0] - ATRIUM_X) < 1e-6 && Math.abs(b[0] - ATRIUM_X) < 1e-6;
      const add = (p: number[], q: number[]) => out.push({ x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2, len: Math.hypot(q[0] - p[0], q[1] - p[1]), yaw: -Math.atan2(q[1] - p[1], q[0] - p[0]) });
      // The atrium glass stops either side of the walnut wall that holds the operations wall.
      if (atrium) { const [lo, hi] = a[1] < b[1] ? [a, b] : [b, a]; add(lo, [ATRIUM_X, w.z0]); add([ATRIUM_X, w.z1], hi); } else add(a, b);
    });
    return out;
  }, [w.z0, w.z1]);
  const mat = lib.get("glass");
  return <group>{panes.map((p, i) => <mesh key={i} position={[p.x, HEAD / 2, p.z]} rotation-y={p.yaw} material={mat}><planeGeometry args={[p.len, HEAD]} /></mesh>)}</group>;
}

/**
 * The operations wall: one live canvas (presentationWall.ts) shown across opsWall.segments flat panels standing on an
 * arc (missionControlPlan.ts opsWallPanels), each panel a view of its slice of the same texture: one upload, one
 * draw per panel, and the Blender frame's mullions on the joints.
 */
function OpsWall({ spec, tab, data, onClick }: { spec: GraphicsSpec; tab: WallTab; data: ReturnType<typeof wallModel>; onClick: () => void }) {
  const [w] = spec.wallPixels;
  const canvas = useMemo(() => Object.assign(document.createElement("canvas"), { width: w, height: Math.round(w * P.opsWall.screen[1] / P.opsWall.screen[0]) }), [w]);
  const texture = useMemo(() => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }, [canvas]);
  const { invalidate } = useThree();
  useEffect(() => { drawWall(canvas.getContext("2d")!, canvas.width, canvas.height, data, tab); texture.needsUpdate = true; invalidate(); }, [canvas, texture, data, tab, invalidate]);
  const panels = useMemo(() => opsWallPanels().map((p) => {
    const t = texture.clone(); t.offset.set(p.u0, 0); t.repeat.set(p.u1 - p.u0, 1);
    return { ...p, m: new THREE.MeshBasicMaterial({ map: t, toneMapped: false, color: "#e6e6e6" }) };
  }), [texture]);
  useEffect(() => () => { texture.dispose(); for (const p of panels) { p.m.map?.dispose(); p.m.dispose(); } }, [texture, panels]);
  const o = opsWall();
  return (
    <group name="ops-wall">
      {panels.map((p, i) => (
        <mesh key={i} position={[p.x, o.bottom + o.height / 2, p.z]} rotation-y={p.yaw} material={p.m} onClick={(e) => { e.stopPropagation(); onClick(); }}>
          <planeGeometry args={[p.width - 0.012, o.height]} />
        </mesh>
      ))}
    </group>
  );
}

/** The three monitors of every occupied desk, each a plane showing its part of that desk's tile in the shared atlas. */
function Screens({ desks, screens, onPick }: { desks: ReturnType<typeof workstations>; screens: (DeskScreen | null)[]; onPick: (i: number) => void }) {
  const { invalidate } = useThree();
  const { w, h } = atlasSize(screens.length);
  const canvas = useMemo(() => Object.assign(document.createElement("canvas"), { width: w, height: h }), [w, h]);
  const base = useMemo(() => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }, [canvas]);
  useEffect(() => { drawDeskScreens(canvas.getContext("2d")!, screens); base.needsUpdate = true; invalidate(); }, [canvas, base, screens, invalidate]);
  // One material per monitor, each a view (offset and repeat) of the same texture source: one upload for the room.
  const mats = useMemo(() => screens.flatMap((s, i) => s ? ([0, 1, 2] as const).map((part) => {
    const t = base.clone(); const uv = tileUv(i, screens.length, part); t.offset.set(uv.u, uv.v); t.repeat.set(uv.uw, uv.vh);
    return { i, part, m: new THREE.MeshBasicMaterial({ map: t, toneMapped: false, color: "#d8d8d8" }) };
  }) : []), [base, screens]);
  useEffect(() => () => { base.dispose(); for (const x of mats) { x.m.map?.dispose(); x.m.dispose(); } }, [base, mats]);
  const [sw, sh] = WS.screen;
  // Left to right as the user sees them: the monitor turned in from the left, the centre one, then the right one.
  const mons = useMemo(() => { const [c, l, r] = deskMonitors(); return [l, c, r]; }, []);
  return (
    <group>
      {mats.map(({ i, part, m }) => {
        const d = desks[i], mon = mons[part];
        // The screen face sits just in front of the Blender monitor's black glass (build_mission_control.py).
        const [x, z] = local(d.at, d.yaw, mon.x + Math.sin(mon.turn) * 0.004, mon.z - 0.008 + Math.cos(mon.turn) * 0.004);
        return (
          <mesh key={`${i}-${part}`} position={[x, WS.screenY, z]} rotation-y={d.yaw + mon.turn} material={m} onClick={(e) => { e.stopPropagation(); onPick(i); }}>
            <planeGeometry args={[sw - 0.02, sh - 0.02]} />
          </mesh>
        );
      })}
    </group>
  );
}

const FORMERS: Former[] = [
  { position: [-12, 2, 0], rotation: [0, Math.PI / 2, 0], scale: [40, 3.4, 1], color: "#ffffff", day: 3.2, night: 1.2 },
  { position: [0, 2, -26], scale: [16, 3.4, 1], color: "#fff4e6", day: 2.2, night: 0.8 },
  { position: [0, 5, 0], rotation: [Math.PI / 2, 0, 0], scale: [14, 30, 1], color: "#ffe2b8", day: 1.6, night: 2 },
  { position: [12, 1.6, 0], rotation: [0, -Math.PI / 2, 0], scale: [12, 3, 1], color: "#7a5233", day: 0.6, night: 0.6 },
];

function Lights({ spec, night }: { spec: GraphicsSpec; night: boolean }) {
  const s = spec.shadowMap, fill = spec.environment ? 1 : 1.7;
  const lamps = useMemo(() => { const out: [number, number][] = []; for (const x of [-3, 5]) for (let z = ZMIN + 6; z < ZMAX - 4; z += 8) if (insideRoom(x, z)) out.push([x, z]); return out; }, []);
  return (
    <>
      <hemisphereLight args={[night ? "#7d8db0" : "#f2f5f7", night ? "#2a2018" : "#5d5146", (night ? 0.35 : 0.9) * fill]} />
      {/* Daylight through the outer glass on the east (room -x) and south. */}
      <directionalLight position={[-16, 12, -8]} intensity={night ? 0.12 : 2.4} color={night ? "#9fb0d6" : "#fff2de"} castShadow={s > 0}
        shadow-mapSize={[s || 512, s || 512]} shadow-bias={-0.0004} shadow-normalBias={0.03}
        shadow-camera-left={-14} shadow-camera-right={14} shadow-camera-top={26} shadow-camera-bottom={-26} shadow-camera-near={1} shadow-camera-far={60} />
      {lamps.map(([x, z]) => <pointLight key={`${x},${z}`} position={[x, H - 0.4, z]} color="#ffe2b8" intensity={night ? 9 : 5} distance={11} decay={1.5} />)}
      <pointLight position={[ATRIUM_X - 2, H - 0.5, 0]} color="#ffe0b0" intensity={night ? 7 : 4} distance={8} decay={1.6} />
      <StudioEnvironment spec={spec} night={night} formers={FORMERS} />
    </>
  );
}

function Room({ spec, night, desks, holders, screens, onDesk, wall, tab, onWall }: {
  spec: GraphicsSpec; night: boolean; desks: ReturnType<typeof workstations>; holders: DeskHolder[]; screens: (DeskScreen | null)[];
  onDesk: (i: number) => void; wall: ReturnType<typeof wallModel>; tab: WallTab; onWall: () => void;
}) {
  const lib = useMemo(() => buildMaterialLibrary(spec, night, P.uvScale), [spec, night]);
  useEffect(() => () => lib.dispose(), [lib]);
  useEffect(() => { (window as unknown as { __missionControl?: object }).__missionControl = { textureBytes: lib.textureBytes, desks: desks.length, seated: holders.length }; }, [lib, desks.length, holders.length]);
  const shadow = spec.shadowMap > 0;
  const origin = useMemo<Placement[]>(() => [{ p: [0, 0, 0] }], []);
  const deskItems = useMemo<Placement[]>(() => desks.map((d) => ({ p: [d.at[0], 0, d.at[1]], yaw: d.yaw })), [desks]);
  // Chairs pulled out a little at empty desks, tucked in where an agent works.
  const chairs = useMemo<Placement[]>(() => desks.map((d) => { const busy = holders.some((h) => h.index === d.index); const [x, z] = local(d.at, d.yaw, 0, busy ? 0.55 : 0.85); return { p: [x, 0, z], yaw: d.yaw + (busy ? 0 : 0.35) }; }), [desks, holders]);
  const o = opsWall();
  const frame = useMemo<Placement[]>(() => [{ p: [o.x - 0.02, 0, o.z], yaw: 0 }], [o.x, o.z]);
  const trees = useMemo<Placement[]>(() => {
    const spots: [number, number][] = [[ATRIUM_X - 0.9, P.opsWall.z0 - 1.2], [ATRIUM_X - 0.9, P.opsWall.z1 + 1.2], [ATRIUM_X - 0.9, ZMIN + 3], [ATRIUM_X - 0.9, ZMAX - 3]];
    return spots.filter(([x, z]) => insideRoom(x, z)).slice(0, spec.decor === "all" ? 4 : 2).map(([x, z]) => ({ p: [x, 0, z] }));
  }, [spec.decor]);
  return (
    <group>
      <RealismAsset dir="mission-control" name="mc_shell" items={origin} lib={lib} cast={false} receive={shadow} />
      <RealismAsset dir="mission-control" name="workstation" items={deskItems} lib={lib} cast={shadow} receive={shadow} onPick={onDesk} />
      <RealismAsset dir="mission-control" name={spec.lod === 0 ? "task_chair" : "task_chair_lod1"} items={chairs} lib={lib} cast={shadow} receive={shadow} onPick={onDesk} />
      <RealismAsset dir="mission-control" name="ops_wall_frame" items={frame} lib={lib} cast={false} receive={shadow} />
      <RealismAsset name="planter_tree" items={trees} lib={lib} cast={shadow} receive={false} />
      <Screens desks={desks} screens={screens} onPick={onDesk} />
      <OpsWall spec={spec} tab={tab} data={wall} onClick={onWall} />
      <Glass lib={lib} />
    </group>
  );
}

const TONE: Record<IdentityStatus, DeskScreen["statusTone"]> = { ready: "ok", working: "ok", completed: "ok", waiting: "warn", queued: "warn", stale: "warn", failed: "bad", cancelled: "idle", off: "idle", unknown: "idle" };

export default function MissionControl({ light }: { light: LightMode }) {
  const night = light === "night";
  const { spec, preset, chosen, power } = useGraphics();
  const { catalog } = useAtlas();
  const [tab, setTab] = useState<WallTab>("agents");
  const [picked, setPicked] = useState<number | null>(null);
  const [wallOpen, setWallOpen] = useState(false);
  useEffect(() => { cityNight.value = night ? 1 : 0; }, [night]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); backToCommandCenter(); } }; window.addEventListener("keydown", k, true); return () => window.removeEventListener("keydown", k, true); }, []);

  const desks = useMemo(() => workstations(), []);
  const holders = useMemo(() => missionDesks(catalog.agents), [catalog.agents]);
  const live = useLiveAtlas(holders.length);
  const screens = useMemo<(DeskScreen | null)[]>(() => desks.map((d) => {
    const h = holders.find((x) => x.index === d.index);
    if (!h) return null;
    const st = live.statusOf(h.agent.id), who = identityFor(h.agent.id, catalog.agents);
    const mine = live.tasks.filter((t) => t.agentId === h.agent.id);
    const tasks = mine.filter((t) => !["completed", "cancelled"].includes(t.status)).map((t) => t.title);
    const done = mine.filter((t) => t.status === "completed").sort((a, b) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt)).map((t) => t.title);
    return { name: who.name, role: h.agent.name, status: IDENTITY_STATUS_LABEL[st], statusTone: TONE[st], tasks, done };
  }), [desks, holders, live, catalog.agents]);
  const pickedHolder = picked === null ? null : holders.find((h) => h.index === picked) ?? null;
  const unit = missionUnit();
  const anchor = centroid(unit.poly);

  return (
    <section className={`skyline-interior strategy-center mission-control ${night ? "night" : "day"}`} aria-label={`${MISSION_NAME} interior`} data-preset={preset}>
      <RealismCanvas night={night} spec={spec} preset={preset} power={power} camera={{ position: [-5.6, 1.75, 12.5], fov: 56 }}>
        <Camera />
        <Lights spec={spec} night={night} />
        <Suspense fallback={null}>
          <Room spec={spec} night={night} desks={desks} holders={holders} screens={screens} onDesk={(i) => { setPicked(i); setWallOpen(false); }} wall={live.wall} tab={tab} onWall={() => { setWallOpen(true); setPicked(null); }} />
        </Suspense>
        {holders.map((h) => {
          const d = desks[h.index];
          return (
            <Html key={h.agent.id} position={[d.at[0], 1.55, d.at[1]]} center zIndexRange={[20, 0]}>
              <button className="sc-tag agent" aria-pressed={picked === h.index} onClick={() => { setPicked(h.index); setWallOpen(false); }}>{identityFor(h.agent.id, catalog.agents).name}</button>
            </Html>
          );
        })}
        {/* The live city outside, from this room's own place on Floor 2. */}
        <CityOutside building={GALLERIA_NAME} span={20} clearSpan={80} elevation={P.room.floorY}
          scaleOverride={(s) => (s.galleria ? 1 / s.galleria.s : undefined)}
          anchorAt={(s) => { if (!s.galleria) return; const [x, z] = s.galleria.toMap(anchor as [number, number]); return { x, z }; }} />
      </RealismCanvas>
      <header className="skyline-interior-head">
        <button onClick={backToCommandCenter} aria-label="Back to Atlas Command Center, Floor 2">← Command Center</button>
        <div><small>ATLAS COMMAND CENTER · FLOOR 2</small><strong>{MISSION_NAME}</strong></div>
      </header>
      <nav className="sc-wall-tabs" aria-label="Operations wall">
        <strong>Operations wall</strong>
        {WALL_TABS.map((t) => <button key={t.tab} aria-pressed={tab === t.tab} onClick={() => { setTab(t.tab); setWallOpen(true); setPicked(null); }}>{t.label}</button>)}
        <GraphicsPicker chosen={chosen} preset={preset} />
      </nav>
      {picked !== null && (pickedHolder
        ? <AgentCard agentId={pickedHolder.agent.id} role={pickedHolder.agent.name} where={`Desk ${picked + 1}`} status={live.statusOf(pickedHolder.agent.id)} openTasks={live.openTasksOf(pickedHolder.agent.id)} onClose={() => setPicked(null)} />
        : <aside className="sc-card"><button className="sc-x" onClick={() => setPicked(null)} aria-label="Close">×</button><b>Open workstation</b><span>Desk {picked + 1}. No Command Center agent works here yet; new agents take the next free desk.</span></aside>)}
      {wallOpen && picked === null && <WallCard tab={tab} onClose={() => setWallOpen(false)} />}
      {picked === null && !wallOpen && <aside className="skyline-interior-note">{MISSION_NAME}<span>{holders.length} agents at {desks.length} workstations. Tap a desk or its screens for that agent, or the operations wall for live tasks, agents and the mission. {lookHint()}</span></aside>}
    </section>
  );
}

function WallCard({ tab, onClose }: { tab: WallTab; onClose: () => void }) {
  const { setView } = useAtlas();
  return (
    <aside className="sc-card">
      <button className="sc-x" onClick={onClose} aria-label="Close">×</button>
      <b>{WALL_TABS.find((t) => t.tab === tab)!.label}</b>
      <span>Live from Atlas: the Task Center, the agent registry and the Command Center's n8n mission. Nothing here starts a workflow.</span>
      <div className="sc-actions">
        <button onClick={() => setView("tasks")}>Open Task Center</button>
        <button onClick={() => setView("command-center")}>Open Command Center</button>
      </div>
    </aside>
  );
}
