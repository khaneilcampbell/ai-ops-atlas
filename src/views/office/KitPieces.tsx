import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { KIT_PIECES, type KitPieceKind } from "./officeKit";

/** Where the Blender kit's GLBs are served (assets/office-kit/build_office_kit.py writes them there). */
export const kitPieceUrl = (k: KitPieceKind) => `${import.meta.env.BASE_URL}models/office-kit/${k}.glb`;

/** One placed piece in world terms: position, turn about the vertical and per-axis scale. */
export type PlacedPiece = { k: KitPieceKind; p: readonly [number, number, number]; r?: number; s?: readonly [number, number, number] };

/** Every placement of one piece in one instanced mesh, in the piece's own vertex colours. */
function PieceMesh({ k, items, material, shadow }: { k: KitPieceKind; items: readonly PlacedPiece[]; material: THREE.Material; shadow: boolean }) {
  const { scene } = useGLTF(kitPieceUrl(k));
  const geometry = useMemo(() => { let g: THREE.BufferGeometry | undefined; scene.traverse((o) => { if (!g && (o as THREE.Mesh).isMesh) g = (o as THREE.Mesh).geometry; }); return g; }, [scene]);
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current; if (!mesh) return;
    const o = new THREE.Object3D();
    items.forEach((it, i) => { o.position.set(...it.p); o.rotation.set(0, it.r ?? 0, 0); o.scale.set(...(it.s ?? [1, 1, 1])); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
    mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
  }, [items]);
  if (!geometry || !items.length) return null;
  return <instancedMesh key={items.length} ref={ref} args={[geometry, material, items.length]} castShadow={shadow} receiveShadow={shadow} />;
}

/**
 * The Blender furniture kit (Nov 29), instanced: one draw per piece kind for every placement passed, whatever floor or
 * building it is on. Shared by the interiors and the map's Inside cutaways, so both show the very same furniture.
 */
export function KitPieces({ pieces, shadow = true, glow = 0 }: { pieces: readonly PlacedPiece[]; shadow?: boolean; glow?: number }) {
  const material = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: "#ffcf8a", emissiveIntensity: glow }), [glow]);
  useLayoutEffect(() => () => material.dispose(), [material]);
  const byKind = useMemo(() => { const m = new Map<KitPieceKind, PlacedPiece[]>(); for (const p of pieces) { const l = m.get(p.k) ?? []; l.push(p); m.set(p.k, l); } return m; }, [pieces]);
  return <group name="office-kit">{KIT_PIECES.filter((k) => byKind.has(k)).map((k) => <PieceMesh key={k} k={k} items={byKind.get(k)!} material={material} shadow={shadow} />)}</group>;
}
