import type { Actor } from "../../tasks/types";
import { isApproved, type ContentPackage } from "./lifecycle";

// Social Media Connections and the publish gate (ATLAS-MKT-001 §5, §7). Official APIs only:
// Instagram API with Instagram Login (professional accounts) and the TikTok Content Posting API.
// Tokens are never held here: `tokenRef` names where the server keeps one. Platform facts were
// checked on the providers' developer docs on 2026-12-20.

export type Platform = "instagram" | "tiktok" | "youtube";

export interface PlatformRules {
  label: string;
  /** The smallest set of permissions publishing needs. Anything more is refused at connect time. */
  scopes: readonly string[];
  /** What the official API allows before any review or audit. */
  unreviewed: "publish" | "private_only" | "not_authorized";
  limits: { postsPer24h: number | null; maxSeconds: number; minSeconds: number; maxBytes: number };
  needs: string[];
  doc: string;
}

export const PLATFORMS: Record<Platform, PlatformRules> = {
  instagram: {
    label: "Instagram",
    scopes: ["instagram_business_basic", "instagram_business_content_publish"],
    unreviewed: "publish",
    limits: { postsPer24h: 100, maxSeconds: 15 * 60, minSeconds: 3, maxBytes: 300 * 1024 * 1024 },
    needs: ["A professional (business or creator) Instagram account", "A Meta app with Instagram Login", "Each video at a public HTTPS URL while Meta fetches it"],
    doc: "https://developers.facebook.com/docs/instagram-platform/content-publishing/",
  },
  tiktok: {
    label: "TikTok",
    scopes: ["user.info.basic", "video.upload"],
    unreviewed: "private_only",
    limits: { postsPer24h: null, maxSeconds: 10 * 60, minSeconds: 3, maxBytes: 4 * 1024 * 1024 * 1024 },
    needs: ["A TikTok developer app with the Content Posting API", "Drafts go to the creator's TikTok inbox to finish in the app", "Public direct posts need video.publish and TikTok's app audit"],
    doc: "https://developers.tiktok.com/docs/en/content-posting-api-get-started",
  },
  youtube: {
    label: "YouTube Shorts",
    scopes: [],
    unreviewed: "not_authorized",
    limits: { postsPer24h: null, maxSeconds: 3 * 60, minSeconds: 1, maxBytes: 256 * 1024 * 1024 * 1024 },
    needs: ["Not authorized by Khaneil yet"],
    doc: "https://developers.google.com/youtube/v3/guides/uploading_a_video",
  },
};

export type ConnectionState = "not_connected" | "connected" | "expiring" | "expired" | "disconnected";

export interface Connection {
  platform: Platform;
  /** Handle shown on the account, e.g. "@benjaire". */
  account: string | null;
  /** Professional/business account, as the platform reports it. */
  accountType: string | null;
  scopes: string[];
  tokenExpiresAt: string | null;
  /** Where the server keeps the token, by name only. */
  tokenRef: string | null;
  /** TikTok: has the app passed the audit for public posts. */
  audited?: boolean;
  disconnectedAt?: string | null;
}

export const notConnected = (platform: Platform): Connection => ({ platform, account: null, accountType: null, scopes: [], tokenExpiresAt: null, tokenRef: null });

const DAY = 86_400_000;

export function connectionState(c: Connection, now: Date): ConnectionState {
  if (c.disconnectedAt) return "disconnected";
  if (!c.tokenRef || !c.account) return "not_connected";
  if (!c.tokenExpiresAt) return "connected";
  const left = Date.parse(c.tokenExpiresAt) - now.getTime();
  if (left <= 0) return "expired";
  return left < 7 * DAY ? "expiring" : "connected";
}

/** Permissions a connection holds beyond what publishing needs (refuse these). */
export const extraScopes = (c: Connection): string[] => c.scopes.filter((s) => !PLATFORMS[c.platform].scopes.includes(s));
/** Permissions publishing needs that the connection lacks. */
export const missingScopes = (c: Connection): string[] => PLATFORMS[c.platform].scopes.filter((s) => !c.scopes.includes(s));

/** Publishing pause (§7). Starting or lifting it is Khaneil's alone; any agent can read it. */
export interface PublishingPause {
  active: boolean;
  by: string | null;
  at: string | null;
  reason: string | null;
}

