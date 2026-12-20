// Shared Intelligence Inbox (docs/intel/PROTOCOL.md): validates Claude Duet handoff packets in
// docs/intel/inbox/ and plans, without writing, what recording them in Atlas would add.
// Run it with `npm run intel:validate` and `npm run intel:dry-run`.

import { checkEvidence, checkIdentity, checkReadFirst, isObj, pendingApprovals, scanSecrets, type Packet, type Problem } from "./checks";
import { planIngest, type IngestPlan } from "./ingest";
import { schemaProblems } from "./schemaCheck";
import type { ValidateFunction } from "ajv";

export * from "./checks";
export * from "./ingest";
export { compileSchema, schemaProblems } from "./schemaCheck";

export interface InboxFile {
  /** Repository-relative path, e.g. docs/intel/inbox/DUET-HO-0001.json. */
  name: string;
  /** The file's text, parsed here so a broken file fails with its own reason. */
  raw: string;
}

export interface PacketReport {
  name: string;
  handoffId: string | null;
  ok: boolean;
  problems: Problem[];
  pendingApprovals: string[];
  packet: Packet | null;
}

/** Every check, for every packet in the inbox. A packet is ok when it has no errors (warnings are fine). */
export function validateInbox(files: InboxFile[], validate: ValidateFunction, exists: (path: string) => boolean): PacketReport[] {
  const parsed = files.map((f) => {
    try {
      const v: unknown = JSON.parse(f.raw);
      if (!isObj(v)) return { f, packet: null, problem: "is not a JSON object." };
      return { f, packet: v as Packet, problem: null };
    } catch (e) {
      return { f, packet: null, problem: `is not valid JSON (${(e as Error).message}).` };
    }
  });
  const identity = checkIdentity(parsed.filter((x) => x.packet).map((x) => ({ name: x.f.name, packet: x.packet! })));
  return parsed.map(({ f, packet, problem }) => {
    if (!packet) return { name: f.name, handoffId: null, ok: false, problems: [{ severity: "error", path: "(file)", message: problem! }], pendingApprovals: [], packet: null };
    const problems = [
      ...schemaProblems(validate, packet),
      ...(identity.get(f.name) ?? []),
      ...checkEvidence(packet),
      ...scanSecrets(packet),
      ...checkReadFirst(packet, exists),
    ];
    return {
      name: f.name,
      handoffId: typeof packet.handoff_id === "string" ? packet.handoff_id : null,
      ok: !problems.some((p) => p.severity === "error"),
      problems,
      pendingApprovals: pendingApprovals(packet),
      packet,
    };
  });
}

/** Dry run: the rows each valid packet would add. Invalid packets are never planned. */
export function dryRun(reports: PacketReport[], missions?: ReadonlyMap<string, string>): IngestPlan[] {
  return reports.map((r) => {
    if (!r.ok || !r.packet) return { handoffId: r.handoffId ?? r.name, state: "refused", reason: "failed validation; fix it first." };
    const suspicious = r.problems.filter((p) => p.severity === "warning" && p.message.startsWith("Reads like an instruction")).map((p) => `${p.path}: ${p.message}`);
    return planIngest(r.packet, { missions, suspicious });
  });
}
