// The real Tower Lights listing (SKU AD-MD-001) as a listing package. Facts and where they come from:
// - Published by Khaneil on 2026-12-27 (~12:28Z) at https://www.etsy.com/listing/4649457509; he chose
//   to skip the seller's own photo. Before that, draft 4649457509: ChatGPT created it in the Etsy listing editor and Etsy confirmed the save
//   (Khaneil's brief, 2026-12-27). Unpublished, $4.99, 13 tags, manual renewal, four photos.
// - Copy, tags and files: the approved Aire District kit (project files com-002/etsy/etsy-listings.json).
// - Hashes, sizes and dimensions: computed from those files 2026-12-27.
// - Title: as ChatGPT wrote it on the draft (Khaneil's screenshot 2026-12-27 12:15Z). The description
//   here is the kit's; the draft's own wording was not fully seen.
// - ZIP attached to the draft (same screenshot). RETURN15 created 2026-12-27 (promo 1547164496295) and
//   the shop renamed AireDistrict: see creativeRelease.fixture.ts. The account label below stays
//   "Benjaire Etsy shop" on purpose: a rename changes the shop name, not the account, so keys stay stable. Which four photos are on the draft was reported, not checked.
// Reference data for offline tests and the Workflow Intelligence dry-run card. Nothing here is sent anywhere.

import type { AccountBrands, EtsyDraftFields, MarketplaceDraftRecord } from "./listingDryRun";
import type { ListingPackage } from "./listingPackage";

export const TOWER_LIGHTS_DRAFT_ID = "4649457509";

