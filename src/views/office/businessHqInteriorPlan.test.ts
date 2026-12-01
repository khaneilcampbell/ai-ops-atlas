import { BOH_HEIGHTS } from "../map3d/businessHqPlan";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BOH_ENTRANCE, BOH_FLOORS, BOH_GROUND_FLOOR, BOH_MODEL, BOH_GROW } from "../map3d/businessHqPlan";
import { DOOR, K, LIFT, SHAPE, WING_DOOR, hqLevel, hqSeats } from "./businessHqInteriorPlan";

const levels = [0, 1, 2, 3, 4].map(hqLevel);
const inRect = (x: number, z: number, [x0, x1, y0, y1]: readonly number[], pad = 0) => x >= x0 * K - pad && x <= x1 * K + pad && -z >= y0 * K - pad && -z <= y1 * K + pad;

describe("Business Operations HQ interior", () => {
  it("is drawn from the exterior's own shape (the build script's dimensions)", () => {
    expect(SHAPE.rear[1] * 2).toBeCloseTo(BOH_MODEL.podium.w, 6);
    expect(SHAPE.tier1[1] * 2).toBeCloseTo(BOH_MODEL.tower.w, 6);
    expect((SHAPE.annex[1] + SHAPE.annex[0]) / 2).toBeCloseTo(BOH_MODEL.annex.dx, 6);
    const script = readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8");
    for (const s of ["RY0 = -1.7", "WX0, WX1, WY1 = 1.75, PW / 2 - .4, -1.5", "AX, AY0, AY1 = 1.5"]) expect(script).toContain(s);
    // The upper tier's setbacks and the atrium's stone frame come from the script's own constants.
    // (Nov 25: the front grew GROW toward the street; a constant written "x - GROW" reads as that.)
    const grow = Number(script.match(/^GROW = ([\d.]+)/m)![1]);
    expect(grow).toBe(BOH_GROW);
    const num = (name: string) => { const m = script.match(new RegExp(`^${name} = (-?[\\d.]+)( - GROW)?`, "m"))!; return Number(m[1]) - (m[2] ? grow : 0); };
    const s2 = num("S2"), s2f = num("S2F"), pyw = num("PYW"), fy = num("FY");
    expect(SHAPE.tier2[1]).toBeCloseTo(SHAPE.tier1[1] - s2, 6);
    expect(SHAPE.tier2[3]).toBeCloseTo(SHAPE.tier1[3] - s2, 6);
    expect(SHAPE.tier2[2]).toBeCloseTo(SHAPE.tier1[2] + s2f, 6);
    expect(SHAPE.pylons[1][1] - SHAPE.pylons[1][0]).toBeCloseTo(pyw, 6);
    expect(fy).toBeCloseTo(SHAPE.tier1[2], 6);
  });

  it("steps like the building: podium with wings, then the rear block, then two narrowing tower tiers", () => {
    // (The glazed link to the Investment Operations wing crosses the podium roof; it is not part of the tower's steps.)
    const link = (x: number) => x > SHAPE.wingLink[0] * K - 0.01 && x < SHAPE.wingLink[1] * K + 0.01;
    const span = (l: number) => { const xs = levels[l].glass.filter((g) => !link(g.p[0])).filter((g) => Math.abs(g.p[0]) <= SHAPE.rear[1] * K + 0.5).map((g) => Math.abs(g.p[0]) + g.s[0] / 2); return Math.max(...xs); };   // the HQ itself, not its wings or annex
    expect(span(0)).toBeCloseTo(4.8 * K, 1);
    expect(span(3)).toBeLessThan(span(2));
    expect(span(4)).toBeLessThan(span(3));
  });

  it("keeps the atrium open above the lobby: no floor slab inside it on floors 1 to 4", () => {
    for (const l of levels.slice(1)) for (const it of l.solid) {
      if (it.p[1] > 0.05 || it.s[1] < 0.2) continue; // slabs only
      expect(inRect(it.p[0], it.p[2], SHAPE.atrium, -0.01), `floor ${l.level}`).toBe(false);
    }
  });

  it("lays the lobby out as the concept diagram's ground floor plan, and names floors as the panel does", () => {
    const names = levels[0].labels.map((b) => b.name.toLowerCase()).join(" | ");
    // The lift's own landing (BuildingCirculation) carries its sign; the plan labels the stair core beside it.
    for (const z of BOH_GROUND_FLOOR) expect(names, z.zone).toContain(/^lift/i.test(z.zone) ? "stairs" : z.zone.split(" ")[0].toLowerCase());
    for (const f of BOH_FLOORS.filter((f) => /^\d$/.test(f.floor))) expect(levels[Number(f.floor)].title, f.floor).toContain(f.label);
  });

  it("has desks on every working floor for agents to sit at", () => {
    for (const l of [0, 1, 2, 3, 4]) expect(hqSeats().filter((s) => s.level === l).length, `floor ${l}`).toBeGreaterThan(1);
  });
});

