// The real Aire District shop release on Etsy, 2026-12-27, as a creative release package. Every
// operation here was done once, in Khaneil's own browser with ChatGPT and Khaneil watching, and is
// recorded as a receipt ("observed"), never as something Atlas may run again.
// Sources: Khaneil's P05-P07 handoff (ChatGPT's receipts and file hashes, 2026-12-27 12:34-12:47Z) and
// Claude's read of the public page https://www.etsy.com/shop/AireDistrict (2026-12-27 ~12:55Z: name
// AireDistrict, tagline "4K Wallpapers & Digital Lifestyle Goods", one item at $4.99, 0 sales, banner
// served at 1680x420). Claude has neither image file: hashes and sizes are ChatGPT's, not recomputed.
// The coupon is not visible on the public page, so RETURN15 rests on ChatGPT's receipt alone.

import type { CreativeReleasePackage, ReleaseOperation } from "./creativeRelease";
import type { Evidence } from "./listingPackage";

const CHATGPT = "ChatGPT in Khaneil's session (reported by Khaneil)";
const PUBLIC_READ: Evidence = { kind: "marketplace_record", ref: "https://www.etsy.com/shop/AireDistrict (public page read)", at: "2026-12-27T12:55:00Z", by: "Claude" };
const receipt = (scope: string): ReleaseOperation["approval"] => ({ by: "Khaneil", at: "2026-12-27T12:47:00Z", revision: 1, scope: `supervised session 2026-12-27, receipt only: ${scope}`, standing: false });

export const AIRE_DISTRICT_RELEASE: CreativeReleasePackage = {
  contractVersion: 1,
  brand: "Aire District",
  shop: {
    marketplace: "etsy",
    accountRef: "Benjaire Etsy shop",
    shopName: "AireDistrict",
    formerNames: ["Benjaire"],
    publicUrl: "https://www.etsy.com/shop/AireDistrict",
    brands: ["Aire District"],
    parent: "Benjaire LLC",
  },
  assets: [
    {
      name: "Aire-District-Etsy-Banner.png",
      role: "shop_banner",
      mime: "image/png",
      width: 2172,
      height: 724,
      sha256: "5c7edfcbe6849f56cc1d4063d11c7fccc907a5d56617943908aaf8f9d08ec88b",
      durableRef: "ChatGPT Library libfile_39bf8e4a5ebc81918629d4be110bca20 (original)",
      rights: "original",
      ai: { generated: true, tool: "ChatGPT image generation" },
      provenance: { madeBy: CHATGPT, at: "2026-12-27T12:45:00Z" },
      cropVerified: { kind: "screenshot", ref: "Etsy banner editor: centered 4:1 crop checked by ChatGPT; public page serves 1680x420", at: "2026-12-27T12:47:00Z", by: CHATGPT },
    },
    {
      name: "Aire-District-Etsy-Icon.png",
      role: "shop_icon",
      mime: "image/png",
      width: 1254,
      height: 1254,
      sha256: "8fd540a885aaa39939a230d822723d6379b51d8b556bf59e834c15444805b98f",
      // Only a path in ChatGPT's local workspace was reported; that is not a durable reference.
      durableRef: null,
      rights: "original",
      ai: { generated: true, tool: "ChatGPT image generation" },
      provenance: { madeBy: CHATGPT, at: "2026-12-27T12:45:00Z" },
      cropVerified: null,
    },
  ],
  operations: [
    { kind: "promo_create", accountRef: "Benjaire Etsy shop", target: "shop", revision: 1, via: "supervised_ui", costCents: 0, state: "observed", assets: [], approval: receipt("create RETURN15"), detail: "RETURN15 (promo 1547164496295): 15% off the whole shop, no end date, no minimum, unlimited uses, from 2026-12-27. Share link https://airedistrict.etsy.com?coupon=RETURN15", evidence: [{ kind: "screenshot", ref: "Etsy Sales and discounts: RETURN15 created, promo 1547164496295", at: "2026-12-27T12:34:00Z", by: CHATGPT }] },
    { kind: "shop_identity_update", accountRef: "Benjaire Etsy shop", target: "shop", revision: 1, via: "supervised_ui", costCents: 0, state: "observed", assets: [], approval: receipt("rename shop to AireDistrict and align shop text"), detail: "Shop renamed Benjaire -> AireDistrict; tagline, announcement, about, receipt and download messages say Aire District by Benjaire. Benjaire LLC stays the seller.", evidence: [{ kind: "screenshot", ref: "Etsy shop name save: AireDistrict", at: "2026-12-27T12:37:00Z", by: CHATGPT }, PUBLIC_READ] },
    { kind: "shop_banner_update", accountRef: "Benjaire Etsy shop", target: "shop", revision: 1, via: "supervised_ui", costCents: 0, state: "observed", assets: ["Aire-District-Etsy-Banner.png"], approval: receipt("upload skyline banner"), detail: "Skyline banner saved and shown on the public shop", evidence: [PUBLIC_READ] },
    { kind: "shop_icon_update", accountRef: "Benjaire Etsy shop", target: "shop", revision: 1, via: "supervised_ui", costCents: 0, state: "observed", assets: ["Aire-District-Etsy-Icon.png"], approval: receipt("upload AD icon"), detail: "AD monogram icon saved (public page alt text still says Benjaire)", evidence: [PUBLIC_READ] },
    { kind: "listing_publish", accountRef: "Benjaire Etsy shop", target: "AD-MD-001", revision: 1, via: "manual", costCents: 20, state: "observed", assets: [], approval: { by: "Khaneil", at: "2026-12-27T12:28:00Z", revision: 1, scope: "Benjaire Etsy shop: publish AD-MD-001 listing 4649457509 r1", standing: false }, detail: "Tower Lights listing 4649457509 live at $4.99 (Khaneil: \"It has been publish.\")", evidence: [{ kind: "marketplace_record", ref: "https://www.etsy.com/listing/4649457509 (public page read)", at: "2026-12-27T12:30:00Z", by: "Claude" }] },
  ],
  costCeilingCents: 0,
};
