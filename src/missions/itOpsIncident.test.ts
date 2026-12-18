import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rosterFromFiles } from "../../server/executive/roster";
import { allowedTools } from "./governance";
import { checkMissionPlan } from "./graph";
import { INCIDENT_PACK, isItOpsWork, packText, verifyIncidentFindings } from "./itOpsIncident";
import { OPS_001, ops001, TEMPLATES } from "./templates";
import { workKind } from "./departments";

const catalogDir = new URL("../../catalog/", import.meta.url).pathname;
const files = Object.fromEntries(
  readdirSync(catalogDir)
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => [f, readFileSync(join(catalogDir, f), "utf8")]),
);
const PROJECTS = new Map(rosterFromFiles(files).map((a) => [a.id, a.projectId]));

const GOOD = {
  triage:
    "Orders failing from 14:04 [L10][L11]; gateway 504s [A3][L14] and checkout down 64% [A5]. Severity 1: customers cannot place orders.",
  security:
    "The payments TLS retry [A2][L5] recovered at once and is ruled out; auth-api latency [A1] resolved at 13:19 [L3], not related. No security cause.",
  rootCause:
    "Root cause: the orders-api v2.14.0 deploy [D3] cut DB_POOL_MAX from 40 to 4 [L7], so requests wait for a connection-pool slot and time out [L10][L13] while orders-db sits idle with 6 connections [A8][L20]. The log disk [A6] is unrelated.",
  remediation:
    "Roll back orders-api to v2.13.x or restore DB_POOL_MAX to 40 [D3]; confirm error rate back under 0.5% [M1]. Prevention: block pool-size changes without a load test.",
};

describe("OPS-001 incident pack", () => {
  it("is fictional and every item has a unique id", () => {
    const ids = [INCIDENT_PACK.services, INCIDENT_PACK.alerts, INCIDENT_PACK.deploys, INCIDENT_PACK.logs, INCIDENT_PACK.metrics].flat().map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(packText()).toContain("fictional");
    expect(packText()).toContain("[D3]");
  });

  it("plants the root cause in the evidence", () => {
    expect(INCIDENT_PACK.deploys[2]!.text).toMatch(/DB_POOL_MAX changed from 40 to 4/);
  });

  it("goes only to the incident steps", () => {
    expect(isItOpsWork("itops.root_cause")).toBe(true);
    expect(isItOpsWork("itops.verify")).toBe(false);
    expect(isItOpsWork("research.market")).toBe(false);
  });
});

describe("OPS-001 answer-key verification", () => {
  it("passes findings that name the change, the mechanism and the fix", () => {
    const r = verifyIncidentFindings(GOOD);
    expect(r.checks.filter((c) => !c.passed)).toEqual([]);
    expect(r.passed).toBe(true);
  });

  it("fails a red herring blamed as the cause", () => {
    const r = verifyIncidentFindings({ ...GOOD, rootCause: "The payments certificate rotation [D2] caused the outage." });
    expect(r.passed).toBe(false);
    expect(r.checks.find((c) => c.id === "red-herrings")?.passed).toBe(false);
    expect(r.checks.find((c) => c.id === "root-cause-change")?.passed).toBe(false);
  });

  it("fails invented evidence ids", () => {
    const r = verifyIncidentFindings({ ...GOOD, triage: GOOD.triage + " See [L99]." });
    expect(r.invented).toEqual(["L99"]);
    expect(r.passed).toBe(false);
  });

  it("fails a fix that doesn't reverse the change", () => {
    const r = verifyIncidentFindings({ ...GOOD, remediation: "Add more database CPU [A8]." });
    expect(r.checks.find((c) => c.id === "remediation")?.passed).toBe(false);
  });

  it("fails empty results (a dry run proves nothing)", () => {
    expect(verifyIncidentFindings({ triage: "", security: "", rootCause: "", remediation: "" }).passed).toBe(false);
  });
});

describe("OPS-001 template", () => {
  it("passes Atlas's plan checks inside its budget", () => {
    const r = checkMissionPlan(ops001(), { budgetUsd: TEMPLATES[OPS_001]!.budgetUsd, rosterProjects: PROJECTS });
    expect(r.ok ? [] : r.problems).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("uses at least four agents in at least three departments, behind one approval", () => {
    const p = ops001();
    const work = p.tasks.filter((t) => t.kind === "work" && !workKind(t.work)?.local);
    expect(new Set(work.map((t) => t.agentId)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(work.map((t) => t.department)).size).toBeGreaterThanOrEqual(3);
    expect(p.tasks.filter((t) => t.kind === "approval_gate")).toHaveLength(1);
    expect(p.estimatedCostUsd).toBeLessThanOrEqual(TEMPLATES[OPS_001]!.budgetUsd);
  });

  it("gives each incident agent a model call and a report, and nothing else outside Atlas", () => {
    for (const t of ops001().tasks.filter((x) => isItOpsWork(x.work))) {
      const tools = allowedTools(t.work, t.agentId);
      expect(tools).toContain("model.advanced");
      expect(tools).toContain("handoff.report");
      expect(tools).not.toContain("research.web_search");
    }
  });
});
