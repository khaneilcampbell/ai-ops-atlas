import { test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { openAtlas, settle, waitForScene, selectBuilding } from "./atlas";

/**
 * City realism (Labs flag cityRealism, Nov 30): the whole map before and after, by day and by night, at desktop and
 * iPhone width, plus a close view, and a renderer probe printed as `CITY {json}` (draws, triangles, programs) so
 * the change can be shown to add no draws. Screenshots on request only.
 *
 * Run: CITY_SHOTS=1 SHOT_DIR=... npx playwright test -c visual/local-chromium.config.ts city-realism
 */
const out = process.env.SHOT_DIR ?? "artifacts/city-realism";
test.skip(!process.env.CITY_SHOTS, "Screenshots on request only (CITY_SHOTS=1).");

async function probe(page: Page, label: string) {
  const r = await page.evaluate(async () => {
    const source = await (await fetch("/src/views/map3d/HillsCommunity.tsx")).text();
    const url = source.match(/from\s*["']([^"']*react-three_fiber[^"']*)["']/)?.[1];
    const fiber: typeof import("@react-three/fiber") = await import(url!);
    const canvas = [...document.querySelectorAll("canvas")].find((c) => fiber._roots.get(c))!;
    const st = fiber._roots.get(canvas)!.store.getState(), gl = st.gl;
    gl.info.autoReset = false; gl.info.reset(); gl.render(st.scene, st.camera);
    const res = { calls: gl.info.render.calls, triangles: gl.info.render.triangles, textures: gl.info.memory.textures, programs: gl.info.programs?.length ?? 0, environment: !!st.scene.environment };
    gl.info.autoReset = true;
    return res;
  });
  console.log(`CITY ${JSON.stringify({ label, ...r })}`);
}

for (const real of [false, true]) {
  for (const light of ["day", "night"] as const) {
    for (const vp of [{ w: 1512, h: 945, tag: "1512" }, { w: 390, h: 844, tag: "390" }]) {
      const name = `${vp.tag}-${light}-${real ? "after" : "before"}`;
      test(`city ${name}`, async ({ page }) => {
        test.setTimeout(600_000);
        mkdirSync(out, { recursive: true });
        await page.setViewportSize({ width: vp.w, height: vp.h });
        await openAtlas(page, { light, storage: { labs: { cityRealism: real }, graphicsPreset: "balanced" } });
        await waitForScene(page); await settle(page, 4);
        if (vp.tag === "1512") await probe(page, name);
        await page.screenshot({ path: `${out}/${name}.png` });
        if (vp.tag === "1512" && light === "day") {
          await selectBuilding(page, "Atlas Command Center");
          await settle(page, 4); await waitForScene(page);
          await page.screenshot({ path: `${out}/${vp.tag}-close-${real ? "after" : "before"}.png` });
        }
      });
    }
  }
}
