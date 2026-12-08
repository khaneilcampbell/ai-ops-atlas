import { describe, expect, it } from "vitest";
import { NINA_AGENT_ID, NINA_KEY_ID } from "../../src/nina/knowledge";
import { AGENT_POLICIES, canReadMemory, canWriteMemory } from "./policy";

describe("Nina's data key", () => {
  it("is least privilege and runs for her catalog entry", () => {
    const p = AGENT_POLICIES[NINA_KEY_ID];
    expect(p).toMatchObject({ catalogId: NINA_AGENT_ID, memory: "write" });
    expect(p.areas).toEqual(["projects", "career"]);
    expect(p.write).toEqual([]);
    expect(p.documents).not.toContain("restricted");
    const actor = { kind: "agent" as const, id: NINA_KEY_ID, name: p.name, policy: p };
    expect(canReadMemory(actor) && canWriteMemory(actor)).toBe(true);
  });
});
