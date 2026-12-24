import { describe, expect, it } from "vitest";
import { headerStatus } from "./headerStatus";

describe("headerStatus", () => {
  it("is green when CI, sync and live are fine, and off or connecting is not a problem", () => {
    expect(headerStatus({ ciFailing: 0, syncFailing: 0, live: "live" })).toEqual({ level: "good", count: 0, label: "All good" });
    expect(headerStatus({ ciFailing: 0, syncFailing: 0, live: "off" }).level).toBe("good");
    expect(headerStatus({ ciFailing: 0, syncFailing: 0, live: "connecting" }).level).toBe("good");
  });
  it("is amber for a paused feed or a failed sync", () => {
    expect(headerStatus({ ciFailing: 0, syncFailing: 0, live: "error" })).toEqual({ level: "warn", count: 1, label: "1 system issue" });
    expect(headerStatus({ ciFailing: 0, syncFailing: 3, live: "live" }).level).toBe("warn");
  });
  it("is red when CI fails, whatever else is amber, and counts each problem once", () => {
    expect(headerStatus({ ciFailing: 2, syncFailing: 1, live: "error" })).toEqual({ level: "bad", count: 3, label: "3 system issues" });
  });
});
