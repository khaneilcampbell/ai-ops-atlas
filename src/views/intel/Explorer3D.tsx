import { Html, OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { DOMAIN_LABEL, DOMAINS, NODE_KIND_LABEL, TRUTH_LABEL, arcSegments, domainAnchors3d, domainRingRadius, domainTruth, layout3d, type GraphIndex, type NodeKind, type Truth } from "../../intelGraph";

/** Colours from the design tokens, read once (the same tokens the 2D views use). */
function usePalette() {
  return useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    const t = (name: string) => css.getPropertyValue(name).trim() || "#8a8f86";
    const truth: Record<Truth, string> = { verified: t("--good"), executing: t("--gold"), configured: t("--sage-300"), failed: t("--bad"), "awaiting-approval": t("--warn"), proposed: t("--ink-3"), unknown: t("--unknown") };
    return { truth, sky: t("--forest-900"), line: t("--sage-300"), gold: t("--gold") };
  }, []);
}

/** Pulls the camera (and the fog with it) back on narrow screens, a phone held upright, so the whole ring fits. */
function FitCamera() {
  const { camera, scene, size, invalidate } = useThree();
  useEffect(() => {
    const far = size.width / size.height < 1 ? 1.7 : 1;
    camera.position.set(0, 26 * far, 38 * far);
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = 34 * far;
      scene.fog.far = 80 * far;
    }
    camera.lookAt(0, 0, 0);
    invalidate();
  }, [camera, scene, size.width, size.height, invalidate]);
  return null;
}

const SIZE: Partial<Record<NodeKind, number>> = { department: 0.5, agent: 0.38, objective: 0.34, mission: 0.4 };
const faint = (t: Truth) => t === "unknown" || t === "proposed";

/**
 * The optional 3D Explorer, "Constellation" (picked by Khaneil, 2026-12-08): the same graph as 2D
 * on a night sky. Atlas is a gold core with rings, each area has a gold ring with its parts glowing
 * in their state colour, and links are soft arcs that light gold for the picked part. Parts with no
 * evidence stay faint, never lit. Drawn only on demand, so it costs nothing while still.
 */
export default function Explorer3D({ ix, selected, pick }: { ix: GraphIndex; selected: string | null; pick: (id: string | null) => void }) {
  const graph = ix.graph;
  const pos = useMemo(() => layout3d(graph), [graph]);
  const anchors = useMemo(() => domainAnchors3d(), []);
  const counts = useMemo(() => domainTruth(graph), [graph]);
  const c = usePalette();

  const lines = useMemo(() => {
    const all: number[] = [];
    const lit: number[] = [];
    for (const e of graph.edges) {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) continue;
      (selected && (e.from === selected || e.to === selected) ? lit : all).push(...arcSegments(a, b));
    }
    const geo = (arr: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3));
      return g;
    };
    return { all: geo(all), lit: geo(lit) };
  }, [graph, pos, selected]);

  const near = useMemo(() => {
    if (!selected) return null;
    const s = new Set([selected]);
    for (const e of graph.edges) {
      if (e.from === selected) s.add(e.to);
      if (e.to === selected) s.add(e.from);
    }
    return s;
  }, [graph, selected]);

  const node = selected ? ix.byId.get(selected) : null;
  const at = selected ? pos.get(selected) : null;

  return (
    <Canvas frameloop="demand" dpr={[1, 2]} camera={{ position: [0, 26, 38], fov: 45 }} onPointerMissed={() => pick(null)}>
      <color attach="background" args={[c.sky]} />
      <fog attach="fog" args={[c.sky, 34, 80]} />
      <ambientLight intensity={0.5} />
      <directionalLight position={[10, 24, 12]} intensity={0.6} />
      <FitCamera />
      <OrbitControls makeDefault enableDamping={false} minDistance={8} maxDistance={70} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -4, 0]}>
        <ringGeometry args={[13.8, 14.1, 128]} />
        <meshBasicMaterial color={c.gold} transparent opacity={0.22} />
      </mesh>

      <lineSegments geometry={lines.all}>
        <lineBasicMaterial color={c.line} transparent opacity={selected ? 0.05 : 0.15} depthWrite={false} />
      </lineSegments>
      <lineSegments geometry={lines.lit}>
        <lineBasicMaterial color={c.gold} />
      </lineSegments>

      {DOMAINS.map((d) => (
        <mesh key={d} position={anchors[d]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[domainRingRadius(counts[d].total), domainRingRadius(counts[d].total) + 0.14, 96]} />
          <meshBasicMaterial color={c.gold} transparent opacity={0.32} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      ))}

      {graph.nodes.map((n) => {
        const p = pos.get(n.id);
        if (!p) return null;
        const on = n.id === selected;
        const dim = !!near && !near.has(n.id);
        if (n.kind === "control-plane") {
          return (
            <group key={n.id} position={p} onClick={(e) => { e.stopPropagation(); pick(n.id); }}>
              <mesh>
                <sphereGeometry args={[1.5, 48, 48]} />
                <meshStandardMaterial color={c.gold} emissive={c.gold} emissiveIntensity={on ? 0.9 : 0.6} />
              </mesh>
              <mesh rotation={[Math.PI / 2.4, 0, 0]}><torusGeometry args={[2.3, 0.04, 8, 128]} /><meshBasicMaterial color={c.gold} transparent opacity={0.7} /></mesh>
              <mesh rotation={[Math.PI / 1.8, 0.6, 0]}><torusGeometry args={[2.8, 0.03, 8, 128]} /><meshBasicMaterial color={c.gold} transparent opacity={0.4} /></mesh>
            </group>
          );
        }
        const col = c.truth[n.truth];
        const r = SIZE[n.kind] ?? 0.28;
        const glow = faint(n.truth) ? 0 : 0.55;
        return (
          <group key={n.id} position={p} scale={on ? 1.7 : 1} onClick={(e) => { e.stopPropagation(); pick(n.id); }}>
            <mesh>
              <sphereGeometry args={[r, 20, 20]} />
              <meshStandardMaterial color={col} emissive={col} emissiveIntensity={dim ? 0.1 : glow} transparent opacity={dim ? 0.25 : faint(n.truth) ? 0.5 : 1} />
            </mesh>
            {!faint(n.truth) && !dim && (
              <mesh>
                <sphereGeometry args={[r * 2, 16, 16]} />
                <meshBasicMaterial color={on ? c.gold : col} transparent opacity={on ? 0.25 : 0.1} depthWrite={false} />
              </mesh>
            )}
          </group>
        );
      })}

      {DOMAINS.map((d) => {
        const k = counts[d];
        return (
          <Html key={d} position={[anchors[d][0], anchors[d][1] + 4.6, anchors[d][2]]} center className="ix3-label" zIndexRange={[10, 0]}>
            <b>{DOMAIN_LABEL[d]}</b>
            <small>{k.total} parts · {(k.verified ?? 0) + (k.executing ?? 0)} proven</small>
          </Html>
        );
      })}
      <Html position={[0, 2.8, 0]} center className="ix3-label core" zIndexRange={[10, 0]}><b>Atlas</b></Html>
      {node && at && node.kind !== "control-plane" && (
        <Html position={[at[0], at[1] + 2.4, at[2]]} center className="ix3-label on" zIndexRange={[20, 10]}>
          <b>{node.label}</b>
          <small>{NODE_KIND_LABEL[node.kind]} · {TRUTH_LABEL[node.truth]}</small>
        </Html>
      )}
    </Canvas>
  );
}
