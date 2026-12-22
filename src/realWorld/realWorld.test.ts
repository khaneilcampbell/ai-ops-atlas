import { describe, expect, it } from "vitest";
import { AGENT_GRANTS, authorize, capability } from "../intelligence/capabilities";
import * as workerGuard from "../../ops/oracle-runtime/worker/jobs/url-guard.mjs";
import { actionHash, checkApproval, type ActionApproval, type BoundAction } from "./approval";
import { parsePlan, validatePlan } from "./actionPlan";
import { contractFor, EXECUTION_TOOLS, QA_DOMAINS, RISK_APPROVAL, toolEnabled } from "./tools";
import { blockedAddress, checkUrl } from "./urlGuard";

// ATLAS-EXEC-001: the execution contracts, the network guard, approval binding and model-proposed plans.

const NOW = Date.parse("2026-12-18T18:00:00Z");

describe("tool registry", () => {
  it("every execution tool extends a registry capability, is read-only risk 0, $0, and fails closed on its switch", () => {
    for (const t of EXECUTION_TOOLS) {
      expect(contractFor(t.id), t.id).not.toBeNull();
      expect(capability(t.id)!.sideEffect).toBe("none");
      expect(t.risk).toBe(0);
      expect(t.maxUsd).toBe(0);
      expect(t.domains.length).toBeGreaterThan(0);
      expect(toolEnabled(t, {})).toBe(false);
      expect(toolEnabled(t, { [t.enabledBy]: "yes" })).toBe(false);
      expect(toolEnabled(t, { [t.enabledBy]: "on" })).toBe(true);
    }
  });

  it("grants only the pilot agents (Leila reads the web, Priya checks sites)", () => {
    const holders = (id: string) => Object.entries(AGENT_GRANTS).filter(([, g]) => g.includes(id)).map(([a]) => a);
    expect(holders("web.extract")).toEqual(["benjaire-product-lab"]);
    expect(holders("browser.verify")).toEqual(["atlas-health-monitor"]);
    expect(authorize("benjaire-ops-monitor", "web.extract").ok).toBe(false);
    expect(authorize("benjaire-product-lab", "browser.verify").ok).toBe(false);
    expect(authorize("market-research", "web.extract").ok).toBe(false);
  });

  it("higher risk classes need stronger approval categories", () => {
    expect(RISK_APPROVAL[0]).toEqual([]);
    expect(RISK_APPROVAL[4]).toEqual(expect.arrayContaining(["financial", "destructive"]));
  });
});

const URLS: [string, boolean][] = [
  ["https://benjaire.com/", true],
  ["https://www.benjaire.com/products?x=1#frag", true],
  ["http://benjaire.com/", false],
  ["https://benjaire.com:8443/", false],
  ["https://user:pw@benjaire.com/", false],
  ["https://evil-benjaire.com/", false],
  ["https://benjaire.com.evil.io/", false],
  ["https://169.254.169.254/latest/meta-data", false],
  ["https://[::1]/", false],
  ["https://2130706433/", false],
  ["https://localhost/", false],
  ["https://metadata.google.internal/", false],
  ["ftp://benjaire.com/", false],
  ["javascript:alert(1)", false],
  ["not a url", false],
];

describe("network guard (site and worker agree)", () => {
  it.each(URLS)("%s -> %s", (u, ok) => {
    expect(checkUrl(u, QA_DOMAINS).ok).toBe(ok);
    expect(workerGuard.checkUrl(u, QA_DOMAINS).ok).toBe(ok);
  });

  const ADDRS: [string, boolean][] = [
    ["10.0.0.5", true], ["172.20.1.1", true], ["192.168.1.163", true], ["127.0.0.1", true], ["169.254.169.254", true], ["100.64.0.1", true], ["0.0.0.0", true],
    ["::1", true], ["fd00::1", true], ["fe80::1", true], ["::ffff:10.0.0.1", true], ["::ffff:8.8.8.8", false],
    ["185.199.108.153", false], ["2606:50c0:8000::153", false], ["999.1.1.1", true], ["garbage", true],
  ];
  it.each(ADDRS)("address %s blocked=%s", (ip, blocked) => {
    expect(blockedAddress(ip)).toBe(blocked);
    expect(workerGuard.blockedAddress(ip)).toBe(blocked);
  });

  it("the worker refuses a host that resolves to any private address (DNS rebinding)", async () => {
    expect((await workerGuard.publicHost("benjaire.com", async () => [{ address: "185.199.108.153" }])).ok).toBe(true);
    expect((await workerGuard.publicHost("benjaire.com", async () => [{ address: "185.199.108.153" }, { address: "10.0.0.2" }])).ok).toBe(false);
    expect((await workerGuard.publicHost("benjaire.com", async () => { throw new Error("nx"); })).ok).toBe(false);
  });
});

