import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { openAtlas, settle, waitForScene, selectBuilding } from "./atlas";

/**
 * Atlas Command Center realism (Labs flag commandCenterRealism, Nov 30): before/after of the exterior on the map,
 * Floor 2's cutaway, and Mission Control at each graphics preset, plus a renderer probe printed as `CCR {json}` for
 * the performance report (docs/realism-engine/README.md). Screenshots on request only.
 *
 * Run: CCR_SHOTS=1 [CCR_FLOOR2_ONLY=1] [CCR_FLOORS=1] SHOT_DIR=... npx playwright test -c visual/local-chromium.config.ts command-center-realism
 */
const out = process.env.SHOT_DIR ?? "artifacts/command-center-realism";
test.skip(!process.env.CCR_SHOTS, "Screenshots on request only (CCR_SHOTS=1).");

async function probe(page: Page, label: string, frames = 30) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable"); await cdp.send("HeapProfiler.collectGarbage");
  const heap = ((await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "JSHeapUsedSize")?.value ?? 0) / 1e6;
  const w0 = Date.now();
  const r = await page.evaluate(async (n) => {
    const source = await (await fetch("/src/views/map3d/HillsCommunity.tsx")).text();
    const url = source.match(/from\s*["']([^"']*react-three_fiber[^"']*)["']/)?.[1];
    const fiber: typeof import("@react-three/fiber") = await import(url!);
    const canvas = [...document.querySelectorAll("canvas")].find((c) => fiber._roots.get(c))!;
    const st = fiber._roots.get(canvas)!.store.getState(), gl = st.gl;
    gl.info.autoReset = false; gl.info.reset(); gl.render(st.scene, st.camera);
    const calls = gl.info.render.calls, triangles = gl.info.render.triangles;
    for (let i = 0; i < n; i++) gl.render(st.scene, st.camera);
    (gl.getContext() as WebGL2RenderingContext).finish(); gl.info.autoReset = true;
    const glbs = performance.getEntriesByType("resource").filter((e) => /models\/(mission-control|strategy-center)\//.test(e.name)) as PerformanceResourceTiming[];
    return { calls, triangles, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures, programs: gl.info.programs?.length ?? 0,
      glbFiles: glbs.length, mc: (window as unknown as { __missionControl?: object }).__missionControl ?? null };
  }, frames);
  const res = { label, ...r, heapMB: Math.round(heap * 10) / 10, wallMsPerFrame: Math.round(((Date.now() - w0) / frames) * 10) / 10 };
  console.log(`CCR ${JSON.stringify(res)}`);
  return res;
}

async function floor2(page: Page) {
  await page.getByRole("button", { name: "Enter building", exact: true }).click();
  await page.clock.runFor(1200); await settle(page, 4); await waitForScene(page);
  await page.getByRole("navigation", { name: "Choose Atlas Command Center floor" }).getByRole("button", { name: "Floor 2", exact: true }).click();
  await settle(page, 4); await waitForScene(page);
}

for (const vp of [{ w: 1512, h: 945, tag: "1512" }, { w: 390, h: 844, tag: "390" }]) {
  for (const on of [false, true]) {
    test(`Command Center ${on ? "realism" : "before"} at ${vp.tag}`, async ({ page }) => {
      test.setTimeout(900_000);
      mkdirSync(out, { recursive: true });
      const tag = `${vp.tag}-${on ? "after" : "before"}`;
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await openAtlas(page, { light: "day", storage: { labs: { commandCenterRealism: on, strategyCenter: on }, graphicsPreset: "balanced" } });
      await waitForScene(page); await settle(page, 2);
      if (vp.tag === "1512") writeFileSync(`${out}/probe-${tag}-map.json`, JSON.stringify(await probe(page, `${tag}-map`), null, 1));
      await selectBuilding(page, "Atlas Command Center"); await settle(page, 4);
      await page.screenshot({ path: `${out}/${tag}-exterior.png` });
      await floor2(page);
      await page.screenshot({ path: `${out}/${tag}-floor2.png` });
      if (vp.tag === "1512") writeFileSync(`${out}/probe-${tag}-floor2.json`, JSON.stringify(await probe(page, `${tag}-floor2`), null, 1));
      // CCR_FLOORS=1 also shoots every other floor and the open cutaway (the unified building check).
      if (process.env.CCR_FLOORS) for (const f of ["Floor 1", "Ground", "Basement", "All floors"]) {
        await page.getByRole("navigation", { name: "Choose Atlas Command Center floor" }).getByRole("button", { name: f, exact: true }).click();
        await settle(page, 4); await waitForScene(page);
        const slug = f.toLowerCase().replace(/ /g, "-");
        await page.screenshot({ path: `${out}/${tag}-${slug}.png` });
        if (vp.tag === "1512") writeFileSync(`${out}/probe-${tag}-${slug}.json`, JSON.stringify(await probe(page, `${tag}-${slug}`), null, 1));
      }
      // CCR_FLOOR2_ONLY=1 stops at the cutaway (the unified Floor 2 check), skipping the slow room presets.
      if (!on || process.env.CCR_FLOOR2_ONLY) return;
      const t0 = Date.now();
      await page.getByRole("button", { name: /Enter Atlas Mission Control/ }).click();
      await settle(page, 6); await waitForScene(page); await settle(page, 4);
      const loadMs = Date.now() - t0;
      await expect(page.getByRole("region", { name: "Atlas Mission Control interior" })).toBeVisible();
      const presets = vp.tag === "1512" ? (["performance", "balanced", "cinematic"] as const) : (["balanced"] as const);
      for (const preset of presets) {
        await page.getByRole("combobox", { name: "Graphics preset" }).selectOption(preset);
        await settle(page, 6); await waitForScene(page); await settle(page, 3);
        if (vp.tag === "1512") writeFileSync(`${out}/probe-mission-${preset}.json`, JSON.stringify({ ...(await probe(page, `mission-${preset}`)), loadMs }, null, 1));
        await page.screenshot({ path: `${out}/${vp.tag}-mission-${preset}.png` });
      }
      if (vp.tag === "1512") {
        await page.getByRole("combobox", { name: "Graphics preset" }).selectOption("balanced"); await settle(page, 4);
        await page.locator(".sc-tag.agent").first().click(); await settle(page, 2);
        await page.screenshot({ path: `${out}/1512-mission-desk.png` });
      }
    });
  }
}

test("Command Center realism at night", async ({ page }) => {
  test.setTimeout(900_000);
  mkdirSync(out, { recursive: true });
  await page.setViewportSize({ width: 1512, height: 945 });
  await openAtlas(page, { light: "night", storage: { labs: { commandCenterRealism: true }, graphicsPreset: "balanced" } });
  await waitForScene(page); await settle(page, 2);
  await selectBuilding(page, "Atlas Command Center"); await settle(page, 4);
  await page.screenshot({ path: `${out}/1512-after-exterior-night.png` });
  await floor2(page);
  await page.getByRole("button", { name: /Enter Atlas Mission Control/ }).click();
  await settle(page, 6); await waitForScene(page); await settle(page, 4);
  await page.screenshot({ path: `${out}/1512-mission-night.png` });
});
