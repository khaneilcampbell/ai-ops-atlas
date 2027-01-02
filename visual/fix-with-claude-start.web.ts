import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas } from "./atlas";
import { answer } from "./github";

// Fix with Claude on the hosted page with the direct start set up (ATLAS-CLAUDE-001, design C): the dialog shows
// exactly what Khaneil approves, "Approve and start" posts one start, and the 4-step line lights only from proof
// (his approval, then the session id Claude Code returned). /api/engineering/requests is stubbed; nothing real
// starts. A site without the start set up keeps the Open in Claude Code dialog. Shots: visual/out/fix-with-claude-start/.
const OUT = join(import.meta.dirname, "out", "fix-with-claude-start", process.env.FIX_PHASE ?? "after");
const AFTER = (process.env.FIX_PHASE ?? "after") === "after";
const SESSION = "https://claude.ai/code/session_01VisualCheck";

async function open(page: Page, setUp = true) {
  const posts: unknown[] = [];
  let started = false;
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith("/api/github")) {
      const body = answer(u.pathname.slice("/api/github".length) + u.search, new Set(["khaneilcampbell/ai-ops-atlas"]));
      return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
    }
    if (u.pathname === "/api/engineering/requests") {
      const view = { id: "eng-x-1", kind: "fix_with_claude", marker: u.searchParams.get("marker") ?? "", repo: "khaneilcampbell/ai-ops-atlas", createdAt: new Date().toISOString(), execution: { method: "routine_api", sessionId: "session_01VisualCheck", sessionUrl: SESSION, at: new Date().toISOString() }, error: null, canceledAt: null, status: "running", label: "Running", evidence: "Claude Code returned a session.", url: SESSION };
      if (route.request().method() === "POST") {
        posts.push(route.request().postDataJSON());
        started = true;
        return route.fulfill({ status: 200, json: { request: view } });
      }
      return route.fulfill({ status: 200, json: { setUp, startsToday: started ? 2 : 1, requests: started ? [view] : [] } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page, { storage: { "mission-tab": "overview" } });
  await goTo(page, "Mission");
  await goTo(page, "Production");
  await page.locator(".mc-failing .fix-claude").first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return { dialog, posts };
}

for (const [name, viewport] of [["desktop", { width: 1512, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  test.describe(name, () => {
    test.use({ viewport });

    test("approve, then start: one start, then the progress line", async ({ page }) => {
      mkdirSync(OUT, { recursive: true });
      const { dialog, posts } = await open(page);
      await page.waitForTimeout(400);
      await dialog.screenshot({ path: join(OUT, `${name}-dialog.png`), animations: "disabled", caret: "hide" });
      if (!AFTER) return;
      await expect(dialog.locator(".fix-conf")).toContainText("khaneilcampbell/ai-ops-atlas");
      await expect(dialog).toContainText("2 of 3 starts left today");
      await expect(dialog.getByRole("link", { name: /Open in Claude Code/ })).toBeVisible();
      await dialog.getByRole("button", { name: "Approve and start" }).click();
      await expect(dialog.locator(".fix-started a")).toHaveAttribute("href", SESSION);
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({ action: "start", kind: "fix_with_claude", context: { repo: "khaneilcampbell/ai-ops-atlas" } });
      const lit = dialog.locator(".fix-track li.done");
      await expect(lit).toHaveText(["Approved", "Session started"]);
      await expect(dialog.getByRole("button", { name: "Approve and start" })).toHaveCount(0);
      await expect(dialog.getByRole("link", { name: /Open in Claude Code/ })).toHaveCount(0);
      if (name === "phone") {
        const box = (await dialog.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
      }
      await dialog.screenshot({ path: join(OUT, `${name}-started.png`), animations: "disabled", caret: "hide" });
    });
  });
}

test("a site without the start set up keeps Open in Claude Code as the main button", async ({ page }) => {
  const { dialog, posts } = await open(page, false);
  if (!AFTER) return;
  await expect(dialog.locator(".fix-go")).toHaveText(/Open in Claude Code/);
  await expect(dialog.getByRole("button", { name: "Approve and start" })).toHaveCount(0);
  expect(posts).toHaveLength(0);
});
