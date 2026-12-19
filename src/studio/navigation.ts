import type { IconName } from "../components/Icon";
import { SECTIONS, SIDEBAR_SECTIONS, type Section } from "../lib/sections";

// Atlas Studio, navigation domain (ATLAS-STUDIO-001, docs/studio/README.md).
//
// The repository's `lib/sections.ts` stays the source of truth for which sections and pages exist,
// their view ids and their default order. A navigation config only records the owner's changes to
// how the left sidebar presents them: order, label, icon and hidden. It never adds a page, never
// changes a view id and never carries anything that runs, so deep links, saved views and the
// section tabs keep working whatever is saved.

export const NAV_SCHEMA_VERSION = 1 as const;

/** Sections the sidebar can list. The order here is the default (repository) order. */
export const SIDEBAR_IDS: readonly string[] = SIDEBAR_SECTIONS.map((s) => s.id);

/** Always listed and always last, so Studio, recovery and security settings stay reachable. */
export const LOCKED_IDS: readonly string[] = ["settings"];

/** Icons the owner may pick. Every name must exist in components/Icon (studio tests check). */
export const APPROVED_ICONS = [
  "overview", "agents", "repos", "map", "settings", "search", "clock", "compass", "compass-rose", "grid",
  "network", "usage", "spark", "tasks", "briefcase", "flow", "people", "layers", "pulse", "labels",
  "key", "lock", "heart", "pin", "tag",
] as const satisfies readonly IconName[];

export const MAX_LABEL = 24;

export interface NavItemConfig {
  id: string;
  /** Display label in the sidebar; absent means the repository label. */
  label?: string;
  /** Icon from APPROVED_ICONS; absent means the repository icon. */
  icon?: IconName;
  hidden?: boolean;
}

/** The owner's sidebar, in order. Sections missing from it keep their default place after the listed ones. */
export interface NavConfig {
  version: typeof NAV_SCHEMA_VERSION;
  sidebar: NavItemConfig[];
}

export const DEFAULT_NAV: NavConfig = { version: NAV_SCHEMA_VERSION, sidebar: [] };

