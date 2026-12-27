// Dry run of a marketplace draft write (ATLAS-COM-LIST-001 P02). Given one listing package and what
// the marketplace already holds, it plans the exact Etsy Open API v3 calls a draft writer would make,
// and sends none of them. There is no fetch, token or key here, and the planner can never produce a
// call that makes a listing live: every planned body is checked for `state`.
//
// Endpoints (developers.etsy.com, read 2026-12-27): createDraftListing, updateListing,
// uploadListingImage, uploadListingFile; all need scope listings_w.

import { duplicateListings, listingIdempotencyKey, publishBlockers, validateListingPackage, type ListingPackage } from "./listingPackage";

/** What the marketplace holds for a SKU, as a person or a read-only check recorded it. Never buyer data. */
export interface MarketplaceDraftRecord {
  listingId: string;
  sku: string;
  accountRef: string;
  state: "draft" | "active" | "inactive" | "expired";
  title: string;
  priceCents: number;
  tagCount: number;
  imageCount: number;
  fileCount: number;
}

/** Which brands each seller account may list. A package for any other brand is refused. */
export type AccountBrands = Readonly<Record<string, readonly string[]>>;

/** Etsy fields the package does not carry yet. Unknown stays null and blocks a create. */
export interface EtsyDraftFields {
  taxonomyId: number | null;
  whoMade: string | null;
  whenMade: string | null;
}

export interface PlannedCall {
  endpoint: "createDraftListing" | "updateListing" | "uploadListingImage" | "uploadListingFile";
  method: "POST" | "PATCH";
  path: string;
  scope: "listings_w";
  /** JSON fields, or the file name for an upload. Never a credential. */
  body: Readonly<Record<string, unknown>>;
}

export type DryRunOutcome = "create_draft" | "update_draft" | "up_to_date" | "refused";

export interface DryRunPlan {
  outcome: DryRunOutcome;
  idempotencyKey: string;
  listingId: string | null;
  calls: PlannedCall[];
  /** How the package differs from the marketplace draft. */
  differences: string[];
  /** Why nothing may be written. Non-empty only when refused. */
  refusals: string[];
  /** What still stands before publishing; publishing is never part of a plan. */
  publishBlockers: string[];
  sent: false;
}

const SHOP = "{shop_id}";
const listingPath = (id: string) => `/v3/application/shops/${SHOP}/listings/${id}`;

/** Plan the draft write for one package. Pure: same inputs, same plan. */
export function planDraftWrite(
  pkg: ListingPackage,
  marketplace: readonly MarketplaceDraftRecord[],
  accountBrands: AccountBrands,
  etsy: EtsyDraftFields,
  known: readonly ListingPackage[] = [],
  blockedTerms: readonly string[] = [],
): DryRunPlan {
  const key = listingIdempotencyKey(pkg);
  const refusals = validateListingPackage(pkg, blockedTerms).map((e) => `Package: ${e}`);
  const allowed = accountBrands[pkg.accountRef];
  if (!allowed) refusals.push(`Account "${pkg.accountRef}" is not on record`);
  else if (!allowed.includes(pkg.brand)) refusals.push(`${pkg.brand} is not a brand of ${pkg.accountRef}`);
  for (const d of duplicateListings([...known, pkg])) refusals.push(`Duplicate: ${d}`);

  const same = marketplace.filter((m) => m.sku === pkg.sku && m.accountRef === pkg.accountRef);
  if (same.length > 1) refusals.push(`The marketplace already has ${same.length} listings for ${pkg.sku} (${same.map((m) => m.listingId).join(", ")}); keep one before writing`);
  const existing = same.length === 1 ? same[0] : null;
  if (existing && pkg.listingId && existing.listingId !== pkg.listingId) refusals.push(`Package names listing ${pkg.listingId} but the marketplace has ${existing.listingId} for ${pkg.sku}`);
  if (!existing && pkg.listingId) refusals.push(`Listing ${pkg.listingId} is not in the marketplace record; check it before writing`);
  if (existing && existing.state !== "draft") refusals.push(`Listing ${existing.listingId} is ${existing.state}; the draft writer only touches drafts`);
  for (const m of marketplace) {
    if (m.accountRef === pkg.accountRef && m.sku !== pkg.sku && m.title.trim().toLowerCase() === pkg.title.trim().toLowerCase()) {
      refusals.push(`Listing ${m.listingId} (${m.sku}) already uses this title`);
    }
  }
  if (pkg.status === "published" || pkg.status === "approved_to_publish") refusals.push(`Status ${pkg.status}: past the draft stage, nothing to write`);

  const differences: string[] = [];
  if (existing) {
    if (existing.title !== pkg.title) differences.push("title");
    if (existing.priceCents !== pkg.priceCents) differences.push("price");
    if (existing.tagCount !== pkg.tags.length) differences.push("tags");
  }
  const images = pkg.files.filter((f) => f.role === "listing_image" && f.attachedToMarketplace === false);
  const buyer = pkg.files.filter((f) => f.role === "buyer_file" && f.attachedToMarketplace !== true);

  const missingEtsy = (["taxonomyId", "whoMade", "whenMade"] as const).filter((k) => etsy[k] === null);
  if (!existing && missingEtsy.length) refusals.push(`Etsy needs ${missingEtsy.join(", ")} to create a draft; not recorded yet`);

  const base = { idempotencyKey: key, differences, publishBlockers: publishBlockers(pkg), sent: false as const };
  if (refusals.length) return { ...base, outcome: "refused", listingId: existing?.listingId ?? pkg.listingId, calls: [], refusals };

  const calls: PlannedCall[] = [];
  const id = existing?.listingId ?? "{new_listing_id}";
  const copy = { title: pkg.title, description: pkg.description, price: pkg.priceCents / 100, quantity: pkg.quantity, tags: [...pkg.tags], should_auto_renew: pkg.renewal === "automatic" };
  if (!existing) {
    calls.push({
      endpoint: "createDraftListing",
      method: "POST",
      path: `/v3/application/shops/${SHOP}/listings`,
      scope: "listings_w",
      body: { ...copy, who_made: etsy.whoMade, when_made: etsy.whenMade, taxonomy_id: etsy.taxonomyId, type: "download" },
    });
  } else if (differences.length) {
    const patch: Record<string, unknown> = {};
    if (differences.includes("title")) patch.title = copy.title;
    if (differences.includes("price")) patch.price = copy.price;
    if (differences.includes("tags")) patch.tags = copy.tags;
    calls.push({ endpoint: "updateListing", method: "PATCH", path: listingPath(id), scope: "listings_w", body: patch });
  }
  // Images whose state is unknown (null) are left alone: a person checks the draft first.
  for (const f of images) calls.push({ endpoint: "uploadListingImage", method: "POST", path: `${listingPath(id)}/images`, scope: "listings_w", body: { image: f.name, sha256: f.sha256 } });
  for (const f of buyer) calls.push({ endpoint: "uploadListingFile", method: "POST", path: `${listingPath(id)}/files`, scope: "listings_w", body: { file: f.name, name: f.name, sha256: f.sha256 } });

  assertNeverPublishes(calls);
  const outcome: DryRunOutcome = !existing ? "create_draft" : calls.length ? "update_draft" : "up_to_date";
  return { ...base, outcome, listingId: existing?.listingId ?? null, calls, refusals: [] };
}

/** Throws if any planned call could make a listing live. A second guard beside the planner's own logic. */
export function assertNeverPublishes(calls: readonly PlannedCall[]): void {
  for (const c of calls) {
    if ("state" in c.body) throw new Error(`${c.endpoint} would set state; the draft writer never publishes`);
  }
}
