import { useSyncExternalStore } from "react";
import { load, save } from "../lib/storage";
import { usePowerMode, usePowerProfile, type PowerProfile } from "../lib/power";
import { useQualityLevel } from "../lib/governor";

/**
 * Graphics presets for the Realism Engine (Khaneil, 2026-11-29): how much of the realism a scene draws. They sit on
 * top of the existing Performance setting (lib/power.ts, frame rate and pixel ratio) and the quality governor
 * (lib/governor.ts, which sheds pixels when frames run slow); neither is duplicated here. Battery saver and a
 * struggling machine both cap the preset, so choosing Cinematic can never make Atlas slower than it is today.
 */
export type GraphicsPreset = "performance" | "balanced" | "cinematic";

export interface GraphicsSpec {
  /** Furniture level of detail: 0 full Blender models, 1 the light ones. */
  lod: 0 | 1;
  /** Shadow map size for the room's key light; 0 draws no real-time shadows (the baked occlusion still shows). */
  shadowMap: number;
  /** Soft contact shadows under the table and chairs, drawn once. */
  contactShadows: boolean;
  /** Image-based light and reflections from a code-built studio environment (no HDR file). */
  environment: boolean;
  /** A real mirror reflection in the polished floor (an extra render of the room). */
  floorReflection: boolean;
  /** Screen-space ambient occlusion, bloom on the light coves and filmic tone mapping. */
  post: boolean;
  /** Edge length of the procedural wood, stone and fabric textures. */
  textureSize: 256 | 512 | 1024;
  /** Pixel size of the presentation wall's canvas. */
  wallPixels: [number, number];
  /** Optional decor (corner trees, table planting). */
  decor: "some" | "all";
}

export const GRAPHICS_SPECS: Record<GraphicsPreset, GraphicsSpec> = {
  performance: { lod: 1, shadowMap: 0, contactShadows: false, environment: false, floorReflection: false, post: false, textureSize: 256, wallPixels: [1024, 576], decor: "some" },
  balanced: { lod: 0, shadowMap: 1024, contactShadows: true, environment: true, floorReflection: false, post: false, textureSize: 512, wallPixels: [1600, 900], decor: "all" },
  cinematic: { lod: 0, shadowMap: 2048, contactShadows: true, environment: true, floorReflection: true, post: true, textureSize: 1024, wallPixels: [2048, 1152], decor: "all" },
};

export const GRAPHICS_PRESETS: { preset: GraphicsPreset; label: string; hint: string }[] = [
  { preset: "performance", label: "Performance", hint: "Light furniture models and baked light only. The fastest, for older Macs and phones." },
  { preset: "balanced", label: "Balanced", hint: "Full furniture, soft shadows and reflections. The default." },
  { preset: "cinematic", label: "Cinematic", hint: "Adds a mirror-polished floor, ambient occlusion and glow on the lighting. Uses the most power." },
];

const ORDER: GraphicsPreset[] = ["performance", "balanced", "cinematic"];
const lower = (a: GraphicsPreset, b: GraphicsPreset) => ORDER[Math.min(ORDER.indexOf(a), ORDER.indexOf(b))];

/**
 * The preset a scene actually draws: the chosen one, capped by Battery saver (Performance), a phone-sized screen
 * (Balanced at most) and the governor. The governor sheds pixels first (level 1, pixel ratio 1.5), so only its
 * level 2 caps the preset at Balanced and level 3 at Performance. Pure.
 */
export function effectivePreset(chosen: GraphicsPreset, power: Pick<PowerProfile, "pauseInBackground">, governorLevel: number, phone = false): GraphicsPreset {
  let p = chosen;
  if (power.pauseInBackground) p = lower(p, "performance");
  if (phone) p = lower(p, "balanced");
  if (governorLevel >= 3) p = lower(p, "performance");
  else if (governorLevel === 2) p = lower(p, "balanced");
  return p;
}

let chosen: GraphicsPreset = load<GraphicsPreset>("graphicsPreset", "balanced");
if (!ORDER.includes(chosen)) chosen = "balanced";
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export function setGraphicsPreset(p: GraphicsPreset) {
  chosen = p;
  save("graphicsPreset", p);
  listeners.forEach((l) => l());
}
export function useGraphicsPreset(): GraphicsPreset {
  return useSyncExternalStore(subscribe, () => chosen);
}

const isPhone = () => typeof window !== "undefined" && Math.min(window.innerWidth, window.innerHeight) < 600;

/** The preset in effect now and what it turns on. */
export function useGraphics(): { chosen: GraphicsPreset; preset: GraphicsPreset; spec: GraphicsSpec; power: PowerProfile } {
  const c = useGraphicsPreset();
  usePowerMode();
  const power = usePowerProfile();
  const level = useQualityLevel();
  const preset = effectivePreset(c, power, level, isPhone());
  return { chosen: c, preset, spec: GRAPHICS_SPECS[preset], power };
}