export type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const ITEM_KEYS = new Set(["id", "label", "icon", "hidden"]);
const CONFIG_KEYS = new Set(["version", "sidebar"]);
// Letters, numbers, spaces and plain punctuation only: no markup, control characters or URLs' brackets.
const LABEL_OK = /^[\p{L}\p{N} .,&'’()+/-]+$/u;

/** Checks a label the owner typed. Returns the cleaned label or an error. */
export function checkLabel(raw: string): Validation<string> {
  const label = raw.replace(/\s+/g, " ").trim();
  if (!label) return { ok: false, errors: ["A label can't be empty. Use Restore to go back to the default name."] };
  if (label.length > MAX_LABEL) return { ok: false, errors: [`Keep labels to ${MAX_LABEL} characters or fewer.`] };
  if (!LABEL_OK.test(label)) return { ok: false, errors: ["Use letters, numbers, spaces and simple punctuation only."] };
  return { ok: true, value: label };
}

/**
 * Validates a navigation config from storage, another window or a file. Strict: unknown keys,
 * unknown sections, duplicate ids, unapproved icons and a hidden locked section are all refused,
 * never quietly dropped, so a damaged or tampered file is caught and the last good one is kept.
 */
export function validateNav(raw: unknown): Validation<NavConfig> {
  const errors: string[] = [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, errors: ["Navigation config must be an object."] };
  const r = raw as Record<string, unknown>;
  for (const k of Object.keys(r)) if (!CONFIG_KEYS.has(k)) errors.push(`Unknown setting "${k}".`);
  if (r.version !== NAV_SCHEMA_VERSION) errors.push(`Unsupported navigation schema version ${String(r.version)}.`);
  if (!Array.isArray(r.sidebar)) return { ok: false, errors: [...errors, "sidebar must be a list."] };
  const seen = new Set<string>();
  const sidebar: NavItemConfig[] = [];
  r.sidebar.forEach((item, i) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return void errors.push(`Item ${i + 1} must be an object.`);
    const it = item as Record<string, unknown>;
    for (const k of Object.keys(it)) if (!ITEM_KEYS.has(k)) errors.push(`Item ${i + 1}: unknown setting "${k}".`);
    const id = it.id;
    if (typeof id !== "string" || !SIDEBAR_IDS.includes(id)) return void errors.push(`Item ${i + 1}: "${String(id)}" is not a sidebar section.`);
    if (seen.has(id)) return void errors.push(`"${id}" is listed twice.`);
    seen.add(id);
    const out: NavItemConfig = { id };
    if (it.label !== undefined) {
      const l = typeof it.label === "string" ? checkLabel(it.label) : ({ ok: false, errors: ["label must be text."] } as const);
      if (l.ok) out.label = l.value;
      else errors.push(`${id}: ${l.errors.join(" ")}`);
    }
    if (it.icon !== undefined) {
      if (typeof it.icon === "string" && (APPROVED_ICONS as readonly string[]).includes(it.icon)) out.icon = it.icon as IconName;
      else errors.push(`${id}: icon "${String(it.icon)}" is not in the approved icon set.`);
    }
    if (it.hidden !== undefined) {
      if (typeof it.hidden !== "boolean") errors.push(`${id}: hidden must be true or false.`);
      else if (it.hidden && LOCKED_IDS.includes(id)) errors.push(`${id} can't be hidden: it holds Studio, recovery and security settings.`);
      else if (it.hidden) out.hidden = true;
    }
    sidebar.push(out);
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: { version: NAV_SCHEMA_VERSION, sidebar } };
}

/** Every sidebar section in the config's effective order, each with its saved changes (or none). */
export function normalizeNav(config: NavConfig): NavItemConfig[] {
  const listed = config.sidebar.filter((i) => SIDEBAR_IDS.includes(i.id));
  const ids = new Set(listed.map((i) => i.id));
  const rest = SIDEBAR_IDS.filter((id) => !ids.has(id)).map((id) => ({ id }));
  const all = [...listed, ...rest];
  // Locked sections stay at the bottom, where Settings has always been.
  return [...all.filter((i) => !LOCKED_IDS.includes(i.id)), ...all.filter((i) => LOCKED_IDS.includes(i.id))];
}

/** Drops entries that only repeat the defaults, so a config equal to the repository is empty. */
export function compactNav(items: NavItemConfig[]): NavConfig {
  const trimmed = items.map((i) => {
    const s = sectionById(i.id);
    const out: NavItemConfig = { id: i.id };
    if (i.label && i.label !== s.label) out.label = i.label;
    if (i.icon && i.icon !== s.icon) out.icon = i.icon;
    if (i.hidden) out.hidden = true;
    return out;
  });
  const defaultOrder = normalizeNav(DEFAULT_NAV).map((i) => i.id);
  const sameOrder = trimmed.every((i, n) => i.id === defaultOrder[n]);
  const changed = trimmed.some((i) => i.label || i.icon || i.hidden);
  if (sameOrder && !changed) return DEFAULT_NAV;
  return { version: NAV_SCHEMA_VERSION, sidebar: trimmed };
}

function sectionById(id: string): Section {
  const s = SECTIONS.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown section ${id}`);
  return s;
}

export interface ResolvedNavItem {
  section: Section;
  hidden: boolean;
  /** True when label, icon or place differ from the repository. */
  customized: boolean;
  locked: boolean;
}

/** The sidebar as the owner set it: every section (hidden ones flagged), with labels and icons applied. */
export function resolveNav(config: NavConfig): ResolvedNavItem[] {
  const defaults = normalizeNav(DEFAULT_NAV).map((i) => i.id);
  return normalizeNav(config).map((item, n) => {
    const base = sectionById(item.id);
    const section: Section = { ...base, label: item.label ?? base.label, icon: item.icon ?? base.icon };
    return {
      section,
      hidden: !!item.hidden,
      customized: !!item.label || !!item.icon || defaults[n] !== item.id,
      locked: LOCKED_IDS.includes(item.id),
    };
  });
}

/** The sections the sidebar shows, in order. */
export const visibleSidebar = (config: NavConfig): Section[] => resolveNav(config).filter((i) => !i.hidden).map((i) => i.section);

/** A section's label as the owner named it, for page titles, the phone More sheet and search. */
export function navLabel(config: NavConfig, sectionId: string): string | undefined {
  return config.sidebar.find((i) => i.id === sectionId)?.label;
}

// ---- Typed edits. Each returns a new, valid config (or the same one when the edit does nothing). ----

export type NavEdit =
  | { kind: "move"; id: string; to: number }
  | { kind: "rename"; id: string; label: string | null }
  | { kind: "icon"; id: string; icon: IconName | null }
  | { kind: "hide"; id: string; hidden: boolean }
  | { kind: "reset" };

/** Applies one edit. Throws with a plain message if the edit isn't allowed, so the editor can show it. */
export function applyNavEdit(config: NavConfig, edit: NavEdit): NavConfig {
  if (edit.kind === "reset") return DEFAULT_NAV;
  const items = normalizeNav(config).map((i) => ({ ...i }));
  const at = items.findIndex((i) => i.id === edit.id);
  if (at < 0) throw new Error(`"${edit.id}" is not a sidebar section.`);
  const locked = LOCKED_IDS.includes(edit.id);
  switch (edit.kind) {
    case "move": {
      if (locked) throw new Error("Settings stays at the bottom of the sidebar.");
      const movable = items.length - items.filter((i) => LOCKED_IDS.includes(i.id)).length;
      const to = Math.max(0, Math.min(movable - 1, Math.trunc(edit.to)));
      const [it] = items.splice(at, 1);
      items.splice(to, 0, it);
      break;
    }
    case "rename": {
      if (edit.label === null) delete items[at].label;
      else {
        const l = checkLabel(edit.label);
        if (!l.ok) throw new Error(l.errors[0]);
        items[at].label = l.value;
      }
      break;
    }
    case "icon": {
      if (edit.icon === null) delete items[at].icon;
      else if (!(APPROVED_ICONS as readonly string[]).includes(edit.icon)) throw new Error(`Icon "${edit.icon}" is not in the approved set.`);
      else items[at].icon = edit.icon;
      break;
    }
    case "hide": {
      if (edit.hidden && locked) throw new Error("Settings can't be hidden: it holds Studio, recovery and security settings.");
      if (edit.hidden) items[at].hidden = true;
      else delete items[at].hidden;
      break;
    }
  }
  const next = compactNav(items);
  const check = validateNav(next);
  if (!check.ok) throw new Error(check.errors[0]);
  return check.value;
}

/** A plain-words summary of an edit, for undo, history and the audit trail. */
export function describeNavEdit(edit: NavEdit): string {
  const name = (id: string) => SECTIONS.find((s) => s.id === id)?.label ?? id;
  switch (edit.kind) {
    case "move": return `Moved ${name(edit.id)} to position ${edit.to + 1}`;
    case "rename": return edit.label === null ? `Restored the name of ${name(edit.id)}` : `Renamed ${name(edit.id)} to "${edit.label.trim()}"`;
    case "icon": return edit.icon === null ? `Restored the icon of ${name(edit.id)}` : `Changed the icon of ${name(edit.id)}`;
    case "hide": return `${edit.hidden ? "Hid" : "Showed"} ${name(edit.id)}`;
    case "reset": return "Restored the default sidebar";
  }
}

/** Field-level differences between two configs, for revision compare and conflicts. */
export function diffNav(a: NavConfig, b: NavConfig): string[] {
  const ra = resolveNav(a);
  const rb = resolveNav(b);
  const out: string[] = [];
  const orderA = ra.map((i) => i.section.id).join(",");
  const orderB = rb.map((i) => i.section.id).join(",");
  if (orderA !== orderB) out.push(`Order: ${ra.map((i) => i.section.label).join(", ")} → ${rb.map((i) => i.section.label).join(", ")}`);
  for (const x of rb) {
    const y = ra.find((i) => i.section.id === x.section.id)!;
    if (y.section.label !== x.section.label) out.push(`${x.section.id} label: "${y.section.label}" → "${x.section.label}"`);
    if (y.section.icon !== x.section.icon) out.push(`${x.section.id} icon: ${y.section.icon} → ${x.section.icon}`);
    if (y.hidden !== x.hidden) out.push(`${x.section.id}: ${x.hidden ? "hidden" : "shown"}`);
  }
  return out;
}
