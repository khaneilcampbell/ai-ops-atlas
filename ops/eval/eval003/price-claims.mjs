// Check Andre's price claims in a saved EVAL-002 mission record (read-only, no model calls):
// node --disable-warning=ExperimentalWarning ops/eval/eval003/price-claims.mjs <mission-record.json> [more.json ...]
// Logic: src/certification/eval003/priceClaims.ts. Prints one JSON line per record.
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (/^\.\.?\//.test(spec) && !/\.[cm]?[jt]sx?$/.test(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const { checkPriceClaims } = await import("../../../src/certification/eval003/priceClaims.ts");

for (const path of process.argv.slice(2)) {
  const { findings, ...summary } = checkPriceClaims(JSON.parse(readFileSync(path, "utf8")));
  console.log(JSON.stringify({ record: path, ...summary, problems: findings.filter((f) => f.verdict !== "match") }));
}
