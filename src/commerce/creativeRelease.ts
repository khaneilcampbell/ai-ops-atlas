// Creative release package: the shop-level half of a launch (ATLAS-COM-LIST-001 P05-P07, Khaneil
// 2026-12-27). It extends the listing package (./listingPackage.ts) with the shop identity, the brand
// assets (banner, icon) and every operation a release needs: listing draft, publish, shop text, banner,
// icon, promotion. It is a contract and a deterministic validator, not a service: no fetch, model,
// token or marketplace call lives here, and nothing here can write to a shop.
//
// The standard flow (docs/commerce-listing-package.md, "Creative release"):
//   objective and brand brief -> research and SKU -> ChatGPT makes original assets and copy -> Claude
//   checks this package -> n8n runs the same checks and keeps the artifact manifest -> Workflow
//   Intelligence shows plan, links and next action -> Khaneil approves one revision of one operation ->
//   official API when verified and connected, otherwise ChatGPT in Khaneil's own browser while he
//   watches, otherwise Khaneil by hand -> read back the public page -> reconcile sales.
//
// An operation done in a supervised session is recorded as a receipt ("observed"). A receipt is never
// standing permission for the next write.

import type { SideEffect } from "../intelligence/capabilities";
import type { MarketplaceDraftRecord } from "./listingDryRun";
import type { Evidence, Marketplace } from "./listingPackage";

export const CREATIVE_RELEASE_VERSION = 1;

/**
 * Etsy shop image limits. Banner minimum 1200x300 at about 4:1, shown centered: Etsy Help as quoted
 * in Khaneil's handoff 2026-12-27, not re-read here. The public shop page served the banner at
 * 1680x420 (read 2026-12-27). Icon: square (the shop page shows it square); 500 px is Etsy's
 * reported minimum, not re-read.
 */
export const ETSY_SHOP_IMAGE = { bannerMinWidth: 1200, bannerMinHeight: 300, bannerAspect: 4, iconMin: 500 } as const;

/** One seller account. `accountRef` is a stable label: a shop rename changes `shopName`, not the label. */
export interface ShopIdentity {
  marketplace: Marketplace;
  accountRef: string;
  shopName: string;
  formerNames: readonly string[];
  publicUrl: string;
  /** Brands this account may sell under. */
  brands: readonly string[];
  parent: "Benjaire LLC";
}

export type AssetRole = "shop_banner" | "shop_icon" | "listing_image" | "buyer_file";

export interface ReleaseAsset {
  name: string;
  role: AssetRole;
  mime: string;
  width: number;
  height: number;
  sha256: string | null;
  /** Where the approved file lives for good (ChatGPT Library id, project file path). A chat-local path is not one. */
  durableRef: string | null;
  rights: "original" | "licensed" | "unknown";
  ai: { generated: boolean; tool: string };
  provenance: { madeBy: string; at: string };
  /** For a banner: a person or a page read checked the marketplace's crop. */
  cropVerified: Evidence | null;
}

export type ReleaseOperationKind = "listing_draft_upsert" | "listing_publish" | "shop_identity_update" | "shop_banner_update" | "shop_icon_update" | "promo_create";
export type OperationVia = "api" | "supervised_ui" | "manual";
/** planned/approved wait to run; observed = already done in a supervised session, receipt recorded. */
export type OperationState = "planned" | "approved" | "observed" | "refused";

export interface ReleaseOperation {
  kind: ReleaseOperationKind;
  accountRef: string;
  /** SKU for listing work, "shop" for shop-level work. */
  target: string;
  revision: number;
  via: OperationVia;
  /** Money the operation spends (listing fee, paid model call). Etsy listing fee is $0.20. */
  costCents: number;
  state: OperationState;
  assets: readonly string[];
  approval: { by: string; at: string; revision: number; scope: string; standing: false } | null;
  evidence: readonly Evidence[];
  /** What it did or will do, in plain words, e.g. "RETURN15: 15% whole shop, no end date". */
  detail: string;
}

