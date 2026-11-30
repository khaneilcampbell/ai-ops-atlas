import {bridgePoint,clipConnectionRails,connectionSpans} from "./connectionGeometry";
import { distantHills } from "./distantHills";
import {distanceToRoad,roadIntersections} from "./highway";
import {STREET_ASPHALT,STREET_LINE,TRANSPORT} from "./transportScale";
export {STREET_LINE};
import { doorOpenness, entranceOccupied } from "./doorTraffic";
import { useReducedMotion } from "../../lib/motion";
import { TOOL_OFFICE_HEIGHT, toolBrand, toolSignTexture } from "./toolBrand";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { poolable, useInstancePool, type InstancePoolStore } from "./instancePool";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import type { Health } from "../../lib/derive";
import type { BuildingStyle } from "./identity";
import { hash } from "../mapLayout";
import { farDetailOf, pickDetail, setFarDetail } from "./farDetail";
import { billboardTexture, facadeTexture, focusable, glowTexture, houseWallTexture, nameBoardTexture, patterned, signTexture, swaying, windowLights } from "./materials";
import { useFlag } from "../../lib/flags";
import { cityPalette } from "./cityRealism";
import { ROAD_W, DECK_W, deckRise, dist, rampOf, type CarBridge } from "./roads";
import { HQ, hqTop } from "./atlasHqPlan";
import { bridgeStreetSidewalks } from "./streetPavement";
import { isPalmKind, laPlanting, laTreeKind, lawnGrowth } from "./laPlanting";
import { PLAZA } from "./plazaPlan";
import { airportSidewalkPalms, calmLawnPalms, clearForAvenues, palmZones, planStreetPalms } from "./streetPalms";
import { LOBBY_DOOR, RIBBON, isRibbonTower, podiumRing, ribbonTop } from "./ribbonTowerPlan";
import { COMMERCE, COMMERCE_FLOOR, COMMERCE_GROW, commerceFront, commerceScale, commerceTop, isCommerceTower } from "./commerceTowerPlan";
import { GITHUB_TOWER, githubTowerTop, isGithubTower } from "./githubTowerPlan";
import { INTELLIGENCE_HUB, intelligenceHubTop, isIntelligenceHub } from "./intelligenceHubPlan";
import { PORTFOLIO_SITE, isPortfolioSite, portfolioSiteTop } from "./portfolioSitePlan";
import { SOC_LAB, isSocLab, socLabTop } from "./socLabPlan";
import { plazaLanes, streetLines } from "./streetGraph";
import { FLOOR_H, LAND_BOTTOM, LAND_TOP, TERRACE_H, WATER_Y, type House, type Kiosk, type Rect, type Scene3D, type StrayBuilding, type Tower } from "./scene";
import { ATLAS_STYLE as A } from "./atlasStyle";
import { passWidth, standingClearHeight } from "./agentBody";

// Reusable models for the 3D map. Everything repeated is drawn with instancing, so hundreds of
// repositories cost a few dozen draw calls instead of thousands.

export interface Inst {
  p: [number, number, number];
  s: [number, number, number];
  /** Rotation about y, then x, then z (a roll, for parts that follow a curved skin). */
  r?: number;
  rx?: number;
  rz?: number;
  c?: string;
}

export type PickHandler = (key: string, e: ThreeEvent<PointerEvent | MouseEvent>) => void;
export interface Pick {
  keys: string[];
  over: PickHandler;
  out: () => void;
  click: PickHandler;
}

const noRaycast = () => null;

/** One instanced mesh. Bases sit at p.y because the shared geometries are lifted to y=0. */
export function Instanced(props: { items: Inst[]; geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; pick?: Pick; shadow?: boolean }) {
  const pool = useInstancePool();
  // Leaves the pool for good once its group moves (see instancePool.tsx).
  const [own, setOwn] = useState(false);
  const pooled = !!pool && !own && !farDetailOf(props.geometry) && poolable(props.material, !!props.pick);
  return pooled ? <PooledParts {...props} pool={pool} leave={() => setOwn(true)} /> : <OwnInstanced {...props} />;
}

/** Hands its parts to the city's shared pool and draws nothing itself. */
function PooledParts({ items, geometry, material, shadow = true, pool, leave }: { items: Inst[]; geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; shadow?: boolean; pool: InstancePoolStore; leave: () => void }) {
  const anchor = useRef<THREE.Group>(null);
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useLayoutEffect(() => {
    const a = anchor.current;
    if (!a || !items.length) return;
    const entry = { items, anchor: a, geometry, material: material as THREE.Material, shadow, leave: () => leaveRef.current() };
    pool.add(entry);
    return () => pool.remove(entry);
  }, [pool, items, geometry, material, shadow]);
  return <group ref={anchor} />;
}

function OwnInstanced({ items, geometry, material, pick, shadow = true }: { items: Inst[]; geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; pick?: Pick; shadow?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    const colored = items.some((it) => it.c);
    items.forEach((it, i) => {
      o.position.set(...it.p);
      o.rotation.set(it.rx ?? 0, it.r ?? 0, it.rz ?? 0, "YXZ");
      o.scale.set(...it.s);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      if (colored) m.setColorAt(i, c.set(it.c ?? "#ffffff"));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    m.computeBoundingBox();
  }, [items]);
  // Small round shapes switch to a lighter version while every one of them is a few pixels across.
  const far = farDetailOf(geometry);
  const radius = useMemo(() => (far ? items.reduce((r, it) => Math.max(r, ...it.s.map(Math.abs)), 0) : 0), [far, items]);
  useFrame(({ camera, gl }) => {
    const m = ref.current;
    if (!far || !m) return;
    const next = pickDetail(m, geometry, far, radius, camera, gl);
    if (m.geometry !== next) m.geometry = next;
  });
  if (!items.length) return null;
  const key = (e: ThreeEvent<PointerEvent | MouseEvent>) => (e.instanceId !== undefined ? pick?.keys[e.instanceId] : undefined);
  return (
    <instancedMesh
      key={items.length}
      ref={ref}
      args={[geometry, material, items.length]}
      castShadow={shadow}
      receiveShadow
      // Each box's place lives in the instance matrices; the mesh itself never moves, so skip
      // recomposing its own matrix every frame (a parent group can still move it).
      matrixAutoUpdate={false}
      raycast={pick ? undefined : noRaycast}
      onPointerOver={
        pick
          ? (e) => {
              e.stopPropagation();
              const k = key(e);
              if (k) pick.over(k, e);
            }
          : undefined
      }
      onPointerOut={pick ? () => pick.out() : undefined}
      onClick={
        pick
          ? (e) => {
              e.stopPropagation();
              const k = key(e);
              if (k) pick.click(k, e);
            }
          : undefined
      }
    />
  );
}

// ── Shared geometry ─────────────────────────────────

const lifted = (g: THREE.BufferGeometry) => g.translate(0, 0.5, 0);

function fromTriangles(tris: number[][]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.computeVertexNormals();
  return g;
}

/**
 * A palm frond: a pointed leaf along z (hub at -z, tip at +z), folded down from a ridge at y=0 to
 * its edges at y=-1, so the instance's y scale sets how far the leaflets hang. Four triangles, faced
 * both ways, against twelve for a thin box.
 */
function frondLeaf() {
  const i = [0, 0, -0.5], t = [0, 0, 0.5], l = [-0.5, -1, -0.1], r = [0.5, -1, -0.1];
  return fromTriangles([i, l, t, i, t, r, i, t, l, i, r, t]);
}

/** Gabled roof slopes over a unit footprint, ridge along x at height 1. */
function gableSlopes() {
  const a = [-0.5, 0, 0.5], b = [0.5, 0, 0.5], c = [0.5, 0, -0.5], d = [-0.5, 0, -0.5];
  const r1 = [-0.5, 1, 0], r2 = [0.5, 1, 0];
  return fromTriangles([a, b, r2, a, r2, r1, c, d, r1, c, r1, r2].map((v) => v));
}
/** The two triangular gable ends, drawn in wall color. */
function gableEnds() {
  return fromTriangles([[0.5, 0, 0.5], [0.5, 0, -0.5], [0.5, 1, 0], [-0.5, 0, -0.5], [-0.5, 0, 0.5], [-0.5, 1, 0]]);
}
/** Hipped roof: four slopes up to a short ridge. */
function hipRoof() {
  const a = [-0.5, 0, 0.5], b = [0.5, 0, 0.5], c = [0.5, 0, -0.5], d = [-0.5, 0, -0.5];
  const r1 = [-0.22, 1, 0], r2 = [0.22, 1, 0];
  return fromTriangles([a, b, r2, a, r2, r1, c, d, r1, c, r1, r2, b, c, r2, d, a, r1]);
}

export function useGeometries() {
  return useMemo(() => {
    const kit = {
      box: lifted(new THREE.BoxGeometry(1, 1, 1)),
      gable: gableSlopes(),
      gableEnds: gableEnds(),
      hip: hipRoof(),
      cyl: lifted(new THREE.CylinderGeometry(0.5, 0.5, 1, 14)),
      trunk: lifted(new THREE.CylinderGeometry(0.35, 0.5, 1, 6)),
      frond: frondLeaf(),
      blob: new THREE.IcosahedronGeometry(1, 2),
      cone: lifted(new THREE.ConeGeometry(0.5, 1, 9)),
      dish: lifted(new THREE.CylinderGeometry(0.5, 0.14, 1, 14)),
      rock: new THREE.DodecahedronGeometry(1, 0),
      ball: new THREE.SphereGeometry(1, 10, 8),
      // Tiny spheres (heads, lamp globes) a few pixels across: same look, fewer than 60% of the triangles.
      bead: new THREE.SphereGeometry(1, 8, 6),
      plane: new THREE.PlaneGeometry(1, 1),
    };
    // Far shapes for the overview (see farDetail.ts): canopies 180 -> 80 triangles, balls 140 -> 80.
    setFarDetail(kit.blob, new THREE.IcosahedronGeometry(1, 1));
    setFarDetail(kit.ball, kit.bead);
    return kit;
  }, []);
}

/** A textured material whose windows light up at night. */
function lit(map: THREE.Texture, opts: THREE.MeshStandardMaterialParameters, offset: number, spacing: number, share?: number) {
  return windowLights(new THREE.MeshStandardMaterial({ map, ...opts }), glowTexture(map), offset, spacing, share);
}

export function useMaterials() {
  // City realism (Labs, cityRealism.ts) swaps the shared ground, water and stone colours; off, they are as before.
  const real = useFlag("cityRealism");
  return useMemo(() => {
    const P = cityPalette(real);
    const cliff = patterned(P.cliff, "cliff");
    const wall = patterned(P.wall, "wall");
    const set = {
      land: [cliff, cliff, patterned(P.grass, "grass"), cliff, cliff, cliff],
      terrace: [wall, wall, patterned(P.terraceGrass, "grass"), wall, wall, wall],
      sand: patterned(P.sand, "sand"),
      foam: new THREE.MeshStandardMaterial({ color: "#d9eee8", roughness: 1 }),
      surf: patterned("#e8f6f2", "foam", { roughness: 1, transparent: true, depthWrite: false }),
      water: patterned(P.water, "water", { roughness: P.waterRoughness, metalness: P.waterMetalness }),
      brook: patterned(P.brook, "water", { roughness: real ? 0.12 : 0.3 }),
      falls: patterned("#ffffff", "falls", { transparent: true, opacity: 0.92, roughness: 0.4, side: THREE.DoubleSide }),
      stone: patterned(P.stone, "stone", {}, 0.07),
      step: patterned(P.step, "stone"),
      plain: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.85 }),
      roof: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.75, flatShading: true }),
      houseWall: lit(houseWallTexture(), { roughness: 0.9 }, 0, 256, 0.5),
      // Window positions (offset and spacing in texture pixels) match facadeTexture's layouts.
      facades: {
        tech: lit(facadeTexture("tech", 3), { roughness: 0.35, metalness: 0.2 }, 8, 63),
        secure: lit(facadeTexture("secure", 5), { roughness: 0.6 }, 16, 70),
        timber: lit(facadeTexture("timber", 11), { roughness: 0.6 }, 16, 80),
        classic: lit(facadeTexture("classic", 9), { roughness: 0.65 }, 16, 82),
        glass: lit(facadeTexture("glass", 7), { roughness: 0.55 }, 8, 488 / 6),
      } satisfies Record<BuildingStyle, THREE.Material>,
      metal: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.35, metalness: 0.65 }),
      glow: new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false }),
      darkGlass: new THREE.MeshStandardMaterial({ color: "#4d6878", roughness: 0.12, metalness: 0.45 }),
      lawn: patterned(P.lawn, "grass"),
      glass: new THREE.MeshStandardMaterial({ color: "#f3dc95", emissive: "#e9c46a", emissiveIntensity: 0.35, roughness: 0.3 }),
      solar: new THREE.MeshStandardMaterial({ color: "#2e4660", roughness: 0.25, metalness: 0.4 }),
      foliage: swaying(new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.95 })),
      lamp: new THREE.MeshStandardMaterial({ color: "#fbe7a6", emissive: "#f3cf73", emissiveIntensity: 0.8 }),
      // Ground glow under path lights; its opacity follows the night (see the lighting in Map3D).
      pool: new THREE.MeshBasicMaterial({ color: "#ffc874", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, visible: false }),
    };
    for (const v of Object.values(set)) (v instanceof THREE.Material ? [v] : Object.values(v)).forEach(focusable);
    return set;
  }, [real]);
}

