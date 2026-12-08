import { describe, expect, it, vi } from "vitest";

// Tests run without a browser: a plain in-memory local storage stands in for it.
const data = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => void data.set(key, value),
  removeItem: (key: string) => void data.delete(key),
  clear: () => data.clear(),
});

const { clearFreeTime, requestFreeTime } = await import("./freeTime");
const saved = () => JSON.parse(data.get("atlas:routine-free-time") ?? "{}") as Record<string, { kind: string }>;

describe("free time requests", () => {
  it("Back to its day drops only that agent's request", () => {
    const now = Date.now();
    requestFreeTime(["a", "b"], "cafe", now);
    expect(Object.keys(saved()).sort()).toEqual(["a", "b"]);
    clearFreeTime(["a"], now);
    expect(Object.keys(saved())).toEqual(["b"]);
    expect(saved().b.kind).toBe("cafe");
  });
});

describe("city life settings storage", () => {
  it("saves under the documented device key", async () => {
    const { setCityLife } = await import("../lifestyle/citySettings");
    setCityLife({ pace: "busy" });
    expect(JSON.parse(data.get("atlas:city-life")!)).toEqual({ pace: "busy", calm: false });
  });
});
