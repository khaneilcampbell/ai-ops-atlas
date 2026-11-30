import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { GALLERIA_UNITS } from "../views/map3d/galleriaPlan";
import { assignSeats, strategySeats, strategyUnit, STRATEGY_PLAN as P, unitExtent } from "./strategyCenterPlan";
import { effectivePreset, GRAPHICS_SPECS } from "./graphics";
import { STRATEGY_ASSETS } from "./assets";
import { wallModel } from "./presentationWall";
import { flagOn } from "../lib/flags";

const DIR = "assets/strategy-center";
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
    expect(bytes).toBeLessThan(800_000);
  });

  it("names only materials the app's material library defines", async () => {
    const { buildMaterialLibrary } = await import("./materials");
    expect(typeof buildMaterialLibrary).toBe("function");
    const known = ["walnut", "walnut_dark", "stone_floor", "leather", "leather_cognac", "chrome", "bronze", "cove", "plaster", "leaf", "leaf_light", "soil", "planter", "bark", "screen_black", "rug", "graphite", "fabric", "felt"];
    for (const a of STRATEGY_ASSETS) for (const m of BUILD.assets[a].materials) expect(known, `${a}: ${m}`).toContain(m);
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
