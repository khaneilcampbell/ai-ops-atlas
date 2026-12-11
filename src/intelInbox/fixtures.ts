// Test packets for the Shared Intelligence Inbox. Made up, test-only: DUET-HO-9xxx ids never reach
// docs/intel/inbox/. A small schema stands in for docs/intel/handoff.schema.json so these tests
// check the inbox rules; src/intelInbox/inbox.test.ts checks the real schema against the real inbox.

import type { Packet } from "./checks";

export const TEST_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  required: ["schema_version", "handoff_id", "mission", "source", "handoff_type", "findings", "evidence", "security"],
  properties: {
    schema_version: { const: "1.0" },
    handoff_id: { type: "string", pattern: "^DUET-HO-[0-9]{4,6}$" },
    supersedes: { type: ["string", "null"] },
    mission: {
      type: "object",
      required: ["code"],
      properties: { code: { type: "string" }, atlas_mission_id: { type: ["string", "null"], format: "uuid" } },
    },
    source: { type: "object", required: ["origin"], properties: { origin: { const: "claude_duet" } } },
    handoff_type: { enum: ["research_findings", "organizational_recommendation", "engineering_requirements", "architecture_assessment", "security_assessment", "outcome_evaluation"] },
    findings: { type: "array" },
    evidence: { type: "array", items: { type: "object", required: ["id", "reference"], properties: { date: { type: "string", format: "date" } } } },
    security: { type: "object", required: ["contains_secrets"], properties: { contains_secrets: { const: false } } },
  },
} as const;

export const MISSION_UUID = "0b7c6a52-3a1e-4c55-9f0e-2d8a1e4b9c10";

export function goodPacket(over: Partial<Packet> = {}): Packet {
  return {
    schema_version: "1.0",
    handoff_id: "DUET-HO-9001",
    supersedes: null,
    mission: { code: "TEST-001", atlas_mission_id: MISSION_UUID, objective: "Prove the inbox end to end", area: "business" },
    source: { origin: "claude_duet", target_department: "business_operations", target_agent: "commerce-operations-manager", requested_by: "Khaneil" },
    handoff_type: "engineering_requirements",
    summary: "Two requirements for the test mission.",
    findings: [
      { id: "F1", label: "fact", statement: "The listing fee is a fixed amount per item.", evidence_ids: ["E1"] },
      { id: "F2", label: "hypothesis", statement: "Bundles sell better than single items.", evidence_ids: ["E1", "E2"] },
    ],
    evidence: [
      { id: "E1", reference: "https://example.com/fees", date: "2026-12-10", verified: true, title: "Fee page" },
      { id: "E2", reference: "docs/intel/PROTOCOL.md", date: "2026-12-10", verified: false },
    ],
    recommended_decisions: [
      {
        id: "D1",
        title: "Pick the launch price",
        options: [{ label: "$24 bundle" }, { label: "$39 personalized" }],
        recommendation: "$24 bundle",
        rationale: "Lowest price that clears fees.",
        owner: "Khaneil",
        status: "proposed",
        evidence_ids: ["E1"],
      },
    ],
    implementation: { read_first: ["docs/intel/PROTOCOL.md", "https://example.com/brief"] },
    approvals: [{ action: "Start the build", status: "pending" }],
    atlas_mapping: { target_table: "department_handoffs", message_type: "task_handoff", correlation_id: "TEST-001" },
    security: { contains_secrets: false, sensitivity: "internal" },
    lifecycle: { state: "delivered" },
    ...over,
  };
}

export const file = (p: Packet, name = `docs/intel/inbox/${String(p.handoff_id)}.json`) => ({ name, raw: JSON.stringify(p, null, 2) });
