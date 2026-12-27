import type { StrategySeed } from "./seeds";
import type { LifeDomainId, MetricUnit, ProgressMethod, StrategyPriority } from "./types";

// Autofill for the New objective form (Compass, 2026-12-26). From the words of an objective it works
// out what type it is (money, a count, hours, a rate, a project with milestones, or something only
// Khaneil can judge) and fills the fields that type needs. Rules only, no model call. It gets better
// over time by learning from the objectives Khaneil has already confirmed or created: when a new one
// reads like an earlier one, it takes that one's choices, and says which one it followed.

export interface AutofillGuess {
  progressMethod: ProgressMethod;
  metricUnit: MetricUnit | null;
  targetValue: number | null;
  priority: StrategyPriority | null;
  domain: LifeDomainId | null;
  /** Why, in plain words, for the line under the form. */
  reason: string;
  /** The earlier objective it followed, when it learned from one. */
  learnedFrom: string | null;
}

const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, fifty: 50, hundred: 100 };

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9$%.,\s-]/g, " ").split(/\s+/).filter(Boolean);

/** The first amount in the text: "$1,000", "1.5k", "40%", "three". Null when there's none. */
export function amountIn(text: string): number | null {
  for (const m of text.matchAll(/(\$)?\s?(\d[\d,]*(?:\.\d+)?)\s?(k|m)?\b/gi)) {
    const raw = m[2].replace(/,/g, "");
    // A year ("by 2027") isn't a target.
    if (!m[1] && !m[3] && /^(19|20)\d\d$/.test(raw)) continue;
    const n = Number(raw);
    if (Number.isFinite(n)) return m[3] ? n * (m[3].toLowerCase() === "k" ? 1_000 : 1_000_000) : n;
  }
  for (const w of words(text)) if (w in WORD_NUMBERS) return WORD_NUMBERS[w];
  return null;
}

interface Rule {
  type: string;
  test: RegExp;
  method: ProgressMethod;
  unit: MetricUnit | null;
  priority?: StrategyPriority;
  domain?: LifeDomainId;
}

// Order matters: the first match wins, most specific first.
const RULES: Rule[] = [
  { type: "a rate", test: /%|\bpercent|\brate\b|\bratio\b|\bmargin\b/i, method: "verified_measurement", unit: "percent" },
  { type: "a money", test: /\$|\brevenue\b|\bincome\b|\bsales?\b|\bearn|\bprofit|\bsav(e|ings)\b|\bdebt\b|\bpay ?off\b|\bmrr\b|\bdollars?\b|\busd\b|\bnet worth\b|\bbudget\b/i, method: "verified_measurement", unit: "usd", priority: "high" },
  { type: "an hours", test: /\bhours?\b|\bhrs?\b|\bper week\b|\btime (saved|back|reclaimed)\b/i, method: "verified_measurement", unit: "hours" },
  {
    type: "a count",
    test: /\b(applications?|apply|interviews?|customers?|clients?|orders?|listings?|products?|case stud(y|ies)|posts?|articles?|videos?|followers?|subscribers?|leads?|users?|repos?|projects?|books?|contacts?|reviews?)\b/i,
    method: "verified_measurement",
    unit: "count",
  },
  { type: "a project", test: /\b(launch|build|ship|finish|complete|set up|create|design|open|publish|release|certif|course|degree|migrate|move)\w*/i, method: "milestones", unit: null },
  { type: "a personal", test: /\b(feel|habit|routine|balance|travel|visit|enjoy|rest|relationship|family|friends|healthy|calm|confidence)\w*/i, method: "owner_confirmation", unit: null },
];

// Words that place an objective in an area, for when the area chip hasn't been picked by hand.
const AREA_HINTS: [LifeDomainId, RegExp][] = [
  ["career", /\b(job|role|interview|resume|career|portfolio|linkedin|certif|engineer|hire|hiring|applications?)\w*/i],
  ["business", /\b(benjaire|etsy|shop|store|customers?|orders?|listings?|product|revenue|sales|brand|launch)\w*/i],
  ["finance", /\b(savings?|debt|income|invest|emergency fund|net worth|budget|cash)\w*/i],
  ["wellbeing", /\b(sleep|health|habit|routine|learn|read|exercise|workload|rest)\w*/i],
  ["lifestyle", /\b(travel|trip|home|house|apartment|family|friends|vacation)\w*/i],
  ["impact", /\b(community|donate|mentor|volunteer|accessib|nonprofit|legacy|give back)\w*/i],
];

