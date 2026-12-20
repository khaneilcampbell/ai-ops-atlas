// Runs the n8n count step (ops/feeds/business-counts.workflow.js) on mocked table rows and checks that what it
// sends is exactly what Atlas accepts (src/data/businessCounts.ts): numbers only, never a name or email.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseBusinessCounts } from "../../src/data/businessCounts";

const src = readFileSync(new URL("./business-counts.workflow.js", import.meta.url), "utf8");
const COUNT_CODE = new Function(`${src.slice(0, src.indexOf("const daily")).replace(/^import .*$/m, "")}\nreturn COUNT_CODE;`)();
const run = (tables) => {
  const $ = (n) => ({ all: () => (tables[n] ?? []).map((json) => ({ json })) });
  return new Function("$", "$execution", "$workflow", COUNT_CODE)($, { id: "7" }, { id: "wf" })[0].json;
};
const day = (d) => new Date(Date.now() - d * 86_400_000).toISOString();

describe("business data counts (n8n step)", () => {
  const out = run({
    Applications: [{ status: "Draft", drafted_at: day(1), company: "Acme", cover_note: "secret" }, { status: "submitted", submitted_at: day(2) }, { status: "jane@example.com" }],
    Products: [{ status: "published", published_at: day(40) }],
    Orders: [{ paid_at: day(3), amount_cents: 1900, delivered: true, email: "buyer@example.com", name: "Buyer" }, { paid_at: day(60), amount_cents: 500 }],
    Inquiries: [{ status: "new", received_at: day(1), is_spam: false, message: "hi", email: "x@y.z" }, { status: "spam", is_spam: true, received_at: day(20) }],
  });
  it("counts rows, statuses and fixed figures", () => {
    const by = Object.fromEntries(out.body.counts.map((c) => [c.source, c]));
    expect(by.career_applications).toMatchObject({ total: 3, figures: { submitted: 1, submitted_7d: 1, drafted: 1 } });
    expect(by.shop_orders).toMatchObject({ total: 2, byStatus: { delivered: 1, paid: 1 }, figures: { paid: 2, paid_30d: 1, delivered: 1, revenue_cents_30d: 1900 } });
    expect(by.flow_inquiries.figures).toEqual({ received_7d: 1, spam: 1 });
    expect(out.run).toBe("n8n:wf:7");
  });
  it("sends nothing Atlas would refuse, and no name, email or message", () => {
    expect(parseBusinessCounts(out.body)).toMatchObject({ ok: true });
    const text = JSON.stringify(out.body);
    for (const leak of ["@", "jane", "Acme", "secret", "Buyer", "hi\""]) expect(text).not.toContain(leak);
  });
});

// ATLAS-GENESIS-001 G-2: the live run answered {"error":"Credentials not found"} for days and still ended as
// success. The check step must fail the run unless Atlas actually saved (or skipped as a retry) the counts.
const CHECK_CODE = new Function(`${src.slice(src.indexOf("const CHECK_CODE"), src.indexOf("const check =")).replace("const CHECK_CODE =", "return")}`)();
const check = (json) => new Function("$input", CHECK_CODE)({ first: () => ({ json }) });

describe("business data counts (Atlas answer check)", () => {
  it("passes when Atlas saved or skipped the rows", () => {
    expect(check({ statusCode: 201, body: { saved: 4, skipped: 0, countedAt: "2026-12-19T11:30:00.000Z" } })[0].json).toMatchObject({ saved: 4 });
    expect(check({ statusCode: 200, body: { saved: 0, skipped: 4 } })[0].json).toMatchObject({ skipped: 4 });
  });
  it("fails the run on a missing credential, a refusal or no answer", () => {
    expect(() => check({ error: "Credentials not found" })).toThrow(/Credentials not found/);
    expect(() => check({ statusCode: 403, body: { message: "This key can't add business counts." } })).toThrow(/HTTP 403/);
    expect(() => check({ statusCode: 400, body: { message: "Business counts were refused." } })).toThrow(/HTTP 400/);
    expect(() => check({})).toThrow(/no answer/);
  });
  it("runs the check right after the POST", () => {
    expect(src).toMatch(/\.to\(post\)\.to\(check\)/);
  });
});