type G = ReturnType<typeof useGeometries>;
type M = ReturnType<typeof useMaterials>;

const grow = (r: { x: number; z: number; w: number; d: number }, m: number) => ({ x: r.x - m, z: r.z - m, w: r.w + 2 * m, d: r.d + 2 * m });
const slab = (r: { x: number; z: number; w: number; d: number }, y0: number, y1: number, c?: string): Inst => ({ p: [r.x + r.w / 2, y0, r.z + r.d / 2], s: [r.w, y1 - y0, r.d], c });

// ── Road bridges ────────────────────────────────────

const RAIL = "#2f4a3a";
const STREET_DASH = 0.3;
const RISE_OF = (len: number) => deckRise(len, len / 2);
const DECK_T = 0.07;

/**
 * The pieces of one road bridge: a stone deck that ramps up from each terrace, railings in Atlas
 * green, pairs of pillars standing in the meadow or the brook below, and a lantern at each corner
 * that lights with the rest of the map at night.
 */
export function bridgeParts(br: CarBridge, brooks: Rect[], width: number = DECK_W, groundLevel = 0, raised = true) {
  const len = dist(br.a, br.b);
  const r = rampOf(len);
  const x = br.axis === "x";
  const yaw = x ? Math.PI / 2 : 0;
  // From (s along the deck, v across it, y) to world.
  const at = (s: number, v: number, y: number): [number, number, number] => {
    const px = br.a[0] + (x ? s : v);
    const pz = br.a[1] + (x ? v : s);
    return [px, y, pz];
  };
  const top = (s: number) => TERRACE_H + (raised ? 0.03 + deckRise(len, s) : 0.055);
  const deck: Inst[] = [];
  const rails: Inst[] = [];
  const piers: Inst[] = [];
  const lamps: Inst[] = [];
  const pools: Inst[] = [];
  const edge = width / 2 - 0.016;
  // Ramps and the level span, each a tilted slab, with a rail along each side.
  const spans: [number, number][] = [
    [-0.04, r],
    [r, len - r],
    [len - r, len + 0.04],
  ];
  for (const [s0, s1] of spans) {
    const y0 = top(Math.max(0, s0));
    const y1 = top(Math.min(len, s1));
    const run = s1 - s0;
    const tilt = -Math.atan2(y1 - y0, run);
    const l = Math.hypot(run, y1 - y0);
    const m = (s0 + s1) / 2;
    const ym = (y0 + y1) / 2;
    deck.push({ p: at(m, 0, ym - DECK_T), s: [width, DECK_T + 0.004, l], r: yaw, rx: tilt, c: "#ddd2b8" });
    // The street carries on over the bridge: the same asphalt as the road that leads onto it.
    deck.push({ p: at(m, 0, ym), s: [width - 0.07, 0.006, l], r: yaw, rx: tilt, c: STREET_ASPHALT });
    for (const v of [-edge, edge]) rails.push({ p: at(m, v, ym + 0.085), s: [0.024, 0.016, l], r: yaw, rx: tilt, c: RAIL });
    for (const v of [-edge, edge]) rails.push({ p: at(m, v, ym), s: [0.03, 0.03, l], r: yaw, rx: tilt, c: "#cfc4ab" });
  }
  // Balusters between the rails.
  const posts = Math.max(4, Math.round(len / 0.16));
  for (let i = 0; i <= posts; i++) {
    const s = (len * i) / posts;
    for (const v of [-edge, edge]) rails.push({ p: at(s, v, top(s)), s: [0.016, 0.09, 0.016], c: RAIL });
  }
  // The street's dashed center line, end to end, ramps included, at the street's spacing.
  for (let s = 0.16; s < len - 0.1; s += STREET_DASH) {
    const ramp = s < r ? 1 : s > len - r ? -1 : 0;
    deck.push({ p: at(s, 0, top(s) + 0.0065), s: [0.018, 0.004, 0.12], r: yaw, rx: -ramp * Math.atan2(RISE_OF(len), r), c: STREET_LINE });
  }
  // Pillars, in pairs, down to the meadow or into the brook.
  const n = Math.max(2, Math.round(len / 0.75));
  for (let i = 1; i <= n; i++) {
    const s = (len * i) / (n + 1);
    const [px, , pz] = at(s, 0, 0);
    const ground = brooks.some((b) => px >= b.x && px <= b.x + b.w && pz >= b.z && pz <= b.z + b.d) ? -0.03 : groundLevel;
    const under = top(s) - DECK_T;
    for (const v of [-0.13, 0.13]) piers.push({ p: at(s, v, ground), s: [0.1, under - ground, 0.1] });
    rails.push({ p: at(s, 0, under - 0.05), s: [width + 0.02, 0.05, 0.1], r: yaw, c: "#cfc4ab" });
  }
  // Lanterns at the four corners, with a pool of light on the deck at night.
  for (const s of [0.06, len - 0.06])
    for (const v of [-edge, edge]) {
      rails.push({ p: at(s, v, top(s)), s: [0.022, 0.2, 0.022], c: RAIL });
      lamps.push({ p: at(s, v, top(s) + 0.225), s: [0.026, 0.026, 0.026] });
      pools.push({ p: at(s, v * 0.45, top(s) + 0.008), s: [0.34, 0.006, 0.34] });
    }
  return { deck, rails, piers, lamps, pools };
}

