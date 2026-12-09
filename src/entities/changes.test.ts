import { afterEach, describe, expect, it, vi } from "vitest";
import { announceChange, onChange, resetChangesForTest } from "./changes";

afterEach(resetChangesForTest);

describe("change notices (AGDC-001)", () => {
  it("calls only listeners for the kinds that changed", () => {
    const missions = vi.fn();
    const memory = vi.fn();
    onChange(["mission", "task"], missions);
    onChange(["memory"], memory);
    announceChange(["task"]);
    expect(missions).toHaveBeenCalledTimes(1);
    expect(memory).not.toHaveBeenCalled();
  });

  it("stops after unsubscribe and ignores an empty notice", () => {
    const fn = vi.fn();
    const stop = onChange(["goal"], fn);
    announceChange([]);
    stop();
    announceChange(["goal"]);
    expect(fn).not.toHaveBeenCalled();
  });

  it("reaches other Atlas windows and hears theirs, kinds only", async () => {
    const fn = vi.fn();
    onChange(["approval"], fn);
    const other = new BroadcastChannel("atlas:changes");
    const heard: unknown[] = [];
    other.onmessage = (e) => heard.push(e.data);
    announceChange(["memory"]);
    other.postMessage({ kinds: ["approval"] });
    other.postMessage({ kinds: [42] });
    await vi.waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(heard).toEqual([{ kinds: ["memory"] }]));
    other.close();
  });
});
