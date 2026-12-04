// Agents > Sheet: a read-only copy of the Google Sheet "Atlas Agent Registry" inside Atlas.
// n8n (registry workflow JCjTTvb7qZLpVXhs) reads the agent tabs with one Sheets values:batchGet call at
// the end of each run and posts them to the site (server/registrySheet.ts), which keeps only the newest
// copy. The same checks run on the site before storing and in the app before showing, so a malformed
// copy is refused, never half drawn. Atlas never writes to the Google Sheet.

export const REGISTRY_SHEET_ID = "1OcCD-k4ob_9lwpiQN3CazE7mkgQz0ExCzqLtHXrPAQA";

/** The tabs Atlas shows, in this order. Others in the sheet (Buildings, Map Objects...) are left out. */
export const SHEET_TABS = ["Registry", "Business Structure", "Workflows by Agent", "Agents by Building", "By district", "Top 10 Agents", "Retired"] as const;
export type SheetTabName = (typeof SHEET_TABS)[number];

export const LIMITS = { tabs: 12, rows: 600, columns: 40, cell: 2000, bytes: 1_500_000 } as const;

export interface SheetTab {
  name: SheetTabName;
  /** First row of the tab. */
  header: string[];
  /** Every row under it, padded to the header's width. */
  rows: string[][];
}

export interface SheetSnapshot {
  /** When n8n sent it (its own clock), ISO. */
  sentAt: string;
  tabs: SheetTab[];
}

const isTab = (n: string): n is SheetTabName => (SHEET_TABS as readonly string[]).includes(n);
const cell = (v: unknown) => (v == null ? "" : String(v).slice(0, LIMITS.cell));

/** "'By district'!A1:N83" or "Registry" -> "By district" / "Registry". */
export function tabOfRange(range: string): string {
  const name = range.includes("!") ? range.slice(0, range.lastIndexOf("!")) : range;
  return name.replace(/^'(.*)'$/, "$1").replace(/''/g, "'");
}

/**
 * Turns what n8n posts into a snapshot, or null when it isn't one. Accepts either the Sheets
 * batchGet answer as is (`{ valueRanges: [{ range, values }] }`) or `{ tabs: [{ name, values }] }`,
 * each with an optional `sent_at`. Unknown tabs are dropped; empty tabs are kept with no rows.
 */
export function parseSnapshot(body: unknown, now = Date.now()): SheetSnapshot | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { valueRanges?: unknown; tabs?: unknown; sent_at?: unknown; sentAt?: unknown };
  const raw: { name: string; values: unknown }[] = [];
  if (Array.isArray(b.valueRanges)) {
    for (const v of b.valueRanges) if (v && typeof v === "object" && typeof (v as { range?: unknown }).range === "string") raw.push({ name: tabOfRange((v as { range: string }).range), values: (v as { values?: unknown }).values ?? [] });
  } else if (Array.isArray(b.tabs)) {
    for (const t of b.tabs) if (t && typeof t === "object" && typeof (t as { name?: unknown }).name === "string") raw.push({ name: (t as { name: string }).name, values: (t as { values?: unknown }).values ?? [] });
  } else return null;
  if (raw.length === 0 || raw.length > LIMITS.tabs) return null;
  const tabs: SheetTab[] = [];
  for (const { name, values } of raw) {
    if (!isTab(name) || tabs.some((t) => t.name === name)) continue;
    if (!Array.isArray(values) || values.length > LIMITS.rows + 1) return null;
    if (values.some((r) => !Array.isArray(r) || r.length > LIMITS.columns)) return null;
    const grid = (values as unknown[][]).map((r) => r.map(cell));
    const header = (grid[0] ?? []).map((h) => h.trim());
    const width = Math.max(header.length, ...grid.map((r) => r.length));
    while (header.length < width) header.push(`Column ${header.length + 1}`);
    const rows = grid
      .slice(1)
      .filter((r) => r.some((c) => c.trim() !== ""))
      .map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ""));
    tabs.push({ name, header, rows });
  }
  if (tabs.length === 0) return null;
  tabs.sort((a, b) => SHEET_TABS.indexOf(a.name) - SHEET_TABS.indexOf(b.name));
  const sent = typeof b.sent_at === "string" ? b.sent_at : typeof b.sentAt === "string" ? b.sentAt : "";
  const t = Date.parse(sent);
  return { sentAt: new Date(Number.isFinite(t) ? t : now).toISOString(), tabs };
}

/** A stored copy as the readers serve it: re-checked, so nothing malformed reaches the grid. */
export function validSnapshot(x: unknown): x is SheetSnapshot {
  if (!x || typeof x !== "object") return false;
  const s = x as SheetSnapshot;
  return (
    typeof s.sentAt === "string" &&
    Array.isArray(s.tabs) &&
    s.tabs.every((t) => isTab(t?.name) && Array.isArray(t.header) && t.header.every((h) => typeof h === "string") && Array.isArray(t.rows) && t.rows.every((r) => Array.isArray(r) && r.every((c) => typeof c === "string")))
  );
}
