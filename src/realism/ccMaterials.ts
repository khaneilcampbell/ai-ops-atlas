import * as THREE from "three";
import { CC_STYLE } from "./designSystem";
import { rng } from "./materials";

/**
 * The Atlas Command Center material library (Khaneil, 2026-11-30, "Architectural Realism Overhaul"): one set of
 * physically based materials for the building's outside on the map and its Inside cutaway, so the two can't drift
 * (the exterior-and-interior rule, Nov 24). The rooms you walk into (Strategy Center, Mission Control) keep their own
 * library in materials.ts, which this reuses for its seeded noise.
 *
 * Every texture is drawn in code on a canvas, at the graphics preset's size: the app's Content Security Policy blocks
 * blob: images and the WebAssembly that compressed GPU textures need, so there are no image files to download. Colour
 * maps are sRGB; roughness, alpha and emissive masks are data (no colour space). The materials are shared: every
 * Command Center on screen at one texture size uses the same objects, and they are freed when the last one closes.
 */
export type CcMaterialName =
  | "curtainGlass" | "cutawayGlass" | "finBronze" | "bandGraphite" | "column" | "canopyBronze" | "doorGlass"
  | "downlight" | "ivy" | "roofMembrane" | "skylight" | "plinth";

export interface CcMaterialSpec {
  /** What it is, in plain words, for the design notes. */
  what: string;
  /** Physically plausible base values; a map multiplies or replaces them. */
  roughness: number;
  metalness: number;
  /** The maps it carries: colour (sRGB), roughness (data), alpha (data), emissive (data). */
  maps: ("color" | "roughness" | "alpha" | "emissive")[];
  /** Night glow at full strength (0 for surfaces that never light up). */
  nightGlow: number;
}

/**
 * The values, held apart from the drawing so tests can check them without a canvas. Glass is smooth and only lightly
 * metallic (its reflections come from the environment), metals are rough enough not to mirror, foliage and stone
 * are fully rough, and only the glazing, the downlights and the sign ever glow.
 */
export const CC_MATERIAL_SPECS: Record<CcMaterialName, CcMaterialSpec> = {
  curtainGlass: { what: "Curtain-wall glazing: forest-tinted vision glass, graphite mullions and transoms, a dark spandrel at each floor, and a lit office behind", roughness: 1, metalness: 0.15, maps: ["color", "roughness", "emissive"], nightGlow: 0.4 },
  cutawayGlass: { what: "The same glazing seen from inside the cutaway: clear, with the same mullion grid", roughness: 0.08, metalness: 0.1, maps: ["color", "alpha"], nightGlow: 0.2 },
  finBronze: { what: "Dark anodized bronze facade fins, brushed vertically", roughness: 1, metalness: 0.72, maps: ["color", "roughness"], nightGlow: 0 },
  bandGraphite: { what: "Dark architectural metal band at every slab edge, with a thin bronze reveal and a shadow gap", roughness: 1, metalness: 0.55, maps: ["color", "roughness"], nightGlow: 0 },
  column: { what: "Graphite-clad structural columns behind the ground-floor glass", roughness: 0.45, metalness: 0.5, maps: [], nightGlow: 0 },
  canopyBronze: { what: "Entrance canopy, door frames and handles in brushed bronze", roughness: 1, metalness: 0.8, maps: ["color", "roughness"], nightGlow: 0 },
  doorGlass: { what: "Low-iron glass in the entrance doors", roughness: 0.05, metalness: 0.1, maps: [], nightGlow: 0.35 },
  downlight: { what: "Recessed warm-white downlights in the soffits and the canopy", roughness: 0.6, metalness: 0, maps: [], nightGlow: 2.2 },
  ivy: { what: "Trailing planting over the terrace lips: leaves cut out with an alpha mask", roughness: 0.8, metalness: 0, maps: ["color", "alpha"], nightGlow: 0 },
  roofMembrane: { what: "Pale grey roof membrane", roughness: 0.92, metalness: 0, maps: [], nightGlow: 0 },
  skylight: { what: "Segmented skylight glazing over the atrium", roughness: 0.06, metalness: 0.3, maps: [], nightGlow: 0.25 },
  plinth: { what: "Forest stone plinth under the Command Center sign", roughness: 0.7, metalness: 0.05, maps: [], nightGlow: 0 },
};