export interface CreativeReleasePackage {
  contractVersion: typeof CREATIVE_RELEASE_VERSION;
  brand: string;
  shop: ShopIdentity;
  assets: readonly ReleaseAsset[];
  operations: readonly ReleaseOperation[];
  /** Most this release may spend, approved with the creative direction. */
  costCeilingCents: number;
}

/** How each operation can be carried out, and what is missing. Official Etsy pages read 2026-12-27. */
export interface ToolRoute {
  api: { endpoint: string; scope: string; verified: boolean } | null;
  supervised: string;
  manual: string;
  sideEffect: SideEffect;
}

const SUPERVISED = "ChatGPT in Khaneil's own browser, with Khaneil watching and approving each save";
export const TOOL_ROUTES: Readonly<Record<ReleaseOperationKind, ToolRoute>> = {
  listing_draft_upsert: { api: { endpoint: "createDraftListing / updateListing", scope: "listings_w", verified: true }, supervised: SUPERVISED, manual: "Khaneil fills the listing editor from the package", sideEffect: "external_write" },
  listing_publish: { api: { endpoint: "updateListing state=active", scope: "listings_w", verified: true }, supervised: SUPERVISED, manual: "Khaneil clicks Publish in the listing editor", sideEffect: "publish" },
  shop_identity_update: { api: null, supervised: SUPERVISED, manual: "Khaneil edits Shop Manager > Settings > Info & appearance", sideEffect: "publish" },
  shop_banner_update: { api: null, supervised: SUPERVISED, manual: "Khaneil uploads the banner in Info & appearance and checks the crop", sideEffect: "publish" },
  shop_icon_update: { api: null, supervised: SUPERVISED, manual: "Khaneil uploads the icon in Info & appearance", sideEffect: "publish" },
  promo_create: { api: null, supervised: SUPERVISED, manual: "Khaneil creates the code in Shop Manager > Marketing > Sales and discounts", sideEffect: "publish" },
};

/** Connectors Atlas has today. The Etsy Open API is not connected (no keystring, no OAuth grant). */
export const CONNECTED: readonly string[] = [];

export function operationKey(brand: string, shop: Pick<ShopIdentity, "marketplace">, op: Pick<ReleaseOperation, "accountRef" | "target" | "revision" | "kind">): string {
  return `${brand}:${shop.marketplace}:${op.accountRef}:${op.target}:r${op.revision}:${op.kind}`;
}

/** Which way an operation can run now, and the connector that is missing for the API. */
export function routeFor(kind: ReleaseOperationKind, connected: readonly string[] = CONNECTED): { via: OperationVia; missing: string | null; fallback: string } {
  const r = TOOL_ROUTES[kind];
  if (r.api?.verified && connected.includes(`etsy:${r.api.scope}`)) return { via: "api", missing: null, fallback: r.manual };
  const missing = r.api ? `Etsy Open API (${r.api.scope}) not connected` : "No official API verified for this; supervised or by hand only";
  return { via: "supervised_ui", missing, fallback: r.manual };
}

export interface ReleaseContext {
  /** What the marketplace shows for each listing, read back. */
  live: readonly MarketplaceDraftRecord[];
  connected?: readonly string[];
  /** Operation keys already carried out in earlier releases. */
  done?: readonly string[];
}

const HEX64 = /^[0-9a-f]{64}$/;
const WAITING: readonly OperationState[] = ["planned", "approved"];

