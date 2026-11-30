import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { openAtlas, settle, waitForScene, selectBuilding } from "./atlas";

/**
 * Atlas Strategy Center (Realism Engine pilot): screenshots at desktop and iPhone width for each graphics preset,
 * plus a rendering and memory probe printed as `STRATEGY {json}` lines for the performance report
 * (docs/realism-engine/README.md). The probe reads three.js's own renderer counters, so counts compare across
 * machines; frame times on software WebGL only compare within one run.
 *
 * Run: STRATEGY_SHOTS=1 SHOT_DIR=... npx playwright test -c visual/local-chromium.config.ts strategy-center
 * With STRATEGY_BASELINE=1 it only measures the map and the Command Center's Floor 2 (works on main, flag off).
 */
const out = process.env.SHOT_DIR ?? "artifacts/strategy-center";
const BASELINE = !!process.env.STRATEGY_BASELINE;
test.skip(!process.env.STRATEGY_SHOTS, "Screenshots on request only (STRATEGY_SHOTS=1).");

/** Renderer counters for the canvas on screen, plus heap and the time to draw N frames back to back. */
async function probe(page: Page, label: string, frames = 60) {
  // The page's clock is frozen for stable screenshots, so time and heap are read from outside it: wall time on
  // this side, the JS heap from Chromium's DevTools metrics.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("HeapProfiler.collectGarbage");
  const heap = ((await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "JSHeapUsedSize")?.value ?? 0) / 1e6;
  const w0 = Date.now();
  const r = await page.evaluate(async (n) => {
    const source = await (await fetch("/src/views/map3d/HillsCommunity.tsx")).text();
    const url = source.match(/from\s*["']([^"']*react-three_fiber[^"']*)["']/)?.[1];
    if (!url) throw new Error("Fiber import not found");
    const fiber: typeof import("@react-three/fiber") = await import(url);
    const canvas = [...document.querySelectorAll("canvas")].find((c) => fiber._roots.get(c))!;
    const st = fiber._roots.get(canvas)!.store.getState();
    const gl = st.gl;
    gl.info.autoReset = false; gl.info.reset();
    st.gl.render(st.scene, st.camera);
    const calls = gl.info.render.calls, triangles = gl.info.render.triangles;
    for (let i = 0; i < n; i++) st.gl.render(st.scene, st.camera);
    (gl.getContext() as WebGL2RenderingContext).finish();
    gl.info.autoReset = true;
    const dump: string[] = [];
    st.scene.traverse((o) => { if (o.name.startsWith("realism-")) { const kids = o.children.map((c) => { const m = c as unknown as { material: { type: string; name?: string }; count: number; geometry: { boundingSphere: { radius: number } | null }; boundingSphere?: { radius: number; center: { x: number; y: number; z: number } } | null }; return `${m.material?.type}/${m.count}/r${m.boundingSphere?.radius?.toFixed(1)}@${m.boundingSphere ? [m.boundingSphere.center.x, m.boundingSphere.center.y, m.boundingSphere.center.z].map((v) => v.toFixed(1)).join(",") : "-"}`; }); dump.push(`${o.name}: ${kids.join(" ")}`); } });
    (window as unknown as { __dump: string[] }).__dump = dump;
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const glbs = performance.getEntriesByType("resource").filter((e) => /models\/strategy-center\//.test(e.name)) as PerformanceResourceTiming[];
    return {
      calls, triangles, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures, programs: gl.info.programs?.length ?? 0,
      heapMB: mem ? Math.round(mem.usedJSHeapSize / 1e5) / 10 : null,
      glbBytes: glbs.reduce((b, e) => b + (e.encodedBodySize || e.transferSize || 0), 0), glbFiles: glbs.length,
      textureBytes: (window as unknown as { __strategyCenter?: { textureBytes: number } }).__strategyCenter?.textureBytes ?? 0,
    };
  }, frames);
  const wallMsPerFrame = Math.round(((Date.now() - w0) / frames) * 10) / 10;
  Object.assign(r, { heapMB: Math.round(heap * 10) / 10, wallMsPerFrame });
  console.log(`STRATEGY ${JSON.stringify({ label, ...r })}`);
  if (process.env.STRATEGY_DEBUG) console.log((await page.evaluate(() => (window as unknown as { __dump: string[] }).__dump)).join("\n"));
  return r;
}

async function intoCommandCenterFloor2(page: Page) {
  await selectBuilding(page, "Atlas Command Center");
  await settle(page, 3);
  await page.getByRole("button", { name: "Enter building", exact: true }).click();
  await page.clock.runFor(1200); await settle(page, 4); await waitForScene(page);
  await page.getByRole("navigation", { name: "Choose Atlas Command Center floor" }).getByRole("button", { name: "Floor 2", exact: true }).click();
  await settle(page, 4); await waitForScene(page);
}

for (const vp of [{ w: 1512, h: 945, tag: "1512" }, { w: 390, h: 844, tag: "390" }]) {
  test(`Strategy Center at ${vp.tag}`, async ({ page }) => {
    test.setTimeout(900_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width: vp.w, height: vp.h });
    if (process.env.STRATEGY_DEBUG) page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("CONSOLE", m.type(), m.text().slice(0, 400)); });
    await openAtlas(page, { light: "day", storage: { labs: { strategyCenter: !BASELINE }, graphicsPreset: "balanced" } });
    await waitForScene(page); await settle(page, 2);
    if (vp.tag === "1512") await probe(page, "map-default");
    await intoCommandCenterFloor2(page);
    if (vp.tag === "1512") await probe(page, "command-center-floor2");
    await page.screenshot({ path: `${out}/${vp.tag}-command-center-floor2.png` });
    if (BASELINE) return;
    const t0 = Date.now();
    await page.getByRole("button", { name: /Enter Atlas Strategy Center/ }).click();
    await settle(page, 6); await waitForScene(page); await settle(page, 4);
    const loadMs = Date.now() - t0;
    await expect(page.getByRole("region", { name: "Atlas Strategy Center interior" })).toBeVisible();
    for (const preset of ["performance", "balanced", "cinematic"] as const) {
      await page.getByRole("combobox", { name: "Graphics preset" }).selectOption(preset);
      await settle(page, 6); await waitForScene(page); await settle(page, 3);
      if (vp.tag === "1512") { const r = await probe(page, `strategy-${preset}`); writeFileSync(`${out}/probe-${preset}.json`, JSON.stringify({ ...r, loadMs }, null, 1)); }
      await page.screenshot({ path: `${out}/${vp.tag}-strategy-${preset}.png` });
    }
    // Interactions: a seat and the presentation wall's Task Center view.
    await page.getByRole("combobox", { name: "Graphics preset" }).selectOption("balanced"); await settle(page, 4);
    await page.locator(".sc-tag.agent").first().click(); await settle(page, 2);
    await page.screenshot({ path: `${out}/${vp.tag}-strategy-seat.png` });
    await page.getByRole("navigation", { name: "Presentation wall" }).getByRole("button", { name: "Task Center", exact: true }).click(); await settle(page, 3);
    await page.screenshot({ path: `${out}/${vp.tag}-strategy-wall-tasks.png` });
  });
}

test("Strategy Center at night", async ({ page }) => {
  test.skip(BASELINE, "Branch only.");
  test.setTimeout(900_000);
  mkdirSync(out, { recursive: true });
  await page.setViewportSize({ width: 1512, height: 945 });
  if (process.env.STRATEGY_DEBUG) page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE", m.text().slice(0, 600)); });
  if (process.env.STRATEGY_DEBUG) page.on("pageerror", (e) => console.log("PAGEERROR", e.message, e.stack?.slice(0, 800)));
  await openAtlas(page, { light: "night", storage: { labs: { strategyCenter: true }, graphicsPreset: "cinematic" } });
  await waitForScene(page); await settle(page, 2);
  await intoCommandCenterFloor2(page);
  await page.getByRole("button", { name: /Enter Atlas Strategy Center/ }).click();
  await settle(page, 6); await waitForScene(page); await settle(page, 4);
  await page.screenshot({ path: `${out}/1512-strategy-night-cinematic.png` });
});
