import { formatDateTime } from "../../lib/timezone";
import { STAGES, STAGE_LABEL, isApproved, type Stage } from "./lifecycle";
import { PAUSE_OFF, PLATFORMS, connectionState, notConnected, type Connection, type ConnectionState, type Platform, type PublishingPause } from "./publish";
import { summarize, type Campaign, type CampaignPackage } from "./campaigns";
import { METRICS, METRIC_LABEL, postMetrics, total, type Measure, type MetricId } from "./metrics";

// What the Marketing tab shows (Business > Marketing, layout A "Journey", Khaneil picked
// 2026-12-20): three plain answers, numbered steps, details folded. Plain data worked out from the
// campaign records and the publish rules; nothing is filled in. Times are shown in New York.

export const NY = "America/New_York";

/** "2026-12-21T12:00-05:00" → "Mon, Dec 21, 12:00 PM" in New York, whatever zone the app is set to. */
export const slotLabel = (slot: string): string => formatDateTime(slot, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }, NY);

export type RowStatus = "waiting" | "post_by_hand" | "due_by_hand" | "will_post" | "posted" | "changes" | "in_progress";

export const STATUS_LABEL: Record<RowStatus, string> = {
  waiting: "Waiting on your approval",
  post_by_hand: "Approved · post by hand",
  due_by_hand: "Due now · post by hand",
  will_post: "Approved · posts on schedule",
  posted: "Posted",
  changes: "Being changed",
  in_progress: "In production",
};

export interface PackageRow {
  id: string;
  title: string;
  format: string;
  durationS: number;
  when: string;
  platforms: string;
  qa: string;
  status: RowStatus;
  approvedBy: string | null;
  file: string;
  /** Small cover image bundled with the app (public/marketing/). */
  cover: string;
  aiAssisted: boolean;
  cta: string;
}

export interface Answer {
  label: string;
  big: string;
  sub: string;
  missing?: boolean;
}

export interface AccountCard {
  platform: Platform;
  label: string;
  state: ConnectionState | "off";
  stateLabel: string;
  needs: string[];
  doc: string;
}

export interface MarketingView {
  campaign: { id: string; name: string; window: string; files: string; budgetUsd: number; spendUsd: number };
  answers: [Answer, Answer, Answer];
  /** Index in STAGES most packages are at, for the stage strip. */
  stage: Stage;
  rows: PackageRow[];
  accounts: AccountCard[];
  pause: { on: boolean; text: string };
  metrics: { id: MetricId; label: string; m: Measure }[];
  history: { id: string; at: string }[];
}

const FORMAT_LABEL: Record<string, string> = { brand_story: "Brand story", promo: "Promo", product_demo: "Product demo", explainer: "Explainer", offer: "Offer" };
const STATE_LABEL: Record<ConnectionState | "off", string> = { not_connected: "Not connected", connected: "Connected", expiring: "Sign-in expires soon", expired: "Sign-in expired", disconnected: "Disconnected", off: "Off · not authorized" };

/** No connection store exists yet: every platform reads Not connected until one does. */
export const connectionsOnRecord = (): Connection[] => (Object.keys(PLATFORMS) as Platform[]).map(notConnected);

function rowStatus(p: CampaignPackage, live: boolean, now: number): RowStatus {
  if (p.stage === "published" || p.stage === "performance_review") return "posted";
  if (p.stage === "founder_approval") return "waiting";
  if (p.stage === "scheduled" && isApproved(p)) return live ? "will_post" : Date.parse(p.slot) <= now ? "due_by_hand" : "post_by_hand";
  if (p.stage === "production" && p.approval === null && p.qa === null && p.sha256) return "changes";
  return "in_progress";
}

