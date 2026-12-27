/**
 * One calm banner for sources Atlas can't reach (Khaneil, Dec 21, gap 5): instead of "can't be
 * read here" on every card, the page says once which sources it couldn't read and why, and the
 * cards show a dash. Reads the `missing` lists that today.ts and needsYouList.ts already build
 * ("Missions: <why>"). Sources still loading are left out: they aren't a problem yet.
 */
export interface UnreadSource {
  name: string;
  why: string;
}

export function unreadSources(missing: readonly string[]): UnreadSource[] {
  return missing
    .map((m) => {
      const at = m.indexOf(": ");
      return at < 0 ? { name: m, why: "" } : { name: m.slice(0, at), why: m.slice(at + 2) };
    })
    .filter((s) => s.why !== "loading");
}

function list(names: string[]): string {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** "This page can't reach missions." or "This page can't reach 3 sources: goals, missions and approvals." */
export function unreadHeadline(sources: readonly UnreadSource[]): string {
  const names = sources.map((s) => s.name.toLowerCase());
  if (!names.length) return "";
  return names.length === 1 ? `This page can't reach ${names[0]}.` : `This page can't reach ${names.length} sources: ${list(names)}.`;
}
