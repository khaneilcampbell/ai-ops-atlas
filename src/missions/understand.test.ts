import { describe, expect, it } from "vitest";
import { planMission, validateMissionRequest } from "./planner";
import { focusFor, MEANINGS, PLANNABLE_WORK, understand, WORK_PHRASE } from "./understand";
import { workKind } from "./departments";

const NOW = Date.parse("2026-12-22T09:00:00Z");
const plan = (objective: string) => {
  const r = validateMissionRequest({ objective, mode: "dry_run" }, NOW);
  if (!r.ok) throw new Error(r.problems.join(" "));
  return planMission(r.value);
};
const works = (objective: string) => {
  const p = plan(objective);
  return p.ok ? p.value.plan.tasks.map((t) => t.work) : [];
};

describe("plain-word understanding", () => {
  it("has the planner's own words for every work kind it can reach", () => {
    expect(Object.keys(WORK_PHRASE).sort()).toEqual([...PLANNABLE_WORK].sort());
    for (const [w, phrase] of Object.entries(WORK_PHRASE)) expect(workKind(w)!.signals.test(phrase), `${w}: "${phrase}"`).toBe(true);
  });

  it("only names work the planner keeps on its own", () => {
    for (const m of MEANINGS) for (const w of m.work) expect(works(`Please handle this request (${focusFor([w])})`), `${m.id} -> ${w}`).toContain(w);
  });

  it("reads 'test all agents connectivity' as a health check (Khaneil's Dec 22 example)", () => {
    expect(plan("Test all agents connectivity").ok).toBe(false);
    const u = understand("Test all agents connectivity");
    expect(u).toMatchObject({ work: ["monitor.health"], confident: true });
    expect(works(`Test all agents connectivity (${focusFor(u.work)})`)).toContain("monitor.health");
  });

  it.each([
    ["Are my n8n workflows still working?", "monitor.health"],
    ["Who else sells night scene prints online", "research.competitors"],
    ["What do buyers want in a desk lamp", "requirements.customer"],
    ["How much should I charge for the new prints", "commercial.pricing"],
    ["Promote the Aire District collection on Instagram", "commercial.launch_materials"],
    ["Make sure nobody can see my passwords", "review.access"],
    ["How are the Etsy orders doing this month", "commercial.metrics"],
    ["Help me get my first customers for Benjaire", "commercial.strategy"],
  ])("reads %j", (text, work) => {
    const u = understand(text);
    expect(u.confident).toBe(true);
    expect(u.work).toContain(work);
  });

  it("guesses from work names when no everyday word matches, without claiming confidence", () => {
    const u = understand("your recommendation on this one");
    expect(u.confident).toBe(false);
    expect(u.work).toContain("commercial.pricing");
  });

  it("finds nothing in words that mean nothing to Atlas", () => {
    expect(understand("zzz qqq")).toEqual({ work: [], reads: [], confident: false });
  });

  it("keeps a vague request to a small plan", () => {
    expect(understand("test the app, compare rivals, promote it, how much to charge, grow it").work.length).toBeLessThanOrEqual(3);
  });
});