describe("getting between floors", () => {
  it("has the stair core on every floor, and the lift landing inside the building on every floor", () => {
    for (const l of levels) {
      expect(l.labels.some((b) => b.name.startsWith("Stairs")), `floor ${l.level}`).toBe(true);
      // The shared lift's landing box is 8.5 along x from its origin, about 2.4 across and 2.5 deep.
      const x = LIFT.x + 8.5, z = LIFT.z, rect = l.level >= 3 ? (l.level === 4 ? SHAPE.tier2 : SHAPE.tier1) : SHAPE.rear;
      expect(inRect(x, z, rect, -1.2), `lift on floor ${l.level}`).toBe(true);
      expect(inRect(x, z, SHAPE.atrium, 1.2), `lift clear of the atrium on floor ${l.level}`).toBe(false);
    }
  });
});

describe("the inside keeps step with the outside", () => {
  const script = readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8");
  it("labels the tower floors with the storeys the exterior has", () => {
    // Nov 25: the heights are named in the script (LOWER_TIER, TOWER) and match the shared BOH_HEIGHTS.
    const m = script.match(/LOWER_TIER, TOWER = (\d+), (\d+)/)!, lower = Number(m[1]), top = Number(m[2]);
    expect(script).toMatch(/T1 = PH \+ LOWER_TIER \* F/); expect(script).toMatch(/TOP = PH \+ TOWER \* F/);
    expect([lower, top]).toEqual([BOH_HEIGHTS.lowerTier, BOH_HEIGHTS.tower]);
    // Podium: three storeys (Lobby, 1, 2). Tower lower tier: floors 3 to 3+lower-1. Upper tier and top floor: the rest.
    expect(hqLevel(3).title).toContain(`Floors 3–${2 + lower}`);
    expect(hqLevel(4).title).toContain(`Floors ${3 + lower}–${2 + top}`);
  });
  it("has the exterior's roof inside: roof garden, pergola, plant room and rooflight", () => {
    for (const s of ["pergola", "plant room", "rooflight glass"]) expect(script.toLowerCase()).toContain(s);
    const names = hqLevel(5).labels.map((b) => b.name);
    for (const n of ["Roof garden", "Gold pergola", "Plant room", "Rooflight"]) expect(names).toContain(n);
    expect(names.some((n) => n.startsWith("Stairs"))).toBe(true);
  });
});

