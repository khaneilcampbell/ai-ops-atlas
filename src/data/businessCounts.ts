// Business data counts: the n8n tables Atlas couldn't see (applications, products, orders, inquiries),
// mirrored daily as counts into atlas.business_counts (migration 0013, server/data/businessCounts.ts).
// Counts only: a status name and a number, never a name, email, message or link. This file is the one
// list of tables and figures; the n8n count (ops/feeds/business-counts.workflow.js) sends exactly these.

export const BUSINESS_SOURCES = {
  career_applications: { label: "Applications", figures: ["submitted", "submitted_7d", "drafted"] },
  commerce_products: { label: "Products", figures: ["published", "drafted"] },
  shop_orders: { label: "Orders", figures: ["paid", "paid_30d", "delivered", "revenue_cents_30d"] },
  flow_inquiries: { label: "Inquiries", figures: ["received_7d", "spam"] },
} as const;

export type BusinessSource = keyof typeof BUSINESS_SOURCES;
export const BUSINESS_SOURCE_IDS = Object.keys(BUSINESS_SOURCES) as BusinessSource[];

export interface BusinessCount {
  source: BusinessSource;
  total: number;
  byStatus: Record<string, number>;
  figures: Record<string, number>;
}

export interface BusinessCountBatch {
  countedAt: string;
  run: string;
  counts: BusinessCount[];
}

const MAX_STATUSES = 20;
const MAX_VALUE = 1_000_000_000;
const STATUS = /^[a-z0-9][a-z0-9 _-]{0,39}$/;
const RUN = /^[A-Za-z0-9:._/-]{1,200}$/;
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_VALUE;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Checks a batch from the n8n count. Unknown tables, unknown figures, odd status names and anything that
 * isn't a whole number are refused, so free text (a name, an email) can't ride along as a "status".
 */
export function parseBusinessCounts(body: unknown, now = new Date()): { ok: true; batch: BusinessCountBatch } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  if (!isObj(body)) return { ok: false, problems: ["Send a JSON object with countedAt, run and counts."] };
  const countedAt = typeof body.countedAt === "string" ? new Date(body.countedAt) : null;
  if (!countedAt || Number.isNaN(countedAt.getTime())) problems.push("countedAt must be an ISO time.");
  else if (countedAt.getTime() > now.getTime() + 5 * 60_000) problems.push("countedAt is in the future.");
  const run = typeof body.run === "string" ? body.run.trim() : "";
  if (!RUN.test(run)) problems.push("run must name the counting run (letters, digits and : . _ / - only).");
  const raw = Array.isArray(body.counts) ? body.counts : null;
  if (!raw || raw.length === 0) problems.push("counts must list at least one table.");
  const counts: BusinessCount[] = [];
  const seen = new Set<string>();
  for (const [i, c] of (raw ?? []).entries()) {
    const at = `counts[${i}]`;
    if (!isObj(c)) { problems.push(`${at} must be an object.`); continue; }
    const source = c.source as BusinessSource;
    if (!(BUSINESS_SOURCE_IDS as string[]).includes(String(c.source))) { problems.push(`${at}.source must be one of ${BUSINESS_SOURCE_IDS.join(", ")}.`); continue; }
    if (seen.has(source)) { problems.push(`${at}.source ${source} is listed twice.`); continue; }
    seen.add(source);
    if (!isCount(c.total)) problems.push(`${at}.total must be a whole number of rows.`);
    const byStatus: Record<string, number> = {};
    const statuses = isObj(c.byStatus) ? Object.entries(c.byStatus) : null;
    if (!statuses) problems.push(`${at}.byStatus must be an object of status: count.`);
    else if (statuses.length > MAX_STATUSES) problems.push(`${at}.byStatus has more than ${MAX_STATUSES} statuses.`);
    else for (const [k, v] of statuses) {
      if (!STATUS.test(k)) problems.push(`${at}.byStatus key "${k.slice(0, 20)}" isn't a status name.`);
      else if (!isCount(v)) problems.push(`${at}.byStatus.${k} must be a whole number.`);
      else byStatus[k] = v;
    }
    const figures: Record<string, number> = {};
    const allowed = BUSINESS_SOURCES[source].figures as readonly string[];
    for (const [k, v] of isObj(c.figures) ? Object.entries(c.figures) : []) {
      if (!allowed.includes(k)) problems.push(`${at}.figures.${k.slice(0, 30)} isn't a ${source} figure (${allowed.join(", ")}).`);
      else if (!isCount(v)) problems.push(`${at}.figures.${k} must be a whole number.`);
      else figures[k] = v;
    }
    if (isCount(c.total) && Object.values(byStatus).reduce((s, n) => s + n, 0) > c.total) problems.push(`${at}.byStatus adds up to more than total.`);
    counts.push({ source, total: Number(c.total), byStatus, figures });
  }
  return problems.length ? { ok: false, problems } : { ok: true, batch: { countedAt: countedAt!.toISOString(), run, counts } };
}

export interface BusinessCountRow extends BusinessCount {
  countedAt: string;
  run: string;
}

export interface BusinessCountsView {
  /** Latest count per table, in BUSINESS_SOURCES order; a table never counted is missing. */
  latest: BusinessCountRow[];
  /** Up to 30 earlier totals per table, newest first, for a trend. */
  history: Record<string, { countedAt: string; total: number }[]>;
  /** Tables whose latest count is older than two days, or never counted. */
  stale: BusinessSource[];
}

/** Builds the read view from stored rows (any order): latest per table wins, history newest first. */
export function businessCountsView(rows: BusinessCountRow[], now = new Date()): BusinessCountsView {
  const sorted = [...rows].sort((a, b) => b.countedAt.localeCompare(a.countedAt));
  const latest: BusinessCountRow[] = [];
  const history: BusinessCountsView["history"] = {};
  for (const id of BUSINESS_SOURCE_IDS) {
    const mine = sorted.filter((r) => r.source === id);
    if (mine[0]) latest.push(mine[0]);
    history[id] = mine.slice(0, 30).map((r) => ({ countedAt: r.countedAt, total: r.total }));
  }
  const fresh = now.getTime() - 2 * 86_400_000;
  const stale = BUSINESS_SOURCE_IDS.filter((id) => { const l = latest.find((r) => r.source === id); return !l || new Date(l.countedAt).getTime() < fresh; });
  return { latest, history, stale };
}
