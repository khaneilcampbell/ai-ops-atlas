import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openAtlas, selectBuilding, settle, waitForScene } from "./atlas";

// Building nameplates share one look citywide (src/views/map3d/plaques.tsx). Screenshots go to
// SHOT_DIR only when it is set, so the regular visual run just checks the rules.
const SHOT_DIR = process.env.SHOT_DIR;

async function shot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: join(SHOT_DIR, `${name}.png`), animations: "disabled" });
}

async function zoomIn(page: Page, times: number) {
  for (let i = 0; i < times; i++) {
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await settle(page, 1);
  }
}

/** Font, height and colors of every compact building plaque currently on screen. */
async function plaqueLooks(page: Page) {
  return page.locator(".m3-plaque.compact").evaluateAll((els) =>
    els
      .filter((el) => getComputedStyle(el).visibility === "visible")
      .map((el) => {
        const s = getComputedStyle(el);
        const t = getComputedStyle(el.querySelector(".t")!);
        return {
          name: el.textContent ?? "",
          height: Math.round(el.getBoundingClientRect().height),
          font: `${t.fontSize} ${t.fontWeight}`,
          color: t.color,
          background: el.classList.contains("selected") || el.classList.contains("hover") ? "state" : s.backgroundColor,
          mark: el.querySelector(".t > .hm") !== null,
          fits: el.querySelector(".t")!.scrollWidth <= el.clientWidth,
        };
      }),
  );
}

// A selected building zooms the camera in, so only its close neighbors keep a plaque on screen.
function expectConsistent(looks: Awaited<ReturnType<typeof plaqueLooks>>, min = 4) {
  expect(looks.length).toBeGreaterThanOrEqual(min);
  const first = looks[0];
  for (const l of looks) {
    expect.soft(l.height, l.name).toBe(first.height);
    expect.soft(l.font, l.name).toBe(first.font);
    expect.soft(l.color, l.name).toBe(first.color);
    if (l.background !== "state") expect.soft(l.background, l.name).toBe(looks.find((x) => x.background !== "state")!.background);
    expect.soft(l.mark, `${l.name} has a status dot`).toBe(true);
    expect.soft(l.fits, `${l.name} fits its plaque`).toBe(true);
  }
}

test("every building plaque shares one size, font, color and status dot", async ({ page }) => {
  await openAtlas(page, { storage: { mapProjectGrouping: "none" } });
  await waitForScene(page);
  await zoomIn(page, 1);
  await shot(page, "overview-day");
  expectConsistent(await plaqueLooks(page));
  // Nov 24: the Financial District is no longer one selectable building and Business Operations Center took the BMW lot.
  for (const name of ["Business Operations Center", "Product Marketplace", "AI Engineering Center", "Atlas Airport"]) {
    await selectBuilding(page, name);
    await waitForScene(page);
    await shot(page, `${name.toLowerCase().replace(/\s+/g, "-")}-day`);
    expectConsistent(await plaqueLooks(page), 2);
  }
});

test("plaques keep the same look at night", async ({ page }) => {
  test.skip(!SHOT_DIR, "screenshots only");
  await openAtlas(page, { light: "night", storage: { mapProjectGrouping: "none" } });
  await waitForScene(page);
  await zoomIn(page, 1);
  await shot(page, "overview-night");
  await selectBuilding(page, "Business Operations Center");
  await shot(page, "business-operations-center-night");
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("plaques on the phone map", async ({ page }) => {
    test.skip(!SHOT_DIR, "screenshots only");
    await openAtlas(page, { storage: { mapProjectGrouping: "none" } });
    await waitForScene(page);
    await selectBuilding(page, "Business Operations Center");
    await shot(page, "phone-business-operations-center");
  });
});
