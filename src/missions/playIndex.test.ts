import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { HANDOFF_INDEX, handoffIndexOf, PLAY_INDEX, playIndexOf, playRefOf } from "./playIndex";

const FILE = new URL("./playIndex.data.ts", import.meta.url);
const HANDOFF_FILE = new URL("./handoffIndex.data.ts", import.meta.url);

describe("PLAY_INDEX (run attribution copy for the site)", () => {
  const fresh = playIndexOf(catalog.agents);

  it("matches the catalog mission contracts", () => {
    if (process.env.UPDATE_PLAY_INDEX) {
      const src = readFileSync(FILE, "utf8");
      const body = Object.entries(fresh)
        .map(([k, v]) => `  ${JSON.stringify(k)}: { agentId: ${JSON.stringify(v.agentId)}, play: ${JSON.stringify(v.play)}, kind: ${JSON.stringify(v.kind)}, goal: ${JSON.stringify(v.goal)} },`)
        .join("\n");
      writeFileSync(FILE, src.replace(/= \{\n[\s\S]*\n\};\n$/, `= {\n${body}\n};\n`));
      return;
    }
    expect(PLAY_INDEX, "run UPDATE_PLAY_INDEX=1 npx vitest run src/missions/playIndex.test.ts").toEqual(fresh);
  });

  it("attributes a run to one play and, when a strategic play serves one goal, to that goal", () => {
    expect(PLAY_INDEX["career-execution"]).toEqual({ agentId: "career-studio-lead", play: "application-prep", kind: "strategic", goal: "LS-001" });
    // Routine work keeps its play but credits no goal (Khaneil, 2026-12-11): reminders, CI, pings, ticks.
    expect(PLAY_INDEX["benjaire-flow-reminders"]).toEqual({ agentId: "benjaire-inquiry-manager", play: "reply-reminders", kind: "standing", goal: null });
    for (const id of ["atlas-ci", "hub-ci", "nina-website-reliability", "atlas-executive", "agent-self-reports", "github-merge-flow"]) expect(PLAY_INDEX[id]?.goal, id).toBeNull();
    expect(PLAY_INDEX["nina-weekly-report"]?.goal).toBeNull(); // serves LS-007 and LS-001: no guess
    expect(PLAY_INDEX["atlas-executive"]?.agentId).toBe("atlas-executive"); // its own contract, not Yusuf's
    expect(playRefOf(PLAY_INDEX["career-execution"])).toBe("play:career-studio-lead/application-prep");
  });
});

describe("HANDOFF_INDEX (handoff copy for the site)", () => {
  const fresh = handoffIndexOf(catalog.agents);

  it("matches the catalog mission contracts", () => {
    if (process.env.UPDATE_PLAY_INDEX) {
      const src = readFileSync(HANDOFF_FILE, "utf8");
      const body = Object.entries(fresh)
        .map(([k, v]) => `  ${JSON.stringify(k)}: [\n${v.map((t) => `    { agentId: ${JSON.stringify(t.agentId)}, play: ${JSON.stringify(t.play)}, title: ${JSON.stringify(t.title)}, goal: ${JSON.stringify(t.goal)} },`).join("\n")}\n  ],`)
        .join("\n");
      writeFileSync(HANDOFF_FILE, src.replace(/= \{\n[\s\S]*\};\n$/, `= {\n${body}\n};\n`));
      return;
    }
    expect(HANDOFF_INDEX, "run UPDATE_PLAY_INDEX=1 npx vitest run src/missions/playIndex.test.ts").toEqual(fresh);
  });

  it("hands Grace's qualified roles to her applications and to Elijah's learning plan", () => {
    expect(HANDOFF_INDEX["career-studio-lead/role-qualification"]?.map((t) => `${t.agentId}/${t.play}`)).toEqual([
      "career-studio-lead/application-prep",
      "development-hub-lead/learning-plan",
    ]);
    expect(HANDOFF_INDEX["market-research/price-facts"]?.[0]).toMatchObject({ agentId: "benjaire-product-lab", play: "competitor-research" });
  });
});
