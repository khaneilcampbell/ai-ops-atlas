import { refKey, type Entity } from "./types";

// Contract checks over a set of entities: the deterministic part of the consistency monitor
// (docs/data-consistency.md §5 step 5). Read-only: it reports, it never fills a gap.

export interface Discrepancy {
  kind: "duplicate" | "orphan-relation" | "retired-relation";
  entity: string;
  detail: string;
}

/** Duplicate refs, relations that point at nothing, and live records that lean on retired ones. */
export function checkEntities(entities: readonly Entity[]): Discrepancy[] {
  const out: Discrepancy[] = [];
  const byKey = new Map<string, Entity>();
  for (const e of entities) {
    const k = refKey(e.ref);
    if (byKey.has(k)) out.push({ kind: "duplicate", entity: k, detail: `${e.source} and ${byKey.get(k)!.source} both define it` });
    else byKey.set(k, e);
  }
  for (const e of byKey.values())
    for (const r of e.relations) {
      const target = byKey.get(refKey(r.to));
      if (!target) out.push({ kind: "orphan-relation", entity: refKey(e.ref), detail: `${r.kind} ${refKey(r.to)}, which no source defines` });
      else if (e.lifecycle !== "retired" && target.lifecycle === "retired") out.push({ kind: "retired-relation", entity: refKey(e.ref), detail: `${r.kind} ${refKey(r.to)}, which is retired` });
    }
  return out;
}
