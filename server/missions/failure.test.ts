import { describe, expect, it } from "vitest";
import { failure } from "./api";

// What the site says when the decision tables can't be used: missing tables and missing grants are
// different fixes, so the message must not mix them up (Dec 13: a missing grant read as "not applied").
describe("failure() for decision tables", () => {
  it("names the missing grant when the site's login is refused", async () => {
    const r = failure(new Error("permission denied for table decision_events"));
    expect(r.status).toBe(503);
    expect(((await r.json()) as { message: string }).message).toMatch(/database login can't use/);
  });
  it("still says the tables are missing when they are", async () => {
    const r = failure(new Error('relation "atlas.decision_events" does not exist'));
    expect(((await r.json()) as { message: string }).message).toMatch(/aren't in the database yet/);
  });
});
