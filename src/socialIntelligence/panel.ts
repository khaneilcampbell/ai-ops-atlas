import { effectivePolicy, modeMax, SERVER_CEILING, type IntelligencePolicy } from "./policy";

/**
 * The City life panel's plain view of City intelligence (Khaneil picked "one page, two choices", Dec 5): one
 * three-way choice for what agents share, a cost line, and a one-line summary of the folded limits. Pure, so the
 * panel only lays it out.
 */
export type ShareChoice = "nothing" | "facts" | "ideas";

export const SHARE_CHOICES: { choice: ShareChoice; label: string; hint: string }[] = [
  { choice: "nothing", label: "Nothing", hint: "Agents just socialize. No knowledge moves and nothing costs anything." },
  { choice: "facts", label: "Checked facts", hint: "Only verified findings, only to agents allowed to see them. No AI cost." },
  { choice: "ideas", label: "Ideas", hint: "Agents also talk ideas through with AI when their findings fit together, within your limits." },
];

/** Ideas need AI, which the code keeps off until the Anthropic budget is raised in a reviewed change. */
export const ideasLocked = (ceiling: Readonly<IntelligencePolicy> = SERVER_CEILING): boolean => modeMax(ceiling.mode) < 2 || ceiling.dailyUsd <= 0;

/** What actually runs, so a saved "Ideas" shows as "Checked facts" while ideas are locked. */
export function shareChoiceOf(p: IntelligencePolicy, ceiling: Readonly<IntelligencePolicy> = SERVER_CEILING): ShareChoice {
  const eff = effectivePolicy(p, ceiling);
  if (!eff.enabled || eff.mode === "off") return "nothing";
  return modeMax(eff.mode) >= 2 && !ideasLocked(ceiling) ? "ideas" : "facts";
}

/** The settings change for a pick. Ideas keeps a deeper saved style (advanced or research) rather than resetting it. */
export function shareChoicePatch(choice: ShareChoice, p: IntelligencePolicy): Partial<IntelligencePolicy> {
  if (choice === "nothing") return { enabled: false };
  if (choice === "facts") return { enabled: true, mode: "passive" };
  return { enabled: true, mode: modeMax(p.mode) >= 2 ? p.mode : "balanced" };
}

const hour = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;
export const quietLabel = (q: [number, number] | null): string => (q ? `Quiet ${hour(q[0])}–${hour(q[1])}` : "No quiet hours");

const usd = (n: number) => `$${n % 1 ? n.toFixed(2) : n.toFixed(0)}`;

/** The cost chip: what the limits allow, never a made-up spend figure. */
export function costLabel(p: IntelligencePolicy, ceiling: Readonly<IntelligencePolicy> = SERVER_CEILING): string {
  const eff = effectivePolicy(p, ceiling);
  if (eff.paused) return "Paused";
  if (shareChoiceOf(p, ceiling) !== "ideas" || eff.dailyUsd <= 0) return "No AI cost";
  return `AI up to ${usd(eff.dailyUsd)} a day`;
}

/** The folded line's summary, from the limits that actually apply. */
export function limitsSummary(p: IntelligencePolicy, ceiling: Readonly<IntelligencePolicy> = SERVER_CEILING): string {
  const eff = effectivePolicy(p, ceiling);
  return `Daily ${usd(eff.dailyUsd)} · ${eff.maxConcurrent} at once · ${eff.maxTurns} turns`;
}
