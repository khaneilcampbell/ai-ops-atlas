import { useEffect } from "react";
import { Icon, type IconName } from "./Icon";
import { useAtlas, type View } from "../state";
import { sectionOf } from "../lib/sections";

const MODES: { view: View; label: string; icon: IconName; key: string; description: string }[] = [
  { view: "map", label: "Map", icon: "map", key: "1", description: "Explore the city" },
  { view: "overview", label: "Mission Control", icon: "overview", key: "2", description: "Prioritized work" },
  { view: "business", label: "Business", icon: "briefcase", key: "3", description: "Manage operations" },
];

/**
 * Three layouts of the same workspace. ⌘1, ⌘2 and ⌘3 switch between them from anywhere.
 * Mission Control stays lit on Workflow Intelligence, and carries the Needs you count: the same
 * number as the Needs you button (needsYouList.ts), never a count of its own.
 */
export function ViewSwitch({ badge = 0, badgeLabel }: { badge?: number; badgeLabel?: string }) {
  const { view, setView } = useAtlas();
  const on = sectionOf(view).id;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const m = MODES.find((x) => x.key === e.key);
      if (!m) return;
      e.preventDefault();
      setView(m.view);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setView]);

  return (
    <div className="view-switch" role="group" aria-label="Workspace layout">
      {MODES.map((m) => (
        <button key={m.view} className={on === m.view ? "on" : ""} aria-pressed={on === m.view} onClick={() => setView(m.view)} title={`${m.label}: ${m.description} (⌘${m.key})`} aria-label={m.label}>
          <Icon name={m.icon} size={14} />
          <span className="view-description"><b>{m.label}</b><small>{m.description}</small></span>
          {m.view === "overview" && badge > 0 && <span className="badge" aria-label={`Needs you: ${badgeLabel ?? `${badge} waiting`}`}>{badge}</span>}
        </button>
      ))}
    </div>
  );
}
