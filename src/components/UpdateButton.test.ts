import { describe, expect, it, vi } from "vitest";
import { quitAfterUpdate, updateLabel } from "./UpdateButton";

describe("updateLabel", () => {
  it("offers the update until it is pressed", () => {
    expect(updateLabel({ busy: false })).toBe("Update available");
  });

  it("shows download progress, then that Atlas is closing", () => {
    expect(updateLabel({ busy: true })).toBe("Updating…");
    expect(updateLabel({ busy: true, pct: 42 })).toBe("Updating… 42%");
    expect(updateLabel({ busy: true, pct: 100 })).toBe("Updated, closing…");
  });

  it("offers a retry after a failure", () => {
    expect(updateLabel({ busy: false, error: "offline" })).toBe("Update failed, retry");
  });
});

// Khaneil's rule (2026-12-21): after an update Atlas stays closed and is opened by hand.
describe("quitAfterUpdate", () => {
  it("only quits: it hands the keys to the new build without opening it, then exits", async () => {
    const exit = vi.fn(async () => undefined);
    const quit = vi.fn(async () => undefined);
    await quitAfterUpdate(exit, quit);
    expect(quit).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("still quits when handing the keys over fails", async () => {
    const exit = vi.fn(async () => undefined);
    await quitAfterUpdate(exit, async () => {
      throw new Error("no command");
    });
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("the button no longer calls the relaunch path", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("./UpdateButton.tsx", import.meta.url), "utf8");
    expect(src).not.toMatch(/update_relaunch|relaunch\(|restart\(/);
  });
});