export function Bridges({ scene, g, m }: { scene: Scene3D; g: G; m: M }) {
  const items = useMemo(() => {
    const all = scene.carBridges.map((br) => bridgeParts(br, scene.brooks));
    const footDeck: Inst[] = [], footRails: Inst[] = [], footPiers: Inst[] = [];
    const streets: Inst[] = [], sidewalks: Inst[] = [], markings: Inst[] = [];
    const street = (a: [number,number], b: [number,number], width: number) => {
      const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
      if(length<0.01) return;
      const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2, alongX=Math.abs(dx)>Math.abs(dz);
      streets.push({p:[x,TERRACE_H+0.034,z],s:alongX?[length,0.008,width]:[width,0.008,length],c:STREET_ASPHALT});
      for(let d=0.16;d<length-0.1;d+=STREET_DASH) markings.push({p:[a[0]+dx*d/length,TERRACE_H+0.045,a[1]+dz*d/length],s:alongX?[0.12,0.006,0.018]:[0.018,0.006,0.12],c:STREET_LINE});
    };
    // Bridge roads share their driveways and through streets, so union the collinear pieces and
    // draw each stretch once: one set of dashes, and a paved square wherever two stretches meet.
    const district: [number,number][][] = scene.carBridges.flatMap(br=>br.roads);
    // The paved plaza lanes (streetGraph.ts plazaLanes): the same lanes vehicles drive.
    district.push(...plazaLanes(scene));
    const spans=connectionSpans(district);
    for(const sp of spans) street(sp.a,sp.b,ROAD_W);
    sidewalks.push(...bridgeStreetSidewalks(spans,(scene.transportConnections??[]).flatMap(l=>[l.road,...(l.frontage?[l.frontage]:[])])));
    const touches=(p:[number,number],self:number)=>spans.some((o,j)=>j!==self&&distanceToRoad(p,[o.a,o.b])<0.01);
    const squares=new Set<string>();
    spans.forEach((sp,i)=>{for(const p of [sp.a,sp.b]){const k=p.map(v=>v.toFixed(3)).join(":");if(squares.has(k)||!touches(p,i))continue;squares.add(k);streets.push({p:[p[0],TERRACE_H+0.034,p[1]],s:[ROAD_W,0.008,ROAD_W],c:STREET_ASPHALT});}});

    // A footbridge that lands across a carriageway opens there, rails, deck and piles alike, instead of fencing the road off.
    const crossRoads: {path: [number,number][]; radius: number}[] = [
      ...spans.map(sp => ({path: [sp.a, sp.b], radius: ROAD_W / 2 + 0.06})),
      ...(scene.freight?.streets ?? []).map(path => ({path, radius: TRANSPORT.cityWidth / 2 + 0.06})),
      ...(scene.freight ? [{path: scene.freight.highway, radius: TRANSPORT.highwayBarrier + 0.06}] : []),
    ];
    for (const w of scene.walks.filter(w => w.bridge)) {
      const walkLine: [number,number][] = [[w.x0, w.z0], [w.x1, w.z1]];
      const cuts = crossRoads.flatMap(r => roadIntersections(r.path, walkLine).map(q => ({q, radius: r.radius})));
      const marks = [footDeck.length, footRails.length, footPiers.length];
      const alongX = Math.abs(w.x1 - w.x0) > Math.abs(w.z1 - w.z0);
      const length = Math.hypot(w.x1 - w.x0, w.z1 - w.z0), y = w.y ?? TERRACE_H;
      const x = (w.x0 + w.x1) / 2, z = (w.z0 + w.z1) / 2;
      // The deck stops just under the path level, and the stone landings stand a centimeter proud
      // of the deck and the paths: with all three tops at one height they flickered (z-fighting).
      footDeck.push({ p: [x, y - 0.05, z], s: alongX ? [length, 0.075, TRANSPORT.walkWidth] : [TRANSPORT.walkWidth, 0.075, length], c: "#b68c60" });
      for(const end of [[w.x0,w.z0],[w.x1,w.z1]]) footDeck.push({p:[end[0],y-0.01,end[1]],s:alongX?[0.24,0.05,0.5]:[0.5,0.05,0.24],c:"#d4cfb9"});
      for (const side of [-1, 1]) {
        footRails.push({ p: [x + (alongX ? 0 : side * 0.24), y + 0.22, z + (alongX ? side * 0.24 : 0)], s: alongX ? [length, 0.035, 0.035] : [0.035, 0.035, length], c: "#76b5ae" });
        for (let d = 0; d <= length; d += 0.25) {
          const point=bridgePoint([w.x0,w.z0],[w.x1,w.z1],d,side*.24);
          footRails.push({ p: [point[0], y, point[1]], s: [0.025, 0.24, 0.025], c: "#335b58" });
        }
      }
      // Paired piles and crossbeams support the span rather than leaving a floating walkway.
      const supports=Math.max(1,Math.ceil(length/0.8));
      for(let i=0;i<=supports;i++) {
        const t=(0.08+(length-0.16)*i/supports)/length;
        const px=w.x0+(w.x1-w.x0)*t,pz=w.z0+(w.z1-w.z0)*t;
        for(const side of [-1,1]) footPiers.push({p:[px+(alongX?0:side*0.18),WATER_Y-0.05,pz+(alongX?side*0.18:0)],s:[0.07,y-WATER_Y-0.01,0.07]});
        footDeck.push({p:[px,y-0.13,pz],s:alongX?[0.09,0.08,0.5]:[0.5,0.08,0.09],c:"#675440"});
      }
      // Visible timber planks distinguish the promenade from the stone vehicle deck. They sit on the
      // deck (they were buried inside it) and stop short of the landings, so no two tops share a height.
      for (let d = 0.16; d < length - 0.12; d += 0.13) {const point=bridgePoint([w.x0,w.z0],[w.x1,w.z1],d);footDeck.push({ p: [point[0], y + 0.025, point[1]], s: alongX ? [0.018, 0.01, 0.46] : [0.46, 0.01, 0.018], c: "#775e46" });}
      if (cuts.length) for (const [list, start] of [[footDeck, marks[0]], [footRails, marks[1]], [footPiers, marks[2]]] as [Inst[], number][]) {
        const own = list.splice(start);
        list.push(...own.flatMap(item => Math.max(item.s[0], item.s[2]) >= length * 0.9
          ? cuts.reduce<Inst[]>((pieces, c) => clipConnectionRails(pieces, [c.q], c.radius), [item])
          : cuts.some(c => Math.hypot(item.p[0] - c.q[0], item.p[2] - c.q[1]) < c.radius) ? [] : [item]));
      }
    }
    // Trim every sidewalk against the complete street network, including intersecting roads.
    // Independent curb strips otherwise project across junctions and cover the asphalt.
    const clearOfStreets = (item: Inst): Inst[] => {
      let rects=[{x:item.p[0]-item.s[0]/2,z:item.p[2]-item.s[2]/2,w:item.s[0],d:item.s[2]}];
      for(const road of streets) {
        const rx=road.p[0]-road.s[0]/2,rz=road.p[2]-road.s[2]/2,rw=road.s[0],rd=road.s[2];
        rects=rects.flatMap(r=>{
          const x0=Math.max(r.x,rx),x1=Math.min(r.x+r.w,rx+rw),z0=Math.max(r.z,rz),z1=Math.min(r.z+r.d,rz+rd);
          if(x1-x0<1e-6||z1-z0<1e-6)return [r];
          return [{x:r.x,z:r.z,w:x0-r.x,d:r.d},{x:x1,z:r.z,w:r.x+r.w-x1,d:r.d},{x:x0,z:r.z,w:x1-x0,d:z0-r.z},{x:x0,z:z1,w:x1-x0,d:r.z+r.d-z1}].filter(p=>p.w>0.005&&p.d>0.005);
        });
      }
      return rects.map(r=>({...item,p:[r.x+r.w/2,item.p[1],r.z+r.d/2],s:[r.w,item.s[1],r.d]}));
    };
    return {
      deck: [...all.flatMap((b) => b.deck), ...streets, ...sidewalks.flatMap(clearOfStreets), ...markings, ...footDeck.flatMap(p=>p.c==="#d4cfb9"?clearOfStreets(p):[p])],
      // A bridge's railing stands only where it spans a brook or open water; where the street runs on solid ground the
      // posts would stand along its kerbs like poles in the road (Khaneil, 2026-11-13), so they are left off there.
      // A footbridge laid flush beside a street keeps no railing or post on that street's carriageway or sidewalk.
      rails: clipConnectionRails([...all.flatMap((b) => b.rails), ...footRails.filter((v) => ![...crossRoads.map((r) => r.path), ...(scene.transportConnections ?? []).flatMap((c) => [c.road, ...(c.frontage ? [c.frontage] : [])])].some((r) => distanceToRoad([v.p[0], v.p[2]], r) < ROAD_W / 2 + 0.18))].filter((v) => scene.brooks.some((r) => v.p[0] > r.x && v.p[0] < r.x + r.w && v.p[2] > r.z && v.p[2] < r.z + r.d) || !scene.land.some((l) => v.p[0] > l.x + 0.04 && v.p[0] < l.x + l.w - 0.04 && v.p[2] > l.z + 0.04 && v.p[2] < l.z + l.d - 0.04)),scene.freight?.localJunctions??[],.95),
      piers: [...all.flatMap((b) => b.piers), ...footPiers],
      lamps: all.flatMap((b) => b.lamps),
      pools: all.flatMap((b) => b.pools),
    };
  }, [scene]);
  return (
    <group>
      <Instanced items={items.deck} geometry={g.box} material={m.plain} />
      <Instanced items={items.rails} geometry={g.box} material={m.plain} />
      <Instanced items={items.piers} geometry={g.cyl} material={m.step} />
      <Instanced items={items.lamps} geometry={g.bead} material={m.lamp} shadow={false} />
      <Instanced items={items.pools} geometry={g.cyl} material={m.pool} shadow={false} />
    </group>
  );
}

// The sea must extend beyond the camera's far range, so zoom/orbit never exposes its hard edge.
const OCEAN_SPAN = 2000;

// ── Terrain ─────────────────────────────────────────

export function Terrain({ scene, g, m, onTerrace }: { scene: Scene3D; g: G; m: M; onTerrace: Pick }) {
  const items = useMemo(() => {
    const top = TERRACE_H;
    return {
      land: scene.land.map((r) => slab(r, LAND_BOTTOM, LAND_TOP)),
      sand: scene.land.map((r) => slab(grow(r, 0.42), LAND_BOTTOM, WATER_Y + 0.07)),
      foam: scene.land.map((r) => slab(grow(r, 0.72), WATER_Y - 0.02, WATER_Y + 0.006)),
      terraces: scene.terraces.map((t) => slab(t, 0, top)),
      neighborhood: [...(scene.neighborhoodLand??[]),...(scene.raisedLand??[]),...(scene.airportForecourt?[scene.airportForecourt]:[])].map(t=>slab(t,0,top)),
      paving: scene.paving.map((p) => slab(p, p.y, p.y + p.h)),
      steps: scene.steps.map((s) => slab(s, LAND_TOP, Math.max(LAND_TOP, s.y) + 0.01)),
      brooks: scene.brooks.map((b) => slab(b, LAND_TOP - 0.03, LAND_TOP + 0.016)),
      banks: scene.brooks.flatMap((b) => [slab({ x: b.x, z: b.z - 0.07, w: b.w, d: 0.09 }, LAND_TOP, LAND_TOP + 0.035), slab({ x: b.x, z: b.z + b.d - 0.02, w: b.w, d: 0.09 }, LAND_TOP, LAND_TOP + 0.035)]),
      ponds: scene.ponds.map((p) => ({ p: [p.x, p.y - 0.03, p.z], s: [p.r * 2, 0.058, p.r * 2] }) as Inst),
      pondRims: scene.ponds.map((p) => ({ p: [p.x, p.y - 0.02, p.z], s: [p.r * 2 + 0.16, 0.044, p.r * 2 + 0.16] }) as Inst),
      bridges: scene.bridges.flatMap((b) => [
        slab(b, LAND_TOP + 0.05, LAND_TOP + 0.13),
        slab({ x: b.x, z: b.z, w: 0.05, d: b.d }, LAND_TOP + 0.13, LAND_TOP + 0.25),
        slab({ x: b.x + b.w - 0.05, z: b.z, w: 0.05, d: b.d }, LAND_TOP + 0.13, LAND_TOP + 0.25),
      ]),
      falls: scene.falls.map((f) => {
        const x = f.axis === "x";
        return { p: [f.x + (x ? f.dir * 0.03 : 0), (WATER_Y + 0.02 + LAND_TOP) / 2, f.z + (x ? 0 : f.dir * 0.03)], s: [0.5, LAND_TOP - WATER_Y, 1], r: x ? (f.dir * Math.PI) / 2 : f.dir > 0 ? 0 : Math.PI } as Inst;
      }),
      splash: scene.falls.flatMap((f) =>
        [0, 1, 2, 3, 4].map((i) => {
          const out = f.dir * (0.16 + (i % 2) * 0.14);
          const across = (i - 2) * 0.12;
          return { p: [f.x + (f.axis === "x" ? out : across), WATER_Y + 0.02, f.z + (f.axis === "x" ? across : out)], s: [0.14, 0.07, 0.14] } as Inst;
        }),
      ),
      fountains: scene.fountains.flatMap(({ x, z, k = 1 }) => [
        { p: [x, top, z], s: [0.95 * k, 0.14, 0.95 * k], c: "#cfc4ab" } as Inst,
        { p: [x, top + 0.14, z], s: [0.08, 0.34 * k, 0.08], c: "#cfc4ab" } as Inst,
        { p: [x, top + 0.14 + 0.28 * k, z], s: [0.3 * k, 0.06, 0.3 * k], c: "#cfc4ab" } as Inst,
      ]),
      fountainWater: scene.fountains.map(({ x, z, k = 1 }) => ({ p: [x, top + 0.1, z], s: [0.8 * k, 0.06, 0.8 * k] }) as Inst),
    };
  }, [scene]);
  const ext = scene.bounds;
  const cx = (ext.x0 + ext.x1) / 2;
  const cz = (ext.z0 + ext.z1) / 2;
  return (
    <group>
      <mesh position={[cx, WATER_Y, cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={m.water} raycast={noRaycast}>
        <planeGeometry args={[OCEAN_SPAN, OCEAN_SPAN]} />
      </mesh>
      <DistantHills scene={scene} />
      <Instanced items={items.foam} geometry={g.box} material={m.surf} shadow={false} />
      <Instanced items={items.sand} geometry={g.box} material={m.sand} shadow={false} />
      <Instanced items={items.land} geometry={g.box} material={m.land} />
      <Instanced items={items.terraces} geometry={g.box} material={m.terrace} pick={onTerrace} />
      <Instanced items={items.neighborhood} geometry={g.box} material={m.terrace} />
      <Instanced items={items.paving} geometry={g.box} material={m.stone} shadow={false} />
      <Instanced items={items.steps} geometry={g.box} material={m.step} />
      <Instanced items={items.brooks} geometry={g.box} material={m.brook} shadow={false} />
      <Instanced items={items.banks} geometry={g.box} material={m.step} shadow={false} />
      <Instanced items={items.pondRims} geometry={g.cyl} material={m.step} shadow={false} />
      <Instanced items={items.ponds} geometry={g.cyl} material={m.brook} shadow={false} />
      <Instanced items={items.bridges} geometry={g.box} material={m.step} />
      <Instanced items={items.falls} geometry={g.plane} material={m.falls} shadow={false} />
      <Instanced items={items.splash} geometry={g.ball} material={m.foam} shadow={false} />
      <Instanced items={items.fountains} geometry={g.cyl} material={m.plain} />
      <Instanced items={items.fountainWater} geometry={g.cyl} material={m.brook} shadow={false} />
    </group>
  );
}

// ── Landscaping ─────────────────────────────────────

/** Warm haze round a string-lit palm trunk at night: additive and see-through, so the bulbs still show inside it. */
const palmHalo = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });

