import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSite, siteFailure, SITE_TIMEOUT_MESSAGE } from "./http";

afterEach(() => vi.unstubAllGlobals());

describe("reads from the Atlas site", () => {
  it("sends the Access cookie and a time limit, keeping the caller's options", async () => {
    const seen: RequestInit[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => (seen.push(init), new Response("{}")));
    await fetchSite("/api/n8n", { cache: "no-store" });
    expect(seen[0].credentials).toBe("same-origin");
    expect(seen[0].cache).toBe("no-store");
    expect(seen[0].signal).toBeInstanceOf(AbortSignal);
  });

  it("gives up with a plain sentence when the site doesn't answer in time", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    await expect(fetchSite("/api/events")).rejects.toThrow(SITE_TIMEOUT_MESSAGE);
  });

  it("passes other network errors through unchanged", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(fetchSite("/api/events")).rejects.toThrow("Failed to fetch");
  });

  it("explains a refusal with the site's message, or its status when there is none", async () => {
    expect(await siteFailure(new Response(JSON.stringify({ message: "Not signed in." }), { status: 401 }))).toBe("Not signed in.");
    expect(await siteFailure(new Response("<html>", { status: 502 }))).toBe("The site answered 502.");
    expect(await siteFailure(new Response(JSON.stringify({ message: "" }), { status: 500 }))).toBe("The site answered 500.");
  });
});
