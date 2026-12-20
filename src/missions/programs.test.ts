import { describe, expect, it } from "vitest";
import {
  CONTINUOUS_PROGRAMS,
  followUpKey,
  nextProposal,
  planPrograms,
  programOfCorrelation,
  rotationKey,
  type PlannerInput,
  type ProgramCapability,
  type ProgramMission,
} from "./programs";
import { TEMPLATES } from "./templates";
import { PROGRAMS as STRATEGIC } from "../strategy/programs";

const NOW = Date.parse("2026-12-20T21:00:00Z");
const DAY = 86_400_000;

const input = (over: Partial<PlannerInput> = {}): PlannerInput => ({
  now: NOW,
  stop: null,
  live: true,
  capabilities: new Set<ProgramCapability>(["cloud_worker"]),
  openMissions: 0,
  maxOpenMissions: 3,
  missions: [],
  goals: new Map([["LS-004", { status: "active" }]]),
  ...over,
});
const decision = (i: PlannerInput, id: string) => planPrograms(i).find((d) => d.program === id)!;
const mission = (over: Partial<ProgramMission>): ProgramMission => ({
  code: "ATLAS-012",
  template: "CLOUD-001",
  state: "COMPLETED",
  mode: "live",
  budgetUsd: 0.5,
  createdAt: NOW - DAY,
  correlationId: rotationKey("operations-governance", "CLOUD-001", 7, NOW - DAY),
  ...over,
});