export function marketingView(c: Campaign, opts: { now: Date; connections?: Connection[]; pause?: PublishingPause }): MarketingView {
  const now = opts.now.getTime();
  const connections = opts.connections ?? connectionsOnRecord();
  const used = [...new Set(c.packages.flatMap((p) => p.platforms))];
  const liveOn = (pl: Platform) => {
    const conn = connections.find((x) => x.platform === pl);
    const s = conn ? connectionState(conn, opts.now) : "not_connected";
    return s === "connected" || s === "expiring";
  };
  const anyLive = used.some(liveOn);
  const pause = opts.pause ?? PAUSE_OFF;
  const s = summarize(c);

  const rows: PackageRow[] = [...c.packages]
    .sort((a, b) => Date.parse(a.slot) - Date.parse(b.slot))
    .map((p) => ({
      id: p.id,
      title: p.title,
      format: FORMAT_LABEL[p.format] ?? p.format,
      durationS: p.durationS,
      when: `${slotLabel(p.slot)} New York`,
      platforms: p.platforms.map((x) => PLATFORMS[x].label).join(" + "),
      qa: p.qa ? (p.qa.passed && p.qa.sha256 === p.sha256 ? "Quality checks passed" : "Quality checks failed") : "Not checked yet",
      status: rowStatus(p, p.platforms.every(liveOn), now),
      approvedBy: isApproved(p) ? p.approval!.by : null,
      file: `${c.files}${p.file}`,
      cover: `marketing/${c.id.toLowerCase()}/${p.id}.jpg`,
      aiAssisted: p.aiAssisted,
      cta: p.cta,
    }));

  const waiting = rows.filter((r) => r.status === "waiting").length;
  const next = rows.find((r) => r.status === "post_by_hand" || r.status === "due_by_hand" || r.status === "will_post");
  const first: Answer = waiting
    ? { label: "Waiting on you", big: `${waiting} ${waiting === 1 ? "video" : "videos"} to approve`, sub: "Nothing goes public without your approval of the exact file." }
    : next
      ? { label: "Next post", big: next.title, sub: `${next.when} · ${next.status === "will_post" ? "posts on schedule" : "post it by hand from the publishing guide"}. All ${s.packages} videos approved by you.` }
      : { label: "Next post", big: "Nothing scheduled", sub: s.published ? `${s.published} posted.` : "No approved video is waiting to post." };

  const connected = used.filter(liveOn).length;
  const second: Answer = {
    label: "Accounts",
    big: `${connected} of ${used.length} connected`,
    sub: connected === used.length ? "Approved videos post on schedule." : `${used.filter((x) => !liveOn(x)).map((x) => PLATFORMS[x].label).join(" and ")}: post by hand with the manual package until connected.`,
  };

  const perPost = c.packages.map((p) => postMetrics({ platform: p.platforms[0], connected: liveOn(p.platforms[0]), costUsd: 0 }));
  const views = total(perPost.map((m) => m.views));
  const third: Answer =
    views.value === null
      ? { label: "Results so far", big: "Not measurable yet", sub: `No views, clicks or sales are counted until an account is connected. Spent $${c.spendUsd} of a $${c.budgetUsd} budget.`, missing: true }
      : { label: "Results so far", big: `${views.value.toLocaleString("en-US")} views`, sub: `${views.provenance === "verified" ? "From platform insights" : "Partial, some posts not read"}. Spent $${c.spendUsd} of $${c.budgetUsd}.` };

  const counts = new Map<Stage, number>();
  for (const p of c.packages) counts.set(p.stage, (counts.get(p.stage) ?? 0) + 1);
  const stage = [...counts.entries()].sort((a, b) => b[1] - a[1] || STAGES.indexOf(a[0]) - STAGES.indexOf(b[0]))[0]?.[0] ?? "idea";

  const accounts: AccountCard[] = (Object.keys(PLATFORMS) as Platform[]).map((pl) => {
    const r = PLATFORMS[pl];
    const conn = connections.find((x) => x.platform === pl);
    const state = r.unreviewed === "not_authorized" ? "off" : conn ? connectionState(conn, opts.now) : "not_connected";
    return { platform: pl, label: r.label, state, stateLabel: STATE_LABEL[state], needs: r.needs, doc: r.doc };
  });

  const pauseText = pause.active
    ? `On, set by ${pause.by ?? "Khaneil"}${pause.at ? ` at ${formatDateTime(pause.at, undefined, NY)}` : ""}${pause.reason ? ` (${pause.reason})` : ""}: every scheduled and automatic post is stopped.`
    : anyLive
      ? "Off. Turning it on stops every scheduled and automatic post at once."
      : "Off. Nothing posts automatically yet because no account is connected, so there is nothing to stop. The switch goes live with the first connected account.";

  return {
    campaign: { id: c.id, name: c.name, window: `${formatDateTime(`${c.start}T12:00-05:00`, { month: "short", day: "numeric" }, NY)} to ${formatDateTime(`${c.end}T12:00-05:00`, { month: "short", day: "numeric" }, NY)}`, files: c.files, budgetUsd: c.budgetUsd, spendUsd: c.spendUsd },
    answers: [first, second, third],
    stage,
    rows,
    accounts,
    pause: { on: pause.active, text: pauseText },
    metrics: METRICS.map((id) => ({ id, label: METRIC_LABEL[id], m: total(perPost.map((m) => m[id])) })),
    history: [],
  };
}

export const STAGE_STRIP = STAGES.map((s) => ({ id: s, label: STAGE_LABEL[s] }));
