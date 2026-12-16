import type { Agent } from "../catalog/types";
import { STAFF_INDEX, type StaffDigest } from "./staffIndex.data";

export { STAFF_INDEX, type StaffDigest };

// The catalog facts a professional profile needs, copied for the server (Pages Functions can't parse
// the catalog: Vite-only imports). The catalog stays the source of truth; staffIndex.test.ts fails when
// this copy drifts, and `UPDATE_STAFF_INDEX=1 npx vitest run src/organization/staffIndex.test.ts`
// rewrites it. Only agents with a STAFF record are copied.

export function staffIndexOf(agents: readonly Agent[], staffIds: readonly string[]): Record<string, StaffDigest> {
  const out: Record<string, StaffDigest> = {};
  for (const id of [...staffIds].sort()) {
    const a = agents.find((x) => x.id === id);
    if (!a) continue;
    const r = a.registry;
    const c = r?.contract;
    out[id] = {
      name: r?.identity?.displayName ?? a.name,
      title: r?.title ?? a.name,
      purpose: c?.purpose ?? r?.mission?.purpose ?? a.purpose,
      kpis: (r?.goals?.kpis ?? []).map((k) => k.name).slice(0, 8),
      serves: [...(c?.serves ?? [])],
      approvals: [...(c?.authority.approvals ?? [])],
      never: [...(c?.authority.never ?? [])],
      autonomy: r?.governance?.autonomy ?? null,
    };
  }
  return out;
}
