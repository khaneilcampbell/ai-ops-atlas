import * as THREE from "three";

/**
 * City realism (Khaneil, 2026-11-30: "restyle the whole city"): the map in the Realism Engine's look, behind the
 * Labs flag `cityRealism`. It changes how the city is coloured and lit, never what is on it, where anything stands,
 * or how many things are drawn. There are three parts:
 *
 * 1. A natural palette for the shared ground, water and stone materials (`cityPalette`).
 * 2. One colour grade for every surface the map draws (`withCityGrade`). There are hundreds of hand-picked colours
 *    across the city's buildings, trees and vehicles, so instead of editing each one, the grade calms the cartoon
 *    saturation, turns lime greens to leaf and olive, adds a gentle filmic contrast, and warms the light against
 *    cooler shade. It is compiled into the map's own shaders, so it costs no extra render pass or draw call.
 * 3. Daylight closer to a real afternoon (`CITY_DAY_REAL`) and, on Balanced and Cinematic, sky reflections from an
 *    environment built in code (`skyEnvironment`), so glass, water and metal pick up the sky. There is no HDR file
 *    or download.
 *
 * With the flag off, every value here is the one the map had before.
 */

/** The shared map materials whose colours the flag changes (models.tsx useMaterials). */
export interface CityPalette {
  grass: string;
  terraceGrass: string;
  lawn: string;
  cliff: string;
  wall: string;
  sand: string;
  water: string;
  waterRoughness: number;
  waterMetalness: number;
  brook: string;
  stone: string;
  step: string;
}

/** Exactly the colours the map had before city realism. */
export const CITY_PALETTE_DEFAULT: CityPalette = {
  grass: "#6d9a45",
  terraceGrass: "#76a24b",
  lawn: "#72a049",
  cliff: "#b39874",
  wall: "#d6cbb2",
  sand: "#e4d3a3",
  water: "#4e9fb7",
  waterRoughness: 0.35,
  waterMetalness: 0.05,
  brook: "#5aaac0",
  stone: "#e6d6b4",
  step: "#d9ceb4",
};

/**
 * Natural materials: a late-summer lawn rather than a poster green, weathered limestone and sandstone, a deeper
 * harbour that reflects the sky, and paving in the Command Center's stone.
 */
export const CITY_PALETTE_REAL: CityPalette = {
  grass: "#5d7b3c",
  terraceGrass: "#67833f",
  lawn: "#62803d",
  cliff: "#9a8a74",
  wall: "#cbc3b2",
  sand: "#d8c9a4",
  water: "#2f6c82",
  waterRoughness: 0.1,
  waterMetalness: 0.12,
  brook: "#3b7c8f",
  stone: "#d3cabb",
  step: "#c6bdac",
};

export const cityPalette = (real: boolean): CityPalette => (real ? CITY_PALETTE_REAL : CITY_PALETTE_DEFAULT);

/** Day and night light for the map (living.tsx Sky). `bg` is also the fog colour. */
export interface CityLight {
  bg: THREE.Color;
  sky: THREE.Color;
  ground: THREE.Color;
  hemi: number;
  amb: THREE.Color;
  ambI: number;
  sun: THREE.Color;
  sunI: number;
  /** Strength of the sky reflections (scene.environmentIntensity) when the environment is on. */
  env: number;
}
const c = (hex: string) => new THREE.Color(hex);

/**
 * A clear late afternoon: a pale blue haze on the horizon instead of the old green-grey, a cooler sky fill,
 * earthier light bounced off the ground, and a slightly stronger, whiter sun, so shadows read as real shade.
 * The sky reflections add fill of their own, so the hemisphere and ambient fills are turned down.
 */
export const CITY_DAY_REAL: CityLight = { bg: c("#cdd8df"), sky: c("#e9f0f6"), ground: c("#5b5a48"), hemi: 0.7, amb: c("#fff4e6"), ambI: 0.08, sun: c("#ffe9cc"), sunI: 2.8, env: 0.2 };
/** Night keeps the Nov 24 relit night; only the reflections fade, to a faint moonlit sky. */
export const CITY_NIGHT_ENV = 0.06;

// ── The colour grade ──────────────────────────────────────────────

/** Grade strengths, shared by the shader and its CPU twin (`gradeColor`), so the sky matches the fogged distance. */
export const GRADE = {
  /** Share of the way lime and grass greens move toward leaf and olive. */
  olive: 0.55,
  /** Overall saturation kept (1 = unchanged). */
  saturation: 0.9,
  /** Blend of a smoothstep contrast curve (0 = none). */
  contrast: 0.08,
  /** Warm light, cool shade: added per unit of brightness away from mid grey. */
  warmth: 0.025,
} as const;

