import { describe, expect, it } from "vitest";
import { createWalkers, paceOf } from "./npcWalk";
import type { CrowdPerson } from "./agencyCrowdPlan";

const walker = (id: string, path: [number, number, number][], extra: Partial<CrowdPerson> = {}): CrowdPerson => ({ id, level: 1, color: "#888", pose: "walk", path, dwell: path.map(() => 0), speed: 1, phase: 0, role: "npc", ...extra });
const run = (people: CrowdPerson[], seconds: number, dt = 1 / 30) => { const w = createWalkers(people, 0.6, 0.3), frames = []; for (let t = 0; t <= seconds; t += dt) frames.push(w.step(t).map((s) => ({ ...s }))); return frames; };

describe("NPC walking (Nov 30)", () => {
  it("strides in step with the ground: one full stride cycle per stride length walked", () => {
    const frames = run([walker("s0", [[0, 0, 0], [12, 0, 0]])], 6);
    // Count stride_l peaks (left leg forward) and compare with distance covered.
    let peaks = 0, prev = 0, rising = false;
    for (const f of frames) { const v = f[0].strideL; if (v < prev && rising && prev > 0.5) peaks++; rising = v > prev; prev = v; }
    const xs = frames.map((f) => f[0].x), walked = Math.max(...xs) - Math.min(...xs);
    expect(peaks).toBeGreaterThan(0);
    expect(Math.abs(peaks - walked / 0.6)).toBeLessThanOrEqual(2);
  });

  it("turns smoothly at corners instead of snapping", () => {
    const frames = run([walker("s1", [[0, 0, 0], [3, 0, 0], [3, 0, 3]])], 8);
    for (let i = 1; i < frames.length; i++) {
      let d = frames[i][0].yaw - frames[i - 1][0].yaw;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      expect(Math.abs(d)).toBeLessThan(0.5);
    }
  });

  it("keeps NPCs apart, and lets escalator riders stand", () => {
    const frames = run([walker("a", [[0, 0, 0], [4, 0, 0]]), walker("b", [[0.05, 0, 0], [4.05, 0, 0]]), walker("e0", [[0, 0, 2], [3, 2, 2]])], 3);
    for (const f of frames.slice(5)) {
      expect(Math.hypot(f[0].x - f[1].x, f[0].z - f[1].z)).toBeGreaterThan(0.29);
      expect(f[2].strideL + f[2].strideR).toBeLessThan(0.05 + 1e-9);
    }
  });

  it("varies each NPC's pace so nobody walks in lockstep, and settles to standing when stopped", () => {
    const paces = ["s0", "s1", "s2", "x0", "v1"].map((id) => paceOf(walker(id, [[0, 0, 0]])));
    expect(new Set(paces.map((p) => p.toFixed(3))).size).toBeGreaterThan(3);
    for (const p of paces) { expect(p).toBeGreaterThanOrEqual(0.9); expect(p).toBeLessThanOrEqual(1.1); }
    const still = run([walker("t0", [[1, 0, 1]], { pose: "stand" })], 2);
    expect(still.at(-1)![0].strideL + still.at(-1)![0].strideR).toBe(0);
  });
});
