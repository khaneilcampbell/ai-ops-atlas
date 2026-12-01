import * as THREE from "three";

// Shirt tint: texels that are bright and unsaturated (the white shirt) take the agent's accent.
export const TINT_FRAG = `
  #include <map_fragment>
  {
    float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    float s = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
    float m = smoothstep(0.5, 0.7, l) * (1.0 - smoothstep(0.1, 0.22, s));
    diffuseColor.rgb = mix(diffuseColor.rgb, uAccent * (0.7 + 0.3 * l), m * uTint);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(l * 0.8), uGrey);
  }
`;

/**
 * Gives a cloned agent figure its own materials with the shirt tinted to the agent's accent (and a grey-out switch).
 * Shared by the office desks and the interaction engine's walking agents (interaction/AgentFigures.tsx).
 */
export function tintFigure(o: THREE.Object3D, accent: string) {
  const uniforms = { uAccent: { value: new THREE.Color(accent) }, uTint: { value: 1 }, uGrey: { value: 0 } };
  o.traverse((c) => {
    const m = c as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.frustumCulled = false;
    const mat = (m.material as THREE.MeshStandardMaterial).clone();
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.fragmentShader = `uniform vec3 uAccent;\nuniform float uTint;\nuniform float uGrey;\n${sh.fragmentShader.replace("#include <map_fragment>", TINT_FRAG)}`;
    };
    m.material = mat;
  });
  return uniforms;
}

