// Mission heartbeat (ops/mission-heartbeat/worker.mjs on a Cloudflare cron, with
// .github/workflows/mission-heartbeat.yml as the by-hand run). Asks the Atlas site to re-check open
// missions: expired steps, decided approvals, the emergency stop. One POST, no body, no model call.
// The key it holds (ATLAS_MISSION_TICK_TOKEN) opens that one route and nothing else, and the route
// never creates work. Not set up yet reads as "skipped", never as a pass.

export const TICK_PATH = "/api/hooks/mission-tick";

/** What one beat means. `ok` false fails the workflow run, so GitHub emails Khaneil. */
export function judge({ url, token, status, body }) {
  if (!url || !token) return { ok: true, state: "skipped", line: "Not set up: the ATLAS_MISSION_TICK_TOKEN secret is missing from this repository (and must match the site). Nothing was sent." };
  if (status === 200) {
    const checked = Number(body?.checked);
    if (!Number.isInteger(checked) || checked < 0) return { ok: false, state: "failed", line: "Atlas answered 200 without a count of missions, so the check can't be trusted." };
    return checked === 0
      ? { ok: true, state: "idle", line: "No open mission. Nothing to do." }
      : { ok: true, state: "checked", line: `Re-checked ${checked} open mission${checked === 1 ? "" : "s"}.` };
  }
  const said = typeof body?.message === "string" ? ` Atlas said: ${body.message.slice(0, 200)}` : "";
  if (status === 401) return { ok: false, state: "failed", line: `Atlas refused the key (401). The repository secret and the site's ATLAS_MISSION_TICK_TOKEN don't match.${said}` };
  if (status === 0) return { ok: false, state: "failed", line: "The Atlas site didn't answer in time." };
  return { ok: false, state: "failed", line: `Atlas answered ${status}.${said}` };
}

/** Only https, only the site's own address; the path is fixed here, never taken from settings. */
export function tickUrl(site) {
  let u;
  try {
    u = new URL(String(site ?? "").trim());
  } catch {
    return null;
  }
  return u.protocol === "https:" && !u.username && !u.password ? `${u.origin}${TICK_PATH}` : null;
}

/** Seconds to wait before the one retry of a 503 (the database was busy for a moment). */
export const RETRY_AFTER_MS = 5_000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * `redirect` is "error" by default (Node); the Worker passes "manual", so a redirect reads as a failure.
 * A 503 (the site's database didn't answer in time) is tried once more after a short pause; any
 * other answer is final. Both tries only re-check missions, so a second one is harmless.
 */
export async function beat(env, fetcher = fetch, redirect = "error", wait = pause) {
  const token = (env.ATLAS_MISSION_TICK_TOKEN ?? "").trim();
  const url = tickUrl(env.ATLAS_SITE_URL);
  if (!url || !token) return judge({ url, token });
  let out;
  for (let attempt = 1; attempt <= 2; attempt++) {
    let status = 0;
    try {
      const res = await fetcher(url, { method: "POST", headers: { authorization: `Bearer ${token}` }, redirect, signal: AbortSignal.timeout(30_000) });
      status = res.status;
      const body = await res.json().catch(() => null);
      out = judge({ url, token, status, body });
    } catch {
      out = judge({ url, token, status: 0 });
    }
    if (status !== 503 || attempt === 2) break;
    await wait(RETRY_AFTER_MS);
  }
  if (out && !out.ok && /^Atlas answered 503/.test(out.line)) out = { ...out, line: `${out.line} (tried twice)` };
  return out;
}

// Run as a script (GitHub). Guarded so the Cloudflare Worker, which has no process.argv, can import it.
if (typeof process !== "undefined" && process.argv?.[1] && import.meta.url === `file://${process.argv[1]}`) {
  const out = await beat(process.env);
  console.log(`${out.state === "skipped" ? "::notice title=Mission heartbeat skipped::" : out.ok ? "" : "::error title=Mission heartbeat::"}${out.line}`);
  if (process.env.GITHUB_STEP_SUMMARY) (await import("node:fs")).appendFileSync(process.env.GITHUB_STEP_SUMMARY, `**Mission heartbeat: ${out.state}.** ${out.line}\n`);
  process.exit(out.ok ? 0 : 1);
}