/** The curtain wall's pane, as shares of its height (v runs 0 at the slab to 1 at the next): one source for the drawing, the glow mask and the tests. */
export const PANE = {
  /** Dark spandrel at the foot, hiding the slab and the raised floor. */
  spandrel: 0.13,
  /** Transom just above head height, and the ceiling's linear light behind the glass. */
  transom: 0.8,
  ceiling: 0.88,
  /** Mullion width as a share of the pane's width. */
  mullion: 0.07,
} as const;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return [c, c.getContext("2d")!];
}

/** Canvas y for a pane share measured from the bottom. */
const yOf = (h: number, v: number) => h * (1 - v);

/**
 * One curtain-wall pane, a storey high. From the foot: graphite spandrel with a bronze reveal, vision glass that
 * reflects a sky gradient over a dimmer office (desk line, walnut back wall, ceiling with a linear light), a transom,
 * and the mullion down the left edge. Drawing the office into the glass gives the facade depth at map scale without
 * any interior geometry.
 */
export function drawCurtainWall(x: CanvasRenderingContext2D, w: number, h: number, seed = 3) {
  const r = rng(seed);
  const sky = x.createLinearGradient(0, 0, w * 0.4, h);
  sky.addColorStop(0, "#bccdc8"); sky.addColorStop(0.45, "#7a948b"); sky.addColorStop(1, "#46594f");
  x.fillStyle = sky; x.fillRect(0, 0, w, h);
  // The office behind: a warm back wall, a desk line and a pale ceiling, faint through the reflection.
  x.globalAlpha = 0.34;
  x.fillStyle = CC_STYLE.walnut; x.fillRect(0, yOf(h, 0.62), w, h * 0.26);
  // Every room inside now has the Strategy Center's fluted walnut walls with a brass-edged cap (the Blender kit's
  // partition_low, Nov 30): the back wall shows its flutes and its brass line, so outside matches inside.
  x.fillStyle = CC_STYLE.walnutDark;
  for (let fx = w * 0.01; fx < w; fx += Math.max(2, w / 40)) x.fillRect(fx, yOf(h, 0.62), Math.max(1, w / 160), h * 0.26);
  x.fillStyle = CC_STYLE.brass; x.fillRect(0, yOf(h, 0.62), w, Math.max(1, h * 0.006));
  x.fillStyle = "#1d211f"; x.fillRect(0, yOf(h, 0.36), w, h * 0.05);
  x.fillStyle = "#e8dfcc"; x.fillRect(0, yOf(h, 1), w, h * (1 - PANE.ceiling));
  x.globalAlpha = 0.85;
  x.fillStyle = CC_STYLE.led; x.fillRect(w * 0.18, yOf(h, PANE.ceiling + 0.015), w * 0.64, Math.max(1, h * 0.012));
  x.globalAlpha = 1;
  // A soft diagonal sheen, so neighbouring panes don't read as one flat sheet.
  const sheen = x.createLinearGradient(0, 0, w, h * 0.3);
  sheen.addColorStop(0, "rgba(255,255,255,0)"); sheen.addColorStop(0.5, `rgba(255,255,255,${0.06 + r() * 0.05})`); sheen.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = sheen; x.fillRect(0, 0, w, h);
  // Spandrel and its bronze reveal.
  x.fillStyle = CC_STYLE.graphite; x.fillRect(0, yOf(h, PANE.spandrel), w, h * PANE.spandrel);
  x.fillStyle = "#8a6a43"; x.fillRect(0, yOf(h, PANE.spandrel), w, Math.max(1, h * 0.008));
  // Transom, sill and mullion, with a lit edge on the mullion so it reads as a section, not a line.
  const m = Math.max(2, Math.round(w * PANE.mullion));
  x.fillStyle = "#24282a";
  x.fillRect(0, yOf(h, PANE.transom), w, Math.max(2, h * 0.014));
  x.fillRect(0, 0, m, h);
  x.fillStyle = "rgba(200,190,170,0.35)"; x.fillRect(m - 1, 0, 1, h);
}

