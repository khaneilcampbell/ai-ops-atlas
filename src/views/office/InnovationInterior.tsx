import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { usePageVisible, usePowerProfile } from "../../lib/power";
import { useReducedMotion } from "../../lib/motion";
import { FramePacer } from "../map3d/pacer";
import { night as cityNight } from "../map3d/materials";
import type { LightMode } from "../map3d/living";
import { ISC_KEY, ISC_NAME, ISC_PLAN, planInnovationCenter } from "../map3d/innovationCenterPlan";
import CityOutside from "./CityOutside";
import FloorLabel from "./FloorLabel";
import { useAtlas } from "../../state";
import { lookHint, useInteriorTrackpad } from "./useInteriorTrackpad";
import { leaveBuilding, takeArrivalFloor } from "./store";
import { ISC_LEVELS, ISC_LEVEL_NAMES, K, LEVEL, iscLevel, type Item } from "./innovationInteriorPlan";
import { KitPieces, type PlacedPiece } from "./KitPieces";
import { objectsFor, objectHeight, SELECTION_RING } from "./workflowObjectRegistry";
import { BocWorkflowPanel } from "./BocWorkflowPanel";
import "../../styles/skyline.css";

function Boxes({ items, glass = false, glow }: { items: Item[]; glass?: boolean; glow?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current; if (!mesh) return; const o = new THREE.Object3D(), c = new THREE.Color();
    items.forEach((it, i) => { o.position.set(...it.p); o.rotation.set(0, it.r ?? 0, 0); o.scale.set(...it.s); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, c.set(it.c)); });
    mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; mesh.computeBoundingSphere();
  }, [items]);
  if (!items.length) return null;
  return <instancedMesh key={items.length} ref={ref} args={[undefined, undefined, items.length]} castShadow={!glass} receiveShadow={!glass}>
    <boxGeometry />{glow !== undefined ? <meshStandardMaterial roughness={.5} emissive="#ffd9a0" emissiveIntensity={glow} /> : glass ? <meshStandardMaterial transparent opacity={.24} depthWrite={false} roughness={.08} metalness={.1} /> : <meshStandardMaterial roughness={.62} />}
  </instancedMesh>;
}
function Plants({ plants }: { plants: { x: number; z: number; y: number; r: number; c: string }[] }) {
  return <>{plants.map((p, i) => <mesh key={i} position={[p.x, p.y, p.z]} scale={p.r} castShadow><icosahedronGeometry args={[1, 1]} /><meshStandardMaterial color={p.c} roughness={.9} /></mesh>)}</>;
}
function Camera({ all }: { all: boolean }) {
  const controls = useRef<OrbitControlsImpl>(null); const { camera, invalidate, size } = useThree();
  const far = size.width < size.height ? Math.min(2.2, 1.15 / (size.width / size.height) ** .75) : 1;
  useLayoutEffect(() => {
    camera.position.set(...((all ? [26, 28, 34] : [16, 18, 24]).map((v) => v * far) as [number, number, number]));
    const t = controls.current?.target; if (t) { t.set(0, all ? 4 : 0, 0); camera.lookAt(t); controls.current?.update(); }
    invalidate();
  }, [all, camera, invalidate, far]);
  useInteriorTrackpad(() => controls.current, { x: ISC_PLAN.w / 2 * K, z: ISC_PLAN.d / 2 * K });
  return <OrbitControls ref={controls} makeDefault minDistance={8} maxDistance={70} maxPolarAngle={Math.PI / 2.25} />;
}

/**
 * Inside Atlas Agent Innovation & Simulation Center (innovationInteriorPlan.ts): its three levels round the courtyard
 * as an open cutaway, the city round it at matching scale, a floor picker, room labels, the Blender office furniture
 * and the selectable workflow objects (workflowObjectRegistry.ts) with their accessible panel. No agents are assigned
 * here yet; the building is planned.
 */