export const TOWER_LIGHTS_PACKAGE: ListingPackage = {
  contractVersion: 1,
  sku: "AD-MD-001",
  brand: "Aire District",
  seller: "Benjaire LLC",
  marketplace: "etsy",
  accountRef: "Benjaire Etsy shop",
  category: "Digital prints > Wallpapers",
  title: "Tower Lights 4K Digital Wallpaper Bundle for Desktop, Phone and Ultrawide | Aire District",
  description: "Tower Lights from the Midnight District: a night city skyline with every window lit, reflected in still water. Sized for your phone, 4K desktop and ultrawide monitor.\n\nWHAT YOU GET\n3 PNG files: phone 1290x2796, 4K desktop 3840x2160 and ultrawide 3440x1440, plus a setup card.\nInstant digital download. No physical item is shipped.\n\nFITS\nMost phones (it crops cleanly for any modern phone), 16:9 monitors and laptops up to 4K, and 21:9 ultrawide monitors (3440x1440, also scales to 2560x1080).\n\nHOW TO SET IT\nPhone: save the image, then choose it as your wallpaper in your phone's settings.\nDesktop: right-click the desktop (Windows) or open System Settings > Wallpaper (Mac) and pick the file.\n\nLICENSE\nPersonal use on your own devices. Please don't resell, share or print for sale.\n\nABOUT THE ART\nOriginal digital art by Aire District, made in code with AI assistance. No game assets, no stock images.\n\nAire District is a brand of Benjaire LLC, New York.",
  tags: ["ultrawide wallpaper", "4k desktop wallpaper", "phone wallpaper", "city night wallpaper", "skyline wallpaper", "night city art", "dark aesthetic", "neon city wallpaper", "gaming setup decor", "desk setup", "mobile wallpaper", "futuristic city", "synthwave wallpaper"],
  priceCents: 499,
  currency: "USD",
  quantity: 999,
  renewal: "manual",
  fulfillment: "digital_download",
  files: [
    { name: "AD-MD-001.zip", role: "buyer_file", mime: "application/zip", bytes: 16456747, sha256: "9c0522d8391ede63b6642e20442807fa8080e7d811247399ea909e9f539fc4d0", attachedToMarketplace: true },
    { name: "AD-MD-001-01-listing-preview.jpg", role: "listing_image", mime: "image/jpeg", bytes: 511736, width: 2400, height: 1800, sha256: "eab37b065ba18dfa8957caa0fd78740d7e3cf2cdb65bf94df58d3b9663927240", attachedToMarketplace: null },
    { name: "AD-MD-001-02-desk-after.jpg", role: "listing_image", mime: "image/jpeg", bytes: 131100, width: 1080, height: 810, sha256: "1aba7d59f589e8be4883a6347ebee73ad7165d87ac2b75f40b25ab289643ca9c", attachedToMarketplace: null },
    { name: "AD-MD-001-03-full-4k-view.jpg", role: "listing_image", mime: "image/jpeg", bytes: 382865, width: 2000, height: 1125, sha256: "98f00317861e6eb2f9d42c6a2025f2a8e6fb0e9cb82da049685f2d93316d3432", attachedToMarketplace: null },
    { name: "AD-MD-001-04-ultrawide.jpg", role: "listing_image", mime: "image/jpeg", bytes: 129632, width: 1080, height: 810, sha256: "0afb60c068204ba17513ce0ebeea994c82964eb0882d1d15d8bbd5d0a62af68d", attachedToMarketplace: null },
  ],
  license: "personal_use",
  disclosure: { aiAssisted: true, statedInDescription: true, creatorClassification: "I did · a finished product · with an AI generator" },
  promisedCodes: [{ code: "RETURN15", createdInMarketplace: true }],
  listingId: TOWER_LIGHTS_DRAFT_ID,
  revision: 1,
  status: "published",
  ownerApproval: { by: "Khaneil", at: "2026-12-27T12:28:00Z", revision: 1 },
  evidence: [
    { kind: "marketplace_record", ref: "https://www.etsy.com/your/shops/me/listing-editor/edit/4649457509", at: "2026-12-27T11:48:00Z", by: "ChatGPT (reported by Khaneil)" },
    { kind: "screenshot", ref: "Etsy listing editor 4649457509: AD-MD-001.zip 16.43 MB under Digital files; title as above", at: "2026-12-27T12:15:45Z", by: "Khaneil" },
    { kind: "screenshot", ref: "Etsy listing editor 4649457509: How it's made = I did, a finished product, with an AI generator", at: "2026-12-27T12:23:44Z", by: "Khaneil" },
    { kind: "marketplace_record", ref: "https://www.etsy.com/listing/4649457509 (public page read: $4.99, active, Digital Prints, AI-assisted label, 4 photos)", at: "2026-12-27T12:30:00Z", by: "Claude" },
    { kind: "screenshot", ref: "Etsy Sales and discounts: RETURN15 created, promo 1547164496295 (see creativeRelease.fixture.ts)", at: "2026-12-27T12:34:00Z", by: "ChatGPT in Khaneil's session (reported by Khaneil)" },
    { kind: "file_hash", ref: "com-002/etsy/upload/AD-MD-001.zip", at: "2026-12-27T12:20:00Z", by: "Claude" },
  ],
  failure: null,
};

/**
 * What Etsy holds for Tower Lights: the public listing page read on 2026-12-27 after Khaneil published
 * it (Atlas has no Etsy API access). Counts only; never buyer data.
 */
export const TOWER_LIGHTS_MARKETPLACE: MarketplaceDraftRecord = {
  listingId: TOWER_LIGHTS_DRAFT_ID,
  sku: "AD-MD-001",
  accountRef: "Benjaire Etsy shop",
  state: "active",
  title: TOWER_LIGHTS_PACKAGE.title,
  priceCents: 499,
  tagCount: 13,
  imageCount: 4,
  fileCount: 1,
};

/** Brands each seller account may list (ATLAS-BIZ-001 D1: Aire District sells on the Benjaire shop). */
export const ACCOUNT_BRANDS: AccountBrands = { "Benjaire Etsy shop": ["Aire District"] };

/** Etsy's taxonomy, who-made and when-made for Tower Lights are not recorded yet. */
export const TOWER_LIGHTS_ETSY_FIELDS: EtsyDraftFields = { taxonomyId: null, whoMade: null, whenMade: null };
