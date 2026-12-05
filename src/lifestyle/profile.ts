import { preferences, rand, ROUTINE, type LeisureKind } from "../routine/routine";

/**
 * Each agent's lifestyle profile: personality traits, what it likes to do, how social it is, its daily rhythm
 * and how it prefers to get around. Worked out from the agent's id with seeded randomness, on top of the
 * routine's own fixed likes (preferences()), so the profile and the day plan always agree and nothing needs
 * saving. These are simulated character traits for the city picture, not feelings or a real personality.
 */
export const TRAITS = ["sociable", "quiet", "active", "curious", "foodie", "adventurous", "calm", "creative"] as const;
export type Trait = (typeof TRAITS)[number];

export type SocialStyle = "outgoing" | "small_groups" | "independent";
export const SOCIAL_STYLE_LABEL: Record<SocialStyle, string> = { outgoing: "Outgoing", small_groups: "Small groups", independent: "Independent" };

export type Transport = "walk" | "train" | "car";
export const TRANSPORT_LABEL: Record<Transport, string> = { walk: "Walking", train: "Public transport", car: "City car" };

/** Which trait an outing it likes most suggests. */
const TRAIT_OF: Partial<Record<LeisureKind, Trait>> = { marketplace: "creative", waterfront: "calm", cafe: "foodie", arena: "active", park: "calm", district: "curious", flight: "adventurous", train: "curious", yacht: "calm", wheel: "adventurous" };

export interface DailyRhythm {
  /** Local hours, 0-24. Night at home comes from the routine (ROUTINE.night). */
  wake: number;
  sleep: number;
  /** Usual lunch break start, local hours. */
  lunch: number;
  /** Minutes of its lunch break. */
  lunchMin: number;
}

export interface LifestyleProfile {
  personaId: string;
  traits: Trait[];
  socialStyle: SocialStyle;
  /** Liking for each kind of outing, 0.2 to 1.2: the routine's own preferences(). */
  likes: Record<LeisureKind, number>;
  /** The three kinds of outing it likes best, best first. */
  favourites: LeisureKind[];
  rhythm: DailyRhythm;
  transport: Transport;
  /** How quickly its simulated needs change: 0.8 to 1.2 for each need. */
  pace: { energy: number; recreation: number; social: number };
}

const OUTINGS: LeisureKind[] = ["park", "district", "train", "flight", "yacht", "wheel", "arena", "cafe", "marketplace", "waterfront"];

export function lifestyleProfile(personaId: string): LifestyleProfile {
  const r = (k: string) => rand(`${personaId}:lifestyle:${k}`);
  const likes = preferences(personaId);
  const favourites = [...OUTINGS].sort((a, b) => likes[b] - likes[a] || a.localeCompare(b)).slice(0, 3);
  const s = r("social");
  const socialStyle: SocialStyle = s < 0.4 ? "outgoing" : s < 0.75 ? "small_groups" : "independent";
  const traits = new Set<Trait>();
  for (const k of favourites.slice(0, 2)) {
    const t = TRAIT_OF[k];
    if (t) traits.add(t);
  }
  traits.add(socialStyle === "outgoing" ? "sociable" : socialStyle === "independent" ? "quiet" : TRAITS[Math.floor(r("trait") * TRAITS.length)]);
  if (traits.size < 2) traits.add(r("creative") < 0.5 ? "creative" : "curious");
  const [nightStart, nightEnd] = ROUTINE.night;
  const t = r("transport");
  return {
    personaId,
    traits: [...traits],
    socialStyle,
    likes,
    favourites,
    rhythm: { wake: nightEnd, sleep: nightStart, lunch: 11.75 + Math.round(r("lunch") * 6) / 4, lunchMin: 30 + Math.round(r("lunchMin") * 3) * 10 },
    transport: t < 0.6 ? "walk" : t < 0.85 ? "train" : "car",
    pace: { energy: 0.8 + r("pace:e") * 0.4, recreation: 0.8 + r("pace:r") * 0.4, social: (socialStyle === "outgoing" ? 1 : socialStyle === "independent" ? 0.8 : 0.9) + r("pace:s") * 0.2 },
  };
}
