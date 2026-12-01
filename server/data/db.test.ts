import { describe, expect, it } from "vitest";
import { JSON_TYPE } from "./db";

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
