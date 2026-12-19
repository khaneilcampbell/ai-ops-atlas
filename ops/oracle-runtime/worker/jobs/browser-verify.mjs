// Browser check (qa.browser_verify, ATLAS-EXEC-001). Opens the approved pages Atlas names in a fresh,
// sandboxed Chromium, reads them and takes one screenshot. Fixed steps only: no clicks, no forms, no
// uploads, no downloads, no scripts from a model. Every navigation and every sub-request goes through
// the same guard; anything off the approved sites (navigations) or at a private address (anything) is
// blocked and counted. The browser and its context are thrown away after the job.
import { createHash } from "node:crypto";
import { checkUrl, publicHost } from "./url-guard.mjs";

const MAX_SHOT_BYTES = 140_000; // base64 stays under the site's 200,000-character limit

/** Loads Playwright only when a browser job runs, so the base worker image needs no browser. */
async function chromium() {
  const pw = await import("playwright-core").catch(() => import("playwright"));
  return pw.chromium;
}

export async function browserVerify(ctx, meta, deps = {}) {
  const tool = ctx?.tool;
  if (!tool || !Array.isArray(ctx.targets)) throw new Error("Atlas didn't send a browser check context.");
  const domains = tool.domains ?? [];
  const limits = tool.limits ?? {};
  const targets = ctx.targets.slice(0, limits.pagesPerRun ?? 1).map((t) => checkUrl(t, domains)).filter((v) => v.ok).map((v) => v.url.toString());
  if (!targets.length) throw new Error("No approved page to open.");
  const resolve = deps.publicHost ?? publicHost;
  const hostCache = new Map();
  const hostOk = async (host) => {
    if (!hostCache.has(host)) hostCache.set(host, await resolve(host));
    return hostCache.get(host);
  };

  const browserType = deps.chromium ?? (await chromium());
  // Chromium's own sandbox stays ON. The container needs Playwright's seccomp profile for it (README).
  const browser = await browserType.launch({ headless: true, chromiumSandbox: true, timeout: 30_000 });
  const blocked = [];
  const pages = [];
  let screenshot = null;
  try {
    const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block", permissions: [], viewport: { width: 1280, height: 800 }, javaScriptEnabled: true, bypassCSP: false, ignoreHTTPSErrors: false });
    context.setDefaultTimeout(Math.min(tool.timeoutMs ?? 60_000, 30_000));
    await context.route("**/*", async (route) => {
      const req = route.request();
      const url = req.url();
      if (/^(data|blob):/.test(url)) return route.continue();
      let u;
      try {
        u = new URL(url);
      } catch {
        blocked.push({ url: url.slice(0, 200), reason: "bad URL" });
        return route.abort("blockedbyclient");
      }
      const nav = req.isNavigationRequest() && req.frame() === req.frame().page().mainFrame();
      if (u.protocol !== "https:") {
        blocked.push({ url: url.slice(0, 200), reason: "not https" });
        return route.abort("blockedbyclient");
      }
      if (nav) {
        const v = checkUrl(url, domains);
        if (!v.ok) {
          blocked.push({ url: url.slice(0, 200), reason: v.reason });
          return route.abort("blockedbyclient");
        }
      }
      const h = await hostOk(u.hostname);
      if (!h.ok) {
        blocked.push({ url: url.slice(0, 200), reason: h.reason });
        return route.abort("blockedbyclient");
      }
      return route.continue();
    });
    context.on("download", (d) => void d.cancel().catch(() => undefined));

    for (const target of targets) {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e?.message ?? e).slice(0, 200)));
      page.on("dialog", (d) => void d.dismiss().catch(() => undefined));
      const started = Date.now();
      let resp = null;
      let failure = null;
      try {
        resp = await page.goto(target, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("load", { timeout: 10_000 }).catch(() => undefined);
      } catch (e) {
        failure = String(e?.message ?? e).split("\n")[0].slice(0, 300);
      }
      const finalUrl = page.url();
      const finalOk = checkUrl(finalUrl, domains).ok;
      const text = finalOk ? ((await page.locator("body").innerText({ timeout: 5_000 }).catch(() => "")) || "") : "";
      const capped = text.slice(0, limits.maxTextChars ?? 20_000);
      const facts = finalOk
        ? await page.evaluate(() => ({
            h1: document.querySelectorAll("h1").length,
            links: document.querySelectorAll("a[href]").length,
            imagesWithoutAlt: [...document.images].filter((i) => !i.hasAttribute("alt")).length,
            lang: document.documentElement.lang || null,
          })).catch(() => null)
        : null;
      const expect = typeof ctx.expectText === "string" ? ctx.expectText : null;
      const checks = [
        { check: "Page answered 2xx", pass: !!resp && resp.status() >= 200 && resp.status() < 300 },
        { check: "Stayed on the approved site", pass: finalOk },
        { check: "Has a title", pass: !!(await page.title().catch(() => "")) },
        ...(expect ? [{ check: `Shows "${expect}"`, pass: capped.toLowerCase().includes(expect.toLowerCase()) }] : []),
        { check: "No script errors", pass: errors.length === 0 },
      ];
      if (!screenshot && finalOk) {
        let shot = await page.screenshot({ type: "jpeg", quality: 55, fullPage: false }).catch(() => null);
        if (shot && shot.length > MAX_SHOT_BYTES) shot = await page.screenshot({ type: "jpeg", quality: 25, fullPage: false }).catch(() => null);
        if (shot && shot.length <= MAX_SHOT_BYTES) screenshot = { base64: shot.toString("base64"), sha256: createHash("sha256").update(shot).digest("hex"), bytes: shot.length, of: finalUrl };
      }
      pages.push({
        requested: target,
        finalUrl: finalOk ? finalUrl : "(left the approved sites; discarded)",
        status: resp ? resp.status() : null,
        title: (await page.title().catch(() => "")).slice(0, 200),
        textSha256: createHash("sha256").update(capped).digest("hex"),
        textChars: capped.length,
        facts,
        errors: errors.slice(0, 5),
        failure,
        checks,
        ms: Date.now() - started,
      });
      await page.close().catch(() => undefined);
    }
    await context.close().catch(() => undefined);
  } finally {
    await browser.close().catch(() => undefined);
  }

  const passed = pages.flatMap((p) => p.checks).filter((c) => c.pass).length;
  const total = pages.flatMap((p) => p.checks).length;
  const lines = [
    `# ${meta.missionCode}: browser check`,
    "",
    `Worker ${meta.workerId}, execution ${meta.executionId}, ${meta.startedAt} to ${new Date().toISOString()}.`,
    `Fresh sandboxed Chromium (Playwright), approved sites only (${domains.join(", ")}). Read-only: no clicks, forms, uploads or downloads.`,
    "",
    ...pages.flatMap((p) => [
      `## ${p.requested}`,
      `- Final URL: ${p.finalUrl}`,
      `- HTTP status: ${p.status ?? "none"}; title: ${p.title || "(none)"}; ${p.ms} ms`,
      `- Visible text: ${p.textChars} characters, sha256 ${p.textSha256}`,
      p.facts ? `- Page facts: ${p.facts.h1} h1, ${p.facts.links} links, ${p.facts.imagesWithoutAlt} images without alt text, lang ${p.facts.lang ?? "not set"}` : "- Page facts: not read",
      ...p.checks.map((c) => `- ${c.pass ? "PASS" : "FAIL"} ${c.check}`),
      ...(p.failure ? [`- Navigation error: ${p.failure}`] : []),
      ...(p.errors.length ? [`- Script errors: ${p.errors.join(" | ")}`] : []),
      "",
    ]),
    `Blocked requests: ${blocked.length}${blocked.length ? `\n${blocked.slice(0, 10).map((b) => `- ${b.url} (${b.reason})`).join("\n")}` : ""}`,
    screenshot ? `\nScreenshot of ${screenshot.of}: ${screenshot.bytes} bytes, sha256 ${screenshot.sha256}` : "\nNo screenshot taken.",
  ];
  return {
    summary: `${passed} of ${total} browser checks passed on ${pages.length} page(s); ${blocked.length} request(s) blocked.`,
    findings: pages.flatMap((p) => p.checks.filter((c) => !c.pass).map((c) => `${p.requested}: ${c.check} failed`)).slice(0, 20),
    markdown: lines.join("\n"),
    screenshot,
    pages,
    blocked,
  };
}
