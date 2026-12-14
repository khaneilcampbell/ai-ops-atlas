import { afterEach, describe, expect, it, vi } from "vitest";
import { announceChange, resetChangesForTest } from "../entities/changes";
import { missionsSnapshot, refreshMissions, resetMissionsForTest, watchMissions } from "./client";

vi.mock("../lib/env", () => ({ isHostedWeb: () => true, isTauri: () => false }));

const overview = (n: number) => new Response(JSON.stringify({ missions: Array.from({ length: n }, (_, i) => ({ id: `m${i}` })), live: false, emergencyStop: false }), { status: 200 });

afterEach(() => {
  resetMissionsForTest();
  resetChangesForTest();
  vi.useRealTimers();
});

describe("shared missions store (AGDC-001)", () => {
  it("every screen shares one read", async () => {
    const fetcher = vi.fn(async () => overview(1));
    const stopA = watchMissions(fetcher, false);
    const stopB = watchMissions(fetcher, false);
    await vi.waitFor(() => expect(missionsSnapshot().state).toBe("ready"));
    expect(fetcher).toHaveBeenCalledTimes(1);
    // Two refreshes while idle: the first reads, the second asks for one read after it, not two at once.
    await Promise.all([refreshMissions(fetcher), refreshMissions(fetcher)]);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    await new Promise((r) => setTimeout(r, 10));
    expect(fetcher).toHaveBeenCalledTimes(3);
    stopA();
    stopB();
  });

  it("reads again when a mission, objective or goal changes, and stops when the last screen closes", async () => {
    let n = 0;
    const fetcher = vi.fn(async () => overview(++n));
    const stop = watchMissions(fetcher, false);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    announceChange(["approval"]);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    announceChange(["memory"]);
    announceChange(["goal"]);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    await vi.waitFor(() => {
      const s = missionsSnapshot();
      expect(s.state === "ready" && s.value.missions.length).toBe(3);
    });
    stop();
    announceChange(["mission"]);
    await new Promise((r) => setTimeout(r, 10));
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("polls only on the hosted page, and only while someone watches", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async () => overview(0));
    const stop = watchMissions(fetcher, true);
    await vi.advanceTimersByTimeAsync(60_000 * 3 + 10);
    const calls = fetcher.mock.calls.length;
    expect(calls).toBeGreaterThan(1);
    stop();
    await vi.advanceTimersByTimeAsync(60_000 * 3);
    expect(fetcher).toHaveBeenCalledTimes(calls);
  });

  it("a successful mission action announces the change", async () => {
    const { missionAction } = await import("./client");
    const fetcher = vi.fn(async () => overview(0));
    const stop = watchMissions(fetcher, false);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    await missionAction("m1", "start", vi.fn(async () => new Response(JSON.stringify({ message: "Started." }), { status: 200 })));
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    await missionAction("m1", "start", vi.fn(async () => new Response(JSON.stringify({ message: "No." }), { status: 409 })));
    await new Promise((r) => setTimeout(r, 10));
    expect(fetcher).toHaveBeenCalledTimes(2);
    stop();
  });
});