/** Roughness for the pane: smooth glass, satin mullions and spandrel. Data, not colour. */
export function drawCurtainRoughness(x: CanvasRenderingContext2D, w: number, h: number) {
  x.fillStyle = "rgb(16,16,16)"; x.fillRect(0, 0, w, h);
  x.fillStyle = "rgb(120,120,120)";
  x.fillRect(0, yOf(h, PANE.spandrel), w, h * PANE.spandrel);
  x.fillRect(0, yOf(h, PANE.transom), w, Math.max(2, h * 0.014));
  x.fillRect(0, 0, Math.max(2, Math.round(w * PANE.mullion)), h);
}

/** Night glow for the pane: the lit office and its ceiling light; frames and spandrel stay dark. */
export function drawCurtainGlow(x: CanvasRenderingContext2D, w: number, h: number) {
  x.fillStyle = "#000"; x.fillRect(0, 0, w, h);
  const g = x.createLinearGradient(0, yOf(h, PANE.ceiling), 0, yOf(h, PANE.spandrel));
  g.addColorStop(0, "#ffe2b0"); g.addColorStop(1, "#8a6a40");
  x.fillStyle = g; x.fillRect(0, yOf(h, PANE.ceiling), w, h * (PANE.ceiling - PANE.spandrel));
  x.fillStyle = "#fff4dc"; x.fillRect(w * 0.18, yOf(h, PANE.ceiling + 0.015), w * 0.64, Math.max(1, h * 0.012));
  x.fillStyle = "#000";
  x.fillRect(0, yOf(h, PANE.transom), w, Math.max(2, h * 0.014));
  x.fillRect(0, 0, Math.max(2, Math.round(w * PANE.mullion)), h);
}

/** The cutaway's glass: clear (alpha low) with the same mullion and transom grid as outside. */
export function drawCutawayGlass(x: CanvasRenderingContext2D, w: number, h: number) {
  x.fillStyle = "rgb(40,40,40)"; x.fillRect(0, 0, w, h);
  x.fillStyle = "#fff";
  x.fillRect(0, yOf(h, PANE.transom), w, Math.max(2, h * 0.014));
  x.fillRect(0, 0, Math.max(2, Math.round(w * PANE.mullion)), h);
  x.fillRect(0, yOf(h, PANE.spandrel), w, Math.max(2, h * 0.01));
}

/** Brushed metal: fine vertical streaks over a base colour; `rough` draws the matching roughness instead. */
export function drawBrushed(x: CanvasRenderingContext2D, w: number, h: number, base: string, rough = false, seed = 9) {
  const r = rng(seed);
  x.fillStyle = rough ? "rgb(110,110,110)" : base; x.fillRect(0, 0, w, h);
  for (let i = 0; i < w * 1.5; i++) {
    const px = r() * w, a = 0.04 + r() * 0.1, light = r() < 0.5;
    x.fillStyle = rough ? `rgba(${light ? 160 : 70},${light ? 160 : 70},${light ? 160 : 70},${a * 2})` : light ? `rgba(255,236,200,${a})` : `rgba(0,0,0,${a})`;
    x.fillRect(px, 0, 1, h);
  }
}

/** The slab-edge band: graphite metal, a bronze reveal near the top, and a shadow gap at the foot. u runs along, v up. */
export function drawBand(x: CanvasRenderingContext2D, w: number, h: number, rough = false) {
  drawBrushed(x, w, h, CC_STYLE.graphite, rough, 21);
  x.fillStyle = rough ? "rgb(70,70,70)" : "#9b7a4c"; x.fillRect(0, h * 0.16, w, Math.max(1, h * 0.07));
  x.fillStyle = rough ? "rgb(200,200,200)" : "#101213"; x.fillRect(0, h * 0.9, w, h * 0.1);
  // Panel joints, so the band reads as a run of metal panels.
  x.fillStyle = rough ? "rgb(200,200,200)" : "rgba(0,0,0,0.6)"; x.fillRect(0, 0, Math.max(1, w * 0.02), h);
}

/**
 * Trailing planting for a terrace lip: dense leaves at the top (v = 1, the planter) thinning to ragged ends below,
 * on a transparent ground. The colour map's alpha is the cut-out.
 */
