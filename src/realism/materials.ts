import * as THREE from "three";
import { CC_STYLE } from "./designSystem";
import { drawBrushed, drawSky } from "./ccMaterials";
import { STRATEGY_PLAN } from "./strategyCenterPlan";
import type { GraphicsSpec } from "./graphics";

/**
 * The Realism Engine's material library: physically based materials for the names the Blender assets carry
 * (build_strategy_center.py's MATS), with wood, stone and fabric grain drawn in code on a canvas. No image files:
 * the app's Content Security Policy blocks blob: images (how a GLB's embedded textures load) and the WebAssembly
 * that GPU texture formats (KTX2/Basis) need, so textures are generated at the preset's size instead, which also
 * keeps the download at zero bytes. Every material keeps vertex colours on, so the AO baked in Blender darkens
 * corners and contact points without any run-time cost.
 */
export type MaterialName =
  | "walnut" | "walnut_dark" | "stone_floor" | "leather" | "leather_cognac" | "chrome" | "bronze" | "cove" | "plaster"
  | "leaf" | "leaf_light" | "soil" | "planter" | "bark" | "screen_black" | "rug" | "graphite" | "fabric" | "felt"
  // The architectural overhaul (Nov 30, milestone 2): recessed linear LED, warm limestone, fabric-wrapped acoustic
  // backing, tablet glass, the charcoal of hardware and skirting, and the rooms' floor-to-ceiling glass.
  | "led" | "limestone" | "acoustic" | "tablet_glass" | "charcoal" | "glass";

/** A small seeded generator, so a texture looks the same on every load and in screenshot checks. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  return [c, c.getContext("2d")!];
}

/** Walnut: warm brown with long wavy grain and a few darker figure streaks; grain runs along the texture's u. */
export function drawWalnut(ctx: CanvasRenderingContext2D, size: number, seed = 7) {
  const r = rng(seed);
  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, "#6b4529"); g.addColorStop(0.5, "#5a3920"); g.addColorStop(1, "#6e472b");
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  const lines = Math.round(size / 3);
  for (let i = 0; i < lines; i++) {
    const y0 = r() * size, amp = 2 + r() * size * 0.012, freq = (1 + Math.floor(r() * 3)) * 2 * Math.PI / size, ph = r() * 6.28;
    const dark = r() < 0.5;
    ctx.strokeStyle = dark ? `rgba(40,22,10,${0.12 + r() * 0.25})` : `rgba(150,100,60,${0.06 + r() * 0.12})`;
    ctx.lineWidth = 0.5 + r() * (size / 512) * 1.6;
    ctx.beginPath();
    for (let x = 0; x <= size; x += size / 64) {
      const y = y0 + Math.sin(x * freq + ph) * amp;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 5; i++) {   // figure streaks
    ctx.fillStyle = `rgba(30,16,8,${0.06 + r() * 0.08})`;
    ctx.fillRect(0, r() * size, size, size * (0.01 + r() * 0.03));
  }
}

/** Dark polished stone with soft clouding and fine light veins (reference 3's floor). */
export function drawStone(ctx: CanvasRenderingContext2D, size: number, seed = 11) {
  const r = rng(seed);
  ctx.fillStyle = "#303238"; ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 40; i++) {
    const x = r() * size, y = r() * size, rad = size * (0.08 + r() * 0.25);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${r() < 0.5 ? "78,80,88" : "22,23,27"},${0.25 + r() * 0.2})`); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  }
  for (let v = 0; v < 9; v++) {
    let x = r() * size, y = r() * size, a = r() * Math.PI * 2;
    ctx.strokeStyle = `rgba(200,200,205,${0.12 + r() * 0.25})`; ctx.lineWidth = 0.4 + r() * size / 900;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 40; k++) { a += (r() - 0.5) * 0.7; x += Math.cos(a) * size / 50; y += Math.sin(a) * size / 50; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  // Tile joints every quarter, so the floor reads as large-format slabs.
  ctx.strokeStyle = "rgba(0,0,0,0.55)"; ctx.lineWidth = Math.max(1, size / 512);
  for (const k of [0, 0.5]) { ctx.beginPath(); ctx.moveTo(k * size, 0); ctx.lineTo(k * size, size); ctx.moveTo(0, k * size); ctx.lineTo(size, k * size); ctx.stroke(); }
}

/** Low-pile charcoal rug: fine speckle. */
export function drawRug(ctx: CanvasRenderingContext2D, size: number, seed = 5) {
  const r = rng(seed);
  ctx.fillStyle = "#34363b"; ctx.fillRect(0, 0, size, size);
  const dots = size * size / 6;
  for (let i = 0; i < dots; i++) {
    const v = 38 + Math.floor(r() * 30);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`; ctx.fillRect(r() * size, r() * size, 1, 1);
  }
}

