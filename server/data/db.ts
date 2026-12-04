// The one door to PostgreSQL. The site reaches the database through a Cloudflare Hyperdrive
// binding (ATLAS_DB), which pools connections and keeps the database password out of the code and
// out of the page; ATLAS_DATABASE_URL is the fallback for local runs. Each request runs in one
// transaction with a statement timeout, and the whole request has a hard time limit.

import postgres from "postgres";

/** What the data API needs from a database. Tests pass PGlite; the site passes postgres.js. */
export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** Runs fn in one transaction: everything it wrote is kept, or nothing is. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

export interface DbEnv {
  /** Cloudflare Hyperdrive binding in front of the Atlas database. */
  ATLAS_DB?: { connectionString: string };
  /** Local or emergency fallback: a postgres:// URL. Server-side only; never a VITE_ variable. */
  ATLAS_DATABASE_URL?: string;
}

export const STATEMENT_TIMEOUT_MS = 5_000;
export const REQUEST_TIMEOUT_MS = 8_000;

export function connectionStringOf(env: DbEnv): string | null {
  const s = env.ATLAS_DB?.connectionString ?? env.ATLAS_DATABASE_URL ?? "";
  return /^postgres(ql)?:\/\//.test(s.trim()) ? s.trim() : null;
}

/** Fails with a clear message instead of waiting on a slow or unreachable database. */
export async function withTimeout<T>(work: Promise<T>, ms = REQUEST_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DbUnavailable(`The database didn't answer within ${ms / 1000} seconds.`)), ms);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

export class DbUnavailable extends Error {}

type Sql = ReturnType<typeof postgres>;

/**
 * Every caller sends JSON already as text (JSON.stringify) for a `$n::jsonb` parameter. postgres.js
 * would stringify that text a second time, storing a JSON string ("[...]") instead of the array or
 * object, which broke check constraints such as missions.constraints being an array. Text passes
 * through as it is; any other value is stringified once.
 */
export const JSON_TYPE = {
  to: 114,
  from: [114, 3802],
  serialize: (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x)),
  parse: (x: string) => JSON.parse(x) as unknown,
};

function wrap(sql: Sql | postgres.TransactionSql): Db {
  return {
    query: async <T,>(text: string, params: unknown[] = []) => (await sql.unsafe(text, params as postgres.ParameterOrJSON<never>[])) as unknown as T[],
    tx: async <T,>(fn: (db: Db) => Promise<T>) => {
      if (!("begin" in sql)) return fn(wrap(sql));
      return (await sql.begin(async (t) => {
        await t.unsafe(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);
        return fn(wrap(t));
      })) as T;
    },
  };
}

/**
 * Opens a small client for one request and closes it after. With Hyperdrive the real connections
 * are pooled at the edge, so this is cheap. Type parsing is left to the API (fetch_types off), so
 * no extra round trip is spent on it.
 */
export async function withDb<T>(env: DbEnv, fn: (db: Db) => Promise<T>): Promise<T> {
  const url = connectionStringOf(env);
  if (!url) throw new DbUnavailable("No database is configured.");
  const sql = postgres(url, { max: 2, fetch_types: false, connect_timeout: 5, idle_timeout: 5, prepare: true, onnotice: () => {}, types: { json: JSON_TYPE } });
  try {
    return await withTimeout(fn(wrap(sql)));
  } finally {
    // Don't wait on a clean close: the answer is ready, and the platform ends the socket anyway.
    void sql.end({ timeout: 1 }).catch(() => {});
  }
}

// ---- Bounded retry (Data & Intelligence Center slice 3) ---------------------------------------------
// A dropped connection or a serialization failure is retried at most twice more, after about 100 ms
// and 400 ms (with jitter), inside the request's 8-second limit. Never anything else: a refused or
// wrong request fails at once.
//   - Serialization failure or deadlock: the transaction was rolled back, so running it again is safe.
//   - Lost connection: the transaction may have committed before the answer was lost, so only reads
//     and writes with an idempotency key (which replay their first answer) are retried.

/** PostgreSQL codes for a transaction that was rolled back and can simply run again. */
const ROLLED_BACK = new Set(["40001", "40P01"]);
/** PostgreSQL codes and postgres.js errors for a lost or refused connection. */
const CONNECTION = new Set(["08000", "08003", "08006", "08001", "08004", "57P01", "57P03", "CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED", "CONNECT_TIMEOUT", "ECONNRESET", "ECONNREFUSED", "EPIPE"]);
export const RETRY_DELAYS_MS = [100, 400] as const;

export type RetryKind = "rolled-back" | "connection" | null;
export function retryKindOf(e: unknown): RetryKind {
  const code = typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "";
  if (ROLLED_BACK.has(code)) return "rolled-back";
  if (CONNECTION.has(code)) return "connection";
  return null;
}

/**
 * Runs work, retrying as described above. `safeToRepeat` says whether the work may run again after a
 * lost connection (a read, or a write with an idempotency key). `sleep` is for tests.
 */
export async function withRetry<T>(work: (attempt: number) => Promise<T>, opts: { safeToRepeat: boolean; sleep?: (ms: number) => Promise<void>; random?: () => number }): Promise<T> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = opts.random ?? Math.random;
  for (let attempt = 0; ; attempt++) {
    try {
      return await work(attempt);
    } catch (e) {
      const kind = retryKindOf(e);
      const retryable = kind === "rolled-back" || (kind === "connection" && opts.safeToRepeat);
      if (!retryable || attempt >= RETRY_DELAYS_MS.length) throw e;
      const base = RETRY_DELAYS_MS[attempt];
      await sleep(Math.round(base * (0.75 + random() * 0.5)));
    }
  }
}
