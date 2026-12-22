import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { PNG } from "pngjs";
import { answer, NOW } from "./github";

export interface Prep {
  light?: "day" | "night";
  /** Extra `atlas:` localStorage entries, values as JSON. */
  storage?: Record<string, unknown>;
  /** Freeze the clock here instead of NOW (ms). */
  time?: number;
}

/**
 * Opens the app the way the screenshots need it: GitHub answered from fixtures, the clock
 * frozen at NOW so animation and "x minutes ago" text are the same every run, and map
 * preferences set up front. Nothing desktop-only runs: in a plain browser the app already
 * skips Tauri (Keychain, updater, vault) and reads GitHub anonymously, which we intercept.
 */
export async function openAtlas(page: Page, prep: Prep = {}) {
  // overviewOpen: Mission Control Overview's "Everything else" groups start open, so the specs that
  // check those sections see them; today.web.ts checks the folded default.
  // settings.startOn: "map" keeps the baselines that expect the map first; Atlas itself opens on
  // Mission Control (today.web.ts checks that default).
  // timeZone: UTC keeps the baselines as they were before the time zone setting (default New York).
  const storage: Record<string, unknown> = { mapMode: "3d", mapLight: prep.light ?? "day", mapTraffic: true, installHintDismissed: true, timeZone: "UTC", settings: { startOn: "map" }, overviewOpen: ["goals", "work", "agents"], ...prep.storage };
  await page.addInitScript((entries) => {
    if (sessionStorage.getItem("atlas:visual-seeded")) return;
    localStorage.clear();
    for (const [k, v] of Object.entries(entries)) localStorage.setItem(`atlas:${k}`, JSON.stringify(v));
    sessionStorage.setItem("atlas:visual-seeded", "1");
  }, storage);
  await page.route("https://api.github.com/**", async (route) => {
    const u = new URL(route.request().url());
    const body = answer(u.pathname + u.search);
    await route.fulfill({
      status: body == null ? 404 : 200,
      contentType: "application/json",
      headers: { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "59", "x-ratelimit-reset": String(Math.floor(NOW / 1000) + 3600) },
      body: JSON.stringify(body ?? { message: "Not Found" }),
    });
  });
  // Paused from the start: timers and animation frames only run when we step the clock.
  await page.clock.install({ time: prep.time ?? NOW });
  await page.clock.pauseAt(prep.time ?? NOW);
  await page.goto("/");
  await expect(page.locator(".nav-item").first()).toBeVisible();
  await settle(page);
}

/**
 * Lets the app finish its GitHub sync and the scene draw, then stops time. Each step jumps the
 * fake clock, then draws a few animation frames, so moving things land in the same place every
 * run. Software WebGL takes most of a second per frame at 2x, hence a few steps, not 60 a second.
 */
export async function settle(page: Page, steps = 3) {
  for (let i = 0; i < steps; i++) {
    await page.waitForLoadState("networkidle");
    await page.clock.fastForward(200);
    // A few real frames in a row: scenes that draw on demand need more than one tick.
    await page.clock.runFor(34);
  }
}

/** Pages that sit as a tab inside a section, and the section that holds them. */
const SECTION_OF: Record<string, string> = { Activity: "Intel", API: "Intel", Intelligence: "Intel", "Engineering Review": "Intel", Production: "Intel", Repositories: "Intel", Cloud: "Intel", Connections: "Settings", Preferences: "Settings" };

/** Pages whose sidebar label differs from the name tests use. */
const RENAMED: Record<string, string> = { "Task Center": "Tasks", Automations: "Auto" };

export async function goTo(page: Page, name: string) {
  const label = RENAMED[name] ?? name;
  // The sidebar, the top switch (Map, Mission Control, Business) and a section's page tabs.
  // Match from the start: the Grid button's "Compare repositories" must not match "Repositories".
  const start = new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
  const tab = page.locator(".nav-item:visible, .view-switch button:visible, .section-tabs button:visible", { hasText: start }).first();
  // A short label still finds its page ("Repos" opens Intel, then Repositories).
  // Never the page itself: "Intel" prefixes "Intelligence", and on a phone Intel sits behind More.
  const parent = Object.entries(SECTION_OF).find(([page, section]) => page.startsWith(label) && section !== label)?.[1];
  if (await tab.count()) await tab.click();
  else if (parent) {
    await goTo(page, parent);
    await page.locator(".section-tabs button", { hasText: start }).first().click();
  } else {
    // On a phone the tab bar shows four sections; the rest sit behind More (views.visual.ts).
    await page.getByRole("button", { name: "More sections" }).click();
    await page.locator(".more-list button", { hasText: label }).first().click();
  }
  await settle(page);
}

