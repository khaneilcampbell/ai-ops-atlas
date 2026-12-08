import { describe, expect, it } from "vitest";
import { EMPTY_DATA, type BusinessData, type Expense, type Sale } from "../business/types";
import { catalog } from "../catalog";
import { KHANEIL, type StoredTask } from "../tasks/types";
import { agentAlignment, briefing, domainSummaries, kpiCards, KPI_IDS, lastMonths, type DashboardInput } from "./dashboard";
import { LIFE_STRATEGY_SEEDS } from "./seeds";
import { DEFAULT_SETTINGS, parseSettings } from "./settings";

const AT = "2026-12-04T15:00:00.000Z";
const NOW = new Date(AT);

const sale = (over: Partial<Sale> = {}): Sale => ({ id: `s-${Math.random()}`, provenance: "real", source: "Stripe", createdAt: AT, createdBy: KHANEIL, updatedAt: AT, orderRef: `o-${Math.random()}`, productRef: "flow", date: "2026-12-02", currency: "USD", grossCents: 10_000, refundCents: 0, feeCents: 300, verification: "verified", rev: 1, ...over });
const expense = (over: Partial<Expense> = {}): Expense => ({ id: `e-${Math.random()}`, provenance: "real", source: "Invoice", createdAt: AT, createdBy: KHANEIL, updatedAt: AT, date: "2026-12-01", vendor: "Cloudflare", category: "infrastructure", basis: "actual", currency: "USD", amountCents: 2_000, rev: 1, ...over });
const task = (over: Partial<StoredTask> = {}): StoredTask => ({
  id: `t-${Math.random()}`, title: "t", description: "", status: "queued", priority: "medium", source: "manual", dependencyIds: [], requiresApproval: false, createdAt: AT, updatedAt: AT,
  rev: 1, createdBy: KHANEIL, categories: [], maxAttempts: 3, attempts: [], approvals: [], artifacts: [], usage: [], events: [], eventsTrimmed: 0, ...over,
});

const input = (over: Omit<Partial<DashboardInput>, "business"> & { business?: Partial<BusinessData> } = {}): DashboardInput => ({
  seeds: LIFE_STRATEGY_SEEDS,
  measurements: [],
  tasks: [],
  agents: catalog.agents,
  now: NOW,
  ...over,
  business: { ...EMPTY_DATA, ...over.business },
});

const card = (i: DashboardInput, id: string) => kpiCards(i).find((k) => k.id === id)!;

describe("KPI cards", () => {
  it("show all ten indicators, every one with a source", () => {
    const cards = kpiCards(input());
    expect(cards.map((c) => c.id)).toEqual([...KPI_IDS]);
    for (const c of cards) expect(c.source.length, c.id).toBeGreaterThan(10);
  });

  it("never invent a number: with no records every card says not recorded", () => {
    for (const c of kpiCards(input())) expect(c.value.kind, c.id).toBe("missing");
  });

  it("count only verified real sales toward business revenue, net of refunds and fees", () => {
    const i = input({ business: { sales: [sale(), sale({ verification: "manual" }), sale({ provenance: "test" }), sale({ refundCents: 1_000 })], expenses: [expense()] } });
    // Two verified real sales: 9,700 + 8,700 cents net.
    expect(card(i, "business_revenue").value).toEqual({ kind: "value", text: "$184", at: null });
    expect(card(i, "business_profit").value).toMatchObject({ kind: "value", text: "$164" });
    expect(card(i, "business_revenue").trend).toHaveLength(6);
  });

  it("flag profit that rests on estimated costs", () => {
    const i = input({ business: { sales: [sale()], expenses: [expense({ basis: "estimated" })] } });
    expect((card(i, "business_profit").value as { text: string }).text).toMatch(/estimated/);
  });

  it("mark personal money cards and show draft targets as unconfirmed", () => {
    const i = input();
    expect(["employment_income", "monthly_income", "debt", "emergency_savings"].every((id) => card(i, id).personal)).toBe(true);
    expect(card(i, "business_revenue").personal).toBe(false);
    expect(card(i, "business_revenue").target).toBe("$1,000 (draft, unconfirmed)");
    expect(card(i, "debt").target).toBe("Not set (draft)");
  });

  it("report objectives completed only once some are confirmed", () => {
    expect(card(input(), "objectives_completed").value).toMatchObject({ kind: "missing", reason: expect.stringContaining("10 drafts") });
  });
});

describe("domains, agents and briefing", () => {
  it("summarise six domains with real catalog agents and Benjaire links", () => {
    const tasks = [task({ agentId: "career-studio-lead" }), task({ agentId: "career-studio-lead", status: "completed" })];
    const d = domainSummaries(input({ tasks }));
    expect(d).toHaveLength(6);
    const career = d.find((x) => x.domain.id === "career")!;
    expect(career.openTasks).toBe(1);
    expect(career.drafts).toBe(3); // LS-001, LS-007, LS-008
    expect(d.find((x) => x.domain.id === "business")!.linked.length).toBe(8);
    expect(d.find((x) => x.domain.id === "wellbeing")!.agents).toEqual([]);
  });

  it("count unaligned open tasks and approvals, and recent work per agent", () => {
    const tasks = [
      task({ agentId: "career-studio-lead", objective: "LS-001" }),
      task({ status: "awaiting_approval" }),
      task({ agentId: "career-studio-lead", status: "completed", updatedAt: AT }),
      task({ agentId: "career-studio-lead", status: "failed", updatedAt: "2026-10-01T00:00:00Z" }),
    ];
    const a = agentAlignment(input({ tasks }));
    expect(a.openTotal).toBe(2);
    expect(a.unaligned).toBe(1);
    expect(a.awaitingApproval).toHaveLength(1);
    const cs = a.agents.find((x) => x.id === "career-studio-lead")!;
    expect([cs.open, cs.completed30d, cs.failed30d]).toEqual([1, 1, 0]);
    expect(a.agents.some((x) => x.id === "agent-operations-lead")).toBe(true);
  });

  it("brief with sourced facts only and keeps AI recommendations off", () => {
    const b = briefing(input({ tasks: [task({ status: "awaiting_approval" })] }));
    expect(b.generatedAt).toBe(AT);
    expect(b.facts.every((f) => f.source.length > 0)).toBe(true);
    expect(b.facts.find((f) => f.section === "Decisions")!.text).toBe("1 item waiting for your approval.");
    expect(b.preparedBy).toBe("Yusuf Demir");
    expect(b.facts.find((f) => f.section === "Benjaire")!.text).toMatch(/No verified sales/);
    expect(b.recommendations.state).toBe("off");
  });

  it("lists the last months oldest first", () => {
    expect(lastMonths(NOW, 3).map((m) => [m.label, m.from, m.to])).toEqual([["Oct", "2026-10-01", "2026-10-31"], ["Nov", "2026-11-01", "2026-11-30"], ["Dec", "2026-12-01", "2026-12-31"]]);
  });
});

describe("settings", () => {
  it("fall back to defaults and drop unknown cards", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ hiddenKpis: ["debt", "nope", "debt"], maskPersonal: false })).toEqual({ version: 1, hiddenKpis: ["debt"], maskPersonal: false, domainWeights: DEFAULT_SETTINGS.domainWeights });
    expect(parseSettings({ maskPersonal: "yes" }).maskPersonal).toBe(true);
  });
});
