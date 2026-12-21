import type { IconName } from "../components/Icon";
import type { View } from "../state";

export interface SectionTab { view: View; label: string }
export interface Section { id: string; label: string; icon: IconName; tabs: SectionTab[] }

/**
 * Where every page lives. The left sidebar shows, in this order, Projects (the list; the top switch's Map is the city), Compass (Atlas Compass, view life-strategy), Agents, Auto (Automations), Tasks, Intel, Grid and Settings;
 * Map, Mission Control and Business are in the top switch (Business swapped places with Grid). A section with more than one page shows its
 * pages as tabs above the content. View ids are unchanged, so saved views and links keep working.
 */
export const SECTIONS: Section[] = [
  // The city map, Map in the top switch (and the iPhone bar).
  { id: "map", label: "Map", icon: "map", tabs: [{ view: "map", label: "Map" }] },
  // The projects as a searchable list: the sidebar's first item.
  { id: "projects", label: "Projects", icon: "layers", tabs: [{ view: "projects", label: "Projects" }] },
  // Life Strategy Center (Khaneil, 2026-12-04): life objectives, KPIs and decisions in one place.
  // Career Studio moved here from Mission (Khaneil, 2026-12-21): it serves his life objectives, and Mission had too many tabs.
  { id: "life", label: "Compass", icon: "compass-rose", tabs: [{ view: "life-strategy", label: "Atlas Compass" }, { view: "career-studio", label: "Career Studio" }] },
  // Mission is one page (Khaneil, 2026-12-21: "still overwhelming"). Command Center opens from the Library building and the office pages.
  { id: "overview", label: "Mission", icon: "overview", tabs: [{ view: "overview", label: "Overview" }] },
  { id: "grid", label: "Grid", icon: "grid", tabs: [{ view: "grid", label: "Grid" }] },
  { id: "business", label: "Business", icon: "briefcase", tabs: [{ view: "business", label: "Business" }] },
  // Task Center, listed as Tasks in the left sidebar.
  { id: "tasks", label: "Tasks", icon: "tasks", tabs: [{ view: "tasks", label: "Tasks" }] },
  { id: "agents", label: "Agents", icon: "agents", tabs: [{ view: "agents", label: "Agents" }] },
  // Labelled Auto in the sidebar; the page itself is still Automations.
  { id: "automations", label: "Auto", icon: "network", tabs: [{ view: "automations", label: "Automations" }] },
  { id: "intel", label: "Intel", icon: "spark", tabs: [{ view: "explorer", label: "Explorer" }, { view: "guide", label: "Overview" }, { view: "intel", label: "Intelligence" }, { view: "review", label: "Engineering Review" }, { view: "repos", label: "Repositories" }, { view: "cloud", label: "Cloud" }, { view: "activity", label: "Activity" }, { view: "intel-api", label: "API" }] },
  { id: "settings", label: "Settings", icon: "settings", tabs: [{ view: "settings", label: "Connections" }, { view: "preferences", label: "Preferences" }, { view: "studio", label: "Atlas Studio" }] },
];

/** The sections the left sidebar lists; Mission Control and Business open from the top switch. */
export const SIDEBAR_SECTIONS = ["projects", "life", "agents", "automations", "tasks", "intel", "grid", "settings"].map((id) => SECTIONS.find((s) => s.id === id)!);

/** Pages that open from inside another page and keep its section highlighted. */
// "api-github" was its own tab; GitHub requests now share the Claude costs page.
// Provider usage and Claude & GitHub open from Intel → API (the API Usage sidebar entry was removed);
// "api-github" was once its own tab.
const OPENED_FROM: Partial<Record<View, View>> = { workflows: "overview", "command-center": "overview", usage: "intel-api", "api-costs": "intel-api", "api-github": "intel-api" };

/** The section a view belongs to. Unknown views fall back to the Map. */
export function sectionOf(view: View): Section {
  const v = OPENED_FROM[view] ?? view;
  return SECTIONS.find((s) => s.tabs.some((t) => t.view === v)) ?? SECTIONS[0];
}

/** The tab to highlight for a view inside its section. */
export const tabOf = (view: View): View => OPENED_FROM[view] ?? view;

/** The page a section opens on: the tab used last in this session, else its first tab. */
export function sectionEntry(section: Section, last: Partial<Record<string, View>>): View {
  const remembered = last[section.id];
  return remembered && section.tabs.some((t) => t.view === remembered) ? remembered : section.tabs[0].view;
}