describe("continuous programs (ATLAS-CONT-001)", () => {
  it("defines the six programs on existing templates and strategic programs", () => {
    expect(CONTINUOUS_PROGRAMS.map((p) => p.name)).toEqual([
      "Operations & Governance",
      "Intelligence & Research",
      "Digital Manufacturing",
      "Marketing Studio",
      "Atlas Academy",
      "Engineering & Development",
    ]);
    for (const p of CONTINUOUS_PROGRAMS) {
      expect(STRATEGIC.some((s) => s.code === p.strategic)).toBe(true);
      expect(p.agents).toContain(p.lead);
      for (const r of p.rotation) expect(TEMPLATES[r.template], r.template).toBeDefined();
      for (const f of p.followUps) {
        expect(TEMPLATES[f.after]).toBeDefined();
        expect(TEMPLATES[f.next]).toBeDefined();
      }
      // A program either can run something or names exactly what it waits on.
      expect(p.rotation.length > 0 || !!p.waitingOn).toBe(true);
    }
  });

  it("proposes the weekly cloud review when the worker is online, and nothing else", () => {
    const ds = planPrograms(input());
    const p = nextProposal(ds)!;
    expect(p).toMatchObject({ program: "operations-governance", template: "CLOUD-001", mode: "live" });
    expect(p.correlationId).toBe(rotationKey("operations-governance", "CLOUD-001", 7, NOW));
    expect(ds.filter((d) => d.kind === "propose")).toHaveLength(1);
    // Programs that can't do real work yet say why instead of filling the slot with dry runs.
    for (const id of ["digital-manufacturing", "marketing-studio", "atlas-academy", "engineering-development"])
      expect(decision(input(), id).kind).toBe("paused");
    expect(decision(input(), "intelligence-research")).toMatchObject({ kind: "paused", reason: expect.stringMatching(/CrewAI runtime/) });
  });

  it("pauses everything on the emergency stop, without the worker, or with live missions off", () => {
    expect(nextProposal(planPrograms(input({ stop: "Khaneil stopped Atlas" })))).toBeNull();
    expect(decision(input({ stop: "x" }), "operations-governance")).toMatchObject({ kind: "paused", reason: "Emergency stop: x" });
    expect(decision(input({ capabilities: new Set() }), "operations-governance")).toMatchObject({ kind: "paused", reason: expect.stringMatching(/cloud worker online/) });
    expect(decision(input({ live: false }), "operations-governance")).toMatchObject({ kind: "paused", reason: expect.stringMatching(/ATLAS_MISSIONS_LIVE/) });
    expect(decision(input({ openMissions: 3 }), "operations-governance")).toMatchObject({ kind: "paused", reason: expect.stringMatching(/3 missions are open/) });
  });

  it("runs one mission at a time per program and keeps to the interval", () => {
    const open = mission({ state: "AWAITING_APPROVAL" });
    expect(decision(input({ missions: [open] }), "operations-governance")).toMatchObject({ kind: "wait", reason: expect.stringMatching(/awaiting approval/) });
    // Accepted yesterday, no crew runtime: the follow-up waits and the next review is six days out.
    const done = mission({});
    const d = decision(input({ missions: [done] }), "operations-governance");
    expect(d).toMatchObject({ kind: "paused", reason: expect.stringMatching(/Follow-up OPS-CREW-001 after ATLAS-012 waits: Needs the CrewAI runtime/) });
    // A failed or cancelled review never triggers the follow-up.
    const failed = mission({ state: "FAILED" });
    expect(decision(input({ missions: [failed] }), "operations-governance")).toMatchObject({ kind: "wait", reason: expect.stringMatching(/Next mission due/) });
  });

  it("files a justified follow-up once, then returns to the rotation", () => {
    const caps = new Set<ProgramCapability>(["cloud_worker", "crew_runtime"]);
    const done = mission({});
    const p = nextProposal(planPrograms(input({ capabilities: caps, missions: [done] })))!;
    expect(p).toMatchObject({ program: "operations-governance", template: "OPS-CREW-001", followUpOf: "ATLAS-012", correlationId: followUpKey("operations-governance", "ATLAS-012", "OPS-CREW-001") });
    expect(p.reason).toMatch(/blockers/);
    const filed = mission({ code: "ATLAS-013", template: "OPS-CREW-001", state: "COMPLETED", correlationId: p.correlationId, createdAt: NOW - DAY / 2 });
    const after = decision(input({ capabilities: caps, missions: [done, filed] }), "operations-governance");
    expect(after.kind).toBe("wait");
    // Seven days after the first review the rotation proposes the next one.
    const later = nextProposal(planPrograms(input({ capabilities: caps, missions: [done, filed], now: NOW + 7 * DAY })))!;
    expect(later).toMatchObject({ program: "operations-governance", template: "CLOUD-001" });
  });

  it("holds each program to its 7-day budget", () => {
    const caps = new Set<ProgramCapability>(["cloud_worker", "crew_runtime"]);
    // $1 a week: a $0.50 review and a $0.50 crew plan fill it, so a second follow-up in the week waits.
    const a = mission({ code: "ATLAS-012", budgetUsd: 0.5 });
    const b = mission({ code: "ATLAS-013", template: "OPS-CREW-001", budgetUsd: 0.5, state: "COMPLETED", correlationId: followUpKey("operations-governance", "ATLAS-012", "OPS-CREW-001") });
    const c = mission({ code: "ATLAS-014", budgetUsd: 0.5, createdAt: NOW - DAY / 4, correlationId: rotationKey("operations-governance", "CLOUD-001", 7, NOW - 8 * DAY) });
    const d = decision(input({ capabilities: caps, missions: [a, b, c] }), "operations-governance");
    expect(d).toMatchObject({ kind: "paused", reason: expect.stringMatching(/\$0\.00 of its \$1\.00 left/) });
  });

  it("reads which program filed a mission from its correlation id only", () => {
    expect(programOfCorrelation(rotationKey("intelligence-research", "PRODUCT-INTEL-001", 7, NOW))).toBe("intelligence-research");
    expect(programOfCorrelation("mission-abc123")).toBeNull();
    expect(programOfCorrelation("program-unknown-x")).toBeNull();
    expect(rotationKey("operations-governance", "CLOUD-001", 7, NOW)).toBe(rotationKey("operations-governance", "CLOUD-001", 7, NOW + 1000));
    for (const p of CONTINUOUS_PROGRAMS) expect(rotationKey(p.id, "PRODUCT-INTEL-001", 14, NOW).length).toBeLessThanOrEqual(120);
  });
});
