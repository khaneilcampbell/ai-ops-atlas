// One canonical listing package: everything needed to create, check, review and later publish one
// marketplace listing, in one record (ATLAS-COM-LIST-001, Khaneil 2026-12-27).
//
// It is a contract, not a store. It extends what already exists: the package's `listingId` is the
// lifecycle fact `listingDraftId` (src/commerce/lifecycle.ts), and its price and copy become a
// `ListingVersion` on the product's `MarketplaceListing` (src/business/types.ts). Validation here is
// deterministic and offline: no model, network or marketplace call. Nothing in this file can publish.
//
// Who writes what (the flow in docs/commerce-listing-package.md):
//   ChatGPT drafts research and copy -> Claude engineering/QA checks it -> this validator (and the same
//   rules in n8n later) -> a marketplace DRAFT (by hand today; Etsy's API supports drafts) -> Khaneil
//   reviews -> Khaneil publishes, separately. Every step names its evidence.

import { blockedTermsIn } from "./initiative";

export const LISTING_PACKAGE_VERSION = 1;

/**
 * Etsy limits used here. Title, tags and tag length: Etsy Help, checked 2026-12-19. Digital files
 * (5, 20 MB each) and images (10): Etsy Help, reported, not re-read 2026-12-27. The Open API pages
 * read 2026-12-27 give no size or count limits.
 */
export const ETSY_LIMITS = {
  titleMax: 140,
  tagsMax: 13,
  tagMax: 20,
  digitalFilesMax: 5,
  digitalFileBytesMax: 20 * 1024 * 1024,
  imagesMax: 10,
  minPriceCents: 20,
} as const;

export type Marketplace = "etsy";
export type Renewal = "manual" | "automatic";
export type FulfillmentFormat = "digital_download";

/**
 * Where the package stands. Only a person moves it to `approved_to_publish` or `published`, and only
 * a marketplace record moves it to `marketplace_draft` (a draft id the marketplace returned).
 */