export const PAUSE_OFF: PublishingPause = { active: false, by: null, at: null, reason: null };

export function setPause(actor: Actor, active: boolean, at: string, reason: string): { ok: true; pause: PublishingPause } | { ok: false; reason: string } {
  if (actor.kind !== "person") return { ok: false, reason: `${actor.name} can't change the publishing pause: only Khaneil can.` };
  return { ok: true, pause: { active, by: actor.name, at, reason: reason.slice(0, 200) } };
}

export interface MediaFacts {
  width: number;
  height: number;
  codec: string;
  durationS: number;
  bytes: number;
}

/** A post already sent (or attempted), from the publishing history. */
export interface PublishRecord {
  packageId: string;
  platform: Platform;
  sha256: string;
  state: "published" | "draft_uploaded" | "failed";
  at: string;
  url: string | null;
  error: string | null;
}

export interface PublishInput {
  pkg: ContentPackage;
  platform: Platform;
  connection: Connection;
  pause: PublishingPause;
  /** Atlas's emergency stop (src/operations): stops publishing too. */
  emergencyStop: boolean;
  media: MediaFacts;
  history: readonly PublishRecord[];
  now: Date;
}

export type PublishVerdict =
  | { mode: "publish" | "draft"; reasons: [] }
  | { mode: "manual"; reasons: string[] }
  | { mode: "blocked"; reasons: string[] };

/**
 * Can this package go to this platform now, and how? "blocked" = never (approval, pause, duplicate,
 * media); "manual" = approved but no usable connection, so Khaneil posts the manual package;
 * "draft" = TikTok without the audit (inbox draft only); "publish" = official API post.
 */
export function canPublish(i: PublishInput): PublishVerdict {
  const blocked: string[] = [];
  if (i.emergencyStop) blocked.push("Atlas's emergency stop is on.");
  if (i.pause.active) blocked.push(`Publishing is paused${i.pause.reason ? `: ${i.pause.reason}` : "."}`);
  if (!isApproved(i.pkg)) blocked.push("Khaneil has not approved this exact file.");
  if (i.pkg.stage !== "scheduled") blocked.push("Only scheduled content can be published.");
  const dup = i.history.find((h) => h.platform === i.platform && (h.state === "published" || h.state === "draft_uploaded") && (h.sha256 === i.pkg.sha256 || h.packageId === i.pkg.id));
  if (dup) blocked.push(`Already sent to ${PLATFORMS[i.platform].label} on ${dup.at.slice(0, 10)}.`);
  const L = PLATFORMS[i.platform].limits;
  if (i.media.codec !== "h264") blocked.push("Video must be H.264.");
  if (i.media.width * 16 !== i.media.height * 9) blocked.push("Video must be 9:16.");
  if (i.media.durationS < L.minSeconds || i.media.durationS > L.maxSeconds) blocked.push(`Length must be ${L.minSeconds} to ${L.maxSeconds} seconds.`);
  if (i.media.bytes > L.maxBytes) blocked.push("File is too large for this platform.");
  if (L.postsPer24h != null) {
    const since = i.now.getTime() - 86_400_000;
    const n = i.history.filter((h) => h.platform === i.platform && h.state === "published" && Date.parse(h.at) > since).length;
    if (n >= L.postsPer24h) blocked.push("The platform's 24 hour posting limit is reached.");
  }
  if (blocked.length) return { mode: "blocked", reasons: blocked };

  const rules = PLATFORMS[i.platform];
  const state = connectionState(i.connection, i.now);
  const manual: string[] = [];
  if (rules.unreviewed === "not_authorized") manual.push(`${rules.label} is not authorized.`);
  const live = state === "connected" || state === "expiring";
  if (!live) manual.push(`${rules.label} is ${state.replace("_", " ")}.`);
  if (live && missingScopes(i.connection).length) manual.push(`Missing permission: ${missingScopes(i.connection).join(", ")}.`);
  if (live && extraScopes(i.connection).length) manual.push(`Connection holds more permission than publishing needs: ${extraScopes(i.connection).join(", ")}.`);
  if (manual.length) return { mode: "manual", reasons: manual };
  if (rules.unreviewed === "private_only" && !i.connection.audited) return { mode: "draft", reasons: [] };
  return { mode: "publish", reasons: [] };
}
