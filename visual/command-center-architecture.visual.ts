import { test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { openAtlas, settle, waitForScene, selectBuilding } from "./atlas";

/**
 * Atlas Command Center architectural realism (Nov 30, milestone 1: exterior and shared materials), with Labs >
 * Command Center realism on. Fixed views framed on the building's own bounds (so the same script shoots the branch
 * before and after), the selected-building view, and the Inside cutaway, by day and night at desktop and iPhone
 * width, plus a renderer probe printed as `CCA {json}`. Screenshots on request only.
 *
 * Run: CCA_SHOTS=1 SHOT_DIR=... npx playwright test -c visual/local-chromium.config.ts command-center-architecture
 */
const out = process.env.SHOT_DIR ?? "artifacts/command-center-architecture";
test.skip(!process.env.CCA_SHOTS, "Screenshots on request only (CCA_SHOTS=1).");

/** Views as [name, eye offset, target offset] in shares of the building's size from its centre (entrance faces +x). */
const VIEWS: [string, number[], number[]][] = [
  ["hero", [0.95, 0.55, 0.55], [0.1, -0.15, 0]],
  ["entrance", [0.62, 0.05, 0.12], [0.3, -0.32, 0]],
  ["aerial", [0.7, 1.6, 0.9], [0, -0.2, 0]],
  ["side", [-0.15, 0.25, 1.05], [0, -0.2, 0]],
];

async function shoot(page: Page, prefix: string) {
  const shots = await page.evaluate(async (views) => {
    const source = await (await fetch("/src/views/map3d/HillsCommunity.tsx")).text();
    const url = source.match(/from\s*["']([^"']*react-three_fiber[^"']*)["']/)?.[1];
    const fiber: typeof import("@react-three/fiber") = await import(url!);
    const canvas = [...document.querySelectorAll("canvas")].find((c) => fiber._roots.get(c))!;
    const st = fiber._roots.get(canvas)!.store.getState(), gl = st.gl;
    const THREE = await import(/* @vite-ignore */ (await (await fetch("/src/views/map3d/Galleria.tsx")).text()).match(/from\s*["']([^"']*\/three[^"']*)["']/)![1]) as typeof import("three");
    const g = st.scene.getObjectByName("atlas-galleria")!;
    const box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const span = Math.max(s.x, s.z);
    gl.info.autoReset = false; gl.info.reset(); gl.render(st.scene, st.camera);
    const probe = { calls: gl.info.render.calls, triangles: gl.info.render.triangles, textures: gl.info.memory.textures, geometries: gl.info.memory.geometries, programs: gl.info.programs?.length ?? 0 };
    gl.info.autoReset = true;
    const t0 = performance.now(); for (let i = 0; i < 20; i++) gl.render(st.scene, st.camera); (gl.getContext() as WebGL2RenderingContext).finish();
    const msPerFrame = (performance.now() - t0) / 20;
    // The lobby door's marker (realism only): the entrance view looks at it from the forecourt.
    const door = st.scene.getObjectByName("cc-entrance"), dp = door?.getWorldPosition(new THREE.Vector3()), out = door?.userData.out as [number, number] | undefined;
    const pngs = views.map(([name, e, t]) => {
      if (name === "entrance" && dp && out) { st.camera.position.set(dp.x + out[0] * span * 0.42 - out[1] * span * 0.12, dp.y + span * 0.11, dp.z + out[1] * span * 0.42 + out[0] * span * 0.12); st.camera.lookAt(dp.x, dp.y + span * 0.04, dp.z); }
      else { st.camera.position.set(c.x + e[0] * span, c.y + e[1] * span, c.z + e[2] * span);
      st.camera.lookAt(c.x + t[0] * span, c.y + t[1] * s.y * 2, c.z + t[2] * span); }
      st.camera.updateMatrixWorld(); gl.shadowMap.needsUpdate = true; gl.render(st.scene, st.camera);
      return { name, png: canvas.toDataURL("image/png") };
    });
    return { probe: { ...probe, msPerFrame: Math.round(msPerFrame * 10) / 10 }, pngs };
  }, VIEWS);
  for (const s of shots.pngs) writeFileSync(`${out}/${prefix}-${s.name}.png`, Buffer.from(s.png.split(",")[1], "base64"));
  console.log(`CCA ${JSON.stringify({ label: prefix, ...shots.probe })}`);
  writeFileSync(`${out}/probe-${prefix}.json`, JSON.stringify(shots.probe, null, 1));
}

for (const light of ["day", "night"] as const) {
  for (const vp of [{ w: 1512, h: 945, tag: "1512" }, { w: 390, h: 844, tag: "390" }]) {
    test(`Command Center architecture ${vp.tag} ${light}`, async ({ page }) => {
      test.setTimeout(900_000);
      mkdirSync(out, { recursive: true });
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await openAtlas(page, { light, storage: { labs: { commandCenterRealism: true, strategyCenter: true }, graphicsPreset: "balanced" } });
      await waitForScene(page); await settle(page, 3);
      await selectBuilding(page, "Atlas Command Center"); await settle(page, 4); await waitForScene(page);
      await page.screenshot({ path: `${out}/${vp.tag}-${light}-selected.png` });
      await shoot(page, `${vp.tag}-${light}`);
      // The cutaway is shot at desktop width (on a phone the building panel covers Enter building).
      if (light === "night" || vp.tag === "390") return;
      await page.getByRole("button", { name: "Enter building", exact: true }).click();
      await page.clock.runFor(1200); await settle(page, 4); await waitForScene(page);
      const nav = page.getByRole("navigation", { name: "Choose Atlas Command Center floor" });
      for (const [label, slug] of [["All floors", "all"], ["Floor 2", "floor2"]]) {
        await nav.getByRole("button", { name: label, exact: true }).click(); await settle(page, 4); await waitForScene(page);
        await page.screenshot({ path: `${out}/${vp.tag}-inside-${slug}.png` });
      }
    });
  }
}