const STOP = new Set(["the", "a", "an", "to", "of", "and", "for", "in", "on", "my", "by", "at", "from", "with", "get", "reach", "make", "first", "new", "more", "one"]);
const keyWords = (s: string) => new Set(words(s).map((w) => w.replace(/[^a-z]/g, "").replace(/s$/, "")).filter((w) => w.length > 2 && !STOP.has(w)));

/** The confirmed or created objectives it can learn from, with real wording (not drafts or placeholders). */
export const learnable = (seeds: readonly StrategySeed[]) => seeds.filter((s) => s.level === "annual" && s.ownerConfirmedAt && s.status !== "proposed" && !/^[A-Z][a-z]+ goal \d+$/.test(s.title));

/** The earlier objective that reads most like this one: at least two shared key words, or most of them. */
export function closestEarlier(title: string, seeds: readonly StrategySeed[]): StrategySeed | null {
  const mine = keyWords(title);
  if (mine.size === 0) return null;
  let best: { s: StrategySeed; score: number } | null = null;
  for (const s of learnable(seeds)) {
    const theirs = keyWords(s.title);
    let shared = 0;
    for (const w of mine) if (theirs.has(w)) shared++;
    const score = shared / Math.max(mine.size, theirs.size);
    if ((shared >= 2 || (shared >= 1 && score >= 0.5)) && (!best || score > best.score)) best = { s, score };
  }
  return best?.s ?? null;
}

const MEASURED: Record<MetricUnit, string> = { usd: "in US dollars", count: "by counting", hours: "in hours", percent: "in percent" };

/** What to fill for an objective with these words, or null when the words don't say. */
export function guessObjective(title: string, seeds: readonly StrategySeed[] = []): AutofillGuess | null {
  const t = title.trim();
  if (t.length < 4) return null;
  const amount = amountIn(t);
  const area = AREA_HINTS.find(([, re]) => re.test(t))?.[0] ?? null;
  const earlier = closestEarlier(t, seeds);
  if (earlier) {
    const unit = earlier.metricUnit;
    return {
      progressMethod: earlier.progressMethod,
      metricUnit: earlier.progressMethod === "verified_measurement" ? unit : null,
      targetValue: earlier.progressMethod === "verified_measurement" ? amount : null,
      priority: earlier.priority,
      domain: earlier.domain ?? area,
      reason: `It reads like ${earlier.code}, which you set up before, so it follows that one${unit && earlier.progressMethod === "verified_measurement" ? ` (measured ${MEASURED[unit]})` : ""}.`,
      learnedFrom: earlier.code,
    };
  }
  const rule = RULES.find((r) => r.test.test(t));
  // A bare number with no other clue is still something to count.
  const r = rule ?? (amount !== null ? RULES.find((x) => x.unit === "count")! : null);
  if (!r) return area ? { progressMethod: "owner_confirmation", metricUnit: null, targetValue: null, priority: null, domain: area, reason: "No number or project words, so you'll confirm it yourself.", learnedFrom: null } : null;
  const measured = r.method === "verified_measurement";
  return {
    progressMethod: r.method,
    metricUnit: r.unit,
    targetValue: measured ? amount : null,
    priority: r.priority ?? null,
    domain: r.domain ?? area,
    reason: `It looks like ${r.type} objective${measured && r.unit ? `, so it's measured ${MEASURED[r.unit]}` : r.method === "milestones" ? ", so it's done when every milestone is" : ", so you'll confirm it yourself"}${measured && amount !== null ? ` with a target of ${amount.toLocaleString("en-US")}` : ""}.`,
    learnedFrom: null,
  };
}
