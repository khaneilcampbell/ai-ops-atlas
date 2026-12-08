import { describe, expect, it } from "vitest";
import type { LeisureOption, Routine, Segment, WorkRef } from "../routine/routine";
import { hoverLabel, lifestyleAt, lifestyleProfile, LIFESTYLE_STATES, MORNING, needsAt, NEED_RATES, recentActivities, stateOf, STATE_LABEL, workAvailability } from ".";

const MIN = 60_000;
const T0 = Date.parse("2026-12-04T08:00:00Z"); // 3 AM New York, the planned day's start
const opt = (kind: LeisureOption["kind"], label: string, id: string = kind): LeisureOption => ({ id, kind, label, spot: id, exit: id, stay: [300, 600] });
const CAFE = opt("cafe", "At the Community Pavilion & Café", "cafe");
const PARK = opt("park", "Relaxing in the Commons", "park:commons:0");
const ARENA = opt("arena", "At the arena");
const YACHT = opt("yacht", "On a yacht ride");
const REPORT = opt("district", "Reporting at the Data Intelligence Center", "report:x");
const work = (status: "running" | "succeeded" | null): WorkRef => ({ label: "Data Inventory", runs: status ? [{ status } as WorkRef["runs"][number]] : [], scheduledAt: T0 + 240 * MIN, alreadyStarted: false, outcome: null });

const at = (m: number) => T0 + m * MIN;
const home = (a: number, b: number): Segment => ({ kind: "stay", t0: at(a), t1: at(b), at: "home", activity: "at_home", phase: null, note: "At home" });
const walk = (a: number, b: number, o?: LeisureOption): Segment => ({ kind: "walk", t0: at(a), t1: at(b), from: { spot: "home" }, to: o?.spot ?? "office", activity: "walking", phase: null, note: "Walking", ...(o ? { option: o } : {}) });
const stay = (a: number, b: number, o: LeisureOption): Segment => ({ kind: "stay", t0: at(a), t1: at(b), at: o.spot, activity: "relaxing", phase: null, note: o.label, option: o });
const desk = (a: number, b: number, status: "running" | "succeeded" | null): Segment => ({ kind: "inside", t0: at(a), t1: at(b), at: "office", activity: "at_desk", phase: "working", note: "Working", work: work(status) });
const ride = (a: number, b: number, o: LeisureOption): Segment => ({ kind: "ride", t0: at(a), t1: at(b), at: o.spot, activity: "riding", phase: null, note: o.label, option: o, times: { board: at(a), alight: at(b) } });

const day = (segments: Segment[], held = false): Routine => ({ personaId: "benjaire-ops-monitor", segments, validUntil: at(24 * 60), episodes: [], held });

describe("lifestyle states", () => {
  it("has the 13 states of the spec, each with a label", () => {
    expect(LIFESTYLE_STATES).toHaveLength(13);
    for (const s of LIFESTYLE_STATES) expect(STATE_LABEL[s]).toBeTruthy();
  });

  it("shows Working only while a verified run is running", () => {
    expect(stateOf(desk(0, 10, "running"))).toBe("working");
    expect(stateOf(desk(0, 10, null))).toBe("available");
    expect(stateOf(desk(0, 10, "succeeded"))).toBe("available");
  });

  it("reads outings as the matching lifestyle", () => {
    expect(stateOf(stay(0, 10, CAFE))).toBe("dining");
    expect(stateOf(stay(0, 10, PARK))).toBe("relaxing");
    expect(stateOf(stay(0, 10, ARENA))).toBe("exercising");
    expect(stateOf(ride(0, 10, YACHT))).toBe("recreational_travel");
    expect(stateOf(walk(0, 10, PARK))).toBe("exploring");
    expect(stateOf(home(0, 10))).toBe("resting");
    expect(stateOf(null)).toBe("resting");
  });

  it("keeps the self-report walk out of recreation", () => {
    expect(stateOf(stay(0, 10, REPORT))).toBe("available");
  });

  it("turns a shared café table into socializing, and an event into attending", () => {
    expect(stateOf(stay(0, 10, CAFE), { companions: ["Eleanor"] })).toBe("socializing");
    expect(stateOf(stay(0, 10, ARENA), { companions: ["Eleanor"] })).toBe("exercising");
    expect(stateOf(stay(0, 10, CAFE), { event: "the Friday social" })).toBe("attending_event");
  });
});

