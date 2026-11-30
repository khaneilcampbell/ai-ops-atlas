import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { assetUrl, primitivesOf } from "../../../realism/assets";
import type { InteractiveObject } from "../../../interaction/types";

/** Atlas gold, as the map's nameplates and the Strategy Center's cards use it. */
export const ATLAS_GOLD = "#d4b06a";
/** The outline hull grows the chair by this much about its middle (subtle, per the brief). */
const HULL = 1.045;
const MIDDLE = 0.62;

/**
 * The subtle gold outline on the selected chair: the chair's own model drawn once more, slightly larger, back faces
 * only (an inverted hull), plus a faint gold ring on the floor. One extra draw per material, only while selected.
 */
export function ChairOutline({ object, model }: { object: InteractiveObject; model: "exec_chair" | "exec_chair_lod1" }) {
  const { scene } = useGLTF(assetUrl(model));
  const prims = useMemo(() => primitivesOf(scene), [scene]);
  const hull = useMemo(() => new THREE.MeshBasicMaterial({ color: ATLAS_GOLD, side: THREE.BackSide, transparent: true, opacity: 0.85, depthWrite: false }), []);
  const ring = useMemo(() => new THREE.MeshBasicMaterial({ color: ATLAS_GOLD, transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false }), []);
  useEffect(() => () => { hull.dispose(); ring.dispose(); }, [hull, ring]);
  const [x, z] = object.anchor.position;
  return (
    <group position={[x, 0, z]} rotation-y={object.anchor.yaw} name="interaction-outline">
      <group position={[0, MIDDLE, 0]} scale={HULL}>
        <group position={[0, -MIDDLE, 0]}>
          {prims.map((p, i) => <mesh key={i} geometry={p.geometry} material={hull} matrix={p.matrix} matrixAutoUpdate={false} renderOrder={2} />)}
        </group>
      </group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.012, 0]} material={ring} renderOrder={1}>
        <ringGeometry args={[0.46, 0.5, 48]} />
      </mesh>
    </group>
  );
}
