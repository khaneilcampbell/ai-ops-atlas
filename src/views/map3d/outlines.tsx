// Selection outlines and terrace glows drawn around buildings on the 3D map. Moved out of Map3D.tsx.
import { YACHT_BOX, yachtLivePose } from "./yachtRidePlan";
import { yachtRide } from "./yachtRide";
import { GOLD_JET_BOX, goldJetLive, goldJetMapPose } from "./goldJetPlan";
import { goldJetRide } from "./goldJetIds";
import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { TERRACE_H, WATER_Y } from "./scene";

const BOX_EDGES = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));

/** An outline box; `track` moves and turns it every frame for something that travels (the gold jet). */
export type OutlineBox = { x: number; z: number; y0: number; y1: number; w: number; d: number; track?: (g: THREE.Object3D) => void };

/** The gold jet's box in its own frame, carried each frame to where the jet is, turned to its heading. */
export function goldJetOutline(airport: { x: number; z: number; west?: boolean }): OutlineBox {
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
export function yachtOutline(): OutlineBox {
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

export function Outline({ a, color, ring }: { a?: OutlineBox; color: string; ring?: boolean }) {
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
export function TerraceGlow({ t, strong }: { t?: { x: number; z: number; w: number; d: number }; strong?: boolean }) {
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