describe("the Investment Operations wing", () => {
  it("is the same wing inside as outside, with a room for the module on each floor of its lower block", () => {
    const w = BOH_MODEL.westWing;
    expect(SHAPE.westWing).toEqual([w.x0, w.x1, w.y0, w.y1]);
    expect(readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8")).toContain(`WX = (${w.x0}, ${w.x1}, ${w.y0}, ${w.y1}); WH = 4 * F`);
    const rooms = ["Investment Operations", "Portfolio and holdings", "Trade journal and reporting", "Risk limits"];
    rooms.forEach((r, l) => expect(hqLevel(l).labels.map((b) => b.name), `floor ${l}`).toContain(r));
    expect(hqLevel(4).labels.map((b) => b.name)).toContain("Wing terrace");
    for (const l of [0, 1, 2, 3]) expect(hqSeats().some((s) => s.level === l && rooms.includes(s.room)), `desks in the wing on floor ${l}`).toBe(true);
  });

  it("is taller: a set-back upper block of four more storeys, the same inside as outside, with a green roof", () => {
    const u = BOH_MODEL.westWingUpper, w = BOH_MODEL.westWing;
    const script = readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8");
    expect(script).toContain(`WU = (${u.x0}, ${u.x1}, ${u.y0}, ${u.y1}); WUH = 4 * F`);
    expect(SHAPE.westWingUpper).toEqual([u.x0, u.x1, u.y0, u.y1]);
    expect(u.h).toBeCloseTo(w.h + 0.12 + 4 * 0.7, 6);
    // Set back from the lower block on the front and the west, flush with the tower on the east.
    expect(u.x0).toBeGreaterThan(w.x0); expect(u.y0).toBeGreaterThan(w.y0); expect(u.y1).toBeLessThan(w.y1); expect(u.x1).toBe(w.x1);
    expect(hqLevel(4).labels.map((b) => b.name)).toContain("Investment research");
    expect(hqSeats().some((s) => s.level === 4 && s.room === "Investment research")).toBe(true);
    expect(hqLevel(5).labels.map((b) => b.name)).toContain("Wing roof garden");
  });
});

describe("the lobby entrance", () => {
  it("has the exterior's open doorway in the front glass and a clear way in to the lift and stairs", () => {
    const l = levels[0], frontZ = -SHAPE.atrium[2] * K;
    // No glass in the doorway below its head, at the front.
    for (const g of l.glass) if (Math.abs(g.p[2] - frontZ) < 0.2 && g.p[1] - g.s[1] / 2 < DOOR.h - 0.01) expect(Math.abs(g.p[0]) - g.s[0] / 2, "glass in the doorway").toBeGreaterThanOrEqual(DOOR.w / 2 - 0.01);
    // Nothing standing in a 0.9-wide lane from the door to the back of the atrium, apart from the rug.
    const z0 = -SHAPE.atrium[3] * K, z1 = frontZ;
    for (const it of l.solid) {
      const inLane = Math.abs(it.p[0]) - it.s[0] / 2 < 0.45 && it.p[2] + it.s[2] / 2 > z0 && it.p[2] - it.s[2] / 2 < z1 - 0.2;
      const standing = it.p[1] + it.s[1] / 2 > 0.1 && it.p[1] - it.s[1] / 2 < 2.0;
      expect(inLane && standing, `blocks the way in at ${it.p.map((v) => v.toFixed(1))}`).toBe(false);
    }
  });
});

describe("the connection to the Investment Operations wing", () => {
  const script = readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8");
  // A wall piece at x (interior units) standing across [y0, y1] (model space) on a level.
  const wallAcross = (l: number, x: number, y0: number, y1: number) => levels[l].glass.some((g) =>
    Math.abs(g.p[0] - x * K) < 0.1 && g.s[0] < 0.2 && -g.p[2] + g.s[2] / 2 > y0 * K + 0.05 && -g.p[2] - g.s[2] / 2 < y1 * K - 0.05);
  it("is open between the wing and the HQ on every floor: no glass where the wing meets the podium, a glazed link to the tower above", () => {
    for (const l of [0, 1, 2]) expect(wallAcross(l, SHAPE.rear[0], SHAPE.rear[2], SHAPE.westWing[3]), `podium wall, level ${l}`).toBe(false);
    expect(wallAcross(3, SHAPE.tier1[0], SHAPE.wingLink[2], SHAPE.wingLink[3]), "tower lower tier").toBe(false);
    expect(wallAcross(4, SHAPE.tier2[0], SHAPE.wingLink[2], SHAPE.wingLink[3]), "tower upper tier").toBe(false);
    // The rest of those walls are still there, and the link is the exterior's.
    expect(wallAcross(3, SHAPE.tier1[0], 2, 4)).toBe(true);
    expect(script).toContain(`WING_LINK = (${SHAPE.wingLink.join(", ")})`);
    for (const l of [3, 4]) expect(levels[l].labels.map((b) => b.name), `level ${l}`).toContain("Wing link");
  });
  it("has nothing standing in the link or in front of the wing's own door", () => {
    const blocked = (l: number, [x0, x1, y0, y1]: readonly number[]) => levels[l].solid.some((it) => {
      const standing = it.p[1] + it.s[1] / 2 > 0.1 && it.p[1] - it.s[1] / 2 < 2.0;
      const across = Math.abs(it.p[0] - (x0 + x1) / 2 * K) < (x1 - x0) * K / 2 + it.s[0] / 2 && Math.abs(-it.p[2] - (y0 + y1) / 2 * K) < (y1 - y0) * K / 2 + it.s[2] / 2;
      return standing && across && it.s[0] > 0.12 && it.s[2] > 0.12;   // posts and mullions on the edges aside
    });
    const [x0, , y0, y1] = SHAPE.wingLink, mid = (y0 + y1) / 2;
    expect(blocked(3, [x0, SHAPE.tier1[0] + 0.6, mid - 0.2, mid + 0.2])).toBe(false);
    expect(blocked(4, [x0, SHAPE.tier2[0] + 0.6, mid - 0.2, mid + 0.2])).toBe(false);
    const d = WING_DOOR.x, w = SHAPE.westWing;
    expect(blocked(0, [d - 0.18, d + 0.18, w[2] + 0.05, w[2] + 0.6])).toBe(false);
  });
  it("puts the wing's door where the exterior and the agents' walk have it", () => {
    expect(script).toContain(`WING_DOOR_X = ${WING_DOOR.x}`);
    expect(BOH_ENTRANCE.wing.x).toBe(WING_DOOR.x);
    const end = BOH_ENTRANCE.wing.approach.at(-1)!;
    expect(end[0]).toBe(WING_DOOR.x);
    expect(end[1]).toBeLessThan(SHAPE.westWing[2]);
    expect(SHAPE.westWing[2] - end[1]).toBeLessThan(0.2);
    expect(BOH_ENTRANCE.wing.approach[0]).toEqual(BOH_ENTRANCE.approach[0]);   // from the same street point
  });
});

describe("the operations wing, inside as outside", () => {
  const script = readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8");
  const o = BOH_MODEL.opsWing;
  const glassAt = (l: number, test: (x: number, y: number, g: { s: number[] }) => boolean) => levels[l].glass.some((g) => test(g.p[0] / K, -g.p[2] / K, { s: g.s }));
  it("has the exterior's footprints: front leg, east leg and its landing, podium, skybridge and courtyard", () => {
    expect(script).toContain(`"front": (${o.front.join(", ")})`);
    expect(script).toContain(`"east": (${o.east.join(", ")})`);
    expect(script).toContain(`"podium": (${o.podium.join(", ")})`);
    expect(script).toContain(`"landing": ${o.landing}`);
    expect(SHAPE.opsFront).toEqual([o.front[0], o.east[0], o.front[2], o.front[3]]);
    expect(SHAPE.opsEast).toEqual(o.east);
    expect(SHAPE.opsLanding).toEqual([o.east[0], o.east[1], o.east[3], o.landing]);
    expect(SHAPE.opsPodium).toEqual(o.podium);
    expect(SHAPE.skybridge).toEqual([SHAPE.tier1[1], o.bridge[1], o.bridge[2], o.bridge[3]]);
    expect(SHAPE.courtyard).toEqual([o.podium[1], o.east[0], o.front[3], o.east[3]]);
  });
  it("is walkable from the HQ: open from the east wing into the podium, and a door from the tower onto the skybridge", () => {
    // Level 0: no glass on the HQ east wing's east face, where the podium meets it.
    expect(glassAt(0, (x, y, g) => Math.abs(x - SHAPE.wings[1][1]) < .05 && g.s[0] < .2 && y > SHAPE.wings[1][2] && y < SHAPE.wings[1][3])).toBe(false);
    // Level 3: no glass in the tower's east wall across the skybridge, and the bridge's own walls along it.
    const [, , by0, by1] = SHAPE.skybridge;
    expect(glassAt(3, (x, y, g) => Math.abs(x - SHAPE.tier1[1]) < .05 && g.s[0] < .2 && y + g.s[2] / K / 2 > by0 + .02 && y - g.s[2] / K / 2 < by1 - .02)).toBe(false);
    expect(glassAt(3, (x, y) => x > SHAPE.tier1[1] && x < SHAPE.skybridge[1] && Math.abs(y - by0) < .05)).toBe(true);
    for (const n of ["Skybridge"]) expect(levels[3].labels.map((b) => b.name)).toContain(n);
    for (const n of ["Podium link", "Courtyard", "Wing entrance"]) expect(levels[0].labels.map((b) => b.name)).toContain(n);
  });
  it("has its own street door in the front leg, as outside, and desks on every floor of the wing", () => {
    const f = SHAPE.opsFront;
    expect(glassAt(0, (x, y, g) => Math.abs(y - f[2]) < .05 && x - g.s[0] / K / 2 < 9.15 && x + g.s[0] / K / 2 > 8.65)).toBe(false);
    expect(script).toContain('box(H, "glow", 8.6, 9.2, OW["front"][2]');
    for (const l of [0, 1, 2, 3, 4]) expect(hqSeats().some((s) => s.level === l && s.room === "Operations wing"), `wing desks, level ${l}`).toBe(true);
  });
  it("has as many floors inside as outside: four on the street leg, five on the lane leg", () => {
    const o = BOH_MODEL.opsWing;
    expect(script).toContain(`OWF, OWE = ${o.storeys.front} * F, ${o.storeys.east} * F`);
    // Street leg: desks on levels 0 to front-1, its roof terrace on the next; lane leg: desks to east-1, green roof above.
    const front = (l: number) => hqSeats().some((s) => s.level === l && s.room === "Operations wing" && -s.z / K < SHAPE.opsFront[3] && s.x / K < SHAPE.opsFront[1]);
    for (let l = 0; l < o.storeys.front; l++) expect(front(l), `street leg floor ${l}`).toBe(true);
    expect(front(o.storeys.front)).toBe(false);
    expect(hqLevel(o.storeys.east).labels.map((b) => b.name)).toContain("Operations wing roof");
  });
});