/** Warm limestone: a pale honed ground with soft cloud, fine pits and faint bedding lines. */
export function drawLimestone(ctx: CanvasRenderingContext2D, size: number, seed = 17) {
  const r = rng(seed);
  ctx.fillStyle = "#cbbda3"; ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 30; i++) {
    const x = r() * size, y = r() * size, rad = size * (0.1 + r() * 0.3);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${r() < 0.5 ? "214,202,180" : "180,166,140"},${0.2 + r() * 0.2})`); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  }
  for (let i = 0; i < 6; i++) {   // bedding lines
    ctx.fillStyle = `rgba(150,134,108,${0.05 + r() * 0.06})`; ctx.fillRect(0, r() * size, size, Math.max(1, size * (0.002 + r() * 0.004)));
  }
  for (let i = 0; i < size * size / 300; i++) { ctx.fillStyle = `rgba(110,98,80,${0.15 + r() * 0.3})`; ctx.fillRect(r() * size, r() * size, 1, 1); }
}

/** UVs from Blender are metres / uvScale + 0.5, so a texture that should repeat every `metres` repeats uvScale / metres times. */
const repeatFor = (metres: number, uvScale: number) => uvScale / metres;

function texture(draw: (ctx: CanvasRenderingContext2D, size: number) => void, size: number, metres: number, uvScale: number, color = true) {
  const [c, ctx] = canvas(size);
  draw(ctx, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.setScalar(repeatFor(metres, uvScale));
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface MaterialLibrary {
  get(name: string): THREE.Material;
  dispose(): void;
  /** The stone floor's grain, for a reflective floor drawn on top of the shell (Cinematic). */
  stoneMap: THREE.Texture;
  /** Bytes the generated textures take on the GPU (RGBA plus mipmaps), for the performance report. */
  textureBytes: number;
}

/** Builds every material at the preset's texture size. The caller disposes it when the scene closes. */
/**
 * `uvScale` is the room's Blender UV scale (its plan.json): the Strategy Center packs 32 m into 0..1, Mission Control,
 * a bigger room, 64 m, so the same wood grain and stone stay the same real size in both.
 */
export function buildMaterialLibrary(spec: Pick<GraphicsSpec, "textureSize" | "environment" | "post">, night: boolean, uvScale: number = STRATEGY_PLAN.uvScale): MaterialLibrary {
  const n = spec.textureSize;
  const walnut = texture((c, s) => drawWalnut(c, s), n, 1.6, uvScale);
  const stone = texture((c, s) => drawStone(c, s), n, 4, uvScale);
  const rug = texture((c, s) => drawRug(c, s), Math.min(n, 512), 1.2, uvScale);
  const limestone = texture((c, s) => drawLimestone(c, s), Math.min(n, 512), 1.8, uvScale);
  // Brushed-metal roughness and the outdoor sky, drawn by the same code as the Command Center's exterior library
  // (ccMaterials.ts), so the bronze inside and the bronze fins outside share one finish.
  const brushed = texture((c, s) => drawBrushed(c, s, s, "", true), Math.min(n, 256), 0.5, uvScale, false);
  const sky = (() => { const [c, ctx] = canvas(256); c.height = 128; drawSky(ctx, 256, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; return t; })();
  const textures = [walnut, stone, rug, limestone, brushed, sky];
  const env = spec.environment ? 1 : 0;
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: env, ...p });
  const mats: Record<MaterialName, THREE.Material> = {
    walnut: new THREE.MeshPhysicalMaterial({ vertexColors: true, map: walnut, roughness: 0.42, clearcoat: spec.post ? 0.45 : 0.2, clearcoatRoughness: 0.25, envMapIntensity: env }),
    walnut_dark: std({ map: walnut, color: "#9a8a80", roughness: 0.5 }),
    stone_floor: std({ map: stone, roughness: spec.environment ? 0.12 : 0.3, metalness: 0.05 }),
    leather: std({ color: "#33302e", roughness: 0.48 }),
    leather_cognac: std({ color: "#8a5631", roughness: 0.46 }),
    chrome: std({ color: "#e4e6e8", roughness: 0.14, metalness: 1, envMapIntensity: env ? 1.4 : 0 }),
    bronze: std({ color: "#a8834f", roughness: 0.42, roughnessMap: brushed, metalness: 0.9 }),
    cove: new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffd9a0").multiplyScalar(night ? 2.4 : 1.7), toneMapped: false }),
    plaster: std({ color: "#ece6da", roughness: 0.9 }),
    leaf: std({ color: "#47703a", roughness: 0.7 }),
    leaf_light: std({ color: "#6f9550", roughness: 0.7 }),
    soil: std({ color: "#2a2420", roughness: 0.95 }),
    planter: std({ color: "#2c2d2f", roughness: 0.35, metalness: 0.2 }),
    bark: std({ color: "#5d5246", roughness: 0.9 }),
    screen_black: std({ color: "#07090c", roughness: 0.25 }),
    rug: std({ map: rug, roughness: 0.95 }),
    // Command Center design system (designSystem.ts): graphite structure and furniture frames, mesh chair fabric, desk felt.
    graphite: std({ color: CC_STYLE.graphite, roughness: 0.5, roughnessMap: brushed, metalness: 0.6 }),
    fabric: std({ color: "#2a2e30", roughness: 0.92 }),
    felt: std({ color: CC_STYLE.forest, roughness: 0.95 }),
    led: new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff1dc").multiplyScalar(night ? 2.2 : 1.6), toneMapped: false }),
    limestone: std({ map: limestone, roughness: 0.72 }),
    acoustic: std({ color: "#1c201f", roughness: 0.97 }),
    tablet_glass: std({ color: "#0b0e11", roughness: 0.06, metalness: 0.1, envMapIntensity: env ? 1.2 : 0 }),
    charcoal: std({ color: "#1d1e20", roughness: 0.55, metalness: 0.35 }),
    // Floor-to-ceiling glass: nearly clear, with the sky's reflection. With the studio environment on, the scene's
    // environment wins (envMap null); on Performance the code-drawn sky stands in, so the glass never reads flat.
    glass: new THREE.MeshPhysicalMaterial({ color: "#c4d4cd", transparent: true, opacity: night ? 0.12 : 0.16, roughness: 0.04, metalness: 0.15, envMap: env ? null : sky, envMapIntensity: night ? 0.25 : 0.9, depthWrite: false, side: THREE.DoubleSide }),
  };
  const fallback = std({ color: "#888888" });
  return {
    get: (name) => mats[name as MaterialName] ?? fallback,
    stoneMap: stone,
    dispose: () => { for (const t of textures) t.dispose(); for (const m of Object.values(mats)) m.dispose(); fallback.dispose(); },
    textureBytes: Math.round(textures.reduce((b, t) => b + (t.image as HTMLCanvasElement).width * (t.image as HTMLCanvasElement).height * 4 * (4 / 3), 0)),
  };
}