export function drawIvy(x: CanvasRenderingContext2D, w: number, h: number, seed = 13) {
  const r = rng(seed);
  x.clearRect(0, 0, w, h);
  const greens = ["#2f4a26", "#3c5a2c", "#4a6a33", "#5b7a3c", "#6e8a46", "#334f2a"];
  // Trailing stems, each a column of leaves that thins out with length.
  const stems = Math.round(w / 5);
  for (let s = 0; s < stems; s++) {
    const sx = r() * w, len = h * (0.25 + r() * 0.72), sway = (r() - 0.5) * w * 0.05;
    for (let y = 0; y < len; y += 2 + r() * 2) {
      const t = y / len, lx = sx + Math.sin(y * 0.15 + s) * sway * t + (r() - 0.5) * 3;
      if (r() < t * 0.55) continue;
      const rad = (1.6 + r() * 2.4) * (1 - t * 0.45) * (w / 128);
      x.fillStyle = greens[Math.floor(r() * greens.length)];
      x.beginPath(); x.ellipse(lx, y, rad, rad * 0.7, r() * Math.PI, 0, Math.PI * 2); x.fill();
    }
  }
  // A dense mat along the top, where it spills over the planter.
  for (let i = 0; i < w * 1.4; i++) {
    const rad = (1.8 + r() * 2.6) * (w / 128);
    x.fillStyle = greens[Math.floor(r() * greens.length)];
    x.beginPath(); x.ellipse(r() * w, r() * h * 0.12, rad, rad * 0.75, r() * Math.PI, 0, Math.PI * 2); x.fill();
  }
}

/**
 * An outdoor sky for the metals and glass to reflect, as an equirectangular canvas: haze-blue overhead, a bright
 * horizon, a warm patch where the map's sun sits and dark earth below. three pre-filters it per renderer, so the map
 * and the cutaway can share it, and it costs no file. Without it the bronze and graphite read almost black, because
 * metals show only what they reflect and the map has no environment of its own unless City realism is on.
 */
export function drawSky(x: CanvasRenderingContext2D, w: number, h: number) {
  const g = x.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#5f7d9c"); g.addColorStop(0.36, "#a9bccb"); g.addColorStop(0.49, "#e6e9e4");
  g.addColorStop(0.52, "#8e8a78"); g.addColorStop(0.7, "#4a4a3c"); g.addColorStop(1, "#2a2a24");
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  const sun = x.createRadialGradient(w * 0.62, h * 0.3, 0, w * 0.62, h * 0.3, h * 0.28);
  sun.addColorStop(0, "rgba(255,240,215,0.95)"); sun.addColorStop(0.25, "rgba(255,228,190,0.35)"); sun.addColorStop(1, "rgba(255,228,190,0)");
  x.fillStyle = sun; x.fillRect(0, 0, w, h);
}

/** How strongly the materials reflect the code-built sky by day and by night. */
export const ENV_DAY = 0.85, ENV_NIGHT = 0.18;