/**
 * The lawn trees (palms only inside the palm zones), less any standing in a palm avenue's row, plus the avenues and the airport's sidewalk palms.
 * Inside a building (scene.pedestrianExclusion set) street palms keep out of the cutaway, like every other tree there.
 */
export function avenuePlanting(scene: Scene3D) {
  const keep = scene.pedestrianExclusion, m = 0.5;
  const clear = (p: { x: number; z: number }) => !keep || p.x < keep.x - m || p.x > keep.x + keep.w + m || p.z < keep.z - m || p.z > keep.z + keep.d + m;
  // Nothing grows on the Automation Plaza's disc and steps, or right against them (Khaneil, 2026-11-18).
  const pz = scene.plaza, offPlaza = (p: { x: number; z: number }) => !pz || Math.hypot(p.x - pz.cx, p.z - pz.cz) > PLAZA.stepsOuter + 0.45;
  const palms = [...planStreetPalms(scene), ...(scene.airport ? airportSidewalkPalms(scene.airport) : [])].filter(clear).filter(offPlaza);
  // Nov 29: the lawn trees grow (LAWN_TREE) up to the street's edge, the palms keep their size (laPlanting.ts).
  const lines = streetLines(scene), clearOf = (x: number, z: number) => Math.min(...lines.map((l) => distanceToRoad([x, z], l.map((q) => [q[0], q[2]] as [number, number])))) - ROAD_W / 2;
  const grown = <T extends { x: number; z: number; s: number }>(t: T): T => (isPalmKind(laTreeKind(t as never)) ? t : { ...t, s: t.s * lawnGrowth(t.s, clearOf(t.x, t.z)) });
  return [...clearForAvenues(calmLawnPalms(scene.trees, palmZones(scene)), palms), ...palms].filter(offPlaza).map(grown);
}

/** Forested hills far across the water (distantHills.ts): flat-shaded, shadowless and not clickable. */
function DistantHills({ scene }: { scene: Scene3D }) {
  const items = useMemo(() => distantHills(scene.bounds, WATER_Y), [scene.bounds]);
  const geometry = useMemo(() => new THREE.IcosahedronGeometry(1, 1), []);
  const material = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1, flatShading: true }), []);
  return <Instanced items={items} geometry={geometry} material={material} shadow={false} />;
}

export function Landscape({ scene, g, m, night = false }: { scene: Scene3D; g: G; m: M; night?: boolean }) {
  const items = useMemo(() => {
    // Los Angeles planting: mostly palms, with dry-garden shrubs (laPlanting.ts).
    const { trunks, fronds, leaves, blobs, puffs, cones, clumps, flowers, bulbs, halos } = laPlanting(avenuePlanting(scene), scene.bushes);
    const rocks: Inst[] = scene.rocks.map((r, i) => ({ p: [r.x, r.y, r.z], s: [r.s, r.s * 0.6, r.s * 0.9], r: i, c: i % 2 ? "#9d9a8e" : "#8b897e" }));
    // Low path lights, and pools of light on the ground that fade in at night.
    const bollards: Inst[] = scene.bollards.map((b) => ({ p: [b.x, b.y, b.z], s: [0.035, 0.09, 0.035], c: "#3c4c40" }));
    const caps: Inst[] = scene.bollards.map((b) => ({ p: [b.x, b.y + 0.1, b.z], s: [0.026, 0.02, 0.026] }));
    const pools: Inst[] = scene.bollards.map((b) => ({ p: [b.x, b.y + 0.035, b.z], s: [0.42, 0.004, 0.42] }) as Inst);
    return { trunks, fronds, leaves, blobs, puffs, cones, clumps, flowers, bulbs, halos, rocks, bollards, caps, pools };
  }, [scene]);
  return (
    <group>
      <Instanced items={items.trunks} geometry={g.trunk} material={m.plain} />
      <Instanced items={items.blobs} geometry={g.blob} material={m.foliage} />
      <Instanced items={items.puffs} geometry={g.blob} material={m.foliage} shadow={false} />
      <Instanced items={items.cones} geometry={g.cone} material={m.foliage} />
      <Instanced items={items.leaves} geometry={g.frond} material={m.foliage} />
      <Instanced items={items.fronds} geometry={g.box} material={m.foliage} />
      <Instanced items={items.clumps} geometry={g.ball} material={m.foliage} />
      <Instanced items={items.flowers} geometry={g.ball} material={m.plain} shadow={false} />
      {/* Palm string lights stay switched on day and night, like Rodeo Drive (Khaneil, 2026-11-13: lights not showing by day). */}
      <Instanced items={items.bulbs} geometry={g.box} material={m.glow} shadow={false} />
      {/* At night each wrapped trunk also gives off a soft warm haze, so the lights read from the normal map zoom. */}
      {night && <Instanced items={items.halos} geometry={g.trunk} material={palmHalo} shadow={false} />}
      <Instanced items={items.rocks} geometry={g.rock} material={m.roof} />
      <Instanced items={items.bollards} geometry={g.cyl} material={m.plain} shadow={false} />
      <Instanced items={items.caps} geometry={g.ball} material={m.lamp} shadow={false} />
      <Instanced items={items.pools} geometry={g.cyl} material={m.pool} shadow={false} />
    </group>
  );
}

// ── Buildings ───────────────────────────────────────

export function Houses({ houses, g, m, pick }: { houses: House[]; g: G; m: M; pick: PickHandlerSet }) {
  const automationSign = useMemo(() => signMaterial(signTexture({ symbol: "automation", style: "tech", accent: "#a5afa5" }, "Automation")), []);
  useEffect(() => () => automationSign.dispose(), [automationSign]);
  const items = useMemo(() => {
    const y0 = TERRACE_H + 0.03;
    const gable = houses.filter((h) => !h.hip);
    const hip = houses.filter((h) => h.hip);
    const roofOf = (h: House): Inst => ({ p: [h.x, y0 + h.h, h.z], s: [h.w + 0.14, h.roofH, h.d + 0.16], c: h.roof });
    const slope = (h: House) => Math.atan2(h.roofH, h.d / 2 + 0.08);
    return {
      walls: houses.map((h) => ({ p: [h.x, y0, h.z], s: [h.w, h.h, h.d], c: h.wall }) as Inst),
      wallKeys: houses.map((h) => h.key),
      gable: gable.map(roofOf),
      gableKeys: gable.map((h) => h.key),
      ends: gable.map((h) => ({ p: [h.x, y0 + h.h, h.z], s: [h.w, h.roofH, h.d], c: h.wall }) as Inst),
      hip: hip.map(roofOf),
      hipKeys: hip.map((h) => h.key),
      doors: houses.map((h) => ({ p: [h.x + h.w * 0.12, y0, h.z + h.d / 2], s: [0.13, Math.min(0.26, h.h * 0.6), 0.03], c: "#6a4e36" }) as Inst),
      stoops: houses.map((h) => ({ p: [h.x + h.w * 0.12, TERRACE_H, h.z + h.d / 2 + 0.06], s: [0.24, 0.05, 0.14], c: "#d8ccb2" }) as Inst),
      chimneys: houses.filter((h) => h.chimney).map((h) => ({ p: [h.x - h.w * 0.28, y0 + h.h + h.roofH * 0.3, h.z - h.d * 0.18], s: [0.09, h.roofH * 0.95, 0.09], c: "#a8826a" }) as Inst),
      solar: houses
        .filter((h) => h.solar && !h.hip)
        .map((h) => ({ p: [h.x + h.w * 0.08, y0 + h.h + h.roofH * 0.42 + 0.02, h.z + h.d * 0.22], s: [h.w * 0.55, 0.02, h.d * 0.36], rx: slope(h) }) as Inst),
    };
  }, [houses]);
  return (
    <group>
      <Instanced items={items.walls} geometry={g.box} material={m.houseWall} pick={pick.of(items.wallKeys)} />
      <Instanced items={items.ends} geometry={g.gableEnds} material={m.plain} />
      <Instanced items={items.gable} geometry={g.gable} material={m.roof} pick={pick.of(items.gableKeys)} />
      <Instanced items={items.hip} geometry={g.hip} material={m.roof} pick={pick.of(items.hipKeys)} />
      <EntranceDoors doors={items.doors} g={g} m={m} />
      <Instanced items={items.stoops} geometry={g.box} material={m.plain} shadow={false} />
      <Instanced items={items.chimneys} geometry={g.box} material={m.plain} />
      <Instanced items={items.solar} geometry={g.box} material={m.solar} />
      {houses.map(h => <mesh key={h.key} geometry={g.plane} material={automationSign} position={[h.x, TERRACE_H + h.h + h.roofH + 0.19, h.z + h.d * 0.18]} rotation={[0, Math.PI / 4, 0]} scale={[0.38, 0.38, 1]} raycast={noRaycast} />)}
    </group>
  );
}

