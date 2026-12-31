import type { CapStatus } from "../finance/caps";
import { formatTime, zoneAbbreviation } from "../lib/timezone";

// Service limits (Khaneil, 2026-12-31: "usage information for n8n, Oracle Cloud, Cloudflare Hyperdrive and
// other tools in Atlas usage limits in INTEL"). Gauge tiles in Intel → API → Provider usage, under Spend
// caps (layout B, Khaneil picked 2026-12-31). The site reads each figure on request (GET /api/data/limits,
// server/data/limits.ts); a figure Atlas can't read shows as unread with the reason, never as a guess.
// Read when the card opens and on Refresh only: no timer, so the card itself adds almost no usage.

/** One reading from the site. `used` and `limit` share a unit; null `used` means Atlas couldn't read it. */
export interface LimitReading {
  used: number | null;
  limit: number | null;
  /** Why `used` is null, or a caveat on the figure, in plain words. */
  note?: string;
  /** True when the figure is a projection (n8n's monthly pace), not a count. */
  estimate?: boolean;
  /** Extra plain-words detail for the tile's second line. */
  detail?: string;
  /** ISO time the count starts again, when there is one. */
  resetsAt?: string;
}

export interface ServiceLimitsAnswer {
  readAt: string;
  gemini: { model: string; used: number; limit: number; verified: boolean }[] | null;
  geminiNote?: string;
  geminiResetsAt?: string;
  n8n: LimitReading;
  oracle: LimitReading;
  cloudflare: LimitReading;
  github: LimitReading;
  database: LimitReading;
}

/** Plan sizes Atlas can't read from the provider. Each says where it came from; update it here when a plan changes. */
export const PLAN_LIMITS = {
  /** n8n Cloud Starter: 2,500 executions a month. Inferred from n8n's Dec 14 "2,000 executions used" notice (80%); the billing page isn't readable. */
  n8nMonthlyExecutions: 2_500,
  /** Cloudflare Workers Paid ($5/month since 2026-12-30): 10 million requests a month included, then billed per million. Hyperdrive has no daily cap on Paid. */
  workersMonthlyRequests: 10_000_000,
  /** Supabase Free plan (organization Benjaire, checked 2026-12-31): 500 MB database. */
  databaseMb: 500,
  /** Resend Free: 3,000 emails a month, sent by n8n (Atlas never sees them). */
  resendMonthlyEmails: 3_000,
} as const;

export const LIMIT_LINKS = {
  gemini: { label: "AI Studio usage", url: "https://aistudio.google.com/usage" },
  n8n: { label: "n8n usage", url: "https://khancam15.app.n8n.cloud/settings/usage" },
  oracle: { label: "Oracle instances", url: "https://cloud.oracle.com/compute/instances?region=us-ashburn-1" },
  cloudflare: { label: "Cloudflare billing", url: "https://dash.cloudflare.com/2ff911bc5c9acdcb7f6088b9a25f002f/billing/billable-usage" },
  github: { label: "GitHub billing", url: "https://github.com/settings/billing" },
  database: { label: "Supabase usage", url: "https://supabase.com/dashboard/org/bmxdhqlujmrxhnwqwmzb/usage" },
  claude: { label: "Claude Console", url: "https://platform.claude.com/settings/limits" },
  resend: { label: "Resend usage", url: "https://resend.com/settings/usage" },
} as const;

export type TileTone = "good" | "near" | "over" | "unread";
/** How the figure was found: counted live, projected, or not readable by Atlas. */
export type TileSource = "live" | "estimate" | "unread";

export interface LimitTile {
  id: keyof typeof LIMIT_LINKS;
  title: string;
  source: TileSource;
  /** 0 to 1 for the ring; null draws the striped "can't read" ring. */
  share: number | null;
  /** What sits inside the ring: a percent, or "?" when unread. */
  center: string;
  tone: TileTone;
  /** "20 / 20 today", "Memory 324 / 952 MB". */
  figure: string;
  /** Second line: reset, caveat or why it can't be read. */
  sub: string;
  link: { label: string; url: string };
}

/** Share of a limit at which a tile turns amber, the same line Spend caps uses. */
export const NEAR = 0.8;

