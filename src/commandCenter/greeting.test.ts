import { describe, expect, it } from "vitest";
import { greeting } from "./greeting";

const ny = (iso: string) => greeting(new Date(iso), "America/New_York");

describe("greeting", () => {
  it("follows the hour in New York, not UTC", () => {
    expect(ny("2026-12-21T09:40:00Z")).toBe("Good morning"); // 4:40 AM in New York
    expect(ny("2026-12-21T16:59:00Z")).toBe("Good morning"); // 11:59 AM
    expect(ny("2026-12-21T17:00:00Z")).toBe("Good afternoon"); // noon
    expect(ny("2026-12-21T23:00:00Z")).toBe("Good evening"); // 6 PM
    expect(ny("2026-12-22T04:30:00Z")).toBe("Good evening"); // 11:30 PM
  });
});
