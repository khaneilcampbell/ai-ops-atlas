// What the Mac app may send to the bridge, field by field. A category is off until Khaneil switches
// it on (on the site, and on the Mac with Touch ID). The Mac builds its snapshot from this list and
// the site checks the same list again, dropping any category or field that isn't here. Raw
// localStorage, files, conversations, secrets and device credentials have no category, so they
// can never be sent (docs/context-bridge/live-bridge-phase1.md §8).

type Field = { kind: "string"; max: number } | { kind: "number" } | { kind: "boolean" } | { kind: "list"; max: number; item: Record<string, Field> };

export interface MacCategory {
  id: string;
  label: string;
  description: string;
  fields: Record<string, Field>;
}

const str = (max: number): Field => ({ kind: "string", max });

export const MAC_CATEGORIES: readonly MacCategory[] = [
  {
    id: "app_build",
    label: "App version",
    description: "The installed Atlas version, build and when it last updated.",
    fields: { version: str(40), build: str(40), updatedAt: str(40), updateAvailable: { kind: "boolean" } },
  },
  {
    id: "workday",
    label: "Today view",
    description: "Counts from the Mac's Today view: open approvals, missions in progress, tasks due.",
    fields: { openApprovals: { kind: "number" }, missionsInProgress: { kind: "number" }, tasksDueToday: { kind: "number" }, focus: str(200) },
  },
  {
    id: "library_shared",
    label: "Shared Library documents",
    description: "Titles of Library documents you marked shareable (title, format, date; never the file).",
    fields: { items: { kind: "list", max: 50, item: { title: str(200), format: str(20), updatedAt: str(40) } } },
  },
] as const;

export const MAC_CATEGORY_IDS = MAC_CATEGORIES.map((c) => c.id);
export const isMacCategory = (v: unknown): v is string => typeof v === "string" && MAC_CATEGORY_IDS.includes(v);
export const MAX_SNAPSHOT_BYTES = 32_000;

function pick(value: unknown, field: Field): unknown {
  switch (field.kind) {
    case "string":
      return typeof value === "string" ? value.slice(0, field.max) : undefined;
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? value : undefined;
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
    case "list":
      return Array.isArray(value) ? value.slice(0, field.max).map((v) => pickObject(v, field.item)).filter((v) => v !== undefined) : undefined;
  }
}

function pickObject(value: unknown, fields: Record<string, Field>): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(fields)) {
    const v = pick((value as Record<string, unknown>)[k], f);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export interface FilteredSnapshot {
  kept: Record<string, Record<string, unknown>>;
  /** Categories the site refused: unknown, or not switched on. */
  dropped: string[];
}

/** Keep only switched-on categories and their allowlisted fields. Everything else is dropped, never stored. */
export function filterSnapshot(categories: unknown, enabled: readonly string[]): FilteredSnapshot {
  const kept: FilteredSnapshot["kept"] = {};
  const dropped: string[] = [];
  if (!categories || typeof categories !== "object" || Array.isArray(categories)) return { kept, dropped };
  for (const [id, value] of Object.entries(categories as Record<string, unknown>)) {
    const cat = MAC_CATEGORIES.find((c) => c.id === id);
    const obj = cat && enabled.includes(id) ? pickObject(value, cat.fields) : undefined;
    if (obj) kept[id] = obj;
    else dropped.push(id.slice(0, 40));
  }
  return { kept, dropped };
}