/** Problems that stop this release. Empty means every check passed, not that anything may run unapproved. */
export function validateCreativeRelease(pkg: CreativeReleasePackage, ctx: ReleaseContext): string[] {
  const out: string[] = [];
  const connected = ctx.connected ?? CONNECTED;
  if (pkg.contractVersion !== CREATIVE_RELEASE_VERSION) out.push(`contract version must be ${CREATIVE_RELEASE_VERSION}`);
  if (!pkg.shop.brands.includes(pkg.brand)) out.push(`wrong shop: ${pkg.shop.shopName} does not sell ${pkg.brand}`);

  for (const a of pkg.assets) {
    if (!a.durableRef) out.push(`${a.name}: no durable reference; save the approved file to the Library or project files`);
    if (!a.sha256 || !HEX64.test(a.sha256)) out.push(`${a.name}: sha256 missing or malformed`);
    if (a.rights === "unknown") out.push(`${a.name}: rights unknown`);
    if (a.role === "shop_banner") {
      if (a.width < ETSY_SHOP_IMAGE.bannerMinWidth || a.height < ETSY_SHOP_IMAGE.bannerMinHeight) out.push(`${a.name}: banner ${a.width}x${a.height} is under Etsy's minimum ${ETSY_SHOP_IMAGE.bannerMinWidth}x${ETSY_SHOP_IMAGE.bannerMinHeight}`);
      if (!a.cropVerified) out.push(`${a.name}: Etsy's centered ${ETSY_SHOP_IMAGE.bannerAspect}:1 crop not verified`);
    }
    if (a.role === "shop_icon" && (a.width !== a.height || a.width < ETSY_SHOP_IMAGE.iconMin)) out.push(`${a.name}: icon must be square and at least ${ETSY_SHOP_IMAGE.iconMin} px`);
  }

  const seen = new Set<string>();
  const prior = new Set(ctx.done ?? []);
  let spend = 0;
  for (const op of pkg.operations) {
    const key = operationKey(pkg.brand, pkg.shop, op);
    if (op.accountRef !== pkg.shop.accountRef) out.push(`${key}: wrong shop (${op.accountRef}, this release is ${pkg.shop.accountRef})`);
    if (seen.has(key)) out.push(`${key}: duplicate operation`);
    seen.add(key);
    for (const name of op.assets) if (!pkg.assets.some((a) => a.name === name)) out.push(`${key}: asset ${name} is not in the package`);

    if (op.state === "observed" && !op.evidence.some((e) => e.kind === "marketplace_record" || e.kind === "screenshot")) out.push(`${key}: a receipt needs a marketplace record or screenshot`);
    if (!WAITING.includes(op.state)) continue;
    spend += op.costCents;
    if (prior.has(key)) out.push(`${key}: already done; record the receipt, never run it twice`);
    if (op.state === "approved") {
      if (!op.approval) out.push(`${key}: approved without an approval record`);
      else if (op.approval.revision !== op.revision || op.approval.scope !== key) out.push(`${key}: stale approval (approved ${op.approval.scope}); approve this revision again`);
    }
    const route = routeFor(op.kind, connected);
    if (op.via === "api" && route.via !== "api") out.push(`${key}: ${route.missing}; fall back to: ${route.fallback}`);
    if (op.kind === "listing_draft_upsert" || op.kind === "listing_publish") {
      const rec = ctx.live.find((r) => r.sku === op.target && r.accountRef === op.accountRef);
      if (rec?.state === "active") out.push(`${key}: listing ${rec.listingId} is already live; never re-create or re-publish it`);
    }
  }
  if (spend > pkg.costCeilingCents) out.push(`cost $${(spend / 100).toFixed(2)} is over the $${(pkg.costCeilingCents / 100).toFixed(2)} ceiling`);
  return out;
}

/** One line per operation for a report or card: what state it is in and the next action, with who does it. */
export function releaseNextActions(pkg: CreativeReleasePackage, connected: readonly string[] = CONNECTED): { key: string; state: OperationState; next: string }[] {
  return pkg.operations.map((op) => {
    const key = operationKey(pkg.brand, pkg.shop, op);
    if (op.state === "observed") return { key, state: op.state, next: "Done; receipt recorded" };
    if (op.state === "refused") return { key, state: op.state, next: "Refused; fix the package" };
    if (op.state === "planned") return { key, state: op.state, next: `Khaneil approves revision ${op.revision} of this operation` };
    const r = routeFor(op.kind, connected);
    return { key, state: op.state, next: r.via === "api" ? "Atlas may send it through the Etsy API" : `${r.fallback} (${r.missing})` };
  });
}
