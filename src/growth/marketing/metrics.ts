import type { Platform } from "./publish";

// Marketing measurements (ATLAS-MKT-001 §8). Every number carries where it came from, so a screen
// or a report can never show an estimate as a measurement, or a missing figure as zero.
// - verified: read from the platform's insights API, Cloudflare analytics or the Stripe-verified
//   payment ledger (src/commerce/payments.ts);
// - estimate: computed by Atlas from other numbers, with the method named;
// - unavailable: nothing measured it; `value` is always null.

export type Provenance = "verified" | "estimate" | "unavailable";

export interface Measure {
  value: number | null;
  provenance: Provenance;
  source: string;
}

export const METRICS = ["views", "reach", "watch_time_s", "engagements", "followers_gained", "website_clicks", "conversions", "revenue_usd", "production_cost_usd"] as const;
export type MetricId = (typeof METRICS)[number];

export const METRIC_LABEL: Record<MetricId, string> = {
  views: "Views",
  reach: "Reach",
  watch_time_s: "Watch time",
  engagements: "Engagement",
  followers_gained: "Followers gained",
  website_clicks: "Website clicks",
  conversions: "Conversions",
  revenue_usd: "Revenue",
  production_cost_usd: "Production cost",
};

export const unavailable = (why: string): Measure => ({ value: null, provenance: "unavailable", source: why });

export function verified(value: number, source: string): Measure {
  if (!Number.isFinite(value) || value < 0) throw new Error(`A verified measure needs a real number (got ${value}) from ${source}`);
  return { value, provenance: "verified", source };
}

export function estimate(value: number, method: string): Measure {
  if (!method.trim()) throw new Error("An estimate must name its method");
  return { value, provenance: "estimate", source: method };
}

export interface PostMetricsInput {
  platform: Platform;
  connected: boolean;
  /** Platform insights for this post, when read. */
  insights?: Partial<Record<"views" | "reach" | "watch_time_s" | "engagements" | "followers_gained", number>>;
  /** Visits to the UTM link, from Cloudflare analytics. */
  clicks?: number | null;
  /** Stripe-verified paid orders carrying this campaign's UTM content. */
  paidOrders?: { count: number; netUsd: number } | null;
  /** Recorded spend on this package. */
  costUsd: number;
}

/** One post's scorecard, every metric with its provenance. */
export function postMetrics(i: PostMetricsInput): Record<MetricId, Measure> {
  const name = i.platform === "tiktok" ? "TikTok" : i.platform === "youtube" ? "YouTube" : "Instagram";
  const notConnected = unavailable(`${name} is not connected`);
  const ins = (k: keyof NonNullable<PostMetricsInput["insights"]>): Measure =>
    !i.connected ? notConnected : i.insights?.[k] != null ? verified(i.insights[k]!, `${name} insights`) : unavailable(`${name} insights not read yet`);
  return {
    views: ins("views"),
    reach: ins("reach"),
    watch_time_s: ins("watch_time_s"),
    engagements: ins("engagements"),
    followers_gained: ins("followers_gained"),
    website_clicks: i.clicks != null ? verified(i.clicks, "Cloudflare analytics, campaign link") : unavailable("No campaign-link visits measured"),
    conversions: i.paidOrders ? verified(i.paidOrders.count, "Stripe-verified payments with this campaign link") : unavailable("No Stripe-verified sale carries this campaign link"),
    revenue_usd: i.paidOrders ? verified(i.paidOrders.netUsd, "Stripe-verified payments with this campaign link") : unavailable("No Stripe-verified sale carries this campaign link"),
    production_cost_usd: verified(i.costUsd, "Recorded campaign spend"),
  };
}

/** Sum measures for a campaign: verified only if every part is verified; unavailable if none are. */
export function total(parts: readonly Measure[]): Measure {
  const known = parts.filter((p) => p.value != null);
  if (!known.length) return unavailable(parts[0]?.source ?? "Nothing measured");
  const value = known.reduce((n, p) => n + (p.value ?? 0), 0);
  if (known.length === parts.length && known.every((p) => p.provenance === "verified")) return verified(value, new Set(known.map((p) => p.source)).size === 1 ? known[0].source : "Sum of verified measures");
  return estimate(value, `Sum of ${known.length} of ${parts.length} measured parts; the rest are unavailable`);
}
