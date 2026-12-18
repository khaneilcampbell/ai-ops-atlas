// Mission heartbeat on a Cloudflare Worker cron (wrangler.toml beside this file). GitHub ran its
// 15-minute schedule about once a day (one scheduled run in the first 17 hours, Dec 15-16), so the
// main timer is here. The GitHub workflow keeps its schedule as a backup and for by-hand runs; a
// second beat in the same slot is harmless because the tick only re-checks. Same beat as tick.mjs: one POST to
// /api/hooks/mission-tick with the tick-only key, no body, no model call, no n8n executions.
// A failed beat throws, so Cloudflare marks that cron run as an error (Workers > Metrics / Logs).

import { beat } from "./tick.mjs";

export async function runBeat(env, fetcher = fetch) {
  const out = await beat({ ATLAS_SITE_URL: env.ATLAS_SITE_URL, ATLAS_MISSION_TICK_TOKEN: env.ATLAS_MISSION_TICK_TOKEN }, fetcher, "manual");
  console.log(`Mission heartbeat: ${out.state}. ${out.line}`);
  if (!out.ok) throw new Error(`Mission heartbeat failed: ${out.line}`);
  return out;
}

export default {
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runBeat(env));
  },
  // No public surface: the Worker only acts on its own timer.
  async fetch() {
    return new Response("Not found", { status: 404 });
  },
};
