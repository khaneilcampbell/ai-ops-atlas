// RAG-001 eval harness: loads a sanitized corpus into PostgreSQL (PGlite) with the real migrations and
// reads it back through the production visibility SQL (memoryVisibility) as a named mission agent.
// Shared by the Phase 1 baseline (baseline.test.ts) and the Phase 3 evidence eval (evidence.test.ts),
// so both score exactly what a mission task would be handed.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import type { Db } from "../../data/db";
import { missionMemoryActor } from "../center";
import { MEMORY_COLUMNS, memoryVisibility, rowOf } from "../service";

export type Item = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export const AGENTS: Record<string, string> = { andre: "benjaire-ops-monitor", leila: "benjaire-product-lab", marcus: "trade-desk" };
const MIGRATIONS = ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql", "0005_missions.sql", "0006_departments.sql", "0014_harden_refuse_change.sql", "0019_academy.sql"];
const MIG = (f: string) => readFileSync(new URL(`../../../db/migrations/${f}`, import.meta.url), "utf8");

/** Same id on every run, so ties (broken by id in every method) rank the same way each time. */
export const stableUuid = (label: string) => createHash("sha256").update(label).digest("hex").slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

export interface Harness {
  pg: PGlite;
  db: Db;
  uuidOf: Map<string, string>;
  labelOf: Map<string, string>;
  visibleRows: (actorKey: string) => Promise<{ params: unknown[]; where: string; rows: ReturnType<typeof rowOf>[] }>;
}

export async function startHarness(items: readonly Item[]): Promise<Harness> {
  const pg = new PGlite();
  const db: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => fn(db),
  };
  for (const m of MIGRATIONS) await pg.exec(MIG(m));
  const uuidOf = new Map<string, string>();
  const labelOf = new Map<string, string>();
  const day = 86_400_000;
  for (const it of items) {
    const verified = it.verification !== "unverified";
    const owner = it.category === "human_approved" || it.category === "project_knowledge";
    const [r] = await db.query<{ id: string }>(
      `INSERT INTO atlas.memory_items (id, category, kind, title, content, tags, area, agent_id, sensitivity, source_kind, source_ref, verification, verified_by, verified_at,
         suspicious, task_key, error_class, expires_at, review_at, retired_at, origin, created_by, updated_by)
       VALUES ($22,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$21) RETURNING id`,
      [
        it.category, it.kind, it.title, it.content, it.tags, it.area, it.agent_id, it.sensitivity, it.source_kind, it.source_ref, it.verification,
        verified ? "Khaneil" : null, verified ? new Date().toISOString() : null, it.suspicious ?? null, it.task_key ?? null, it.error_class ?? null,
        it.category === "working" ? new Date(Date.now() + (it.expired ? -day : 7 * day)).toISOString() : null,
        it.review_at === "past" ? new Date(Date.now() - day).toISOString() : null,
        it.retired ? new Date().toISOString() : null,
        owner ? "owner" : "agent", owner ? "Khaneil" : (it.agent_id ?? "academy"),
        stableUuid(it.id),
      ],
    );
    uuidOf.set(it.id, r.id);
    labelOf.set(r.id, it.id);
  }
  const visibleRows = async (actorKey: string) => {
    const actor = missionMemoryActor(AGENTS[actorKey], "business");
    const params: unknown[] = [];
    const where = memoryVisibility(actor, params);
    return { params, where, rows: (await db.query(`SELECT ${MEMORY_COLUMNS} FROM atlas.memory_items m WHERE ${where} ORDER BY m.updated_at DESC LIMIT 300`, params)).map(rowOf) };
  };
  return { pg, db, uuidOf, labelOf, visibleRows };
}
