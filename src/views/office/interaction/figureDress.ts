import * as THREE from "three";
import type { CityFigure } from "../../../registry/cityFigures";

/**
 * Dresses the realistic office figure (public/models/office/agent.glb) as a named agent, using the same
 * appearance record the city character and the illustrated avatar use (registry/cityFigures.ts). So Andre
 * Thompson walks into the Strategy Center bald, with his grey goatee, dark moustache and charcoal henley,
 * instead of the model's stock brown hair, glasses and white shirt.
 *
 * The GLB is one skinned mesh with one texture atlas, so this works in the fragment shader. Each texel is sorted
 * by its texture colour (skin, light cloth, dark cloth or hair) and by where it sits on the figure in bind pose
 * (head, torso, legs, feet), then recoloured with the texture's own light and shade kept. The goatee, moustache,
 * eyes and brows are painted on the face from bind-pose positions. Bind-pose coordinates are the model's
 * quantized positions, -1 at the soles to 1 at the crown, +z the face (measured from the GLB: chin 0.655,
 * mouth 0.708, nose tip 0.75, eyes 0.81, hairline 0.89; hands beyond |x| 0.6).
 *
 * Limits: hair keeps the model's short cut (a colour, not a new style); stripes, earrings and necklaces are not
 * drawn; build (height, shoulders) is not applied, so the sit alignment stays exact.
 */
export const DRESS_VERT_PARS = "varying vec3 vBind;\nuniform sampler2D map;\nuniform float uBald;\n";
/**
 * A bald figure loses the stock quiff: hair vertices on top of the head are pulled in onto a skull-shaped
 * ellipsoid (centre and radii measured from the GLB's head), so the head reads round, not as skin-coloured hair.
 */
export const DRESS_VERT = `#include <begin_vertex>
vBind = position;
#ifdef USE_MAP
if (uBald > 0.5 && position.y > 0.76 && abs(position.x) < 0.3) {
  vec3 t = texture2D(map, vMapUv).rgb;
  bool skinV = t.r > 0.2 && t.r > t.g * 1.35;
  if (!skinV || position.y > 0.86) {
    vec3 ctr = vec3(0.0, 0.80, -0.012);
    vec3 rad = vec3(0.106, 0.128, 0.128);
    vec3 q = (position - ctr) / rad;
    float k = length(q);
    if (k > 1.0) transformed = ctr + (q / k) * rad;
  }
}
#endif`;

export const DRESS_FRAG = `
  #include <map_fragment>
  {
    vec3 c = diffuseColor.rgb;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
    bool skin = c.r > 0.2 && c.r > c.g * 1.35;
    bool light = !skin && l > 0.45 && hi - lo < 0.25;
    vec3 p = vBind;
    bool hand = abs(p.x) > 0.6;
    bool head = !hand && p.y > 0.6;
    bool face = head && p.z > 0.035 && p.y < 0.885;
    // Light and shade carried over from the texture.
    float skinShade = face ? clamp(l / 0.5, 0.92, 1.06) : clamp(l / 0.5, 0.6, 1.2);
    float clothShade = light ? clamp(l / 0.85, 0.7, 1.08) : mix(0.82, 1.06, smoothstep(0.0, 0.08, l));
    vec3 outC = c;
    if (head) {
      if (skin) outC = uSkin * skinShade;
      else if (face && !(uGlassesOn > 0.5) && p.y > 0.77) outC = uSkin * 0.95; // the stock glasses, gone
      else if (face && uGlassesOn > 0.5) outC = light ? c : uGlasses;
      else if (light && face) outC = c; // whites of the eyes
      else outC = mix(uHair, uSkin * 0.96, uBald) * clothShade;
      if (face) {
        float ax = abs(p.x);
        // Eyes and brows, drawn back when the stock glasses are removed.
        if (uGlassesOn < 0.5) {
          vec2 e = vec2(ax - 0.034, p.y - 0.809);
          if (dot(e / vec2(0.011, 0.006), e / vec2(0.011, 0.006)) < 1.0) outC = vec3(0.012, 0.009, 0.008);
          if (abs(p.y - 0.828) < 0.004 && abs(ax - 0.035) < 0.017) outC = uBrow;
        }
        // Facial hair: goatee (chin and round the mouth), short or full beard (jaw too), stubble (light shadow).
        // Mouth at about y 0.705: the moustache sits above it, the goatee wraps the chin and joins it at the corners.
        float chin = step(0.652, p.y) * step(p.y, 0.699);
        float tache = step(0.712, p.y) * step(p.y, 0.722) * step(ax, 0.04 - (p.y - 0.712) * 0.6);
        float corners = step(0.68, p.y) * step(p.y, 0.716) * step(0.03, ax) * step(ax, 0.043);
        float goatee = max(chin * step(ax, 0.04 + (p.y - 0.652) * 0.12), corners);
        float jaw = smoothstep(0.765, 0.745, p.y) * step(0.65, p.y) * step(0.054, ax);
        float beard = uBeardKind > 2.5 ? goatee : uBeardKind > 0.5 ? max(chin, jaw) : 0.0;
        if (uBeardKind > 0.5 && beard > 0.5) outC = uBeard * clothShade;
        if (uBeardKind > 0.5 && tache > 0.5) outC = uMoustache * clothShade;
        if (uBeardKind > 0.5 && corners > 0.5 && p.y > 0.703) outC = mix(uBeard, uMoustache, 0.5) * clothShade;
        if (uBeardKind > 0.0 && uBeardKind < 0.5 && (chin + jaw + tache) > 0.5) outC = mix(outC, uBeard, 0.35);
      }
    } else if (skin) {
      outC = uSkin * skinShade;
    } else if (p.y < -0.86) {
      outC = uShoes * clothShade;
    } else if (!hand && p.y < 0.14) {
      outC = uTrousers * clothShade;
    } else {
      // Torso, arms and the cuffs at the wrists.
      outC = (light || uJacketOn < 0.5 ? uTop : uJacket) * clothShade;
    }
    diffuseColor.rgb = mix(outC, vec3(l * 0.8), uGrey);
  }
`;

