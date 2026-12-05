import { zoned } from "../routine/cron";
import type { LeisureKind, LeisureOption, OutingContext, OutingWeigher, Routine } from "../routine/routine";
import { needsAt, type Needs } from "./needs";
import { lifestyleProfile, type LifestyleProfile } from "./profile";
import { spotFull, type SpotCrowd } from "./social";

/**
 * Living City, Phase 2: the utility-based free-time choice. The routine planner still makes the seeded,
 * weighted pick (so the same day always plays out the same way); this re-weighs each outing by the agent's
 * simulated needs, its traits, the time of day, the walk there and what it did recently, with cooldowns so
 * routines don't repeat. Pure and cheap: no timers, storage or AI calls.
 */
export const UTILITY = {
  /** Minutes before the same outing is fully attractive again. */
  sameOptionCooldownMin: 90,
  /** Minutes before the same kind of outing is fully attractive again. */
  sameKindCooldownMin: 45,
  sameOptionFactor: 0.2,
  sameKindFactor: 0.55,
  /** Walking seconds at which an outing's weight halves. */
  halfDistanceSecs: 480,
  /** How much the café gains during the agent's lunch break. */
  lunchBoost: 3,
} as const;

/** How well each kind of outing meets each need (0 = not at all, 1 = fully). */
const SERVES: Record<LeisureKind, Needs> = {
  office: { energy: 0.2, recreation: 0.1, social: 0.3 },
  park: { energy: 0.6, recreation: 0.8, social: 0.1 },
  district: { energy: 0.1, recreation: 0.6, social: 0.3 },
  train: { energy: 0.3, recreation: 0.7, social: 0.2 },
  flight: { energy: 0.2, recreation: 1, social: 0.3 },
  yacht: { energy: 0.6, recreation: 1, social: 0.4 },
  wheel: { energy: 0.4, recreation: 0.8, social: 0.3 },
  arena: { energy: 0, recreation: 1, social: 0.5 },
  cafe: { energy: 0.9, recreation: 0.4, social: 0.9 },
  marketplace: { energy: 0, recreation: 0.8, social: 0.3 },
  waterfront: { energy: 0.5, recreation: 0.8, social: 0.1 },
  home: { energy: 1, recreation: 0.2, social: 0 },
  car: { energy: 0, recreation: 0, social: 0 },
};

/** Quiet agents lean to calm places, sociable ones to busy ones. */
const QUIET: ReadonlySet<LeisureKind> = new Set(["park", "yacht", "district", "waterfront", "home"]);
const BUSY: ReadonlySet<LeisureKind> = new Set(["cafe", "arena", "wheel", "marketplace"]);

const MIN = 60_000;

/** The multiplier for one outing (1 = no change). Exposed for tests and the Lifestyle view's "why". */
export function utilityFactor(option: LeisureOption, ctx: OutingContext, profile: LifestyleProfile, needs: Needs): number {
  // Needs: the lower a need, the more an outing that serves it counts (deficit 0..1 per need).
  const s = SERVES[option.kind];
  const deficit = (v: number) => Math.max(0, (70 - v) / 70);
  let f = 1 + 1.5 * (s.energy * deficit(needs.energy) + s.recreation * deficit(needs.recreation) + s.social * deficit(needs.social));
  // Too tired for the arena.
  if (option.kind === "arena" && needs.energy < 35) f *= 0.3;
  // Traits.
  if (profile.traits.includes("quiet") && BUSY.has(option.kind)) f *= 0.75;
  if (profile.traits.includes("quiet") && QUIET.has(option.kind)) f *= 1.25;
  if (profile.traits.includes("sociable") && BUSY.has(option.kind)) f *= 1.25;
  if (profile.traits.includes("active") && option.kind === "arena") f *= 1.3;
  if (profile.traits.includes("foodie") && option.kind === "cafe") f *= 1.2;
  // Lunch break: the café.
  const z = zoned(ctx.t, ctx.timeZone);
  const hour = z.h + z.mi / 60;
  if (option.kind === "cafe" && hour >= profile.rhythm.lunch && hour < profile.rhythm.lunch + profile.rhythm.lunchMin / 60) f *= UTILITY.lunchBoost;
  // Distance: farther places are picked less often (but never ruled out).
  if (Number.isFinite(ctx.travelSecs)) f *= UTILITY.halfDistanceSecs / (UTILITY.halfDistanceSecs + ctx.travelSecs);
  // Cooldowns: the same place, or the same kind of place, done recently.
  for (let i = ctx.segments.length - 1; i >= 0; i--) {
    const seg = ctx.segments[i];
    const ago = ctx.t - seg.t1;
    if (ago > UTILITY.sameOptionCooldownMin * MIN) break;
    if (seg.kind === "walk" || !("option" in seg) || !seg.option || option.kind === "office") continue;
    if (seg.option.id === option.id) {
      f *= UTILITY.sameOptionFactor;
      break;
    }
    if (seg.option.kind === option.kind && ago <= UTILITY.sameKindCooldownMin * MIN) {
      f *= UTILITY.sameKindFactor;
      break;
    }
  }
  return f;
}

/**
 * The weigher the map passes to planRoutine for one agent. Needs are worked out once per pick. With `crowd`, a spot that a
 * meetup or city event already fills while it would be there scores nothing, so it goes elsewhere (never a fifth on a 4-seat bench).
 */
export function lifestyleWeigher(personaId: string, profile: LifestyleProfile = lifestyleProfile(personaId), crowd?: SpotCrowd | null): OutingWeigher {
  let key = -1;
  let len = -1;
  let needs: Needs | null = null;
  return (option, ctx) => {
    if (!needs || key !== ctx.t || len !== ctx.segments.length) {
      const partial: Routine = { personaId, segments: ctx.segments as Routine["segments"], validUntil: ctx.t, episodes: [], held: false };
      needs = needsAt(partial, profile, ctx.t);
      key = ctx.t;
      len = ctx.segments.length;
    }
    if (crowd) {
      const arrive = ctx.t + (Number.isFinite(ctx.travelSecs) ? ctx.travelSecs : 0) * 1000;
      // The longest it might stay there, so a meetup starting partway through still counts.
      if (spotFull(crowd, option.id, arrive, arrive + option.stay[1] * (crowd.stayScale ?? 1) * 1000)) return 0;
    }
    return ctx.base * utilityFactor(option, ctx, profile, needs);
  };
}
