import { expect, type Page } from "@playwright/test";
import { settle } from "./atlas";
import { answer, NOW } from "./github";

/**
 * Opens Atlas as the Mac app: a stand-in window.__TAURI_INTERNALS__ answers the Rust shell's commands
 * the way it does after asking the site with the website sync key. `reads` maps live_owner_read kinds
 * to their answers; every other command answers null (website sync's "not set up" for the live ones).
 */
export async function openMacAtlas(page: Page, reads: Record<string, unknown>) {
  await page.exposeFunction("__atlasGithub", (path: string) => answer(path) ?? null);
  await page.addInitScript(
    ({ reads }) => {
      let id = 1;
      // actions_audit returns a list in Rust (Vec<AuditRecord>), never null: Intel → Activity reads it.
      const answers: Record<string, unknown> = { vault_status: { state: "unlocked" }, vault_unlock: { state: "unlocked" }, actions_audit: [] };
      (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
        transformCallback: () => id++,
        unregisterCallback: () => undefined,
        convertFileSrc: (p: string) => p,
        invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
          if (cmd === "github_get") {
            const body = await (window as unknown as { __atlasGithub: (p: string) => Promise<unknown> }).__atlasGithub(String(args.path));
            return { status: body == null ? 404 : 200, etag: null, authed: true, rate: null, body };
          }
          if (cmd === "live_owner_read") return reads[String(args.kind)] ?? null;
          if (cmd.startsWith("plugin:event|")) return id++;
          return cmd in answers ? answers[cmd] : null;
        },
      };
    },
    { reads },
  );
  await page.addInitScript(() => {
    localStorage.clear();
    for (const [k, v] of Object.entries({ mapMode: "2d", installHintDismissed: true, timeZone: "UTC", settings: { startOn: "map" } })) localStorage.setItem(`atlas:${k}`, JSON.stringify(v));
  });
  // The Mac app waits a moment before asking for Touch ID (VaultGate), so let that timer run.
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await page.clock.fastForward(1000);
  await expect(page.locator(".nav-item").first()).toBeVisible();
  await settle(page);
}
