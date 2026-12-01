import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { GALLERIA_UNITS, GLASS_PANE_M } from "../views/map3d/galleriaPlan";
import { assignSeats, chairAnchors, strategySeats, strategyUnit, STRATEGY_PLAN as P, unitExtent } from "./strategyCenterPlan";
import { MISSION_PLAN } from "./missionControlPlan";
import { effectivePreset, GRAPHICS_SPECS } from "./graphics";
import { STRATEGY_ASSETS } from "./assets";
import { wallModel } from "./presentationWall";
import { flagOn } from "../lib/flags";

const DIR = "assets/strategy-center";
/** The material names the app's library defines (materials.ts MaterialName), read from its source. */
const KNOWN_MATERIALS = (() => {
  const src = readFileSync("src/realism/materials.ts", "utf8");
  const union = src.slice(src.indexOf("export type MaterialName ="), src.indexOf(";", src.indexOf("export type MaterialName =")));
  return [...union.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
})();
const BUILD = JSON.parse(readFileSync(`${DIR}/build.json`, "utf8")) as { inputs: Record<string, string>; assets: Record<string, { triangles: number; bytes: number; materials: string[] }> };

describe("Strategy Center plan", () => {
  it("fills the Briefing room on Floor 2 of Atlas Command Center, at that room's size (inside matches outside)", () => {
    const u = strategyUnit();
    expect(u).toBeDefined();
    expect(u.floor).toBe(3);
    const { w, d } = unitExtent(u.poly);
    expect(Math.abs(P.room.width - w)).toBeLessThan(1.5);
    expect(Math.abs(P.room.depth - d)).toBeLessThan(1.5);
    expect(GALLERIA_UNITS.filter((x) => x.id === P.unit)).toHaveLength(1);
  });

  it("puts every chair inside the room, clear of the table edge and of each other", () => {
    const seats = strategySeats();
    expect(seats).toHaveLength(1 + 2 * P.seats.sideX.length);
    for (const s of seats) {
      expect(Math.abs(s.at[0])).toBeLessThan(P.room.width / 2 - 0.6);
      expect(Math.abs(s.at[1])).toBeLessThan(P.room.depth / 2 - 0.6);
      if (s.side !== "head") expect(Math.abs(s.at[1])).toBeGreaterThan(P.table.width / 2);
      else expect(s.at[0]).toBeGreaterThan(P.table.length / 2);
    }
    for (const a of seats) for (const b of seats) if (a !== b) expect(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])).toBeGreaterThan(0.9);
  });

  it("seats each essential role's lead and the Command Center team once, with Khaneil at the head", () => {
    const seats = assignSeats(catalog.agents);
    expect(seats[0].holder).toEqual({ kind: "owner", label: "Khaneil" });
    const ids = seats.flatMap((s) => (s.holder.kind === "agent" ? [s.holder.agentId] : []));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(catalog.agents.find((a) => a.id === id)?.status).not.toBe("retired");
    expect(ids.length).toBeGreaterThan(4);
    expect(assignSeats(catalog.agents)).toEqual(seats);
  });

  it("leaves a retired agent's chair open instead of showing a stale name", () => {
    const first = assignSeats(catalog.agents).find((s) => s.holder.kind === "agent")!;
    const id = (first.holder as { agentId: string }).agentId;
    const after = assignSeats(catalog.agents.map((a) => (a.id === id ? { ...a, status: "retired" as const } : a)));
    expect(after.some((s) => s.holder.kind === "agent" && s.holder.agentId === id)).toBe(false);
  });
});

describe("Graphics presets", () => {
  const plain = { pauseInBackground: false };
  it("draws the chosen preset when nothing caps it", () => {
    expect(effectivePreset("cinematic", plain, 0)).toBe("cinematic");
    expect(effectivePreset("cinematic", plain, 1)).toBe("cinematic");
  });
  it("is capped by Battery saver, phones and a struggling machine, never raised", () => {
    expect(effectivePreset("cinematic", { pauseInBackground: true }, 0)).toBe("performance");
    expect(effectivePreset("cinematic", plain, 0, true)).toBe("balanced");
    expect(effectivePreset("cinematic", plain, 2)).toBe("balanced");
    expect(effectivePreset("balanced", plain, 3)).toBe("performance");
    expect(effectivePreset("performance", plain, 0)).toBe("performance");
  });
  it("turns costly features on only as the preset rises", () => {
    const [p, b, c] = [GRAPHICS_SPECS.performance, GRAPHICS_SPECS.balanced, GRAPHICS_SPECS.cinematic];
    expect(p.lod).toBe(1);
    expect(p.shadowMap).toBe(0);
    expect(b.floorReflection || b.post).toBe(false);
    expect(c.floorReflection && c.post).toBe(true);
    expect(p.textureSize < b.textureSize && b.textureSize < c.textureSize).toBe(true);
  });
  it("ships switched off: the Strategy Center flag is off unless turned on", () => {
    expect(flagOn("strategyCenter")).toBe(false);
  });
});

