import { describe, expect, it } from "vitest";
import { answersOf, basisOf, feedRow, stepsOf } from "./center";
import { emptyState, processEvent } from "./engine";
import { FIXTURE_GOAL, FIXTURE_KNOWLEDGE, FIXTURE_MEETUP, FIXTURE_NOW, FIXTURE_PEOPLE } from "./fixtures";
import { DEFAULT_POLICY, effectivePolicy } from "./policy";

const people = new Map(FIXTURE_PEOPLE.map((p) => [p.id, p]));
const run = () => processEvent(emptyState("2026-12-05"), FIXTURE_MEETUP, { participants: people, knowledge: FIXTURE_KNOWLEDGE, goals: [FIXTURE_GOAL], policy: effectivePolicy(DEFAULT_POLICY), now: FIXTURE_NOW, day: "2026-12-05", localHour: 10 });

describe("Social intelligence section model", () => {
  it("three plain answers say what is on, what happened and what it cost, from recorded sessions", async () => {
    const { state } = await run();
    const a = answersOf({ policy: effectivePolicy(DEFAULT_POLICY), localHour: 10, live: state, timetableLoaded: true, people });
    expect(a.map((x) => x.title)).toEqual(["Passive", "1 encounter", "$0.00"]);
    expect(answersOf({ policy: effectivePolicy(DEFAULT_POLICY), localHour: 23, live: emptyState("d"), timetableLoaded: false, people }).map((x) => x.title)).toEqual(["Passive", "Not loaded", "$0.00"]);
    expect(answersOf({ policy: { ...DEFAULT_POLICY, paused: true }, localHour: 10, live: emptyState("d"), timetableLoaded: true, people })[0]).toMatchObject({ title: "Paused", urgent: true });
  });
  it("labels each session simulated, deterministic or model-generated, and lists sources", async () => {
    const { state, session } = await run();
    expect(basisOf(session!)).toBe("deterministic");
    const row = feedRow(session!, people, () => FIXTURE_GOAL.title);
    expect(row.fixture).toBe(true);
    expect(row.sources).toContain("https://github.com/khaneilcampbell/ai-ops-atlas/blob/main/docs/ARCHITECTURE.md");
    expect(stepsOf(session!, state, people).map((s) => s.title)).toEqual(["Meetup noticed", "Worth a session?", "Knowledge shared", "Opportunity found", "Task proposed"]);
    expect(state.opportunities[0].score.total).toBe(0.86);
  });
});
