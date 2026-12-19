import { useMemo, useSyncExternalStore } from "react";
import type { Section } from "../lib/sections";
import { localStorageBackend, type Backend } from "../lib/storage";
import { DEFAULT_NAV, diffNav, navLabel, validateNav, visibleSidebar, type NavConfig } from "./navigation";

// Atlas Studio's device file (ATLAS-STUDIO-001 Milestone A). One localStorage key, `atlas:studio`,
// versioned like every device store (docs/ARCHITECTURE.md §4.3). It holds the owner's presentation
// choices only: no secrets, no records, nothing that runs. Scope is "device" until shared sync
// (Milestone D) is approved; the repository defaults in lib/sections.ts always remain underneath.
//
// Safety rules this file keeps:
// - Every save is validated first; an invalid config is refused, never written.
// - Every save names the revision it started from; if another window saved in between, the save is
//   refused as a conflict instead of last-write-wins.
// - Each revision carries an integrity hash. A damaged current config falls back to the newest
//   revision that still checks out (last known good), and the problem is reported, not hidden.
// - Restoring an old revision writes a new revision; history is never rewritten.

export const STUDIO_KEY = "atlas:studio";
export const FILE_VERSION = 1 as const;
export const MAX_REVISIONS = 30;
export const CONFIG_ID = "workspace-navigation";

export type RevisionSource = "studio" | "undo" | "redo" | "restore" | "reset" | "import";

export interface Revision {
  revision: number;
  at: string;
  source: RevisionSource;
  actor: "owner";
  scope: "device";
  summary: string;
  nav: NavConfig;
  /** FNV-1a of the canonical nav JSON: catches a damaged or hand-edited file, not an attacker. */
  integrity: string;
}

export interface StudioFile {
  version: typeof FILE_VERSION;
  configId: typeof CONFIG_ID;
  /** Newest first; the first entry is the live config. */
  revisions: Revision[];
}

export interface StudioState {
  nav: NavConfig;
  revision: number;
  revisions: Revision[];
  /** Set when the saved file was damaged and Atlas fell back to the last good config or the defaults. */
  problem: string | null;
}

export function integrityOf(nav: NavConfig): string {
  const s = JSON.stringify(nav);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

const EMPTY: StudioState = { nav: DEFAULT_NAV, revision: 0, revisions: [], problem: null };

function revisionOk(r: unknown): r is Revision {
  if (typeof r !== "object" || r === null) return false;
  const x = r as Revision;
  return Number.isInteger(x.revision) && x.revision > 0 && typeof x.at === "string" && typeof x.summary === "string" && validateNav(x.nav).ok && x.integrity === integrityOf(x.nav);
}

/** Reads the file. Never throws; never turns a damaged file into an empty one silently. */
export function parseStudio(raw: string | null): StudioState {
  if (raw === null) return EMPTY;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ...EMPTY, problem: "Studio settings on this device were unreadable, so Atlas is using the default sidebar. Your earlier file was kept unchanged." };
  }
  const f = data as Partial<StudioFile>;
  if (typeof f !== "object" || f === null || f.version !== FILE_VERSION || !Array.isArray(f.revisions)) {
    return { ...EMPTY, problem: `Studio settings were saved by a newer or unknown version (${String((f as { version?: unknown })?.version)}), so Atlas is using the default sidebar.` };
  }
  const good = f.revisions.filter(revisionOk);
  if (!good.length) return { ...EMPTY, problem: f.revisions.length ? "No saved sidebar passed its checks, so Atlas is using the default sidebar." : null };
  const head = good[0];
  const damaged = !revisionOk(f.revisions[0]);
  return {
    nav: validateNav(head.nav).ok ? head.nav : DEFAULT_NAV,
    revision: Math.max(...f.revisions.map((r) => (Number.isInteger((r as Revision)?.revision) ? (r as Revision).revision : 0))),
    revisions: good,
    problem: damaged ? `The newest sidebar change failed its checks, so Atlas restored revision ${head.revision} (last known good).` : null,
  };
}