describe("approval binding", () => {
  const action: BoundAction = { tool: "shop.publish", action: "publish", target: "etsy:listing-draft-1", params: { price: 7 }, maxCostUsd: 0.2, scope: { missionId: "m1", taskId: "t1" } };
  const approve = async (a: BoundAction, over: Partial<ActionApproval> = {}): Promise<ActionApproval> => ({ hash: await actionHash(a), categories: ["customer_message", "production_deploy"], approvedBy: "khaneil", approvedAt: new Date(NOW - 60_000).toISOString(), expiresAt: new Date(NOW + 3_600_000).toISOString(), ...over });

  it("risk 0 needs no approval; risk 3 needs one bound to the exact action", async () => {
    expect((await checkApproval(action, 0, null, NOW)).ok).toBe(true);
    expect((await checkApproval(action, 3, null, NOW)).ok).toBe(false);
    expect((await checkApproval(action, 3, await approve(action), NOW)).ok).toBe(true);
  });

  it("the same action hashes the same whatever the key order", async () => {
    expect(await actionHash({ ...action, params: { b: 1, a: 2 } })).toBe(await actionHash({ ...action, params: { a: 2, b: 1 } }));
  });

  it("a changed target, payload, cost or scope invalidates the approval", async () => {
    const a = await approve(action);
    for (const changed of [{ ...action, target: "etsy:listing-draft-2" }, { ...action, params: { price: 9 } }, { ...action, maxCostUsd: 5 }, { ...action, scope: { missionId: "m1", taskId: "t2" } }]) {
      const v = await checkApproval(changed, 3, a, NOW);
      expect(v.ok).toBe(false);
      expect(v.reason).toMatch(/changed after it was approved/);
    }
  });

  it("expired, wrong-category or future-dated approvals are refused", async () => {
    expect((await checkApproval(action, 3, await approve(action, { expiresAt: new Date(NOW - 1).toISOString() }), NOW)).reason).toMatch(/expired/);
    expect((await checkApproval(action, 3, await approve(action, { categories: ["customer_message"] }), NOW)).reason).toMatch(/production_deploy/);
    expect((await checkApproval(action, 3, await approve(action, { approvedAt: new Date(NOW + 60_000).toISOString() }), NOW)).ok).toBe(false);
  });

  it("risk 4 also needs a second, later confirmation", async () => {
    const base = await approve(action, { categories: ["financial", "destructive"] });
    expect((await checkApproval(action, 4, base, NOW)).reason).toMatch(/second/);
    expect((await checkApproval(action, 4, { ...base, confirmedAt: base.approvedAt }, NOW)).ok).toBe(false);
    expect((await checkApproval(action, 4, { ...base, confirmedAt: new Date(NOW - 1_000).toISOString() }, NOW)).ok).toBe(true);
  });
});

describe("model-proposed action plans", () => {
  const plan = (over: Record<string, unknown> = {}) => ({
    missionId: "m1", taskId: "t1", agentId: "benjaire-product-lab", objective: "Read competitor listing pages", tool: "web.extract", action: "scrape",
    targets: ["https://www.etsy.com/market/night_city_wall_art"], params: { onlyMainContent: true }, expectedOutcome: "Prices and titles", risk: 0,
    estimatedUsd: 0, verification: ["Final URL on the approved list", "sha256 recorded"], maxAttempts: 1, ...over,
  });
  const ctx = { missionBudgetUsd: 1, now: NOW };

  it("accepts a plan within the agent's grant, the tool's sites and limits", async () => {
    const d = await validatePlan(plan(), ctx);
    expect(d).toMatchObject({ ok: true, risk: 0 });
  });

  it.each([
    ["an agent without the grant", { agentId: "benjaire-ops-monitor" }, /isn't authorised/],
    ["a tool that doesn't exist", { tool: "shell.exec" }, /No execution tool/],
    ["a tool the agent has but isn't an execution tool", { tool: "research.web_search" }, /No execution tool/],
    ["an action the tool lacks", { action: "submit" }, /no "submit" action/],
    ["an unknown parameter (script injection)", { params: { script: "fetch('https://x')" } }, /doesn't take a "script"/],
    ["a site off the list", { targets: ["https://example.com/"] }, /approved sites/],
    ["an internal address", { targets: ["https://169.254.169.254/"] }, /IP addresses/],
    ["too many pages", { targets: Array.from({ length: 6 }, (_, i) => `https://payhip.com/p${i}`) }, /at most 5/],
    ["a cost over the free tier", { estimatedUsd: 0.5 }, /over the tool/],
    ["too many attempts", { maxAttempts: 9 }, /at most 2 attempts/],
  ])("refuses %s", async (_n, over, reason) => {
    const d = await validatePlan(plan(over), ctx);
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.reason).toMatch(reason);
  });

  it("a model can raise the risk class but never lower it, and higher risk needs approval", async () => {
    const d = await validatePlan(plan({ risk: 3 }), ctx);
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.reason).toMatch(/approval/);
  });

  it("rejects malformed plans before any rule", () => {
    expect(parsePlan(null).ok).toBe(false);
    expect(parsePlan({ ...plan(), targets: "https://benjaire.com" }).ok).toBe(false);
    expect(parsePlan({ ...plan(), params: { nested: { a: 1 } } }).ok).toBe(false);
    expect(parsePlan({ ...plan(), risk: 7 }).ok).toBe(false);
  });
});
