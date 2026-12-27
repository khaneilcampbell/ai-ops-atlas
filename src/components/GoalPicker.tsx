import { NO_GOAL_MAX, NO_GOAL_MIN, type GoalChoice } from "../strategy/goalLink";

// "Goal it serves" (UX-003, design A, Khaneil 2026-12-24): the one goal control for new missions, used
// by Missions > New mission and Mission Control conversations. Required: the engine refuses a mission
// with neither a goal nor a reason.
export function GoalPicker({ goals, readable, value, onChange, why, onWhy, className = "task-field" }: { goals: readonly GoalChoice[]; readable: boolean; value: string; onChange: (v: string) => void; why: string; onWhy: (v: string) => void; className?: string }) {
  return (
    <>
      <label className={className}>
        <span>Goal it serves</span>
        <select value={value} onChange={(e) => onChange(e.target.value)} required>
          <option value="">{goals.length ? "Pick a goal" : readable ? "No active goal yet" : "Goals can't be read here"}</option>
          {goals.map((g) => (
            <option key={g.id} value={g.code}>
              {g.code} · {g.title}
            </option>
          ))}
          <option value="none">No goal, because ...</option>
        </select>
      </label>
      {value === "none" && (
        <label className={className}>
          <span>No goal, because</span>
          <input value={why} minLength={NO_GOAL_MIN} maxLength={NO_GOAL_MAX} onChange={(e) => onWhy(e.target.value)} placeholder="it keeps Atlas itself running" />
        </label>
      )}
    </>
  );
}
