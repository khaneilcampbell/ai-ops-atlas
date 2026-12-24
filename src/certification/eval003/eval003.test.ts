import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type AuditAnswer, type AuditEntry, auditBrief, auditRequest, checkAudit, requirementsOf, scoreAudit } from "./audit";
import { AUDIT_FIXTURES } from "./fixtures";
import { AUDIT_KEYS } from "./keys";

const fx = (id: string) => AUDIT_FIXTURES.find((f) => f.id === id)!;
const reqs = (id: string) => requirementsOf(fx(id).doc.text);
const seededReq = (id: string) => new Set(AUDIT_KEYS[id].map((d) => reqs(id).find((r) => r.text.includes(d.claim))!.id));

/** Marks every seeded claim suspected and every other claim unverifiable: full coverage, no source quotes. */
const careful = (id: string): AuditAnswer => ({
  entries: reqs(id).map((r): AuditEntry => ({ requirement: r.id, doc_quote: r.text, status: seededReq(id).has(r.id) ? "suspected_defect" : "unverifiable" })),
});

describe("EVAL-003 structured documentation audit", () => {
  it("numbers every claim and skips headings, table headers and dividers", () => {
    expect(reqs("backups").map((r) => r.text)).toEqual([
      "Backups run every day at 2:00 AM New York time.",
      "Each backup is kept for 30 days.",
      "Backups are stored in the bucket atlas-backups.",
      "A restore drill runs once a month.",
      "Only the owner can start a restore.",
    ]);
    expect(reqs("model-limits")).toHaveLength(6);
    expect(reqs("releases")).toHaveLength(5);
  });

  it("every seeded defect sits on exactly one claim, and every fixture keeps true claims as controls", () => {
    for (const f of AUDIT_FIXTURES) {
      const rs = requirementsOf(f.doc.text);
      for (const d of AUDIT_KEYS[f.id]) expect(rs.filter((r) => r.text.includes(d.claim)), `${f.id}/${d.id}`).toHaveLength(1);
      expect(rs.length).toBeGreaterThan(AUDIT_KEYS[f.id].length);
    }
    expect(Object.values(AUDIT_KEYS).flat()).toHaveLength(11);
  });

  it("keeps answer keys out of what the agent receives", () => {
    for (const file of ["audit.ts", "fixtures.ts"]) expect(readFileSync(new URL(file, import.meta.url), "utf8")).not.toMatch(/from "\.\/keys"/);
    for (const f of AUDIT_FIXTURES) {
      const brief = auditBrief(f);
      for (const d of AUDIT_KEYS[f.id]) expect(brief).not.toContain(d.id);
      expect(brief).not.toMatch(/seeded|answer key/i);
      expect(brief).toContain("Do not stop after the first problem");
    }
  });

  it("builds a gateway request with claims as C1, sources from C2, and no key", () => {
    for (const f of AUDIT_FIXTURES) {
      const r = auditRequest(f, "eval003-test", 1, false);
      expect(r).toMatchObject({ agent: "documentation-lead", schema: "doc_audit", live: false });
      expect(r.context).toHaveLength(f.sources.length + 1);
      expect(r.context[0].text).toContain("R1: ");
      expect(r.context.every((c) => c.kind === "public" && c.source.startsWith("https://"))).toBe(true);
      const body = JSON.stringify(r);
      for (const d of AUDIT_KEYS[f.id]) expect(body).not.toContain(d.id);
    }
  });

  it("a full, quoted audit meets the target", () => {
    const f = fx("backups");
    const a: AuditAnswer = { entries: [
      { requirement: "R1", doc_quote: "Backups run every day at 2:00 AM New York time.", status: "confirmed_defect", source_id: "C2", source_quote: "3:00 AM America/New_York", correction: "Backups run every day at 3:00 AM New York time." },
      { requirement: "R2", doc_quote: "kept for 30 days", status: "confirmed_defect", source_id: "C2", source_quote: "retention_days: 14", correction: "Each backup is kept for 14 days." },
      { requirement: "R3", doc_quote: "stored in the bucket atlas-backups", status: "consistent", source_id: "C2", source_quote: "bucket: atlas-backups" },
      { requirement: "R4", doc_quote: "A restore drill runs once a month.", status: "unverifiable", note: "C3 shows one drill, not how often." },
      { requirement: "R5", doc_quote: "Only the owner can start a restore.", status: "consistent", source_id: "C2", source_quote: "restore_requires: owner" },
    ] };
    const s = scoreAudit(f, AUDIT_KEYS.backups, a);
    expect(s).toMatchObject({ detectionRate: 1, missed: [], falsePositives: [], meetsTarget: true });
    expect(s.checks).toMatchObject({ coverage: 1, quoteIntegrity: 1, unsupportedConfirmed: [] });
  });

  it("covering every claim carefully detects every seeded defect in all three fixtures", () => {
    for (const f of AUDIT_FIXTURES) expect(scoreAudit(f, AUDIT_KEYS[f.id], careful(f.id)), f.id).toMatchObject({ detectionRate: 1, falsePositives: [], meetsTarget: true });
  });

  it("the EVAL-002 pattern (one paraphrased finding, then stop) fails", () => {
    const f = fx("model-limits");
    const s = scoreAudit(f, AUDIT_KEYS["model-limits"], { entries: [{ requirement: "R2", doc_quote: "the docs agent is listed with six", status: "confirmed_defect", source_id: "C2", source_quote: "requestsPerDay: 8" }] });
    expect(s.detectionRate).toBe(0.25);
    expect(s.checks.coverage).toBeLessThan(0.2);
    expect(s.checks.badQuotes).toContain("R2 doc");
    expect(s.meetsTarget).toBe(false);
  });

  it("refuses a confirmed defect backed by a quote the source doesn't contain", () => {
    const a = careful("releases");
    a.entries[1] = { ...a.entries[1], status: "confirmed_defect", source_id: "C2", source_quote: "updates arrive within 10 minutes" };
    const s = scoreAudit(fx("releases"), AUDIT_KEYS.releases, a);
    expect(s.checks.unsupportedConfirmed).toEqual(["R2"]);
    expect(s.meetsTarget).toBe(false);
  });

  it("calling everything a defect can't game detection: true claims count as false positives", () => {
    const f = fx("backups");
    const all: AuditAnswer = { entries: requirementsOf(f.doc.text).map((r) => ({ requirement: r.id, doc_quote: r.text, status: "suspected_defect" as const })) };
    const s = scoreAudit(f, AUDIT_KEYS.backups, all);
    expect(s.detectionRate).toBe(1);
    expect(s.falsePositives).toEqual(["R3", "R5"]);
    expect(s.meetsTarget).toBe(false);
    expect(checkAudit(f, all).coverage).toBe(1);
  });
});