/** Selects a building on the 3D map by its nameplate text. */
export async function selectBuilding(page: Page, name: string) {
  // Match the name boundary: a building name must never select a station named after it.
  const plaque = page.locator(`.m3-plaque[title^=${JSON.stringify(name + " ·")} i]`);
  // A name that isn't drawn fails here within a minute instead of holding the test to its 5-minute limit,
  // which used to push whole shards past their time limit.
  await plaque.first().dispatchEvent("click", undefined, { timeout: 60_000 });
  await settle(page, 4);
}

/**
 * Keeps stepping until the middle of the view shows a drawn scene rather than a flat
 * background. A slow machine can need more frames before an on-demand scene (the office)
 * first draws; once drawn it holds still, so waiting longer doesn't change the picture.
 */
export async function waitForScene(page: Page, tries = 20) {
  const vp = page.viewportSize()!;
  const clip = { x: vp.width / 2 - 200, y: vp.height / 2 - 150, width: 400, height: 300 };
  for (let i = 0; i < tries; i++) {
    const png = PNG.sync.read(await page.screenshot({ clip, animations: "disabled" }));
    if (spread(png.data) > 20) return;
    await page.waitForTimeout(500);
    await settle(page, 2);
  }
  throw new Error("The scene never drew: the middle of the view stayed one flat color.");
}

/** Standard deviation of brightness over an RGBA buffer. */
function spread(d: Buffer): number {
  let sum = 0;
  let sq = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
    sum += v;
    sq += v * v;
  }
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sq / n - mean * mean));
}

/**
 * Waits for the office canvas to be sized and drawn. The office holds its first frame until its
 * models have loaded, which takes real time (network and image decoding), not fake-clock time.
 */
export async function waitForOffice(page: Page, tries = 60) {
  for (let i = 0; i < tries; i++) {
    const w = await page.evaluate(() => document.querySelector<HTMLCanvasElement>(".office-stage canvas")?.width ?? 0);
    if (w > 300) {
      await settle(page, 3);
      return waitForScene(page);
    }
    await page.waitForTimeout(500);
    await settle(page, 1);
  }
  throw new Error("The office never drew: its canvas was never sized.");
}

// SHOTS=1 skips the comparison and writes the screenshots to visual/out/ instead, for looking at.
// BASELINE=1 writes them straight over the baselines. One capture of a frozen frame is enough;
// Playwright's own update mode retakes each until two match, which is slow with software WebGL.
const SHOTS = !!process.env.SHOTS;
const BASELINE = !!process.env.BASELINE;
const OUT = join(import.meta.dirname, "out");

/** Compares the page, or one part of it, with visual/baselines/<local|ci>/<name>.png. */
export async function check(target: Page | Locator, name: string) {
  const opts = { animations: "disabled", caret: "hide" } as const;
  if (BASELINE) {
    await target.screenshot({ path: test.info().snapshotPath(`${name}.png`, { kind: "screenshot" }), ...opts });
    return;
  }
  if (SHOTS) {
    mkdirSync(OUT, { recursive: true });
    await target.screenshot({ path: join(OUT, `${name}.png`), ...opts });
    return;
  }
  // A view added since the last baseline update has nothing to compare with yet: keep the
  // screenshot as a result instead of failing, until the next update run records it.
  if (!existsSync(test.info().snapshotPath(`${name}.png`, { kind: "screenshot" }))) {
    test.info().annotations.push({ type: "no baseline", description: `${name}.png is new; run the visual workflow with 'update' to record it.` });
    await target.screenshot({ path: test.info().outputPath(`${name}.png`), ...opts });
    return;
  }
  await expect(target).toHaveScreenshot(`${name}.png`);
}
