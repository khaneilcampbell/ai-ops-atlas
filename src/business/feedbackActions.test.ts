import { describe, expect, it } from "vitest";
import { objectiveById } from "./objectives";
import { ESCALATE_AT, THEMES, feedbackActions, fromInquiry, themeOf, type FeedbackItem } from "./feedbackActions";

// Sanitized, made-up messages; the names and emails exist only to prove they are never kept.
const item = (id: string, text: string, over: Partial<FeedbackItem> = {}): FeedbackItem => ({ id, receivedAt: `2027-01-0${(id.length % 8) + 1}T12:00:00Z`, channel: "inquiry", authenticated: true, authorized: true, provenance: "real", text, ...over });

describe("customer feedback to task-desk actions", () => {
  it("every theme's owner works on its objective", () => {
    for (const t of THEMES) {
      const o = objectiveById(t.objective);
      expect(o, t.id).toBeDefined();
      expect([o!.coordinatorAgentId, ...o!.supportingAgentIds], t.id).toContain(t.owner);
    }
  });

  it("makes one deduplicated action per theme, with owner, priority, objective and redacted evidence, needing approval", () => {
    const { actions } = feedbackActions([
      item("a1", "Does it connect to HubSpot? Email me at pat@example.com"),
      item("a22", "Any Zapier integration planned?"),
      item("a1", "Does it connect to HubSpot? Email me at pat@example.com"),
      item("b333", "How much is the weekly planner?"),
    ]);
    expect(actions.map((a) => [a.theme, a.count])).toEqual([["integration", 2], ["pricing", 1]]);
    const crm = actions[0];
    expect(crm.task).toMatchObject({ objective: "BJR-002", agentId: "benjaire-product-lab", priority: "medium", requiresApproval: true, source: "system", intakeKey: "feedback:integration:real:2027-01" });
    expect(crm.task.description).toContain("No message goes to a customer");
    expect(JSON.stringify(crm)).not.toContain("pat@example.com");
  });

  it("raises the priority when a theme repeats, and puts refunds first", () => {
    const many = Array.from({ length: ESCALATE_AT }, (_, i) => item(`r${"x".repeat(i)}`, "I was charged twice for the planner"));
    const { actions } = feedbackActions([item("q1", "I wish you sold a dark theme"), ...many]);
    expect(actions[0]).toMatchObject({ theme: "refund", count: 3, task: { priority: "critical", objective: "BJR-007", agentId: "commerce-operations-manager" } });
    expect(actions[1].task.priority).toBe("low");
  });

  it("uses only authenticated, authorized, non-spam feedback and counts what it skips", () => {
    const { actions, skipped } = feedbackActions([
      item("u1", "What's the price?", { authenticated: false }),
      item("u2", "What's the price?", { authorized: false }),
      item("s1", "Buy cheap followers", { category: "spam" }),
      item("s2", "Buy now", { spam: true }),
      item("o1", "Hello there"),
    ]);
    expect(actions).toEqual([]);
    expect(skipped).toEqual({ unauthenticated: 1, unauthorized: 1, spam: 2, duplicate: 0, unthemed: 1 });
  });

  it("keeps test feedback apart from real feedback", () => {
    const { actions } = feedbackActions([item("t1", "The download is broken", { provenance: "test" }), item("t22", "The download is broken")]);
    expect(actions).toHaveLength(2);
    const test = actions.find((a) => a.provenance === "test")!;
    expect(test.task.title.startsWith("[Test] ")).toBe(true);
    expect(test.task.intakeKey).toContain(":test:");
  });

  it("reads an inquiry's words only, never who sent it", () => {
    const f = fromInquiry({ id: "inq-0001abcd", received_at: "2027-01-02T10:00:00Z", category: "digital", category_label: "Digital Solutions", name: "Pat Lee", email: "pat@example.com", company: "Lee Co", message: "Is there an API?", host: "benjaire.com" });
    expect(JSON.stringify(f)).not.toMatch(/Pat Lee|pat@example.com|Lee Co/);
    expect(themeOf(f)).toBe("integration");
  });
});
