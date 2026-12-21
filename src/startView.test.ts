import { describe, expect, it } from "vitest";
import { startView } from "./state";

describe("startView", () => {
  it("opens Mission Control by default and for anything unknown", () => {
    expect(startView("mission")).toBe("overview");
    expect(startView(undefined)).toBe("overview");
    expect(startView("career-studio")).toBe("overview");
  });
  it("opens the map only when Settings asks for it", () => {
    expect(startView("map")).toBe("map");
  });
});
