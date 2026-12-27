import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer, NOW } from "./github";
import { learningLedger } from "../src/data/learningLedger";
import type { CenterMemory } from "../src/data/memoryIntel";

// The Memory Intelligence Center (Journey layout) over the Task Center, with /api/data answered from
// the nine memories in the live database on 2026-12-07 (mission ATLAS-002, text shortened, dates moved
// to the test clock). Checks the three answers, the problems Atlas finds, archiving repeat copies,
// filters, a memory's folded details, Ask Memory, and the error state.
// Screenshots go to visual/out/memory-center/ (not baselines).
// Run with: npx playwright test -c visual/memory-center.config.ts
const OUT = process.env.MEMORY_SHOTS ?? join(import.meta.dirname, "out", "memory-center");
const at = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const MISSION = "5af77c8a-8c1e-4d4f-a786-2f1f1ca6032a";
const mission = { code: "ATLAS-002", title: "Competitor research", objective: "Analyse competitors and alternatives to a reporting tool for small agencies.", state: "REVIEW" };
const sourceTask = { planKey: "competitors", title: "Competitor analysis", state: "completed", finishedAt: at(70) };
const row = (o: Record<string, unknown>) => ({
  category: "operational", kind: "fact", tags: ["mission", "research.competitors"], area: "business", agent_id: "benjaire-product-lab", task_key: "mission.competitors", workflow_id: null, error_class: null,
  source_kind: "task", source_ref: `mission:${MISSION}/task:competitors/attempt:1`, source_url: "https://example.com/source", run_id: null, verification: "unverified", verified_by: null, verified_at: null,
  suspicious: null, supersedes: null, expires_at: null, review_at: null, use_count: 0, last_used_at: null, created_by: "benjaire-product-lab", created_at: at(70), updated_at: at(70), version: 1,
  project_id: null, goal_id: null, mission_id: MISSION, sensitivity: "internal", origin: "agent", mission, goal: null, project: null, department: "business_operations", sourceTask,
  usage: { handedOver: 0, outcomes: { succeeded: 0, failed: 0 }, lastHandedAt: null }, timeline: [], ...o,
});
const lesson = (id: string, h: number) => row({ id, kind: "lesson", area: "projects", title: "research.competitors failed (attempt 3)", content: "n8n refused the task (403).", tags: ["mission", "failure", "research.competitors"], task_key: null, source_url: null, source_ref: `mission:${MISSION}/task:competitors/attempt:3`, error_class: "mission.task_failed", created_at: at(h), updated_at: at(h) });
const MEMORIES = [
  row({ id: "00000000-0000-4000-8000-000000000005", title: "research.competitors: finding 5", content: "Databox starts at $159 a month (Professional, 3 data sources) [S6]. White-labelling is called a premium extra at $250 a month on top of the base price." }),
  row({ id: "00000000-0000-4000-8000-000000000004", title: "research.competitors: finding 4", content: "Swydo prices per data source: $62 a month annual with 10 sources included [S1], or $69 a month in another review [S5]. Swydo says its model gets cheaper than per-client tools at 3+ sources per client." }),
  row({ id: "00000000-0000-4000-8000-000000000003", title: "research.competitors: finding 3", content: "DashThis is described as the simplest option for small agencies, from $54 a month monthly or $44 annual [S1]. Another review gives a range of $44 to $429 a month billed yearly." }),
  row({ id: "00000000-0000-4000-8000-000000000002", title: "research.competitors: finding 2", content: "A different source lists older-style AgencyAnalytics tiers (Freelancer $59 for 5 clients, Agency $179 for 10, Agency Pro $349 for 15), so AgencyAnalytics pricing is reported inconsistently [S3]." }),
  row({ id: "00000000-0000-4000-8000-000000000001", title: "research.competitors: finding 1", content: "AgencyAnalytics charges per client. The Core plan is $20 per client per month billed annually, or about $25 monthly, with no caps on data sources, reports or users [S2]." }),
  lesson("00000000-0000-4000-8000-0000000000a4", 71), lesson("00000000-0000-4000-8000-0000000000a3", 71.5), lesson("00000000-0000-4000-8000-0000000000a2", 71.6), lesson("00000000-0000-4000-8000-0000000000a1", 72),
];

