import { describe, expect, it } from "vitest";
import { DbUnavailable, JSON_TYPE, REQUEST_TIMEOUT_MS, TICK_TIMEOUT_MS, withTimeout } from "./db";

// The site's driver (postgres.js) serializes every jsonb parameter. Callers already send JSON text,
// so a second JSON.stringify stored "[]" as a JSON string and broke array checks on missions.
describe("jsonb parameters", () => {
  it("sends JSON text as it is, so an array stays an array", () => {
    expect(JSON_TYPE.serialize(JSON.stringify(["a", "b"]))).toBe('["a","b"]');
    expect(JSON_TYPE.serialize("{}")).toBe("{}");
  });
  it("stringifies other values once", () => {
    expect(JSON_TYPE.serialize(["a"])).toBe('["a"]');
    expect(JSON_TYPE.serialize({ a: 1 })).toBe('{"a":1}');
  });
  it("covers json and jsonb results and parses them", () => {
    expect(JSON_TYPE.from).toEqual([114, 3802]);
    expect(JSON_TYPE.parse('["x"]')).toEqual(["x"]);
  });
});

describe("time limits", () => {
  it("gives the mission tick longer than a normal request, but less than the heartbeat waits", () => {
    expect(TICK_TIMEOUT_MS).toBeGreaterThan(REQUEST_TIMEOUT_MS);
    expect(TICK_TIMEOUT_MS).toBeLessThan(30_000);
  });

  it("stops waiting at the limit it is given", async () => {
    const slow = new Promise((r) => setTimeout(() => r("late"), 50));
    await expect(withTimeout(slow, 10)).rejects.toBeInstanceOf(DbUnavailable);
    await expect(withTimeout(Promise.resolve("ok"), 10)).resolves.toBe("ok");
  });
});