/** Runs after tone mapping, colour space and fog, on the display colour (three's dithering_fragment chunk). */
export const CITY_GRADE_GLSL = /* glsl */ `
{
  vec3 gc = gl_FragColor.rgb;
  float gl0 = dot(gc, vec3(0.2126, 0.7152, 0.0722));
  float gGreen = clamp((gc.g - max(gc.r, gc.b)) * 4.0, 0.0, 1.0);
  gc = mix(gc, vec3(gc.r * 1.04 + 0.02, gc.g * 0.9, gc.b * 0.84), gGreen * ${GRADE.olive.toFixed(3)});
  float gl1 = dot(gc, vec3(0.2126, 0.7152, 0.0722));
  gc = mix(vec3(gl1), gc, ${GRADE.saturation.toFixed(3)});
  gc = clamp(gc, 0.0, 1.0);
  gc = mix(gc, gc * gc * (3.0 - 2.0 * gc), ${GRADE.contrast.toFixed(3)});
  gc += (gl0 - 0.5) * vec3(${GRADE.warmth.toFixed(3)}, 0.0, ${(-GRADE.warmth).toFixed(3)});
  gl_FragColor.rgb = clamp(gc, 0.0, 1.0);
}
`;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** The grade on one display (sRGB) colour, the same maths as CITY_GRADE_GLSL. Pure. */
export function gradeRgb([r, g, b]: [number, number, number]): [number, number, number] {
  const l0 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const green = clamp01((g - Math.max(r, b)) * 4) * GRADE.olive;
  r += (r * 1.04 + 0.02 - r) * green;
  g += (g * 0.9 - g) * green;
  b += (b * 0.84 - b) * green;
  const l1 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const sat = (v: number) => clamp01(l1 + (v - l1) * GRADE.saturation);
  const curve = (v: number) => v + (v * v * (3 - 2 * v) - v) * GRADE.contrast;
  const warm = (l0 - 0.5) * GRADE.warmth;
  return [clamp01(curve(sat(r)) + warm), clamp01(curve(sat(g))), clamp01(curve(sat(b)) - warm)];
}

/** Grades a THREE.Color in place (it holds linear values; the grade works on what the screen shows). */
export function gradeColor(color: THREE.Color): THREE.Color {
  const t = { r: 0, g: 0, b: 0 };
  color.getRGB(t, THREE.SRGBColorSpace);
  const [r, g, b] = gradeRgb([t.r, t.g, t.b]);
  return color.setRGB(r, g, b, THREE.SRGBColorSpace);
}

const PLAIN_DITHERING = THREE.ShaderChunk.dithering_fragment;
const GRADED_DITHERING = `${CITY_GRADE_GLSL}\n${PLAIN_DITHERING}`;

/**
 * Draws with the grade compiled in. three builds a shader from its chunks only when it first compiles a program,
 * so the chunk is swapped just for the map's own render call and put back straight after. Programs the map has
 * already compiled keep whichever version they were built with, which is why the map's canvas starts afresh when
 * the flag changes (Map3D keys the Canvas on it). Other canvases (the realistic interiors) never see the grade.
 */
export function withCityGrade(on: boolean, draw: () => void) {
  if (!on) return draw();
  THREE.ShaderChunk.dithering_fragment = GRADED_DITHERING;
  try {
    draw();
  } finally {
    THREE.ShaderChunk.dithering_fragment = PLAIN_DITHERING;
  }
}

// ── Sky reflections ──────────────────────────────────────────────

/**
 * An outdoor sky to reflect, built in code and pre-filtered once with PMREM: blue overhead, a bright haze at the
 * horizon, a warm patch where the sun sits (west-south-west, as the map's sun) and dark, earthy ground below.
 * About 1.5 MB of GPU memory, made once per canvas. The caller disposes the target it returns.
 */
export function skyEnvironment(gl: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const sun = new THREE.Vector3(-0.85, 0.55, 0.4).normalize();
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uSun: { value: sun } },
    vertexShader: /* glsl */ `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir; uniform vec3 uSun;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 zenith = vec3(0.32, 0.47, 0.68), horizon = vec3(0.86, 0.89, 0.9), ground = vec3(0.2, 0.19, 0.15);
        vec3 col = h > 0.0 ? mix(horizon, zenith, pow(h, 0.55)) : mix(horizon * 0.55, ground, clamp(-h * 3.0, 0.0, 1.0));
        float s = max(dot(d, uSun), 0.0);
        col += vec3(1.0, 0.86, 0.66) * (pow(s, 48.0) * 6.0 + pow(s, 6.0) * 0.35);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), material));
  const pmrem = new THREE.PMREMGenerator(gl);
  const target = pmrem.fromScene(scene, 0, 0.1, 10);
  pmrem.dispose();
  material.dispose();
  (scene.children[0] as THREE.Mesh).geometry.dispose();
  return target;
}