describe("hover labels", () => {
  it("says what the agent is doing in plain words", () => {
    expect(hoverLabel(stay(0, 10, CAFE))).toBe("Enjoying coffee");
    expect(hoverLabel(walk(0, 10, PARK))).toBe("Walking to the Commons");
    expect(hoverLabel(stay(0, 10, ARENA))).toBe("Exercising at the arena");
    expect(hoverLabel(ride(0, 10, YACHT))).toBe("Relaxing aboard Atlas Yacht");
    expect(hoverLabel(stay(0, 10, CAFE), { companions: ["Eleanor"] })).toBe("Socializing with Eleanor");
    expect(hoverLabel(stay(0, 10, CAFE), { companions: ["Eleanor", "Grace"] })).toBe("Socializing with Eleanor and Grace");
  });

  it("uses the routine's own verified wording at the desk", () => {
    expect(hoverLabel(desk(0, 10, "running"))).toBe("Working");
    expect(hoverLabel(desk(0, 10, null))).toBe("At desk");
  });
});

describe("lifestyle profiles", () => {
  it("are the same every time for an agent, and differ between agents", () => {
    const a = lifestyleProfile("benjaire-ops-monitor");
    expect(lifestyleProfile("benjaire-ops-monitor")).toEqual(a);
    const ids = ["benjaire-ops-monitor", "repo-intelligence", "site-builder", "soc-detection-lead", "documentation-lead", "github-profile-manager"];
    const profiles = ids.map(lifestyleProfile);
    expect(new Set(profiles.map((p) => p.favourites.join())).size).toBeGreaterThan(2);
    expect(new Set(profiles.map((p) => p.rhythm.lunch)).size).toBeGreaterThan(1);
  });

  it("stay in sensible ranges", () => {
    const p = lifestyleProfile("site-builder");
    expect(p.traits.length).toBeGreaterThanOrEqual(2);
    expect(p.favourites).toHaveLength(3);
    expect(p.rhythm.lunch).toBeGreaterThanOrEqual(11.75);
    expect(p.rhythm.lunch).toBeLessThanOrEqual(13.25);
    for (const v of Object.values(p.pace)) {
      expect(v).toBeGreaterThanOrEqual(0.8);
      expect(v).toBeLessThanOrEqual(1.2);
    }
  });
});

describe("simulated needs", () => {
  const p = lifestyleProfile("benjaire-ops-monitor");

  it("start each day at the morning values", () => {
    expect(needsAt(day([home(0, 240)]), p, at(0))).toEqual(MORNING);
  });

  it("drop while working and recover in free time", () => {
    const r = day([home(0, 240), desk(240, 480, "running"), stay(480, 540, PARK), stay(540, 600, CAFE)]);
    const afterWork = needsAt(r, p, at(480));
    const afterPark = needsAt(r, p, at(540));
    expect(afterWork.recreation).toBeLessThan(MORNING.recreation + NEED_RATES.resting.recreation * 4 * 1.2);
    expect(afterPark.recreation).toBeGreaterThan(afterWork.recreation);
    expect(needsAt(r, p, at(600)).social).toBeGreaterThan(afterPark.social);
  });

  it("stay between 0 and 100 and depend only on the plan, so a reload gives the same values", () => {
    const r = day([desk(0, 24 * 60, "running")]);
    const n = needsAt(r, p, at(24 * 60));
    expect(n.energy).toBe(0);
    expect(needsAt(r, p, at(24 * 60))).toEqual(n);
  });
});

describe("the lifestyle snapshot", () => {
  const r = day([home(0, 240), walk(240, 250, CAFE), stay(250, 290, CAFE), walk(290, 300), desk(300, 330, "running"), walk(330, 340, YACHT), ride(340, 400, YACHT), home(400, 2000)]);

  it("describes now, next, the next desk time and recent outings", () => {
    const s = lifestyleAt(r, at(270));
    expect(s.state).toBe("dining");
    expect(s.label).toBe("Enjoying coffee");
    expect(s.simulated).toBe(true);
    expect(s.next).toEqual({ label: "Relaxing aboard Atlas Yacht", at: at(340) });
    expect(s.nextWork).toBe(T0 + 240 * MIN);
    const later = lifestyleAt(r, at(360));
    expect(later.recent.map((e) => e.label)).toEqual(["Relaxing aboard Atlas Yacht", "Enjoying coffee"]);
    expect(recentActivities(r, at(360), 1)).toHaveLength(1);
  });

  it("never marks real work as simulated, and is busy only during a verified run", () => {
    const s = lifestyleAt(r, at(310));
    expect(s.state).toBe("working");
    expect(s.simulated).toBe(false);
    expect(s.availability.status).toBe("busy");
    expect(lifestyleAt(r, at(360)).availability.status).toBe("available");
  });

  it("reports a paused routine as paused", () => {
    expect(workAvailability(null, true).status).toBe("paused");
  });
});
