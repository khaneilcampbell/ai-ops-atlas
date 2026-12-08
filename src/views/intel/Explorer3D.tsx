import { Html, OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { DOMAIN_LABEL, DOMAINS, NODE_KIND_LABEL, TRUTH_LABEL, domainAnchors3d, layout3d, type GraphIndex, type Truth } from "../../intelGraph";

/** Truth colours from the design tokens, read once (the same tokens the 2D views use). */
function usePalette(): Record<Truth | "line" | "lit" | "core", string> {
  return useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    const t = (name: string) => css.getPropertyValue(name).trim() || "#8a8f86";
    return { verified: t("--good"), executing: t("--gold-deep"), configured: t("--sage-400"), failed: t("--bad"), "awaiting-approval": t("--warn"), proposed: t("--ink-3"), unknown: t("--unknown"), line: t("--sage-300"), lit: t("--gold-deep"), core: t("--forest-800") };
  }, []);
}

/**
 * The optional 3D Explorer: the same graph as 2D, with Atlas at the centre, the domains on a ring and
 * their parts around them. Orbit, zoom and pan with the mouse or trackpad; tap a part to inspect it.
 * Drawn only on demand, so it costs nothing while still.
 */
export default function Explorer3D({ ix, selected, pick }: { ix: GraphIndex; selected: string | null; pick: (id: string | null) => void }) {
  const graph = ix.graph;
  const pos = useMemo(() => layout3d(graph), [graph]);
  const anchors = useMemo(() => domainAnchors3d(), []);
  const palette = usePalette();

  const lines = useMemo(() => {
    const all: number[] = [];
    const lit: number[] = [];
    for (const e of graph.edges) {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) continue;
      (selected && (e.from === selected || e.to === selected) ? lit : all).push(...a, ...b);
    }
    const geo = (arr: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3));
      return g;
    };
    return { all: geo(all), lit: geo(lit) };
  }, [graph, pos, selected]);

  const node = selected ? ix.byId.get(selected) : null;
  const at = selected ? pos.get(selected) : null;

  return (
    <Canvas frameloop="demand" dpr={[1, 2]} camera={{ position: [0, 22, 30], fov: 45 }} onPointerMissed={() => pick(null)}>
      <ambientLight intensity={0.9} />
      <directionalLight position={[10, 20, 10]} intensity={1.2} />
      <OrbitControls makeDefault enableDamping={false} minDistance={8} maxDistance={70} />
      <lineSegments geometry={lines.all}>
        <lineBasicMaterial color={palette.line} transparent opacity={selected ? 0.15 : 0.45} />
      </lineSegments>
      <lineSegments geometry={lines.lit}>
        <lineBasicMaterial color={palette.lit} />
      </lineSegments>
      {graph.nodes.map((n) => {
        const p = pos.get(n.id);
        if (!p) return null;
        const core = n.kind === "control-plane";
        const on = n.id === selected;
        return (
          <mesh key={n.id} position={p} onClick={(e) => { e.stopPropagation(); pick(n.id); }} scale={on ? 1.6 : 1}>
            <sphereGeometry args={[core ? 1.6 : n.kind === "department" ? 0.55 : 0.36, core ? 32 : 14, core ? 32 : 14]} />
            <meshStandardMaterial color={core ? palette.core : palette[n.truth]} wireframe={n.truth === "unknown" || n.truth === "proposed"} roughness={0.6} />
          </mesh>
        );
      })}
      {DOMAINS.map((d) => (
        <Html key={d} position={[anchors[d][0], anchors[d][1] + 5, anchors[d][2]]} center className="ix3-label" zIndexRange={[10, 0]}>
          {DOMAIN_LABEL[d]}
        </Html>
      ))}
      <Html position={[0, 2.6, 0]} center className="ix3-label core" zIndexRange={[10, 0]}>Atlas</Html>
      {node && at && (
        <Html position={[at[0], at[1] + 1, at[2]]} center className="ix3-label on" zIndexRange={[20, 10]}>
          {node.label}
          <small>{NODE_KIND_LABEL[node.kind]} · {TRUTH_LABEL[node.truth]}</small>
        </Html>
      )}
    </Canvas>
  );
}
