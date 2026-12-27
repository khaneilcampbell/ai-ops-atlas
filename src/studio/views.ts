import type { View } from "../state";
import { SIDEBAR_IDS, DEFAULT_NAV, NAV_SCHEMA_VERSION, diffNav, type NavConfig } from "./navigation";

// Workspace views (design v2, Khaneil approved 2026-12-21): Executive, Operator and Engineer are saved
// Atlas Studio layouts. A view only decides which sections the left pane lists first and which page
// opens when you switch to it; every other section stays one tap away under "All". Map, Mission
// Control and Business stay in the top switch. A view is a NavConfig like any Studio edit, so it
// holds only order and hidden flags: it can never change permissions, approvals, budgets, the
// emergency stop or anything an agent may do (views.test.ts checks this). Classic is today's layout.

export type WorkspaceViewId = "classic" | "executive" | "operator" | "engineer";

export interface WorkspaceView {
  id: WorkspaceViewId;
  label: string;
  tagline: string;
  opensOn: string;
  /** Sidebar sections in order; Settings is always added last. Empty means today's sidebar. */
  sidebar: readonly string[];
  /** The page Atlas shows when you switch to this view. */
  firstPage: View;
}

export const WORKSPACE_VIEWS: readonly WorkspaceView[] = [
  { id: "classic", label: "Classic", tagline: "Today's layout", opensOn: "Opens on the page you were on. Every section in the left pane.", sidebar: [], firstPage: "map" },
  { id: "executive", label: "Executive", tagline: "Run the company", opensOn: "Opens on the briefing, missions and Needs you.", sidebar: ["life", "agents", "tasks", "automations", "projects"], firstPage: "overview" },
  { id: "operator", label: "Operator", tagline: "Keep work moving", opensOn: "Opens on running work, tasks and blocked steps.", sidebar: ["tasks", "agents", "automations", "projects", "intel"], firstPage: "tasks" },
  { id: "engineer", label: "Engineer", tagline: "Fix and build", opensOn: "Opens on CI, failures, cloud runtime and repositories.", sidebar: ["intel", "grid", "projects", "automations", "tasks", "agents"], firstPage: "explorer" },
];

export const viewById = (id: WorkspaceViewId): WorkspaceView => WORKSPACE_VIEWS.find((v) => v.id === id)!;

/** The Studio layout for a view: its sections in order, every other section hidden, Settings last. */
export function navForView(v: WorkspaceView): NavConfig {
  if (!v.sidebar.length) return DEFAULT_NAV;
  const shown = v.sidebar.filter((id) => SIDEBAR_IDS.includes(id) && id !== "settings");
  const rest = SIDEBAR_IDS.filter((id) => !shown.includes(id) && id !== "settings");
  return { version: NAV_SCHEMA_VERSION, sidebar: [...shown.map((id) => ({ id })), ...rest.map((id) => ({ id, hidden: true })), { id: "settings" }] };
}

/** Which view the saved layout is, or null when the owner arranged it by hand in Studio. */
export function currentView(nav: NavConfig): WorkspaceViewId | null {
  return WORKSPACE_VIEWS.find((v) => !diffNav(navForView(v), nav).length)?.id ?? null;
}