/** Shared double sliding entrance; panels respond to actual pedestrians, not a timer. */
/** A door marked `flush` sits in its building's own glass (no foyer box), for headquarters that draw their own entrance. */
export type Door=Inst&{flush?:boolean};
function EntranceDoors({doors,g,m}:{doors:Door[];g:G;m:M}) {
  const mesh=useRef<THREE.InstancedMesh>(null),handles=useRef<THREE.InstancedMesh>(null);
  const openings=useRef<number[]>([]);
  const object=useMemo(()=>new THREE.Object3D(),[]);
  const glass=useMemo(()=>focusable(new THREE.MeshPhysicalMaterial({color:"#b7d4cc",transparent:true,opacity:0.28,roughness:0.12,metalness:0.15,depthWrite:false})),[]);
  useEffect(()=>()=>glass.dispose(),[glass]);
  const foyer=useMemo<Inst[]>(()=>doors.flatMap(door=>{
    if(door.flush)return [];
    const [x,y,z]=door.p,[w,h]=door.s,depth=Math.max(0.13,h*0.48);
    return [
      {p:[x,y,z+depth/2],s:[w*1.12,0.025,depth],c:"#d9cfb8"},
      {p:[x,y,z+0.018],s:[w,h,0.025],c:"#ece5d2"},
      {p:[x,y+h*0.16,z+depth*0.4],s:[w*0.56,h*0.24,depth*0.24],c:"#254936"},
      {p:[x,y+h*0.4,z+0.035],s:[w*0.32,h*0.23,0.015],c:"#244c3d"},
      {p:[x,y+h,z+depth/2],s:[w*1.12,0.025,depth],c:"#c3ad78"},
      {p:[x,y+0.025,z+depth*0.75],s:[w*0.65,0.01,depth*0.4],c:"#315c49"},
      ...[-1,1].map(side=>({p:[x+side*w*0.54,y,z+depth/2],s:[w*0.05,h,depth],c:"#c6a766"} as Inst)),
      {p:[x,y,z+depth],s:[w*1.1,0.03,0.08],c:"#c6a766"},
    ] as Inst[];
  }),[doors]);
  const reduced=useReducedMotion();
  useFrame((_,dt)=>{
    if(!mesh.current)return;
    doors.forEach((door,i)=>{
      const [x,y,z]=door.p,[w,h,d]=door.s,depth=door.flush?0:Math.max(0.13,h*0.48);
      const open=reduced?(entranceOccupied(x,z)?1:0):doorOpenness(openings.current[i]??0,entranceOccupied(x,z),dt);
      openings.current[i]=open;
      for(let side=0;side<2;side++){
        const panelX=x+(side?1:-1)*w*(0.25+open*0.48);
        object.position.set(panelX,y,z+depth+0.012);
        object.scale.set(w*0.48,h,d);object.updateMatrix();mesh.current!.setMatrixAt(i*2+side,object.matrix);
        object.position.set(panelX+(side?-1:1)*w*0.16,y+h*0.3,z+depth+0.035);
        object.scale.set(0.012,h*0.3,0.012);object.updateMatrix();handles.current?.setMatrixAt(i*2+side,object.matrix);
      }
    });
    mesh.current.instanceMatrix.needsUpdate=true;
    if(handles.current)handles.current.instanceMatrix.needsUpdate=true;
  });
  return <group><Instanced items={foyer} geometry={g.box} material={m.plain}/><instancedMesh ref={mesh} args={[g.box,glass,doors.length*2]} frustumCulled={false}/><instancedMesh ref={handles} args={[g.box,m.metal,doors.length*2]} frustumCulled={false}/></group>;
}

/** Small branded business offices, kept below the project headquarters skyline. */
export function Kiosks({ kiosks, g, m, pick, night = false }: { kiosks: Kiosk[]; g: G; m: M; pick: PickHandlerSet; night?: boolean }) {
  const items = useMemo(() => {
    const y = TERRACE_H + 0.03;
    const walls: Inst[] = [], slabs: Inst[] = [], accents: Inst[] = [], windows: Inst[] = [], skyWindows: Inst[] = [], planters: Inst[] = [], flowers: Inst[] = [], strips: Inst[] = [], domes: Inst[] = [], pediments: Inst[] = [], doors: Inst[] = [];
    const one = (k: Kiosk) => {
      const OFFICE_H = k.height ?? TOOL_OFFICE_HEIGHT;
      const brand = toolBrand(k.name), w = k.size, d = w * 0.8, f = brand.facade;
      // Nov 29 (shared Atlas style across the city): ivory stone walls, ivory slabs, Atlas's green-gray glass and bronze
      // bands; each office keeps its brand colour in every other band, its sign and its interior's accents.
      const trim = f?.trim ?? A.bronze, glassFront = A.glassTop, glassSide = A.glass;
      walls.push({ p: [k.x, y, k.z], s: [w, OFFICE_H, d], c: A.stone });
      slabs.push({ p: [k.x, y, k.z], s: [w * 1.08, 0.08, d * 1.1], c: A.ivory });
      slabs.push({ p: [k.x, y + OFFICE_H, k.z], s: [w * 1.08, 0.1, d * 1.12], c: A.ivory });
      // Six office floors with a regular curtain-wall grid and branded cornices.
      const floorCount=OFFICE_H < 2 ? 3 : Math.max(6, Math.round((OFFICE_H-0.68)/0.36));
      const floorSpacing=Math.min(0.36,(OFFICE_H-0.68)/floorCount);
      // A facade override uses plain sky glass, so its blue reads true instead of tinting the warm office glass.
      const panes = f ? skyWindows : windows;
      for (let floor = 0; floor < floorCount; floor++) {
        slabs.push({ p: [k.x, y + 0.48 + floor * floorSpacing, k.z], s: [w * 1.03, 0.035, d * 1.04], c: floor % 2 ? A.bronze : f ? f.bands[0] : brand.primary });
        for (let col = 0; col < 3; col++) {
          panes.push({ p: [k.x + (col - 1) * w * 0.25, y + 0.58 + floor * floorSpacing, k.z + d / 2 + 0.008], s: [w * 0.17, 0.22, 0.018], c: glassFront });
          panes.push({ p: [k.x + w / 2 + 0.008, y + 0.58 + floor * floorSpacing, k.z + (col - 1) * d * 0.25], s: [0.018, 0.22, d * 0.17], c: glassSide });
          panes.push({ p: [k.x + (col - 1) * w * 0.25, y + 0.58 + floor * floorSpacing, k.z - d / 2 - 0.008], s: [w * 0.17, 0.22, 0.018], c: glassFront });
          panes.push({ p: [k.x - w / 2 - 0.008, y + 0.58 + floor * floorSpacing, k.z + (col - 1) * d * 0.25], s: [0.018, 0.22, d * 0.17], c: glassSide });
        }
      }
      // Planted ledges on every third floor and the roof, each lit from below by a blue strip (the SOC's terraces in miniature).
      if (f?.garden) {
        const greens = ["#5f8f4a", "#6f9c50", "#557f43", "#7aa35a"], blooms = ["#f2a7c3", "#ffffff", "#f6d36b", "#e98fb0", "#c9a6f0"];
        for (let floor = 2; floor < floorCount; floor += 3) {
          const ly = y + 0.48 + floor * floorSpacing;
          strips.push({ p: [k.x, ly - 0.03, k.z], s: [w * 1.05, 0.025, d * 1.06] });
          planters.push({ p: [k.x, ly + 0.035, k.z + d / 2 + 0.035], s: [w * 0.94, 0.07, 0.06], c: greens[floor % greens.length] });
          planters.push({ p: [k.x + w / 2 + 0.035, ly + 0.035, k.z], s: [0.06, 0.07, d * 0.94], c: greens[(floor + 1) % greens.length] });
          for (let i = 0; i < 5; i++) {
            const t = (i - 2) / 2.4;
            flowers.push({ p: [k.x + t * w * 0.45, ly + 0.11, k.z + d / 2 + 0.035], s: [0.035, 0.03, 0.035], c: blooms[(i + floor) % blooms.length] });
            flowers.push({ p: [k.x + w / 2 + 0.035, ly + 0.11, k.z + t * d * 0.45], s: [0.035, 0.03, 0.035], c: blooms[(i + floor + 2) % blooms.length] });
          }
        }
        strips.push({ p: [k.x, y + OFFICE_H - 0.03, k.z], s: [w * 1.09, 0.025, d * 1.13] });
        planters.push({ p: [k.x + w * 0.3, y + OFFICE_H + 0.1, k.z + d * 0.3], s: [w * 0.3, 0.08, d * 0.3], c: "#5f8f4a" });
        for (let i = 0; i < 6; i++) flowers.push({ p: [k.x + w * (0.2 + (i % 3) * 0.1), y + OFFICE_H + 0.2, k.z + d * (0.22 + Math.floor(i / 3) * 0.14)], s: [0.05, 0.045, 0.05], c: i % 2 ? blooms[i % blooms.length] : greens[i % greens.length] });
      }
      // Slim corner columns and a recessed rooftop plant room give the offices a corporate silhouette.
      for (const side of [-1, 1]) {
        accents.push({ p: [k.x + side * w * 0.47, y + 0.08, k.z + d * 0.49], s: [w * 0.045, OFFICE_H - 0.08, 0.035], c: trim });
      }
      slabs.push({ p: [k.x, y + OFFICE_H + 0.1, k.z - d * 0.12], s: [w * 0.48, 0.16, d * 0.45], c: brand.wall });
      accents.push({ p: [k.x - w * 0.43, y + 0.12, k.z + d / 2 + 0.012], s: [w * 0.09, OFFICE_H - 0.12, 0.035], c: brand.primary });
      accents.push({ p: [k.x + w / 2 + 0.012, y + 0.12, k.z - d * 0.43], s: [0.035, OFFICE_H - 0.12, d * 0.09], c: brand.secondary });
      doors.push({ p: [k.x, y + 0.08, k.z + d / 2 + 0.018], s: [w * 0.24, 0.34, 0.03], c: "#233e49" });
      slabs.push({ p: [k.x, y + 0.43, k.z + d * 0.38], s: [w * 0.5, 0.045, d * 0.3], c: f ? trim : brand.primary });
      if (brand.rounded) domes.push({ p: [k.x, y + OFFICE_H + 0.1, k.z], s: [w * 0.62, 0.2, d * 0.62], c: brand.primary });
      if (brand.stepped) slabs.push({ p: [k.x - w * 0.1, y + OFFICE_H + 0.1, k.z - d * 0.1], s: [w * 0.65, 0.2, d * 0.65], c: f ? brand.wall : brand.secondary });
    };
    for (const k of kiosks) one(k);
    return { walls, slabs, accents, windows, skyWindows, planters, flowers, strips, domes, pediments, doors };
  }, [kiosks]);
  // Sky glass by day; at night it glows warm white like the Security Operations Center next door.
  const skyGlass = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#ffe9c4", emissiveIntensity: 0, roughness: 0.18, metalness: 0.15 }), []);
  const cyan = useMemo(() => new THREE.MeshStandardMaterial({ color: "#8fd3df", emissive: "#2ad8ff", emissiveIntensity: 0.35, roughness: 0.3, toneMapped: false }), []);
  useEffect(() => { skyGlass.emissiveIntensity = night ? 0.85 : 0; cyan.emissiveIntensity = night ? 2.2 : 0.35; }, [skyGlass, cyan, night]);
  useEffect(() => () => { skyGlass.dispose(); cyan.dispose(); }, [skyGlass, cyan]);
  return <group>
    <Instanced items={items.walls} geometry={g.box} material={m.plain} pick={pick.of(kiosks.map(k => k.key))} />
    <Instanced items={items.slabs} geometry={g.box} material={m.plain} />
    <Instanced items={items.accents} geometry={g.box} material={m.plain} />
    <Instanced items={items.windows} geometry={g.box} material={m.glass} />
    {items.skyWindows.length > 0 && <Instanced items={items.skyWindows} geometry={g.box} material={skyGlass} />}
    {items.strips.length > 0 && <Instanced items={items.strips} geometry={g.box} material={cyan} shadow={false} />}
    {items.planters.length > 0 && <Instanced items={items.planters} geometry={g.box} material={m.foliage} shadow={false} />}
    {items.flowers.length > 0 && <Instanced items={items.flowers} geometry={g.blob} material={m.foliage} shadow={false} />}
    <Instanced items={items.domes} geometry={g.cyl} material={m.plain} />
    <Instanced items={items.pediments} geometry={g.gable} material={m.plain} />
    <Instanced items={items.pediments} geometry={g.gableEnds} material={m.plain} />
    <EntranceDoors doors={items.doors} g={g} m={m} />
    {kiosks.map(k => <ToolSign key={k.key} tool={k} geometry={g.plane} />)}
  </group>;
}

