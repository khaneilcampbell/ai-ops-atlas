import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { sampleGithub } from "./propertiesFixtures";
import { NOW as GITHUB_NOW } from "./github";

// Operational Intelligence from the real n8n instance as read on 2026-12-05 at 06:02 UTC: every
// workflow id, name and on/off state, and up to five of each one's newest runs (ids, status, mode and
// times as n8n reported them). GitHub data is the usual sample fixture. Screenshots go to SHOT_DIR.
const out = process.env.SHOT_DIR ?? "";
const TIME = Date.parse("2026-12-05T06:03:00Z");
type R = [id: string, at: string, mode?: string, status?: string];
const WF: [id: string, name: string, active: boolean, runs: R[]][] = [
  ["ArdLbnah1KgzAh7B", "Connor Walsh · Security Sheet", true, [["1623", "2026-12-04T12:00:23Z"]]],
  ["JCjTTvb7qZLpVXhs", "Atlas · Agent Registry", true, []],
  ["u3B7KFesmHzyEimO", "Flow · 5 Missed run check", true, [["1662", "2026-12-04T16:00:52Z"], ["1532", "2026-12-03T16:00:52Z"]]],
  ["SBtrX3tY3OKT8qzn", "Data Intelligence · Agent Self-Reports", true, [["1779", "2026-12-05T02:00:31Z"], ["1774", "2026-12-05T01:30:31Z"], ["1737", "2026-12-04T22:00:31Z"], ["1731", "2026-12-04T21:30:31Z"], ["1724", "2026-12-04T21:00:31Z"]]],
  ["Hua0wdGB5WSDjSGB", "Atlas · Data Inventory", true, []],
  ["dNjG5zzqCdRsxTbM", "Atlas · System Health Check", true, [["1625", "2026-12-04T12:15:00Z"]]],
  ["zHWfMUO0wCSAcrEG", "Nina · Weekly Executive Report", true, [["1749", "2026-12-04T22:49:55Z", "manual"]]],
  ["fSyuSY2MEBwcCsQF", "Nina · Professional Brand Intelligence", true, [["1748", "2026-12-04T22:49:52Z", "manual"], ["1675", "2026-12-04T16:42:56Z", "manual"]]],
  ["TedKc542tPxrUHmC", "Nina · Website Experience Engineering", true, [["1747", "2026-12-04T22:49:51Z", "manual"], ["1676", "2026-12-04T16:42:57Z", "manual"]]],
  ["oY1ElvoHOBnrAScL", "Nina · Career Opportunity Optimization", true, [["1746", "2026-12-04T22:49:51Z", "manual"], ["1674", "2026-12-04T16:38:55Z", "manual"]]],
  ["uAWUFkyH9tHFTHmW", "Nina · Portfolio Synchronization", true, [["1745", "2026-12-04T22:49:50Z", "manual"], ["1677", "2026-12-04T16:42:58Z", "manual"]]],
  ["Edd9PMD5pBMIg3uf", "Nina · Engineering Operations", true, [["1744", "2026-12-04T22:49:50Z", "manual"], ["1670", "2026-12-04T16:35:15Z", "manual"]]],
  ["TabixgdIOwQocr2R", "Nina · Website Reliability Monitor", true, [["1814", "2026-12-05T06:00:03Z"], ["1810", "2026-12-05T05:30:03Z"], ["1804", "2026-12-05T05:00:03Z"], ["1800", "2026-12-05T04:30:03Z"], ["1795", "2026-12-05T04:00:03Z"]]],
  ["cXim3QOlgozbm4VW", "Nadia · Tech accessories price watch", true, [["1613", "2026-12-04T10:45:12Z", "manual"], ["1612", "2026-12-04T10:42:19Z", "manual"], ["1609", "2026-12-04T10:21:11Z", "manual"], ["1608", "2026-12-04T10:20:14Z", "manual"]]],
  ["aYk4xDGoE4HgAi2G", "Atlas · Task desk", true, [["1629", "2026-12-04T12:30:13Z"], ["1605", "2026-12-04T09:56:55Z", "manual"], ["1603", "2026-12-04T09:54:18Z", "manual"]]],
  ["KVKqPrbPxAfB0V3u", "Atlas · Mission Reconciliation", true, [["1815", "2026-12-05T06:01:10Z"], ["1812", "2026-12-05T05:46:10Z"], ["1811", "2026-12-05T05:31:10Z"], ["1808", "2026-12-05T05:16:10Z"], ["1807", "2026-12-05T05:01:10Z"]]],
  ["aBSaGBj7FOq8oV5T", "Atlas · Director Planner", true, []],
  ["rCZxvlIzXlXCSr1c", "Atlas | Organizational Mission Orchestrator", true, [["1590", "2026-12-04T07:59:34Z", "webhook"], ["1587", "2026-12-04T07:05:05Z", "webhook"]]],
  ["Zkzfy1DfHeExIJ97", "Benjaire · Product Discovery", false, [["1598", "2026-12-04T09:12:00Z", "manual"]]],
  ["qVPpxAMI6BvKuJEh", "Career · Opportunity Research & Resume Studio", true, []],
  ["1k0B7tA9PACRgOMI", "Atlas · GitHub PR Delivery", true, []],
  ["IAtPkKS8fhFFsRWP", "Atlas · Engineering Dispatch", true, []],
  ["J1bzNxcwUTPC9yw9", "Atlas · Executive Schedule", true, []],
  ["uNF4qBQDwVb37ygb", "Atlas · Executive Dispatch", true, []],
  ["iY7mu26VL0xYElAP", "Atlas · Business Structure", true, []],
  ["1Dc7L3hYKdbTWL2F", "Commerce · Add product idea", true, []],
  ["Zd379gPsiCcBQfwo", "Career · Execution Agent", true, [["1651", "2026-12-04T15:00:00Z"], ["1526", "2026-12-03T15:00:00Z"]]],
  ["pjj7ORgRjeGGTIFL", "Shop · Flow Starter delivery", true, []],
  ["1QdoYrF1XVxT4Xyu", "Shop · Flow follow ups", true, [["1805", "2026-12-05T05:00:48Z"], ["1768", "2026-12-05T01:00:48Z"], ["1725", "2026-12-04T21:00:48Z"], ["1682", "2026-12-04T17:00:48Z"], ["1633", "2026-12-04T13:00:48Z"]]],
  ["WWLpiSncbo2SLS5M", "Flow · 4 Monday digest", true, []],
  ["FXEm2O630Yw6h1iw", "Flow · 3 Reply reminders", true, [["1735", "2026-12-04T22:00:00Z"], ["1692", "2026-12-04T18:00:00Z"], ["1642", "2026-12-04T14:00:00Z"], ["1561", "2026-12-03T22:00:00Z"], ["1542", "2026-12-03T18:00:00Z"]]],
  ["7ccL2o9ta9CNY3gj", "Flow · 2 Status updates", true, []],
  ["iQdSJGMQi6TBHlar", "Flow · 1 Intake", true, []],
  ["F4A9rMTqPZunNoqb", "Flow · 0 Error alerts", true, []],
  ["ORa0g93GhM4CdKTu", "Commerce · Shop page and weekly sales", true, []],
  ["ABtXhTwIRF9FkNGv", "Commerce · Product Lab hand-off", true, []],
  ["Pu57gD8f9Dz9gIbq", "Commerce · Design product", true, [["1525", "2026-12-03T15:00:00Z"]]],
  ["nbjCeZ80noaGMzXr", "Commerce · Approve product", true, []],
  ["bgebM33jnVhLPSTF", "Atlas · Top 10 Agent Ideas", true, []],
  ["mlS4G62If6tl4TGv", "Atlas · Sales feed", true, []],
  ["tGYMec2rp0twZFxv", "Atlas · Step Runner", true, []],
  ["FTCanpGAYPIr3OGe", "Atlas · Agent Factory", true, []],
];
const N8N = {
  state: "ok",
  instance: "https://khancam15.app.n8n.cloud",
  fetchedAt: "2026-12-05T06:02:00Z",
  window: 250,
  workflows: WF.map(([id, name, active, runs]) => ({
    id, name, active, failures24h: 0,
    runs: runs.map(([rid, at, mode = "trigger", status = "success"]) => ({ id: rid, status, mode, startedAt: at, stoppedAt: at })),
  })),
};

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/n8n") return route.fulfill({ json: N8N });
    if (u.pathname.startsWith("/api/github")) {
      const body = sampleGithub(u.pathname.slice("/api/github".length) + u.search, GITHUB_NOW);
      return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page, { time: TIME });
  await settle(page, 4);
  await goTo(page, "Mission");
  await settle(page, 2);
  await page.locator(".section-tabs button", { hasText: "Command Center" }).click();
  await settle(page, 3);
}
const save = async (page: Page, name: string) => {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
};