const BEARD_KIND = { stubble: 0.25, short: 1, full: 2, goatee: 3 } as const;

export interface DressUniforms {
  [k: string]: { value: THREE.Color | number };
}

/** The shader inputs for one figure. Colours are sRGB hex in the record; THREE.Color makes them linear. */
export function dressUniforms(f: CityFigure): DressUniforms {
  const col = (hex: string) => ({ value: new THREE.Color(hex) });
  const bald = f.hair.style === "bald";
  const beard = f.facialHair?.color ?? f.hair.color;
  return {
    uSkin: col(f.skin),
    uHair: col(f.hair.color),
    uBald: { value: bald ? 1 : 0 },
    uBrow: col(bald ? (f.facialHair?.moustache ?? "#2a2421") : f.hair.color),
    uBeardKind: { value: f.facialHair ? BEARD_KIND[f.facialHair.style] : 0 },
    uBeard: col(beard),
    uMoustache: col(f.facialHair?.moustache ?? beard),
    uGlasses: col(f.glasses ?? "#1c1c1e"),
    uGlassesOn: { value: f.glasses ? 1 : 0 },
    uTop: col(f.top),
    uJacket: col(f.jacket ?? f.top),
    uJacketOn: { value: f.jacket ? 1 : 0 },
    uTrousers: col(f.trousers),
    uShoes: col(f.shoes),
    uGrey: { value: 0 },
  };
}

const DECL = (u: DressUniforms) =>
  `varying vec3 vBind;\n${Object.entries(u).map(([k, v]) => `uniform ${typeof v.value === "number" ? "float" : "vec3"} ${k};`).join("\n")}\n`;

/** Gives a cloned figure its own materials dressed as `f`. Returns the uniforms (uGrey greys it out). */
export function dressFigure(o: THREE.Object3D, f: CityFigure): DressUniforms {
  const uniforms = dressUniforms(f);
  o.traverse((c) => {
    const m = c as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.frustumCulled = false;
    const mat = (m.material as THREE.MeshStandardMaterial).clone();
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = DRESS_VERT_PARS + sh.vertexShader.replace("#include <begin_vertex>", DRESS_VERT);
      sh.fragmentShader = DECL(uniforms) + sh.fragmentShader.replace("#include <map_fragment>", DRESS_FRAG);
    };
    // One program per look would be wasteful; the uniforms carry the look, so every dressed figure shares one.
    mat.customProgramCacheKey = () => "atlas-dressed-figure";
    m.material = mat;
  });
  return uniforms;
}