function ToolSign({ tool, geometry }: { tool: Kiosk; geometry: THREE.PlaneGeometry }) {
  const texture = useMemo(() => toolSignTexture(tool.name), [tool.name]);
  const material = useMemo(() => signMaterial(texture), [texture]);
  useEffect(() => () => { material.dispose(); texture.dispose(); }, [material, texture]);
  const w = tool.size, y = TERRACE_H + (tool.height ?? TOOL_OFFICE_HEIGHT) - 0.08;
  return <group>
    <mesh geometry={geometry} material={material} position={[tool.x, y, tool.z + w * 0.4 + 0.035]} scale={[w * 0.94, w * 0.35, 1]} raycast={noRaycast} />
    <mesh geometry={geometry} material={material} position={[tool.x + w * 0.5 + 0.035, y, tool.z]} rotation={[0, Math.PI / 2, 0]} scale={[w * 0.73, w * 0.28, 1]} raycast={noRaycast} />
  </group>;
}

export interface PickHandlerSet {
  of: (keys: string[]) => Pick;
}

/** Headquarters stand on a plinth; their floors start here. */
export const FLOOR_BASE = TERRACE_H + 0.15;
/** Rooftop name boards and billboards stand this high above the roof. */
const BOARD_LIFT = 0.42;

function hasBoard(t: Tower) {
  return t.identity.style === "timber" || t.identity.symbol === "github";
}

/** Boards stand toward the front corner of a landmark's roof, so its lantern shows behind them. */
const boardShift = (t: Tower) => (t.identity.landmark ? t.size * 0.2 : 0);

/** The landmark's glass lantern and spire above its roof. */
const LANTERN_H = 1.0;
const SPIRE_H = 1.1;

/**
 * A headquarters door an agent walks through (buildingDefinition journeyTo): never lower than an agent
 * standing plus clearance, nor narrower than one agent's pass width (agentBody.ts). It grows up and
 * out from where it stands; the facade around it keeps its size. The portrait badge is not counted.
 */
export function fitDoor(door: Door): Door {
  const [w, h, d] = door.s;
  return { ...door, s: [Math.max(w, passWidth, DOOR_MIN.w), Math.max(h, standingClearHeight, DOOR_MIN.h), d] };
}
/** Nov 29 (real-world proportions against the agent figure, 1.75 m = 0.365): a door at least 2.2 m tall and 1 m wide. */
export const DOOR_MIN = { h: (2.2 * 0.365) / 1.75, w: (1.0 * 0.365) / 1.75 } as const;

/** Commerce's lobby doors: sliding glass set flush in the lobby's clear glass, inside CommerceTower's gold portal. */
function commerceDoor(t: Tower): Door {
  const k = commerceScale(t.size), f = commerceFront(k);
  return { p: [t.x + f.x, TERRACE_H + COMMERCE_FLOOR, t.z + f.wall - 0.02 * k], s: [0.6 * k, 0.36 * k, 0.025], flush: true };
}

export function towerTop(t: Tower) {
  // Atlas HQ is drawn by AtlasHq: a sloped glass roof, no lantern or board.
  if (t.identity.landmark) return FLOOR_BASE + (t.customHeight ?? hqTop(t.size / HQ.refSize)) + 0.04;
  // Benjaire HQ is drawn by RibbonTower: a hollow crown, no hip roof or finial.
  if (isRibbonTower(t.projectId)) return FLOOR_BASE + ribbonTop(t.size / RIBBON.refSize, t.customHeight) + 0.04;
  // Commerce Pipeline is drawn by CommerceTower: the fin screen above its sloped roof is the top.
  if (isCommerceTower(t.projectId)) return TERRACE_H + COMMERCE_FLOOR + commerceTop(commerceScale(t.size), t.customHeight) + COMMERCE.screen * commerceScale(t.size) + 0.04;
  // The GitHub HQ is drawn by GithubTower: a roof garden and the core's crown, no board.
  if (isGithubTower(t.projectId)) return FLOOR_BASE + githubTowerTop(t.customHeight ?? t.height) + 0.04;
  // The Intelligence Hub is drawn by IntelligenceHub: a parapet and a roof garden, no board.
  if (isIntelligenceHub(t.projectId)) return FLOOR_BASE + intelligenceHubTop(t.customHeight ?? t.height) + 0.04;
  // The Portfolio Site is drawn by PortfolioSite: its roof canopy is the top.
  if (isPortfolioSite(t.projectId)) return FLOOR_BASE + portfolioSiteTop(t.customHeight) + 0.04;
  // The SOC Lab is drawn by SocLab: its disc crown is the top.
  if (isSocLab(t.projectId)) return FLOOR_BASE + socLabTop(t.customHeight ?? t.height) + 0.04;
  const crown = t.identity.landmark ? LANTERN_H + SPIRE_H : hasBoard(t) ? BOARD_LIFT + t.size * 0.5 : t.identity.style === "classic" ? t.size * 0.3 + 0.45 : t.identity.style === "secure" ? 1.4 : 0;
  return FLOOR_BASE + t.height + 0.12 + crown;
}

const STYLES: BuildingStyle[] = ["tech", "secure", "timber", "classic", "glass"];
const FLOWERS = ["#e8798f", "#f2c94c", "#f6f1e6", "#c58bd6"];

/** Everything a headquarters is made of, grouped by material so each group is one draw call. */
interface TowerParts {
  floors: Record<BuildingStyle, Inst[]>;
  floorKeys: Record<BuildingStyle, string[]>;
  plain: Inst[];
  metal: Inst[];
  glow: Inst[];
  glowBalls: Inst[];
  glass: Inst[];
  darkGlass: Inst[];
  panels: Inst[];
  steps: Inst[];
  lawn: Inst[];
  shrubs: Inst[];
  flowers: Inst[];
  posts: Inst[];
  hipRoofs: Inst[];
  spires: Inst[];
  dishes: Inst[];
}