export const LISTING_STATUSES = ["drafted", "validated", "marketplace_draft", "owner_review", "approved_to_publish", "published", "failed"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export interface ManifestFile {
  /** File name as the buyer or the listing sees it. */
  name: string;
  role: "buyer_file" | "listing_image" | "listing_video";
  mime: string;
  bytes: number;
  /** sha256 of the exact file that was approved, or null when the file has not been hashed. */
  sha256: string | null;
  width?: number;
  height?: number;
  /** true: a marketplace record shows it attached. null: reported but not checked. false: not attached. */
  attachedToMarketplace: boolean | null;
  /** A photo the seller took and did not edit (Etsy rule, Oct 2026, reported). */
  ownerTaken?: boolean;
}

export interface Evidence {
  kind: "marketplace_record" | "file_hash" | "qa_run" | "owner_message" | "screenshot";
  ref: string;
  at: string;
  by: string;
}

export interface ListingPackage {
  contractVersion: typeof LISTING_PACKAGE_VERSION;
  sku: string;
  brand: string;
  /** Legal seller. Brands are names Benjaire LLC sells under, never separate entities. */
  seller: "Benjaire LLC";
  marketplace: Marketplace;
  /** A label for the seller account, never a credential, token, email or bank detail. */
  accountRef: string;
  category: string;
  title: string;
  description: string;
  tags: readonly string[];
  priceCents: number;
  currency: "USD";
  quantity: number;
  renewal: Renewal;
  fulfillment: FulfillmentFormat;
  files: readonly ManifestFile[];
  license: "personal_use";
  disclosure: {
    aiAssisted: boolean;
    /** The description says how the work was made. */
    statedInDescription: boolean;
    /** The creator classification Etsy asks for, chosen by a person in the listing editor. Null = not chosen yet. */
    creatorClassification: string | null;
  };
  /** Text in the description or files that promises a discount code; the code must exist first. */
  promisedCodes: readonly { code: string; createdInMarketplace: boolean | null }[];
  /** Marketplace listing id once a draft exists (lifecycle fact `listingDraftId`). */
  listingId: string | null;
  /** Bumped on any change to copy, price, files or settings. Approval binds one revision. */
  revision: number;
  status: ListingStatus;
  ownerApproval: { by: string; at: string; revision: number } | null;
  evidence: readonly Evidence[];
  failure: { code: string; message: string; at: string } | null;
}

const HEX64 = /^[0-9a-f]{64}$/;
const SKU = /^[A-Z]{2}-[A-Z]{2}-\d{3}$/;
// Etsy tags: letters, numbers, spaces and a few marks.
const TAG = /^[\p{L}\p{N} '\-&]+$/u;
const AFTER_DRAFT: readonly ListingStatus[] = ["marketplace_draft", "owner_review", "approved_to_publish", "published"];

/** Same package, same marketplace, same revision: the one key that makes a retry safe. */
export function listingIdempotencyKey(p: Pick<ListingPackage, "sku" | "marketplace" | "accountRef" | "revision">): string {
  return `${p.marketplace}:${p.accountRef}:${p.sku}:r${p.revision}`;
}

/** Contract problems. An empty list means the package is well formed, not that it may be published. */
export function validateListingPackage(p: ListingPackage, blockedTerms: readonly string[] = []): string[] {
  const out: string[] = [];
  if (p.contractVersion !== LISTING_PACKAGE_VERSION) out.push(`contract version must be ${LISTING_PACKAGE_VERSION}`);
  if (!SKU.test(p.sku)) out.push(`SKU "${p.sku}" must look like AD-MD-001`);
  if (!p.brand.trim()) out.push("brand is required");
  if (!p.accountRef.trim() || /@|token|secret|key|\d{6,}/i.test(p.accountRef)) out.push("account reference must be a plain label, never an email, id number or credential");
  if (!p.category.trim()) out.push("category is required");
  if (!p.title.trim() || p.title.length > ETSY_LIMITS.titleMax) out.push(`title must be 1 to ${ETSY_LIMITS.titleMax} characters`);
  if (!p.description.trim()) out.push("description is required");
  if (p.tags.length > ETSY_LIMITS.tagsMax) out.push(`at most ${ETSY_LIMITS.tagsMax} tags`);
  const seen = new Set<string>();
  for (const t of p.tags) {
    if (t.length > ETSY_LIMITS.tagMax || !TAG.test(t)) out.push(`tag "${t}" must be up to ${ETSY_LIMITS.tagMax} letters, numbers or spaces`);
    if (seen.has(t.toLowerCase())) out.push(`tag "${t}" is repeated`);
    seen.add(t.toLowerCase());
  }
  if (!Number.isInteger(p.priceCents) || p.priceCents < ETSY_LIMITS.minPriceCents) out.push("price must be whole cents and at least $0.20");
  if (!Number.isInteger(p.quantity) || p.quantity < 1) out.push("quantity must be at least 1");
  const copy = `${p.title} ${p.description} ${p.tags.join(" ")}`;
  for (const term of blockedTermsIn(copy, blockedTerms)) out.push(`blocked term in copy: ${term}`);
  if (p.disclosure.aiAssisted && !p.disclosure.statedInDescription) out.push("AI assistance must be stated in the description");

  const buyer = p.files.filter((f) => f.role === "buyer_file");
  const images = p.files.filter((f) => f.role === "listing_image");
  if (buyer.length < 1 || buyer.length > ETSY_LIMITS.digitalFilesMax) out.push(`1 to ${ETSY_LIMITS.digitalFilesMax} buyer files`);
  if (images.length > ETSY_LIMITS.imagesMax) out.push(`at most ${ETSY_LIMITS.imagesMax} listing images`);
  for (const f of p.files) {
    if (f.sha256 !== null && !HEX64.test(f.sha256)) out.push(`${f.name}: sha256 must be 64 lowercase hex characters`);
    if (f.role === "buyer_file" && f.sha256 === null) out.push(`${f.name}: a buyer file must be hashed`);
    if (f.role === "buyer_file" && f.bytes > ETSY_LIMITS.digitalFileBytesMax) out.push(`${f.name}: over 20 MB`);
    if (f.mime.startsWith("image/") && f.role === "buyer_file" && !(f.width && f.height)) out.push(`${f.name}: image dimensions are required`);
  }

  if (AFTER_DRAFT.includes(p.status) && !p.listingId) out.push(`status ${p.status} needs the marketplace listing id`);
  if (p.listingId !== null && !/^\d{6,15}$/.test(p.listingId)) out.push("listing id must be the marketplace's number");
  if (p.listingId && !p.evidence.some((e) => e.kind === "marketplace_record" && e.ref.includes(p.listingId!))) out.push("a listing id needs a marketplace record as evidence");
  if (!Number.isInteger(p.revision) || p.revision < 1) out.push("revision starts at 1");
  if (p.ownerApproval && p.ownerApproval.revision !== p.revision) out.push("owner approval is for another revision; approve again");
  if ((p.status === "approved_to_publish" || p.status === "published") && !p.ownerApproval) out.push(`status ${p.status} needs Khaneil's approval of this revision`);
  if (p.status === "failed" && !p.failure) out.push("a failed package must say why");
  if (p.status !== "failed" && p.failure) out.push("only a failed package carries a failure");
  return out;
}

/** What still stands between a well-formed package and publishing. Empty only when every check passes. */
export function publishBlockers(p: ListingPackage): string[] {
  const out: string[] = [];
  if (!p.listingId) out.push("No marketplace draft yet");
  const buyer = p.files.filter((f) => f.role === "buyer_file");
  const missing = buyer.filter((f) => f.attachedToMarketplace !== true);
  if (missing.length) out.push(`Buyer files not attached to the listing: ${missing.map((f) => f.name).join(", ")}`);
  if (!p.files.some((f) => f.role === "listing_image" && f.attachedToMarketplace === true)) out.push("No listing photo confirmed attached");
  if (!p.files.some((f) => f.role === "listing_image" && f.ownerTaken)) out.push("No unedited photo taken by the seller");
  if (p.disclosure.creatorClassification === null) out.push("Creator classification not chosen in the listing editor");
  for (const c of p.promisedCodes) if (c.createdInMarketplace !== true) out.push(`Code ${c.code} is promised but not confirmed in the marketplace`);
  if (!p.ownerApproval || p.ownerApproval.revision !== p.revision) out.push("Khaneil has not approved this revision");
  return out;
}

/**
 * Refuses a second listing for the same product on the same account. A retry of the same revision is
 * the same key and is allowed; a different listing id for the same SKU is a duplicate.
 */
export function duplicateListings(packages: readonly ListingPackage[]): string[] {
  const bySku = new Map<string, Set<string>>();
  const out: string[] = [];
  for (const p of packages) {
    if (!p.listingId) continue;
    const k = `${p.marketplace}:${p.accountRef}:${p.sku}`;
    const ids = bySku.get(k) ?? new Set<string>();
    ids.add(p.listingId);
    bySku.set(k, ids);
  }
  for (const [k, ids] of bySku) if (ids.size > 1) out.push(`${k} has ${ids.size} listings (${[...ids].join(", ")}); keep one`);
  return out;
}