export default function InnovationInterior({ light }: { light: LightMode }) {
  const power = usePowerProfile(), visible = usePageVisible(), reduced = useReducedMotion(), isNight = light === "night";
  const [floor, setFloor] = useState(() => { const f = takeArrivalFloor(); return f !== undefined && f >= 0 && f < ISC_LEVELS.length ? f : -1; }), all = floor === -1;
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { cityNight.value = isNight ? 1 : 0; }, [isNight]);
  const levels = useMemo(() => ISC_LEVELS.map(iscLevel), []);
  const { catalog } = useAtlas();
  const shown = all ? levels : [levels[floor]];
  const pieces = useMemo<PlacedPiece[]>(() => (all ? levels : [levels[floor]]).flatMap((l) => l.pieces.map((q) => ({ ...q, p: [q.p[0], q.p[1] + (all ? l.level * LEVEL : 0), q.p[2]] as [number, number, number] }))), [levels, floor, all]);
  const objects = objectsFor(ISC_KEY);
  const [chosen, setChosen] = useState<string | null>(null), selected = objects.find((o) => o.id === chosen);
  useEffect(() => { const close = (e: KeyboardEvent) => { if (e.key === "Escape" && !chosen) { e.stopPropagation(); leaveBuilding(true); } }; window.addEventListener("keydown", close, true); return () => window.removeEventListener("keydown", close, true); }, [chosen]);
  const title = all ? "All floors · Open cutaway" : ISC_LEVEL_NAMES[floor];
  return <section className={`skyline-interior ${isNight ? "night" : "day"}`} aria-label={`${ISC_NAME} interior`}>
    <Canvas style={{ position: "absolute", inset: 0, zIndex: 0 }} frameloop={visible ? "demand" : "never"} dpr={[1, power.maxDpr]} shadows="percentage" camera={{ position: [26, 28, 34], fov: 40 }}>
      <FramePacer profile={power} running={!reduced} />
      <color attach="background" args={[isNight ? "#101b2c" : "#dbe2d8"]} />
      <ambientLight color={isNight ? "#c1cfed" : "#ffffff"} intensity={isNight ? .32 : .78} />
      <hemisphereLight args={[isNight ? "#91abdc" : "#eef6ff", isNight ? "#303e35" : "#8c7e64", isNight ? .45 : 1.25]} />
      <directionalLight color={isNight ? "#99b8ed" : "#fff4da"} position={[14, 30, 18]} intensity={isNight ? .35 : 1.9} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-24} shadow-camera-right={24} shadow-camera-top={24} shadow-camera-bottom={-24} />
      <Camera all={all} />
      <CityOutside allFloors={all} building={ISC_NAME} span={22} clearSpan={30} elevation={all ? 0 : floor * LEVEL}
        anchorAt={(s) => { const p = planInnovationCenter(s); return p && { x: p.x, z: p.z }; }} scaleOverride={() => K} />
      <Suspense fallback={null}><KitPieces pieces={pieces} glow={isNight ? .06 : 0} /></Suspense>
      {shown.map((l) => <group key={l.level} position={[0, all ? l.level * LEVEL : 0, 0]}>
        <pointLight position={[0, 2.9, 0]} color="#ffe2a4" intensity={isNight ? 30 : 5} distance={22} decay={2} />
        <Boxes items={l.solid} /><Boxes items={l.glass} glass /><Boxes items={l.lights} glow={isNight ? 1.4 : .45} /><Plants plants={l.plants} />
        <FloorLabel level={l.level} width={ISC_PLAN.w * K} depth={ISC_PLAN.d * K} name={l.name} />
        {objects.filter((o) => o.level === l.level && o.at).map((o) => <group key={o.id} position={[o.at![0], 0, o.at![1]]}>
          {/* A generous, invisible hit target (clicks only; drags still turn the camera) and a restrained gold ring when selected. */}
          <mesh position={[0, objectHeight(o) / 2, 0]} onClick={(e) => { e.stopPropagation(); setChosen(o.id); }} onPointerOver={() => { document.body.style.cursor = "pointer"; }} onPointerOut={() => { document.body.style.cursor = ""; }}>
            <boxGeometry args={[2.4, objectHeight(o), 2.4]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} /></mesh>
          {chosen === o.id && <mesh position={[0, .05, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[1.25, 1.36, 48]} /><meshBasicMaterial color={SELECTION_RING} /></mesh>}
        </group>)}
        {!all && l.labels.map((b) => <Html key={b.name} position={b.p} center zIndexRange={[8, 0]}><button className="skyline-room-label" onClick={() => setPicked(`${b.name} · ${b.sub}`)}>{b.name}<span>{b.sub}</span></button></Html>)}
      </group>)}
    </Canvas>
    <header className="skyline-interior-head"><button onClick={() => leaveBuilding(true)} aria-label={`Exit ${ISC_NAME} and return to city`}>← Exit building</button><div><small>{ISC_NAME.toUpperCase()} · AGENT INNOVATION · PLANNED</small><h2>{title}</h2></div></header>
    <nav className="skyline-floor-picker" aria-label={`Choose ${ISC_NAME} floor`}><strong>Floor navigation</strong>{[-1, 2, 1, 0].map((n) => <button key={n} aria-pressed={floor === n} onClick={() => { setFloor(n); setPicked(null); }}>{n === -1 ? "All floors" : `Level ${n + 1}`}</button>)}</nav>
    {!selected && <nav className="skyline-floor-picker boc-object-picker" aria-label={`Workflow objects in ${ISC_NAME}`}><strong>Workflow objects</strong>{objects.map((o) => <button key={o.id} aria-pressed={chosen === o.id} onClick={() => { setChosen(o.id); if (!all) setFloor(o.level); }}>{o.name}</button>)}</nav>}
    {selected && <BocWorkflowPanel object={selected} level={selected.level} floorNames={ISC_LEVEL_NAMES} agents={catalog.agents} onClose={() => setChosen(null)} others={objects.filter((o) => o.id !== selected.id)} onPick={(id) => { setChosen(id); const o = objects.find((x) => x.id === id); if (o && !all) setFloor(o.level); }} />}
    <aside className="skyline-interior-note">{picked ?? (all ? `Three levels round the Central Courtyard, the service core in the north-east corner, the skybridge to AI Engineering Center on Level 2 · ${lookHint()}` : `${levels[floor].labels.map((b) => b.name).join(" · ")} · Select a space`)}<span>Planned building · No agents assigned yet · No workflow runs from here until one is configured</span></aside>
  </section>;
}