function towerParts(towers: Tower[], strays: StrayBuilding[]): TowerParts {
  const P: TowerParts = {
    floors: { tech: [], secure: [], timber: [], classic: [], glass: [] },
    floorKeys: { tech: [], secure: [], timber: [], classic: [], glass: [] },
    plain: [],
    metal: [],
    glow: [],
    glowBalls: [],
    glass: [],
    darkGlass: [],
    panels: [],
    steps: [],
    lawn: [],
    shrubs: [],
    flowers: [],
    posts: [],
    hipRoofs: [],
    spires: [],
    dishes: [],
  };
  for (const t of towers) {
    const { style, accent } = t.identity;
    const s = t.size;
    const front = t.z + s / 2;
    const side = t.x + s / 2;
    const top = FLOOR_BASE + t.height;
    const r = (k: string) => hash(`${t.key}:${k}`);

    const plinth = s * 1.14 * (isCommerceTower(t.projectId) ? COMMERCE_GROW : 1);
    P.plain.push({ p: [t.x, TERRACE_H, t.z], s: [plinth, isCommerceTower(t.projectId) ? COMMERCE_FLOOR : 0.15, plinth], c: t.identity.landmark || isRibbonTower(t.projectId) || isCommerceTower(t.projectId) ? "#d8d1c1" : (isGithubTower(t.projectId) || isIntelligenceHub(t.projectId) || isPortfolioSite(t.projectId) || isSocLab(t.projectId)) ? "#cfcdc6" : style === "tech" ? "#5d666e" : "#8d8a80" });
    // Atlas HQ, Benjaire HQ, Commerce and the GitHub HQ keep their plinths; the buildings are AtlasHq, RibbonTower, CommerceTower and GithubTower.
    if (t.identity.landmark || isRibbonTower(t.projectId) || isCommerceTower(t.projectId) || isGithubTower(t.projectId) || isIntelligenceHub(t.projectId) || isPortfolioSite(t.projectId) || isSocLab(t.projectId)) continue;
    // Each storey is the tower's own (its height over its storeys: about 3 m since Nov 29).
    const sh = t.height / t.floors;
    for (let i = 0; i < t.floors; i++) {
      P.floors[style].push({ p: [t.x, FLOOR_BASE + i * sh, t.z], s: [s, sh, s] });
      P.floorKeys[style].push(t.key);
    }
    // Architectural trim: slim corner pilasters that catch the light, and a ledge every few floors.
    if (style !== "timber") {
      const trim = style === "tech" ? "#7d8790" : style === "secure" ? "#c9ccd2" : style === "classic" ? "#efe7d5" : "#dfe2dc";
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) P.plain.push({ p: [t.x + (dx * s) / 2, FLOOR_BASE, t.z + (dz * s) / 2], s: [0.05, t.height + 0.012, 0.05], c: trim });
      if (style !== "tech") for (let i = 3; i < t.floors - 1; i += 3) P.plain.push({ p: [t.x, FLOOR_BASE + i * sh - 0.012, t.z], s: [s * 1.025, 0.024, s * 1.025], c: trim });
    }

    // Entrance: lit lobby on both visible faces, a canopy, stairs down to the plaza and
    // flowerbeds either side.
    // Front entrance panels are animated separately from the fixed facade glass.
    P.glass.push({ p: [side + 0.005, FLOOR_BASE, t.z], s: [0.02, 0.24, s * 0.3] });
    P.plain.push({ p: [t.x, FLOOR_BASE + 0.26, front + 0.08], s: [s * 0.5, 0.03, 0.18], c: style === "timber" ? "#8f6640" : style === "secure" ? "#2a3d66" : "#2f4535" });
    P.steps.push({ p: [t.x, TERRACE_H, front + 0.1], s: [s * 0.44, 0.1, 0.2] });
    P.steps.push({ p: [t.x, TERRACE_H, front + 0.22], s: [s * 0.44, 0.05, 0.1] });
    for (const sx of [-1, 1]) {
      const bx = t.x + sx * s * 0.36;
      P.plain.push({ p: [bx, TERRACE_H, front + 0.16], s: [s * 0.2, 0.07, 0.16], c: style === "timber" ? "#9a6e44" : "#cfc4ab" });
      P.lawn.push({ p: [bx, TERRACE_H + 0.07, front + 0.16], s: [s * 0.18, 0.012, 0.14] });
      for (let k = 0; k < 3; k++) {
        P.flowers.push({ p: [bx - s * 0.06 + k * s * 0.06, TERRACE_H + 0.1, front + 0.13 + (k % 2) * 0.05], s: [0.035, 0.035, 0.035], c: FLOWERS[(k + (sx > 0 ? 1 : 0) + Math.floor(r("f") * 4)) % 4] });
      }
    }

    if (style === "tech") {
      // Glowing bands near the top, circuit traces running down both faces, a glass penthouse.
      for (const y of [top - 0.06, top - FLOOR_H * 3 - 0.02]) P.glow.push({ p: [t.x, y, t.z], s: [s + 0.025, 0.035, s + 0.025], c: accent });
      for (let k = 0; k < 3; k++) {
        const len = t.height * (0.35 + r(`c${k}`) * 0.3);
        const off = -s * 0.32 + k * s * 0.13;
        const jog = (k % 2 ? 1 : -1) * s * 0.06;
        P.glow.push({ p: [t.x + off, top - len, front + 0.006], s: [0.016, len - 0.1, 0.01], c: accent });
        P.glow.push({ p: [t.x + off + jog / 2, top - len, front + 0.006], s: [Math.abs(jog) + 0.016, 0.016, 0.01], c: accent });
        P.glowBalls.push({ p: [t.x + off + jog, top - len + 0.01, front + 0.012], s: [0.022, 0.022, 0.01], c: accent });
        P.glow.push({ p: [side + 0.006, top - len * 0.8, t.z - off], s: [0.01, len * 0.8 - 0.1, 0.016], c: accent });
        P.glowBalls.push({ p: [side + 0.012, top - len * 0.8 + 0.01, t.z - off], s: [0.01, 0.022, 0.022], c: accent });
      }
      P.plain.push({ p: [t.x, top, t.z], s: [s * 1.04, 0.07, s * 1.04], c: "#4a535b" });
      P.darkGlass.push({ p: [t.x - s * 0.12, top + 0.07, t.z - s * 0.12], s: [s * 0.55, 0.28, s * 0.55] });
      P.plain.push({ p: [t.x - s * 0.12, top + 0.35, t.z - s * 0.12], s: [s * 0.6, 0.04, s * 0.6], c: "#3a4249" });
      P.plain.push({ p: [t.x + s * 0.3, top + 0.07, t.z - s * 0.3], s: [s * 0.18, 0.14, s * 0.18], c: "#aeb3ad" });
    } else if (style === "secure") {
      // A navy perimeter wall with gold-capped posts and an open gold gate at the front; hedges
      // inside; antenna, dish and a beacon on the roof.
      const e = s * 0.5 + 0.42;
      const gap = 0.34;
      const wall = (x0: number, z0: number, x1: number, z1: number) => {
        const w = Math.abs(x1 - x0) || 0.07;
        const d = Math.abs(z1 - z0) || 0.07;
        P.plain.push({ p: [(x0 + x1) / 2, TERRACE_H, (z0 + z1) / 2], s: [w, 0.17, d], c: "#2a3d66" });
      };
      for (const sg of [-1, 1]) {
        wall(t.x - e, t.z + sg * e, t.x - gap / 2, t.z + sg * e);
        wall(t.x + gap / 2, t.z + sg * e, t.x + e, t.z + sg * e);
        wall(t.x + sg * e, t.z - e, t.x + sg * e, t.z - gap / 2);
        wall(t.x + sg * e, t.z + gap / 2, t.x + sg * e, t.z + e);
      }
      const posts: [number, number][] = [[-e, -e], [e, -e], [-e, e], [e, e], [-gap / 2, e], [gap / 2, e], [e, -gap / 2], [e, gap / 2], [-gap / 2, -e], [gap / 2, -e], [-e, -gap / 2], [-e, gap / 2]];
      for (const [dx, dz] of posts) {
        P.plain.push({ p: [t.x + dx, TERRACE_H, t.z + dz], s: [0.1, 0.24, 0.1], c: "#22335a" });
        P.metal.push({ p: [t.x + dx, TERRACE_H + 0.28, t.z + dz], s: [0.04, 0.04, 0.04], c: "#d9b25f" });
      }
      // Gate leaves swung half open.
      P.metal.push({ p: [t.x - gap / 2 + 0.08, TERRACE_H, t.z + e + 0.06], s: [0.16, 0.2, 0.02], r: -0.7, c: "#cfa652" });
      P.metal.push({ p: [t.x + gap / 2 - 0.08, TERRACE_H, t.z + e + 0.06], s: [0.16, 0.2, 0.02], r: 0.7, c: "#cfa652" });
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        P.shrubs.push({ p: [t.x + dx * (e - 0.14), TERRACE_H + 0.09, t.z + dz * (e - 0.14)], s: [0.11, 0.1, 0.11], c: "#3f7a3a" });
      }
      P.plain.push({ p: [t.x, top, t.z], s: [s * 1.05, 0.08, s * 1.05], c: "#e3dccb" });
      P.plain.push({ p: [t.x, top - FLOOR_H * 2, t.z], s: [s * 1.03, 0.04, s * 1.03], c: "#d9b25f" });
      // Communications: an equipment room, a lattice mast with cross-arms, two dishes and a beacon.
      P.plain.push({ p: [t.x - s * 0.2, top + 0.08, t.z - s * 0.2], s: [s * 0.32, 0.2, s * 0.26], c: "#c9ccc6" });
      const mx = t.x + s * 0.24;
      const mz = t.z - s * 0.24;
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) P.posts.push({ p: [mx + dx * 0.05, top + 0.08, mz + dz * 0.05], s: [0.025, 1.0, 0.025], c: "#9aa1a6" });
      for (const y of [0.35, 0.6, 0.85]) P.plain.push({ p: [mx, top + 0.08 + y, mz], s: [0.3 - y * 0.2, 0.02, 0.02], r: Math.PI / 4, c: "#b7bcbf" });
      P.posts.push({ p: [mx, top + 1.08, mz], s: [0.02, 0.35, 0.02], c: "#c7ccd0" });
      P.glowBalls.push({ p: [mx, top + 1.45, mz], s: [0.045, 0.045, 0.045], c: "#7fb0ff" });
      for (const [dx, dz, ry] of [[0.08, 0.14, Math.PI / 4], [-0.22, 0.2, Math.PI / 2.4]] as const) {
        P.posts.push({ p: [t.x + s * dx, top + 0.08, t.z + s * dz], s: [0.04, 0.14, 0.04], c: "#9aa1a6" });
        P.dishes.push({ p: [t.x + s * dx, top + 0.3, t.z + s * dz], s: [0.13, 0.05, 0.13], rx: -0.9, r: ry, c: "#eef0ec" });
      }
    } else if (style === "timber") {
      // Timber corner posts, a planted green roof and a raised name board on posts.
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        P.plain.push({ p: [t.x + dx * s * 0.5, FLOOR_BASE, t.z + dz * s * 0.5], s: [0.07, t.height + 0.08, 0.07], c: "#8f6640" });
      }
      P.plain.push({ p: [t.x, top, t.z], s: [s * 1.06, 0.07, s * 1.06], c: "#9a6e44" });
      P.lawn.push({ p: [t.x, top + 0.07, t.z], s: [s * 0.98, 0.05, s * 0.98] });
      for (let k = 0; k < 7; k++) {
        const a = r(`b${k}`) * Math.PI * 2;
        const d = s * (0.18 + r(`d${k}`) * 0.24);
        P.shrubs.push({ p: [t.x + Math.cos(a) * d, top + 0.15, t.z + Math.sin(a) * d], s: [0.09, 0.07, 0.09], c: k % 3 ? "#4f8a3c" : "#6aa04a" });
      }
      if (t.identity.landmark) {
        // The centerpiece: a lit glass lantern at the back of the roof garden, timber-framed,
        // with a gold ring and spire.
        const lx = t.x - s * 0.2;
        const lz = t.z - s * 0.2;
        const lw = s * 0.42;
        const y0 = top + 0.12;
        P.glass.push({ p: [lx, y0, lz], s: [lw, LANTERN_H, lw] });
        for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
          P.plain.push({ p: [lx + (dx * lw) / 2, y0, lz + (dz * lw) / 2], s: [0.06, LANTERN_H, 0.06], c: "#8f6640" });
        }
        for (const y of [y0 + LANTERN_H * 0.33, y0 + LANTERN_H * 0.66]) P.plain.push({ p: [lx, y, lz], s: [lw + 0.03, 0.035, lw + 0.03], c: "#8f6640" });
        P.plain.push({ p: [lx, y0 + LANTERN_H, lz], s: [lw + 0.12, 0.07, lw + 0.12], c: "#9a6e44" });
        P.metal.push({ p: [lx, y0 + LANTERN_H + 0.07, lz], s: [lw * 0.7, 0.04, lw * 0.7], c: "#d9b25f" });
        P.spires.push({ p: [lx, y0 + LANTERN_H + 0.11, lz], s: [lw * 0.45, SPIRE_H - 0.15, lw * 0.45], c: "#d9b25f" });
        P.glowBalls.push({ p: [lx, y0 + LANTERN_H + SPIRE_H - 0.02, lz], s: [0.05, 0.05, 0.05], c: "#ffe6a8" });
        // Gold bands mark the floors, timber pilasters run up the faces.
        for (const y of [FLOOR_BASE + FLOOR_H * 3, FLOOR_BASE + FLOOR_H * 9]) P.metal.push({ p: [t.x, y, t.z], s: [s * 1.03, 0.04, s * 1.03], c: "#cfa652" });
        for (const k of [-1, 1]) {
          P.plain.push({ p: [t.x + k * s * 0.17, FLOOR_BASE, t.z + s / 2 + 0.01], s: [0.05, t.height, 0.03], c: "#7a5534" });
          P.plain.push({ p: [t.x + s / 2 + 0.01, FLOOR_BASE, t.z + k * s * 0.17], s: [0.03, t.height, 0.05], c: "#7a5534" });
        }
      }
      // Screen kiosks by the entrance.
      for (const sx of [-1, 1]) {
        const kx = t.x + sx * s * 0.62;
        P.posts.push({ p: [kx, TERRACE_H, front + 0.3], s: [0.025, 0.14, 0.025], c: "#5a4630" });
        P.glow.push({ p: [kx, TERRACE_H + 0.14, front + 0.3], s: [0.14, 0.09, 0.015], r: sx * 0.35, c: "#9fe3d6" });
      }
    } else if (style === "classic") {
      // Gold cornices, entrance columns and a copper hip roof.
      for (const y of [top - 0.02, FLOOR_BASE + FLOOR_H * 2]) P.metal.push({ p: [t.x, y, t.z], s: [s * 1.05, 0.05, s * 1.05], c: "#cfa652" });
      for (let k = 0; k < 4; k++) P.posts.push({ p: [t.x - s * 0.21 + k * s * 0.14, TERRACE_H + 0.1, front + 0.16], s: [0.05, 0.42, 0.05], c: "#efe7d5" });
      P.plain.push({ p: [t.x, TERRACE_H + 0.52, front + 0.14], s: [s * 0.52, 0.06, 0.2], c: "#e6dcc4" });
      P.plain.push({ p: [t.x, top + 0.03, t.z], s: [s * 1.04, 0.06, s * 1.04], c: "#e3dccb" });
      // Each house of the brand gets its own roof: copper for the site, slate for operations,
      // terracotta for strategy, crowned with a gold finial.
      const roof = t.identity.symbol === "chart" ? "#5d7190" : t.identity.symbol === "compass" ? "#b06f4f" : "#6f9a86";
      P.hipRoofs.push({ p: [t.x, top + 0.09, t.z], s: [s * 0.98, s * 0.32, s * 0.98], c: roof });
      P.spires.push({ p: [t.x, top + 0.09 + s * 0.3, t.z], s: [0.07, 0.32, 0.07], c: "#d9b25f" });
      P.glowBalls.push({ p: [t.x, top + 0.09 + s * 0.3 + 0.33, t.z], s: [0.035, 0.035, 0.035], c: "#ffe6a8" });
      // Lanterns either side of the portico.
      for (const sx of [-1, 1]) {
        P.posts.push({ p: [t.x + sx * s * 0.55, TERRACE_H, front + 0.32], s: [0.03, 0.4, 0.03], c: "#2f3a33" });
        P.glowBalls.push({ p: [t.x + sx * s * 0.55, TERRACE_H + 0.44, front + 0.32], s: [0.04, 0.05, 0.04], c: "#ffe2a0" });
      }
    } else {
      P.plain.push({ p: [t.x, top, t.z], s: [s * 1.05, 0.08, s * 1.05], c: "#e3e5df" });
      P.plain.push({ p: [t.x, top + 0.08, t.z], s: [s * 0.96, 0.04, s * 0.96], c: "#3f474d" });
      P.plain.push({ p: [t.x - s * 0.22, top + 0.12, t.z - s * 0.2], s: [s * 0.3, 0.16, s * 0.24], c: "#c9ccc6" });
      P.plain.push({ p: [t.x + s * 0.25, top + 0.12, t.z - s * 0.25], s: [s * 0.16, 0.22, s * 0.16], c: "#aeb3ad" });
      for (let k = 0; k < 3; k++) P.panels.push({ p: [t.x - s * 0.25 + k * s * 0.22, top + 0.16, t.z + s * 0.22], s: [s * 0.18, 0.02, s * 0.28], rx: -0.35 });
      P.glow.push({ p: [t.x, top - 0.05, t.z], s: [s + 0.02, 0.03, s + 0.02], c: accent });
    }

    // Rooftop boards stand on two posts, turned to face the camera.
    if (hasBoard(t)) {
      const w = s * 1.15;
      const roof = top + (style === "timber" ? 0.12 : 0.07);
      for (const k of [-1, 1]) {
        const off = k * w * 0.33;
        const c = boardShift(t);
        P.posts.push({ p: [t.x + c + off * Math.SQRT1_2, roof, t.z + c - off * Math.SQRT1_2], s: [0.045, BOARD_LIFT + 0.05, 0.045], c: style === "timber" ? "#8f6640" : "#3a4249" });
      }
    }
  }
  for (const t of strays) {
    const n = Math.max(2, Math.round(t.height / 0.3));
    for (let i = 0; i < n; i++) {
      P.floors.glass.push({ p: [t.x, i * 0.3, t.z], s: [t.size, 0.3, t.size] });
      P.floorKeys.glass.push(t.key);
    }
    P.plain.push({ p: [t.x, n * 0.3, t.z], s: [t.size * 1.04, 0.06, t.size * 1.04], c: "#7f8a7c" });
  }
  return P;
}