export class StudioConflict extends Error {
  constructor(readonly current: StudioState, readonly proposed: NavConfig) {
    super("Another Atlas window changed the sidebar since you started. Compare the two and choose which to keep.");
  }
}

export class StudioStore {
  private state: StudioState;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly backend: Backend, private readonly clock: () => Date = () => new Date()) {
    this.state = parseStudio(backend.read());
    backend.watch?.(() => this.reload());
  }

  get = (): StudioState => this.state;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  /** Reads the file again (another window saved). */
  reload() {
    this.state = parseStudio(this.backend.read());
    this.emit();
  }

  /**
   * Saves a new config as the next revision. `expected` is the revision the edit started from:
   * if the file moved on meanwhile, throws StudioConflict. Invalid configs throw with the reasons.
   */
  save(nav: NavConfig, summary: string, expected: number, source: RevisionSource = "studio"): StudioState {
    const check = validateNav(nav);
    if (!check.ok) throw new Error(check.errors.join(" "));
    const disk = parseStudio(this.backend.read());
    if (disk.revision !== expected) {
      this.state = disk;
      this.emit();
      throw new StudioConflict(disk, check.value);
    }
    if (!diffNav(disk.nav, check.value).length && disk.revisions.length) return disk;
    const rev: Revision = {
      revision: disk.revision + 1,
      at: this.clock().toISOString(),
      source,
      actor: "owner",
      scope: "device",
      summary: summary.slice(0, 200),
      nav: check.value,
      integrity: integrityOf(check.value),
    };
    const file: StudioFile = { version: FILE_VERSION, configId: CONFIG_ID, revisions: [rev, ...disk.revisions].slice(0, MAX_REVISIONS) };
    // One setItem is all-or-nothing, so a crash mid-save leaves the previous file whole.
    this.backend.write(JSON.stringify(file));
    this.state = parseStudio(this.backend.read());
    this.emit();
    return this.state;
  }

  /** Makes an older revision live again, as a new revision. */
  restore(revision: number): StudioState {
    const r = this.state.revisions.find((x) => x.revision === revision);
    if (!r) throw new Error(`Revision ${revision} is no longer kept on this device.`);
    return this.save(r.nav, `Restored revision ${revision}: ${r.summary}`, this.state.revision, "restore");
  }

  /** Back to the repository's sidebar, as a new revision (history kept). */
  resetToDefaults(): StudioState {
    return this.save(DEFAULT_NAV, "Restored the default sidebar", this.state.revision, "reset");
  }

  private emit() {
    for (const l of [...this.listeners]) l();
  }
}

let shared: StudioStore | null = null;

/** The app's one Studio store over `atlas:studio`. */
export function studioStore(): StudioStore {
  shared ??= new StudioStore(localStorageBackend(STUDIO_KEY));
  return shared;
}

/** Studio state for screens; re-renders when this or another window saves. */
export function useStudio(): StudioState {
  const s = studioStore();
  return useSyncExternalStore(s.subscribe, s.get, s.get);
}

/**
 * Recovery switch: `?studio=off` in the address shows the repository's default sidebar for that visit,
 * whatever is saved, so a saved layout can never lock the owner out. Nothing is changed or deleted;
 * the saved layout comes back on the next normal visit.
 */
export function recoveryRequested(search: string): boolean {
  try {
    return new URLSearchParams(search).get("studio")?.toLowerCase() === "off";
  } catch {
    return false;
  }
}
export const STUDIO_RECOVERY = typeof window !== "undefined" && recoveryRequested(window.location.search);

/** The sidebar sections as the owner arranged them (hidden ones left out). */
export function useSidebar(): Section[] {
  const { nav } = useStudio();
  return useMemo(() => visibleSidebar(STUDIO_RECOVERY ? DEFAULT_NAV : nav), [nav]);
}

/** A section with the owner's label and icon applied, for the phone More sheet and page headings. */
export function useSectionLabel(): (section: Section) => string {
  const { nav } = useStudio();
  return (section) => (STUDIO_RECOVERY ? undefined : navLabel(nav, section.id)) ?? section.label;
}