async function stub(page: Page, failCenter = false) {
  const archived = new Set<string>();
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    const review = /^\/api\/data\/memory\/([^/]+)\/review$/.exec(u.pathname);
    if (review) {
      archived.add(review[1]);
      return route.fulfill({ status: 200, json: { result: "retired" } });
    }
    if (u.pathname === "/api/data/memory/center") {
      if (failCenter) return route.fulfill({ status: 500, json: { message: "The data API hit an unexpected error." } });
      return route.fulfill({ status: 200, json: { generatedAt: new Date(NOW).toISOString(), memories: MEMORIES.filter((m) => !archived.has(m.id as string)), truncated: 0, retired30d: archived.size, retrievals30d: 0, lastSweep: at(30) } });
    }
    if (u.pathname === "/api/data/memory/learning")
      return route.fulfill({ status: 200, json: learningLedger(MEMORIES.filter((m) => !archived.has(m.id as string)) as unknown as CenterMemory[], NOW) });
    if (u.pathname === "/api/data/memory/ask")
      return route.fulfill({ status: 200, json: { question: u.searchParams.get("q"), verified: [], unverified: [{ id: MEMORIES[1].id, title: "Swydo prices per data source: $62 a month annual with 10 sources included", excerpt: "Swydo prices per data source: $62 a month annual with 10 sources included [S1], or $69 a month in another review [S5].", verification: "unverified", confidence: 0.5, source: "https://example.com/source", score: 6 }], answer: "No verified memory answers this. 1 unverified lead might; check before relying on it." } });
    if (u.pathname.startsWith("/api/data/"))
      return route.fulfill({ status: 200, json: { status: { state: "ok", schemaVersion: 12, agentKeys: 3 }, counts: { runs24h: 0, runsFailed24h: 0, approvalsPending: 0, tasksOpen: 0 }, runs: [], approvals: [], records: [], memory: { counts: { live: 9, verified: 0, unverified: 9, disputed: 0, procedures: 0, staleReview: 0 }, toReview: [], decisions30d: {}, tokensSaved30d: 0, runsTimedOut: 0, lastSweep: at(30) } } });
    if (u.pathname.startsWith("/api/github")) {
      const body = answer(u.pathname.slice("/api/github".length) + u.search);
      return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
}
const noHorizontalScroll = (page: Page) => page.evaluate(() => { const el = document.querySelector(".mic"); return !el || el.scrollWidth <= innerWidth; });

async function openCenter(page: Page, width: number, failCenter = false) {
  await page.setViewportSize({ width, height: 900 });
  await stub(page, failCenter);
  await openAtlas(page);
  await goTo(page, "Task Center");
  const card = page.locator(".db-card");
  await card.scrollIntoViewIfNeeded();
  await settle(page, 1);
  await card.locator(".db-memory").screenshot({ path: join(OUT, `opener-${width}.png`) });
  await page.getByRole("button", { name: "Open Memory Intelligence Center" }).click();
  return page.locator(".mic");
}

for (const width of [1512, 390]) {
  test(`Memory Intelligence Center ${width}`, async ({ page }) => {
    test.setTimeout(120_000);
    mkdirSync(OUT, { recursive: true });
    const mic = await openCenter(page, width);
    await expect(mic).toContainText("5 business facts");
    await expect(mic).toContainText("9 to review");
    await expect(mic).toContainText("3 repeat copies · 1 possible disagreement · 4 outdated memories");
    await expect(mic).toContainText("Possible disagreement on AgencyAnalytics");
    await expect(mic).toContainText("Leila Haddad");
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `overview-${width}.png`), fullPage: true });
    await mic.screenshot({ path: join(OUT, `overview-full-${width}.png`) });
    expect(await noHorizontalScroll(page)).toBe(true);

    // A memory's folded details: timeline, related, reuse, then the technical record.
    const first = mic.locator(".mic-mem").first();
    await first.getByText("Timeline, related memories and reuse").click();
    await first.getByText("Technical details").click();
    await expect(first).toContainText("research.competitors: finding");
    await expect(first).toContainText("No agent has been handed this memory yet.");
    await first.screenshot({ path: join(OUT, `card-open-${width}.png`) });

    // Archive the three repeat copies.
    await mic.getByRole("button", { name: "Archive 3 copies" }).click();
    await expect(mic).toContainText("6 to review");
    await expect(mic).not.toContainText("Archive 3 copies");

    await mic.getByRole("tab", { name: /^All memory/ }).click();
    await mic.getByRole("button", { name: /^Lessons learned/ }).click();
    await expect(mic.locator(".mic-mem")).toHaveCount(1);
    await mic.getByRole("button", { name: /^All/ }).first().click();
    await mic.getByLabel("Search memory").fill("swydo");
    await expect(mic.locator(".mic-mem")).toHaveCount(1);
    await page.screenshot({ path: join(OUT, `browse-${width}.png`) });

    await mic.getByRole("tab", { name: "Ask Memory" }).click();
    await mic.getByLabel("Ask Memory").fill("How is Swydo priced?");
    await mic.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(mic).toContainText("No verified memory answers this.");
    await expect(mic).toContainText("Unverified leads");
    await page.screenshot({ path: join(OUT, `ask-${width}.png`) });
    expect(await noHorizontalScroll(page)).toBe(true);
  });
}

// The Learning pill (ATLAS-LEARN-001, Khaneil's pick A): how far each lesson got and what needs Khaneil.
for (const width of [1512, 390]) {
  test(`Memory Intelligence Center learning ${width}`, async ({ page }) => {
    test.setTimeout(120_000);
    mkdirSync(OUT, { recursive: true });
    const mic = await openCenter(page, width);
    await mic.getByRole("tab", { name: /^Learning/ }).click();
    const learn = mic.locator(".mic-learning");
    await expect(learn).toContainText("Are agents learning?");
    await expect(learn).toContainText("Not yet");
    await expect(learn).toContainText("4 system errors");
    await expect(learn).toContainText("0 mistakes the agents caused");
    await expect(learn.locator(".mic-lifecycle li")).toHaveCount(9);
    await expect(learn.locator(".mic-issue")).toHaveCount(4);
    await expect(learn.locator(".mic-issue .chip", { hasText: "System error" }).first()).toBeVisible();
    await expect(learn).toContainText("Andre");
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `learning-${width}.png`), fullPage: true });
    expect(await noHorizontalScroll(page)).toBe(true);
    await learn.locator(".mic-issue").first().getByRole("button").click();
    await expect(learn.locator(".mic-mem")).toHaveCount(1);
    await page.screenshot({ path: join(OUT, `learning-open-${width}.png`), fullPage: true });
    expect(await noHorizontalScroll(page)).toBe(true);
  });
}

test("Memory Intelligence Center error state", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const mic = await openCenter(page, 1512, true);
  await expect(mic).toContainText("Couldn't read memory");
  await expect(mic.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.screenshot({ path: join(OUT, "error-1512.png") });
});
