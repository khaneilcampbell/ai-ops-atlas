/**
 * The header's one status button (Khaneil, Dec 21, "a tidy header"): CI, the GitHub sync and the
 * live feed fold into one button whose color is the worst of them. Nothing here changes any of
 * them; it only reads what the header already showed.
 */
export type StatusLevel = "good" | "warn" | "bad";

export interface HeaderStatusInput {
  /** Repositories whose latest CI run failed. */
  ciFailing: number;
  /** Repositories whose last GitHub sync failed (they show saved data). */
  syncFailing: number;
  /** The live feed's state, as useLiveStatus reports it. */
  live: "off" | "connecting" | "live" | "error";
}

export interface HeaderStatus {
  level: StatusLevel;
  /** How many of CI, sync and live need a look. */
  count: number;
  /** "All good", "1 system issue", "2 system issues". It says "system" so it never reads as the
   *  Needs you count beside it (ATLAS-UX-002): this button covers CI, sync and live updates only. */
  label: string;
}

export function headerStatus({ ciFailing, syncFailing, live }: HeaderStatusInput): HeaderStatus {
  const issues: StatusLevel[] = [];
  if (ciFailing > 0) issues.push("bad");
  if (syncFailing > 0) issues.push("warn");
  if (live === "error") issues.push("warn");
  const count = issues.length;
  const level: StatusLevel = issues.includes("bad") ? "bad" : count ? "warn" : "good";
  return { level, count, label: count === 0 ? "All good" : `${count} system ${count === 1 ? "issue" : "issues"}` };
}
