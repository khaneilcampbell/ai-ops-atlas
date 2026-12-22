import { afterEach, describe, expect, it } from "vitest";
import { askRequest, closeMissionControl, openMissionControl, resetAskRequest, toggleMissionControl } from "./askRequest";

afterEach(() => resetAskRequest());

describe("ask request", () => {
  it("opens with the typed words, tidied, and closes without them", () => {
    openMissionControl("  Get 3 listings\n live  ");
    expect(askRequest()).toMatchObject({ open: true, text: "Get 3 listings live" });
    closeMissionControl();
    expect(askRequest()).toMatchObject({ open: false, text: null });
  });

  it("counts every request, so the same words plan twice", () => {
    openMissionControl("same");
    const first = askRequest().seq;
    openMissionControl("same");
    expect(askRequest().seq).toBe(first + 1);
  });

  it("toggles like ⌘⇧K, with no words", () => {
    toggleMissionControl();
    expect(askRequest()).toMatchObject({ open: true, text: null });
    toggleMissionControl();
    expect(askRequest().open).toBe(false);
  });

  it("treats blank words as just opening", () => {
    openMissionControl("   ");
    expect(askRequest()).toMatchObject({ open: true, text: null });
  });
});