describe("Strategy Center assets (Blender pipeline)", () => {
  it("were rebuilt from the current plan and scripts", () => {
    for (const [f, sha] of Object.entries(BUILD.inputs)) {
      const now = createHash("sha256").update(readFileSync(`${DIR}/${f}`, "utf8").replace(/\r\n/g, "\n")).digest("hex");
      expect(now, `${f} changed: run python assets/strategy-center/build_strategy_center.py`).toBe(sha);
    }
  });

  it("are every model the scene loads, quantized, and within budget", () => {
    let bytes = 0;
    for (const a of STRATEGY_ASSETS) {
      const path = `public/models/strategy-center/${a}.glb`;
      const size = statSync(path).size;
      bytes += size;
      expect(size, a).toBe(BUILD.assets[a].bytes);
      const buf = readFileSync(path);
      const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString("utf8"));
      expect(json.extensionsRequired, a).toContain("KHR_mesh_quantization");
      // No embedded images: they load through blob: URLs, which the app's CSP blocks.
      expect(json.images ?? [], a).toHaveLength(0);
      expect(BUILD.assets[a].triangles, a).toBeLessThan(a === "shell" ? 16_000 : 6_000);
    }
    // 900 KB since the milestone 2 interior (slat walls, LED channels, sconces, limestone screen surround); was 800 KB.
    expect(bytes).toBeLessThan(900_000);
  });

  it("names only materials the app's material library defines", async () => {
    const { buildMaterialLibrary } = await import("./materials");
    expect(typeof buildMaterialLibrary).toBe("function");
    for (const a of STRATEGY_ASSETS) for (const m of BUILD.assets[a].materials) expect(KNOWN_MATERIALS, `${a}: ${m}`).toContain(m);
  });

  it("knows every material the shared Blender kit can name", () => {
    const kit = readFileSync("assets/realism-kit/kit.py", "utf8");
    const mats = kit.slice(kit.indexOf("MATS = {"), kit.indexOf("}\n", kit.indexOf("MATS = {")));
    const names = [...mats.matchAll(/"([a-z_]+)": \(/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(20);
    for (const n of names) expect(KNOWN_MATERIALS, n).toContain(n);
  });
});

describe("Strategy Center inside matches the outside (architectural overhaul, milestone 2)", () => {
  it("puts its mullions on the curtain wall's own pane width, as Mission Control does", () => {
    for (const plan of [P, MISSION_PLAN]) expect(plan.windows.mullionStep).toBe(GLASS_PANE_M);
    // The Blender build fits whole panes to the room, so each stays within half a metre of the exterior's.
    for (const len of [P.room.width, P.room.depth]) expect(Math.abs(len / Math.round(len / P.windows.mullionStep) - GLASS_PANE_M)).toBeLessThan(0.5);
  });
});

describe("Strategy Center chair anchors (Agent Interaction Engine)", () => {
  const HX = P.room.width / 2, HZ = P.room.depth / 2;
  const onTable = ([x, z]: [number, number]) => Math.abs(x) < P.table.length / 2 + 0.05 && Math.abs(z) < P.table.width / 2 + 0.05;
  const seats = strategySeats();
  it("gives every chair a seat, approach, stand and exit point inside the room and off the table", () => {
    for (const s of seats) {
      const a = chairAnchors(s);
      expect(a.seat).toEqual(s.at);
      expect(a.seatHeight).toBeCloseTo(0.53);
      for (const p of [a.approach, a.stand, a.exit]) {
        expect(Math.abs(p[0]), `chair ${s.index}`).toBeLessThan(HX - 0.3);
        expect(Math.abs(p[1]), `chair ${s.index}`).toBeLessThan(HZ - 0.3);
        expect(onTable(p), `chair ${s.index}`).toBe(false);
      }
    }
  });
  it("approaches from behind the chair, away from the table, and stands clear of the other chairs", () => {
    for (const s of seats) {
      const a = chairAnchors(s), f = [-Math.sin(s.yaw), -Math.cos(s.yaw)];
      // Behind: the approach point lies against the direction the sitter faces.
      expect((a.approach[0] - s.at[0]) * f[0] + (a.approach[1] - s.at[1]) * f[1]).toBeLessThan(-0.5);
      for (const o of seats) if (o !== s) for (const p of [a.approach, a.stand, a.exit]) expect(Math.hypot(p[0] - o.at[0], p[1] - o.at[1]), `chair ${s.index} near ${o.index}`).toBeGreaterThan(0.45);
    }
  });
});

describe("Presentation wall", () => {
  it("counts live tasks and agents, and says Not connected rather than inventing a mission figure", () => {
    const d = wallModel({
      mission: null,
      tasks: [
        { title: "A", status: "running", createdAt: "2026-11-29T10:00:00Z" },
        { title: "B", status: "awaiting_approval", createdAt: "2026-11-29T11:00:00Z" },
        { title: "C", status: "completed", createdAt: "2026-11-28T11:00:00Z" },
      ],
      statuses: ["working", "failed", "ready", "unknown"],
      seated: 9,
      asOf: "6:00 PM",
    });
    expect(d.kpis.find((k) => k.label === "Open tasks")!.value).toBe("2");
    expect(d.kpis.find((k) => k.label === "Awaiting approval")!.value).toBe("1");
    expect(d.kpis.find((k) => k.label === "Agents needing attention")!.value).toBe("1");
    expect(d.kpis.find((k) => k.label === "Mission")!.value).toBe("Not connected");
    expect(d.recent[0].title).toBe("B");
    expect(d.agentRing.reduce((n, g) => n + g.value, 0)).toBe(4);
  });
});
