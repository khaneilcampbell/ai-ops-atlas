import { describe, expect, it } from "vitest";
import { dataKeysOf, type DataEnv } from "./api";
import { parseKeys } from "./policy";

// One Cloudflare secret per agent key (ATLAS_KEY_<ID>), so adding a key never means retyping the others.
describe("per-agent key secrets", () => {
  const K = (c: string) => c.repeat(40);
  it("reads ATLAS_KEY_<ID> next to ATLAS_DATA_KEYS and the self-reports key", () => {
    const env = { ATLAS_DATA_KEYS: `task-writer:${K("t")}`, ATLAS_SELF_REPORTS_KEY: K("s"), ATLAS_KEY_BUSINESS_COUNTS: ` ${K("b")}\n`, ATLAS_KEY_OUTCOME_EVALUATOR: K("o") } as DataEnv;
    expect(parseKeys(dataKeysOf(env)).map((k) => k.id).sort()).toEqual(["business-counts", "outcome-evaluator", "self-reports", "task-writer"]);
    expect(parseKeys(dataKeysOf(env)).find((k) => k.id === "business-counts")?.key).toBe(K("b"));
  });
  it("ignores ids that aren't in the policy, short keys and odd names", () => {
    const env = { ATLAS_KEY_SOMEONE: K("x"), ATLAS_KEY_LEILA: "short", "ATLAS_KEY_nina": K("n"), ATLAS_KEY_: K("z") } as unknown as DataEnv;
    expect(parseKeys(dataKeysOf(env))).toEqual([]);
  });
});
