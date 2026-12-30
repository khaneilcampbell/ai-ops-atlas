import { describe, expect, it } from "vitest";
import { addBatch, batchOf, linkFields, MAX_BATCHES, parseBatches, validLink, type KnowledgeBatch } from "./knowledgeBatch";

const ID = "0b9c8f5e-1d2a-4c3b-9e8f-7a6b5c4d3e2f";
const b = (n: number, ids = [ID]): KnowledgeBatch => ({ id: `b-${n}`, at: "2026-12-26T12:00:00Z", ids, agents: ["market-research"], link: { kind: "mission", code: "ATLAS-008" } });

describe("knowledge batches (device only)", () => {
  it("keeps only well-formed batches, ids, agents and links", () => {
    expect(parseBatches(null)).toEqual([]);
    expect(parseBatches([{ id: "x", at: "nope", ids: [ID] }, { id: "y", at: "2026-12-26", ids: ["not-a-uuid"] }])).toEqual([]);
    const [one] = parseBatches([{ id: "z", at: "2026-12-26", ids: [ID.toUpperCase(), ID], agents: ["Bad Agent", "market-research"], link: { kind: "mission", code: "drop table" } }]);
    expect(one).toEqual({ id: "z", at: "2026-12-26", ids: [ID], agents: ["market-research"], link: null });
  });
  it("adds newest first, replaces the same id, and keeps at most MAX_BATCHES", () => {
    let list: KnowledgeBatch[] = [];
    for (let i = 0; i < MAX_BATCHES + 5; i++) list = addBatch(list, b(i));
    expect(list).toHaveLength(MAX_BATCHES);
    expect(list[0].id).toBe(`b-${MAX_BATCHES + 4}`);
    expect(addBatch(list, b(MAX_BATCHES + 4)).filter((x) => x.id === `b-${MAX_BATCHES + 4}`)).toHaveLength(1);
  });
  it("finds a candidate's batch and turns a link into decide fields", () => {
    expect(batchOf([b(1)], ID.toUpperCase())?.id).toBe("b-1");
    expect(batchOf([b(1)], "0b9c8f5e-1d2a-4c3b-9e8f-000000000000")).toBeNull();
    expect(linkFields({ kind: "mission", code: "ATLAS-008" })).toEqual({ missions: ["ATLAS-008"] });
    expect(linkFields({ kind: "objective", code: "BJR-001" })).toEqual({ objectives: ["BJR-001"] });
    expect(linkFields(null)).toEqual({});
    expect(validLink({ kind: "objective", code: "ATLAS-008" })).toBeNull();
  });
});