for (const [label, width] of [["desktop", 1512], ["phone", 390]] as const) {
  test(`Operational Intelligence from the real n8n read, ${label}`, async ({ page }) => {
    await open(page, width);
    const oi = page.getByRole("region", { name: "Operational Intelligence" });
    if (process.env.BEFORE) return save(page, `before-${width}`);
    await expect(oi).toBeVisible();
    await expect(oi.locator(".oi-tile")).toHaveCount(3);
    await expect(oi.locator(".oi-step")).toHaveCount(10);
    await oi.locator(".oi-step").first().scrollIntoViewIfNeeded();
    await save(page, `oi-${width}`);
    for (const n of [1, 8, 9]) await oi.locator(".oi-step summary").nth(n - 1).click();
    await settle(page, 1);
    await save(page, `oi-open-${width}`);
  });
}

for (const [label, width] of [["desktop", 1512], ["phone", 390]] as const) {
  test(`Agents > Team counts agents and automations apart, ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/n8n") return route.fulfill({ json: N8N });
      if (u.pathname.startsWith("/api/github")) {
        const body = sampleGithub(u.pathname.slice("/api/github".length) + u.search, GITHUB_NOW);
        return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
      }
      return route.fulfill({ status: 404, json: { message: "Not in this check." } });
    });
    await openAtlas(page, { time: TIME, storage: { "registry-prefs-agents": { sub: "team" } } });
    await settle(page, 4);
    await goTo(page, "Agents");
    await settle(page, 3);
    const team = page.locator(".team");
    await expect(team).toBeVisible();
    if (!process.env.BEFORE) await expect(team.locator(".team-kpi").first()).toContainText("AI agents");
    await save(page, `${process.env.BEFORE ? "before" : "after"}-team-${width}`);
  });
}
