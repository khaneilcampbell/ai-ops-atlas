import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { loaderCode } from "./build-n8n.mjs";

// Runs the workflow's Load Agents Code node against the catalog in this checkout, with GitHub
// stood in by local files. Nothing leaves the process.
const root = new URL("../../", import.meta.url);
const local = (p) => readFileSync(new URL(p, root), "utf8");
const catalogFiles = readdirSync(new URL("catalog/", root)).filter((f) => /\.ya?ml$/.test(f)).map((f) => "catalog/" + f).sort();
const yamlSlots = Object.fromEntries([...local("catalog/workspace/self-reports.yaml").matchAll(/^\s{4}([\w-]+):\s*["']?(\d{2}:\d{2})["']?\s*$/gm)].map((m) => [m[1], m[2]]));

// The map inventory as it was on 2026-12-01: Atlas Command Center's source names two files and
// benjaire-com.yaml is not listed at all. That is what made ten agents drop out.
const INVENTORY = JSON.stringify({ buildings: [
  { id: "project:ai-ops-atlas", source: "catalog/ai-ops-atlas.yaml · src/views/map3d/commandCenterMove.ts" },
  { id: "project:benjaire-site", source: "src/views/map3d/businessHqPlan.ts CLEARED_FOR_BOH" },
  ...["khaneilcampbell-com", "khaneilcampbell-profile", "multi-agent-commerce-pipeline", "project-intelligence-hub", "splunk-bruteforce-detection-lab"].map((p) => ({ id: "project:" + p, source: "catalog/" + p + ".yaml" })),
] });

function runAt(hhmm, { mode = "trigger", listing = "fail", overrides = {}, ran = [] } = {}) {
  const [hour, minute] = hhmm.split(":").map(Number);
  const zoned = { hour, minute, toFormat: (f) => (f === "HH:mm" ? hhmm : "Mon 30 Nov 2026, " + hhmm), toUTC: () => ({ toISO: () => "2026-11-30T00:00:00.000Z" }) };
  const DateTime = { now: () => ({ setZone: () => zoned }) };
  const httpRequest = async ({ url, encoding }) => {
    if (encoding === "arraybuffer") {
      const p = url.match(/\/main\/(ops\/self-reports\/portraits\/[\w-]+\.jpg)$/);
      if (!p) throw new Error("unexpected binary url " + url);
      return readFileSync(new URL(p[1], root));
    }
    if (url.startsWith("https://api.github.com/")) {
      if (listing === "fail") throw new Error("403 rate limit");
      return catalogFiles.map((path) => ({ type: "file", path }));
    }
    const m = url.match(/^https:\/\/raw\.githubusercontent\.com\/khaneilcampbell\/ai-ops-atlas\/([\w-]+)\/(.+)$/);
    if (!m) throw new Error("unexpected url " + url);
    const [, branch, path] = m;
    if (path in overrides) { if (overrides[path] === null) throw new Error("404"); return overrides[path]; }
    if (branch === "atlas-inventory") return INVENTORY;
    return local(path);
  };
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const fn = new AsyncFunction("$", "$execution", "DateTime", loaderCode());
  return fn.call({ helpers: { httpRequest } }, (name) => ({ isExecuted: mode === "manual" || ran.includes(name) }), { mode }, DateTime).then((items) => items.map((i) => i.json));
}

describe("Load Agents (n8n Code node)", () => {
  it("keeps its saved times and files in step with the repo", () => {
    const src = loaderCode();
    expect(JSON.parse(src.match(/const FALLBACK_SLOTS = (\{.*\});/)[1])).toEqual(yamlSlots);
    expect(JSON.parse(src.match(/const FALLBACK_FILES = (\[.*\]);/)[1])).toEqual(catalogFiles);
  });
  it("finds every agent with a report time, even when the inventory and the GitHub listing miss files", async () => {
    const [out] = await runAt("12:00", { mode: "manual" });
    expect(out.due.sort()).toEqual(Object.keys(yamlSlots).sort());
    for (const a of out.agents) if (yamlSlots[a.id]) expect(a.slot).toBe(yamlSlots[a.id]);
  });
  const lastTime = Object.values(yamlSlots).sort().at(-1);
  it.each(Object.entries(yamlSlots).filter(([, t]) => t !== lastTime))("a scheduled run at %s's time reports it", async (id, time) => {
    const [out] = await runAt(time);
    expect(out.due).toEqual([id]);
  });
  it("the one daily scheduled run (at the last time) reports every agent", async () => {
    const [out] = await runAt(lastTime);
    expect(out.isManual).toBe(false);
    expect(out.due.sort()).toEqual(Object.keys(yamlSlots).sort());
  });
  it("the last time of the day rebuilds the Library files", async () => {
    const last = Object.values(yamlSlots).sort().at(-1);
    expect((await runAt(last))[0].fullRebuild).toBe(true);
    expect((await runAt(Object.values(yamlSlots).sort()[0]))[0].fullRebuild).toBe(false);
  });
  it("Run now from Atlas (signed Atlas Start) reports on every agent, like a hand run", async () => {
    const [r] = await runAt("03:00", { mode: "webhook", ran: ["Atlas Start"] });
    expect(r.isManual).toBe(true);
    expect(r.due.length).toBe(Object.keys(yamlSlots).length);
  });
  it("a run with no report time stops quietly instead of failing", async () => {
    expect(await runAt("03:00")).toEqual([]);
  });
  it("a report time whose agent left the catalog fails and names it", async () => {
    const y = local("catalog/workspace/self-reports.yaml").replace(/^(\s{4})github-profile-manager:/m, "$1ghost-agent:");
    await expect(runAt("08:30", { overrides: { "catalog/workspace/self-reports.yaml": y } })).rejects.toThrow(/belongs to ghost-agent \(08:30\)/);
  });
  it("reads each agent's registry details, its team and its picture for the work reports", async () => {
    const [out] = await runAt("12:00", { mode: "manual" });
    const nina = out.agents.find((a) => a.id === "site-builder");
    expect(nina).toMatchObject({ name: "Nina Petrova", title: expect.stringMatching(/\w/), purpose: expect.stringMatching(/pull requests/) });
    expect(nina.deps).toEqual(expect.arrayContaining(["site-ci", "security-check"]));
    expect(nina.tasks.length).toBeGreaterThan(0);
    expect(Buffer.from(nina.portrait, "base64").subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(out.teams.map((t) => t.name)).toHaveLength(7);
    // A single-quoted list item keeps its commas and its doubled quote reads as one.
    expect(out.agents.find((a) => a.id === "benjaire-product-lab").outputs).toContain("Product Opportunity Brief from the Command Center's Product Discovery mission (draft, waits for Khaneil's approval)");
    expect(out.teams.find((t) => t.agents.includes("site-builder")).name).toBe("Personal & Career");
    // Skills (essentialRoles.ts EssentialRole.skills) come with their team, so the lead's report counts them as its own work.
    const { SKILL_OF } = await import("../../src/catalog/essentialRoles.ts");
    expect(new Map(out.teams.flatMap((t) => t.skills.map((id) => [id, t.agents[0]])))).toEqual(new Map(SKILL_OF));
    for (const a of out.agents) expect(out.teams.some((t) => t.agents.includes(a.id)), a.id + " has a team").toBe(true);
    expect(out.catalog.some((e) => !e.agent && e.ownedBy)).toBe(true);
    // Autonomy and its limits (registry governance), for the report's Autonomy section. Unset stays null.
    for (const a of out.agents) expect(a.autonomy === null || [0, 1, 2, 3, 4].includes(a.autonomy), a.id).toBe(true);
    expect(out.agents.filter((a) => a.autonomy != null).length).toBeGreaterThan(0);
    // KPIs from registry.goals.kpis (Workforce Intelligence): Nina has two, and every KPI has a name and kind.
    const site = out.agents.find((a) => a.id === "site-builder");
    expect(site.kpis.map((k) => k.name)).toEqual(["Pull requests reviewed before merge", "Site checks pass"]);
    expect(site.kpis[1]).toMatchObject({ kind: "reliability", target: "Site CI and Security Check green on every pull request it opens" });
    for (const a of out.agents) for (const k of a.kpis) expect(k.name && k.kind, a.id).toBeTruthy();
    expect(out.agents.filter((a) => a.killSwitch).every((a) => !/^['"]/.test(a.killSwitch))).toBe(true);
  });
  it("has a report picture for every named agent", async () => {
    const [out] = await runAt("12:00", { mode: "manual" });
    for (const a of out.agents) expect(a.portrait, a.id).toBeTruthy();
  });
  it("leaves pictures out of daytime runs that build no files", async () => {
    const [out] = await runAt(Object.values(yamlSlots).sort()[0]);
    expect(out.agents.every((a) => !a.portrait)).toBe(true);
  });
  it("skips a saved catalog file that no longer exists", async () => {
    const [out] = await runAt("12:00", { mode: "manual", listing: "ok", overrides: { "catalog/benjaire-com.yaml": null } });
    expect(out.due).not.toContain("benjaire-shop-manager");
    expect(out.due).toContain("atlas-release-manager");
  });
});