function tex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void, color: boolean) {
  const [c, x] = canvas(w, h);
  draw(x);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

export interface CcMaterials {
  get(name: CcMaterialName): THREE.MeshStandardMaterial;
  /** Lights the glazing, downlights and sign for night, or puts them out for day. */
  setNight(night: boolean): void;
  /** Bytes the generated textures take on the GPU (RGBA plus mipmaps), for the performance report. */
  textureBytes: number;
}

/**
 * Builds the library at an edge size (the preset's textureSize: 256, 512 or 1024). Curtain-wall panes are drawn a
 * quarter as wide as tall; strips (band, ivy, metal) at half that.
 */
export function buildCcMaterials(size: number): CcMaterials & { dispose(): void } {
  const s = size, S = CC_MATERIAL_SPECS;
  const pw = Math.max(32, s / 4), ph = Math.max(128, s);
  const textures = {
    pane: tex(pw, ph, (x) => drawCurtainWall(x, pw, ph), true),
    paneRough: tex(pw, ph, (x) => drawCurtainRoughness(x, pw, ph), false),
    paneGlow: tex(pw, ph, (x) => drawCurtainGlow(x, pw, ph), true),
    cutaway: tex(pw, ph, (x) => drawCutawayGlass(x, pw, ph), false),
    bronze: tex(s / 2, s / 2, (x) => drawBrushed(x, s / 2, s / 2, "#5e4732"), true),
    bronzeRough: tex(s / 2, s / 2, (x) => drawBrushed(x, s / 2, s / 2, "", true), false),
    band: tex(s, s / 8, (x) => drawBand(x, s, s / 8), true),
    bandRough: tex(s, s / 8, (x) => drawBand(x, s, s / 8, true), false),
    ivy: tex(s / 2, s / 2, (x) => drawIvy(x, s / 2, s / 2), true),
    sky: tex(256, 128, (x) => drawSky(x, 256, 128), true),
  };
  textures.sky.mapping = THREE.EquirectangularReflectionMapping;
  textures.sky.wrapT = THREE.ClampToEdgeWrapping;
  const std = (name: CcMaterialName, p: THREE.MeshStandardMaterialParameters) =>
    new THREE.MeshStandardMaterial({ roughness: S[name].roughness, metalness: S[name].metalness, envMap: textures.sky, envMapIntensity: ENV_DAY, ...p });
  const mats: Record<CcMaterialName, THREE.MeshStandardMaterial> = {
    curtainGlass: std("curtainGlass", { map: textures.pane, roughnessMap: textures.paneRough, emissiveMap: textures.paneGlow, emissive: "#ffffff", emissiveIntensity: 0.05, side: THREE.DoubleSide }),
    cutawayGlass: std("cutawayGlass", { color: CC_STYLE.glassTop, alphaMap: textures.cutaway, transparent: true, depthWrite: false, emissive: CC_STYLE.warm, emissiveIntensity: 0, side: THREE.DoubleSide }),
    finBronze: std("finBronze", { map: textures.bronze, roughnessMap: textures.bronzeRough }),
    bandGraphite: std("bandGraphite", { map: textures.band, roughnessMap: textures.bandRough, side: THREE.DoubleSide }),
    column: std("column", { color: CC_STYLE.graphiteLight }),
    canopyBronze: std("canopyBronze", { map: textures.bronze, roughnessMap: textures.bronzeRough, color: "#c9b08a" }),
    doorGlass: std("doorGlass", { color: "#a9bdb6", transparent: true, opacity: 0.38, depthWrite: false, emissive: CC_STYLE.warm, emissiveIntensity: 0 }),
    downlight: std("downlight", { color: "#d8d2c4", emissive: CC_STYLE.led, emissiveIntensity: 0 }),
    ivy: std("ivy", { map: textures.ivy, alphaTest: 0.5, side: THREE.DoubleSide }),
    roofMembrane: std("roofMembrane", { color: "#8d918f" }),
    skylight: std("skylight", { color: "#9db7b0", transparent: true, opacity: 0.62, depthWrite: false, emissive: CC_STYLE.warm, emissiveIntensity: 0, side: THREE.DoubleSide }),
    plinth: std("plinth", { color: CC_STYLE.forestDeep }),
  };
  const night = (on: boolean) => {
    for (const [name, m] of Object.entries(mats) as [CcMaterialName, THREE.MeshStandardMaterial][]) {
      const glow = S[name].nightGlow;
      if (!glow) continue;
      m.emissiveIntensity = on ? glow : name === "curtainGlass" ? 0.05 : 0;
    }
    // The sky they reflect fades with the daylight.
    for (const m of Object.values(mats)) m.envMapIntensity = on ? ENV_NIGHT : ENV_DAY;
    // By night the glass shows the lit office more than the sky.
    mats.curtainGlass.color.set(on ? "#4a4136" : "#ffffff");
  };
  const all = Object.values(textures);
  return {
    get: (name) => mats[name],
    setNight: night,
    textureBytes: Math.round(all.reduce((b, t) => b + (t.image as HTMLCanvasElement).width * (t.image as HTMLCanvasElement).height * 4 * (4 / 3), 0)),
    dispose: () => { for (const t of all) t.dispose(); for (const m of Object.values(mats)) m.dispose(); },
  };
}

/**
 * Shared libraries by texture size, counted, so the map and an open cutaway reuse one set. Each user calls
 * `acquireCcMaterials` once and `release` when it unmounts; the last release frees the textures and materials.
 */
const shared = new Map<number, { lib: ReturnType<typeof buildCcMaterials>; users: number }>();
export function acquireCcMaterials(size: number): { lib: CcMaterials; release: () => void } {
  let e = shared.get(size);
  if (!e) { e = { lib: buildCcMaterials(size), users: 0 }; shared.set(size, e); }
  e.users++;
  const entry = e;
  let done = false;
  return {
    lib: entry.lib,
    release: () => {
      if (done) return;
      done = true;
      if (--entry.users === 0) { entry.lib.dispose(); shared.delete(size); }
    },
  };
}