/** Restrained accents for verified health; unknown health gets none. */
const HEALTH_ACCENT: Partial<Record<Health, string>> = { good: "#6fbf7f", warn: "#d9a84a", bad: "#c8584b" };

export function Towers({ towers, strays, health, g, m, pick }: { towers: Tower[]; strays: StrayBuilding[]; health: Map<string, Health>; g: G; m: M; pick: PickHandlerSet }) {
  const P = useMemo(() => towerParts(towers, strays), [towers, strays]);
  // A thin lit band around each plinth carries the repository's verified health, apart from the
  // decorative lighting above it.
  const status = useMemo(
    () =>
      towers.flatMap((t) => {
        const c = HEALTH_ACCENT[health.get(t.key) ?? "unknown"];
        if (!c) return [];
        // Atlas HQ leaves most of its plinth open, so its health is a thin edge ring, not a slab.
        if (t.identity.landmark || isRibbonTower(t.projectId) || isCommerceTower(t.projectId) || t.plainPlaza) {
          const w = t.size * 1.16, e = 0.05;
          return [-1, 1].flatMap((k) => [
            { p: [t.x, TERRACE_H + 0.15, t.z + (k * (w - e)) / 2], s: [w, 0.022, e], c } as Inst,
            { p: [t.x + (k * (w - e)) / 2, TERRACE_H + 0.15, t.z], s: [e, 0.022, w - 2 * e], c } as Inst,
          ]);
        }
        return [{ p: [t.x, TERRACE_H + 0.15, t.z], s: [t.size * 1.16, 0.022, t.size * 1.16], c } as Inst];
      }),
    [towers, health],
  );
  return (
    <group>
      {STYLES.map((st) => (
        <Instanced key={st} items={P.floors[st]} geometry={g.box} material={m.facades[st]} pick={pick.of(P.floorKeys[st])} />
      ))}
      <Instanced items={P.plain} geometry={g.box} material={m.plain} />
      <Instanced items={P.metal} geometry={g.box} material={m.metal} />
      <Instanced items={P.posts} geometry={g.cyl} material={m.plain} />
      <Instanced items={P.steps} geometry={g.box} material={m.step} />
      <Instanced items={P.lawn} geometry={g.box} material={m.lawn} />
      <Instanced items={P.panels} geometry={g.box} material={m.solar} />
      <Instanced items={P.glass} geometry={g.box} material={m.glass} shadow={false} />
      <EntranceDoors doors={towers.map(t=>fitDoor(isCommerceTower(t.projectId)?commerceDoor(t):isSocLab(t.projectId)?{p:[t.x+t.size*(SOC_LAB.lobby.canopy.x0+SOC_LAB.lobby.canopy.x1)/2,FLOOR_BASE,t.z+t.size*SOC_LAB.lobby.z1+0.012],s:[t.size*0.2,0.36,0.025]}:isPortfolioSite(t.projectId)?{p:[t.x+t.size*0.04,FLOOR_BASE,t.z+t.size*(PORTFOLIO_SITE.core.z1-0.06)+0.005],s:[t.size*0.24,0.3,0.025]}:isIntelligenceHub(t.projectId)?{p:[t.x-t.size*0.16,FLOOR_BASE,t.z+t.size*(0.5-INTELLIGENCE_HUB.ground.inset)+0.005],s:[t.size*0.22,0.3,0.025]}:isGithubTower(t.projectId)?{p:[t.x-t.size*0.02,FLOOR_BASE,t.z+t.size*GITHUB_TOWER.podium[0].z1+0.005],s:[t.size*0.3,0.2,0.025]}:isRibbonTower(t.projectId)?{p:[t.x+LOBBY_DOOR.x*t.size/RIBBON.refSize,FLOOR_BASE,t.z+Math.max(...podiumRing(0,t.size/RIBBON.refSize).map(([,z])=>z))*0.94+0.02],s:[LOBBY_DOOR.width*t.size/RIBBON.refSize,LOBBY_DOOR.height*t.size/RIBBON.refSize,0.025]}:t.identity.landmark?{p:[t.x-t.size*0.14,FLOOR_BASE,t.z+t.size*0.335],s:[t.size*0.3,0.24,0.025]}:{p:[t.x,FLOOR_BASE,t.z+t.size/2+0.025],s:[t.size*0.38,0.24,0.025]}))} g={g} m={m}/>
      <Instanced items={P.darkGlass} geometry={g.box} material={m.darkGlass} />
      <Instanced items={P.glow} geometry={g.box} material={m.glow} shadow={false} />
      <Instanced items={P.glowBalls} geometry={g.ball} material={m.glow} shadow={false} />
      <Instanced items={status} geometry={g.box} material={m.glow} shadow={false} />
      <Instanced items={P.shrubs} geometry={g.ball} material={m.foliage} />
      <Instanced items={P.flowers} geometry={g.ball} material={m.foliage} shadow={false} />
      <Instanced items={P.hipRoofs} geometry={g.hip} material={m.roof} />
      <Instanced items={P.spires} geometry={g.cone} material={m.metal} />
      <Instanced items={P.dishes} geometry={g.dish} material={m.plain} />
      {towers.filter((t) => !t.identity.landmark && !isRibbonTower(t.projectId) && !isCommerceTower(t.projectId) && !isGithubTower(t.projectId) && !isIntelligenceHub(t.projectId) && !isPortfolioSite(t.projectId) && !isSocLab(t.projectId)).map((t) => (
        <BuildingIdentitySigns key={t.key} t={t} g={g} />
      ))}
    </group>
  );
}

const signMaterial = (map: THREE.Texture, opts: THREE.MeshStandardMaterialParameters = {}) =>
  focusable(new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: "#ffffff", emissiveIntensity: 0.55, roughness: 0.45, ...opts }));

/**
 * A headquarters' identity: its symbol on raised, lit signs on the two faces the camera sees,
 * and, for some styles, a board on the roof.
 */
function BuildingIdentitySigns({ t, g }: { t: Tower; g: G }) {
  const { identity: id } = t;
  const mats = useMemo(() => {
    const sign = signMaterial(signTexture(id, t.name), id.style === "secure" ? { transparent: true, alphaTest: 0.4 } : {});
    const frame = focusable(new THREE.MeshStandardMaterial({ color: id.accent, roughness: 0.5, metalness: 0.2 }));
    const [owner] = t.repository.split("/");
    const board =
      id.style === "timber"
        ? signMaterial(nameBoardTexture(id, t.name), { emissiveIntensity: 0.25 })
        : id.symbol === "github"
          ? signMaterial(billboardTexture(t.name, owner, id.accent), { emissiveIntensity: 0.7 })
          : null;
    const worker = t.agents + t.automations > 0 ? signMaterial(signTexture({ symbol: t.agents > 0 ? "agent" : "automation", style: "tech", accent: "#a5afa5" }, "Project workers")) : null;
    return { sign, frame, board, worker };
  }, [id, t.name, t.repository, t.agents, t.automations]);

  const s = t.size;
  const top = FLOOR_BASE + t.height;
  const secure = id.style === "secure";
  // Security headquarters carry one large shield over the entrance, like a crest.
  const big = secure ? s * 0.62 : s * 0.46;
  const small = s * 0.4;
  const yFront = secure ? FLOOR_BASE + Math.min(t.height * 0.55, 1.4) : top - big / 2 - 0.16;
  const ySide = top - small / 2 - 0.16;
  const d = 0.05;
  const face = (x: number, y: number, z: number, size: number, rot: number, framed: boolean) => (
    <group position={[x, y, z]} rotation={[0, rot, 0]}>
      {framed && <mesh geometry={g.box} material={mats.frame} position={[0, -size * 0.54, -d / 2]} scale={[size * 1.08, size * 1.08, d]} raycast={noRaycast} castShadow />}
      <mesh geometry={g.plane} material={mats.sign} position={[0, 0, 0.003]} scale={[size, size, 1]} raycast={noRaycast} />
    </group>
  );
  const boardW = s * 1.15;
  const boardH = id.style === "timber" ? boardW * 0.25 : boardW * 0.5;
  const boardY = top + (id.style === "timber" ? 0.12 : 0.07) + BOARD_LIFT + boardH / 2;
  return (
    <group>
      {mats.worker && <mesh geometry={g.plane} material={mats.worker} position={[t.x - s * 0.27, TERRACE_H + 0.55, t.z + s / 2 + 0.065]} scale={[s * 0.28, s * 0.28, 1]} raycast={noRaycast} />}
      {face(t.x - (secure ? 0 : s * 0.14), yFront, t.z + s / 2 + d, big, 0, !secure)}
      {face(t.x + s / 2 + d, ySide, t.z + s * 0.14, small, Math.PI / 2, !secure)}
      {mats.board && (
        <group position={[t.x + boardShift(t), boardY, t.z + boardShift(t)]} rotation={[0, Math.PI / 4, 0]}>
          <mesh geometry={g.box} material={id.style === "timber" ? woodMaterial : darkMaterial} position={[0, -boardH / 2 - 0.02, -0.03]} scale={[boardW + 0.06, boardH + 0.04, 0.05]} raycast={noRaycast} castShadow />
          <mesh geometry={g.plane} material={mats.board} position={[0, 0, 0.0]} scale={[boardW, boardH, 1]} raycast={noRaycast} />
        </group>
      )}
    </group>
  );
}

const woodMaterial = focusable(new THREE.MeshStandardMaterial({ color: "#8f6640", roughness: 0.8 }));
const darkMaterial = focusable(new THREE.MeshStandardMaterial({ color: "#2a3138", roughness: 0.6 }));