const fmt = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M` : Math.round(n).toLocaleString("en-US"));
const toneOf = (share: number | null): TileTone => (share === null ? "unread" : share >= 1 ? "over" : share >= NEAR ? "near" : "good");
const pct = (share: number) => (share > 0 && share < 0.01 ? "<1%" : `${Math.round(Math.min(share, 9.99) * 100)}%`);

function tile(id: LimitTile["id"], title: string, r: LimitReading, figure: (used: number, limit: number) => string, sub: string): LimitTile {
  const share = r.used !== null && r.limit ? r.used / r.limit : null;
  return {
    id,
    title,
    source: share === null ? "unread" : r.estimate ? "estimate" : "live",
    share,
    center: share === null ? "?" : pct(share),
    tone: toneOf(share),
    figure: r.used !== null && r.limit ? figure(r.used, r.limit) : r.limit ? `${fmt(r.limit)} limit` : "Not readable",
    sub: share === null ? (r.note ?? "Atlas couldn't read this") : [r.detail, r.note].filter(Boolean).join(" · ") || sub,
    link: LIMIT_LINKS[id],
  };
}

/** "gemini-3.8-flash" → "Gemini 3.8 Flash". */
export const modelName = (id: string) => id.split("-").map((w) => (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");

/** Time of day of a reset in Khaneil's time zone ("resets 3 AM EST"). */
export function resetLabel(iso: string | undefined): string | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null;
  return `resets ${formatTime(iso, { hour: "numeric", minute: "2-digit" }).replace(":00", "")} ${zoneAbbreviation(iso)}`;
}

/**
 * The tiles, closest to its limit first; unread ones last. `claude` is the Anthropic organization cap from
 * Spend caps (src/finance/caps.ts), so Claude's figure has one source of truth.
 */
export function limitTiles(a: ServiceLimitsAnswer | null, claude: CapStatus | null): LimitTile[] {
  const unread = (why: string): LimitReading => ({ used: null, limit: null, note: why });
  const none = "The site's limits couldn't be read";
  const tiles: LimitTile[] = [];

  // Gemini: the free model nearest its daily quota stands for the provider.
  const g = a?.gemini?.length ? [...a.gemini].sort((x, y) => y.used / y.limit - x.used / x.limit)[0] : null;
  const gr: LimitReading = g ? { used: g.used, limit: g.limit, note: g.verified ? undefined : "default free-tier limit" } : unread(a ? (a.geminiNote ?? "Gemini isn't set up on the site") : none);
  tiles.push(tile("gemini", g ? modelName(g.model) : "Gemini free tier", gr, (u, l) => `${fmt(u)} / ${fmt(l)} today`, resetLabel(a?.geminiResetsAt) ?? "free requests per day"));
  if (g && tiles[0].source === "live") tiles[0].sub = [resetLabel(a?.geminiResetsAt), gr.note].filter(Boolean).join(" · ") || "free requests per day";

  tiles.push(tile("n8n", "n8n executions", a?.n8n ?? unread(none), (u, l) => `~${fmt(u)} / ${fmt(l)} a month`, "pace from the last 7 days"));
  tiles.push(tile("oracle", "Oracle Cloud worker", a?.oracle ?? unread(none), (u, l) => `Memory ${fmt(u)} / ${fmt(l)} MB`, "Always Free VM"));
  tiles.push(tile("cloudflare", "Cloudflare Workers", a?.cloudflare ?? unread(none), (u, l) => `${fmt(u)} / ${fmt(l)} requests`, "this month · Hyperdrive has no cap on Paid"));
  tiles.push(tile("github", "GitHub API", a?.github ?? unread(none), (u, l) => `${fmt(u)} / ${fmt(l)} this hour`, "site token · Actions minutes free (public repo)"));
  tiles.push(tile("database", "Supabase database", a?.database ?? unread(none), (u, l) => `${fmt(u)} / ${fmt(l)} MB`, "Free plan"));

  const c: LimitReading = claude && claude.spentUsd !== null && claude.limitUsd ? { used: claude.spentUsd, limit: claude.limitUsd, note: claude.exact ? undefined : "at least, from calls Atlas logs" } : unread("Atlas hasn't seen priced Claude calls this month");
  tiles.push(tile("claude", "Claude (Anthropic)", c, (u, l) => `$${u.toFixed(2)} / $${l} a month`, "organization limit"));
  tiles.push(tile("resend", "Resend email", { used: null, limit: PLAN_LIMITS.resendMonthlyEmails, note: "Sent by n8n, which doesn't report them to Atlas" }, () => "", ""));

  const rank = (t: LimitTile) => (t.share === null ? -1 : t.share);
  return tiles.sort((x, y) => rank(y) - rank(x));
}
