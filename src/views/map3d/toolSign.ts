import * as THREE from "three";
import { toolBrand } from "./toolBrand";

/** A tool's name sign: its brand colours with the name in white (a few have their own lettering). */
export function toolSignTexture(name: string): THREE.CanvasTexture {
  const tool = { name };
  const brand = toolBrand(name);
  const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 192;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createLinearGradient(0, 0, 512, 192);
  gradient.addColorStop(0, brand.primary); gradient.addColorStop(1, brand.secondary);
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = "#ffffff";
  ctx.font = tool.name.length > 11 ? "600 72px system-ui, sans-serif" : "600 100px system-ui, sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(tool.name, 256, 100, 460);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
