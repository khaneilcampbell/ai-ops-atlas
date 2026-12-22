import { useSyncExternalStore } from "react";
import { load, save } from "../../lib/storage";

// Which "Everything else" groups on Mission Control Overview are open. Folded groups don't mount,
// so the page loads only what Khaneil opens. Kept on this device (atlas:overviewOpen), so a group
// he leaves open stays open next time.

// Grouped by the production line (design A, Dec 17): goals and decisions, missions and approvals,
// agents, system health, numbers. "goals" is new; the other ids kept their names, so a group left
// open before stays open.
// System health and Numbers moved to Intel → Production and Intel → Activity (2026-12-22).
export const OVERVIEW_FOLDS = ["goals", "work", "agents"] as const;
export type OverviewFold = (typeof OVERVIEW_FOLDS)[number];

const KEY = "overviewOpen";
let open = new Set<string>(read());
const listeners = new Set<() => void>();

function read(): string[] {
  const v = load<unknown>(KEY, []);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function emit() {
  save(KEY, [...open]);
  for (const l of listeners) l();
}

export function setFoldOpen(id: OverviewFold, value: boolean) {
  if (open.has(id) === value) return;
  open = new Set(open);
  if (value) open.add(id);
  else open.delete(id);
  emit();
}

export function useFoldOpen(id: OverviewFold): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open.has(id),
  );
}

/** Which group holds each section a link can jump to. MissionControl.tsx places them; overviewFolds.test.ts checks it. */
export const SECTION_FOLD = {
  "mc-goals": "goals",
  "mc-decisions": "goals",
  "mc-missions": "work",
  "mission-approvals": "work",
} as const satisfies Record<string, OverviewFold>;
export type OverviewSection = keyof typeof SECTION_FOLD;

/** Opens the group that holds a section, then scrolls to it. */
export function reveal(section: OverviewSection) {
  revealIn(SECTION_FOLD[section], section);
}

// A mission a link asked to open (Running now, Watch-outs). The missions list opens it and scrolls to it.
let focus: string | null = null;
const focusListeners = new Set<() => void>();
export function focusMission(missionId: string) {
  focus = missionId;
  for (const l of focusListeners) l();
  revealIn("work", `mission-${missionId}`);
}
export function useMissionFocus(): string | null {
  return useSyncExternalStore(
    (l) => {
      focusListeners.add(l);
      return () => focusListeners.delete(l);
    },
    () => focus,
  );
}

/** Opens a group, then scrolls to an element inside it once it has mounted. */
export function revealIn(id: OverviewFold, elementId: string) {
  setFoldOpen(id, true);
  scrollWhenMounted(elementId);
}

/** Scrolls to an element once it has mounted, for a link that also switches page (e.g. Needs you's stop → Intel → Production). */
export function scrollWhenMounted(elementId: string) {
  let tries = 0;
  const go = () => {
    const el = document.getElementById(elementId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.focus({ preventScroll: true });
    } else if (tries++ < 200) setTimeout(go, 50); // up to 10 s: a link from another page waits for Mission Control to load
  };
  setTimeout(go, 0);
}
