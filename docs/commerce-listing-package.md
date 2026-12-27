# Listing package (ATLAS-COM-LIST-001)

One record carries a marketplace listing from first draft to publishing. Code:
`src/commerce/listingPackage.ts`; the real Tower Lights draft as a fixture:
`src/commerce/listingPackage.fixture.ts`. This step is offline only: no model, network or
marketplace call, and nothing in it can publish.

## What it extends, not copies
- `listingId` is the lifecycle fact `listingDraftId` (`src/commerce/lifecycle.ts`); quality assurance
  already checks it, and publishing still needs Khaneil's approval and `publishedListingId`.
- Copy and price become a `ListingVersion` on the product's `MarketplaceListing`
  (`src/business/types.ts`, `addListingVersion`, `approveListing`). A listing is "published" only when a
  person records the live link, as today.
- Blocked marks come from the initiative policy (`blockedTermsIn`, `ROCKSTAR_TERMS`).
- No new store, registry, agent, dashboard, n8n workflow or permission.

## Fields
SKU, brand, seller (Benjaire LLC), marketplace, account label (never a credential, email or id number),
category, title, description, tags, price in cents and currency, quantity, renewal, fulfillment,
file manifest (name, role, type, bytes, sha256, width and height, attached or not, seller's own photo),
license, AI disclosure (AI assisted, stated in the description, creator classification chosen by a
person), promised codes, listing id, revision, status, Khaneil's approval of one revision, evidence and
failure.

Statuses: drafted, validated, marketplace_draft, owner_review, approved_to_publish, published, failed.
Only a marketplace record sets a listing id. Only Khaneil moves a package to approved_to_publish, and his
approval names one revision, so any change to copy, price or files needs approval again.

Idempotency key: `marketplace:account:SKU:r<revision>`. A retry of the same revision is the same key.
`duplicateListings` flags a second listing id for the same SKU on the same account, so the existing
draft (Tower Lights: 4649457509) is reused instead of creating another.

## The flow, and who does what
1. ChatGPT: intake, market research and draft copy (as today, through the prompt inbox
   `atlas_prompt_inbox_pilot`; the registry records status, it does not dispatch).
2. Claude: engineering and QA of the package (this contract and its tests).
3. Atlas, and later the same rules in n8n: `validateListingPackage` must return no problems.
4. Marketplace draft: today by hand in the Etsy listing editor (Khaneil, or ChatGPT in his own session),
   recorded as evidence. Later, if approved (P03), the Etsy API.
5. Khaneil reviews the draft; `publishBlockers` lists what is left.
6. Khaneil publishes, as a separate step. No agent publishes.

## Etsy Open API v3 (official docs, read 2026-12-27)
- `createDraftListing` POST `/v3/application/shops/{shop_id}/listings`, scope `listings_w`. Required:
  quantity, title, description, price, who_made, when_made, taxonomy_id. Digital listings use
  `type` "download".
- `uploadListingImage` and `uploadListingFile` (the buyer's digital file), POST on the listing, scope
  `listings_w`. `uploadListingVideo` exists (up to 2 videos).
- A listing stays a draft until `updateListing` sets `state` to "active" (or it has no image). Atlas
  would never make that call.
- OAuth 2.0 authorization code with PKCE on every request. Access token 1 hour, refresh token 90 days.
  Scopes include `listings_r`, `listings_w`, `listings_d`, `shops_r`, `shops_w`, `transactions_r`.
  Requests send `x-api-key` (keystring:shared secret) and `Bearer <user id>.<token>`.
- Not on those pages: the AI or creator disclosure field, `should_auto_renew`, size limits, rate limits,
  and whether a personal app needs Etsy approval. Check the API reference before P03.

Least privilege for a future draft writer: `listings_r` and `listings_w` only. `listings_w` can also
set a listing active, so the writer must never call `updateListing` with a state, and that is enforced
in code and tests, not by the scope.

## Gaps (honest)
- Draft creation is manual today. The API supports drafts, but Atlas has no Etsy app, keystring or
  OAuth grant, and P03 needs Khaneil's approval of the account and scopes first.
- The creator classification and the seller's own unedited photo are Khaneil's choices in the editor.
- Which four photos are on draft 4649457509 is reported, not checked. The ZIP was attached by Khaneil on Dec 27.
- Nothing is saved to the database yet; the package lives in code and tests in this step.

## Dry run (P02)
`src/commerce/listingDryRun.ts` `planDraftWrite` takes a package, what the marketplace holds for that
account (listing id, SKU, state, title, price, tag, image and file counts; never buyer data), the brands
each account may list, and the Etsy fields the package lacks (taxonomy, who made, when made). It returns
the exact Etsy calls a draft writer would make, with `sent: false`, and sends nothing.
- Same SKU, account and revision give the same key and the same plan.
- An existing draft is reused: only changed fields are patched and only missing files are uploaded.
  Tower Lights: the ZIP is now on draft 4649457509 (Khaneil, Dec 27), so nothing is planned; without
  it, the plan is one call, uploading `AD-MD-001.zip`.
- Refused, with the reason: a second marketplace listing for the SKU, a listing id that does not match,
  a listing not found in the record, a live listing, a title another product already uses, another
  brand on the shop, an unknown account, a package past the draft stage, or a package that fails
  validation. A new draft also needs the three Etsy fields recorded.
- Images whose state is unknown are left alone until a person checks the draft.
- `assertNeverPublishes` throws if any planned call would set `state`.

## On screen (design A, Khaneil picked 2026-12-27)
Workflow Intelligence > Run shows a Journey card under the goal: the Etsy draft it reuses, the steps
Atlas would do (marked not sent), what is left before publishing, and folded details (checks, Etsy
calls, files, evidence). It reads the recorded Tower Lights package and Etsy draft facts from
`listingPackage.fixture.ts`, not Etsy, and says so on the card. Visual check:
`visual/listing-dry-run.visual.ts`.

Tower Lights went live on 2026-12-27 (https://www.etsy.com/listing/4649457509), published by Khaneil.
The card now shows it as Live, plans nothing (Atlas never edits a live listing), and lists the fixes
still open: confirm the photos, the seller's own photo (Khaneil chose to skip it) and RETURN15.

## Creative release (P05-P07, 2026-12-27)
`src/commerce/creativeRelease.ts` extends the listing package to the whole release: the shop identity
(stable account label, current shop name, former names, public link, brands it sells, Benjaire LLC as
the seller), the brand assets (role, size, sha256, durable reference, rights, AI use, who made it, crop
check) and every operation (listing draft, publish, shop text, banner, icon, promotion), each with its
account, target, revision, route, cost, state, approval scope and evidence. It is checked offline by
`validateCreativeRelease`; nothing here can write to a shop. The real Aire District shop release is
`creativeRelease.fixture.ts`.

The standard workflow, one release at a time:
1. Owner objective and brand brief, research, SKU, approved creative direction and cost ceiling.
2. ChatGPT makes original assets and copy with the tools it really has (image generation; Canva or the
   Library only when connected and authorized). Claude Code checks the package and writes the tests.
3. n8n runs the same deterministic checks and keeps the artifact manifest (later step, not built).
4. Workflow Intelligence shows the plan, real links and the next action.
5. Khaneil approves one revision of one operation. The approval's scope is the operation key
   `brand:marketplace:account:target:rN:operation`; any other revision or scope is stale.
6. The operation runs by the route below, then the public page is read back as the receipt.
7. Sales and fulfillment are reconciled from marketplace records only; nothing is estimated.

Routes (`TOOL_ROUTES`, `routeFor`). Atlas has no Etsy connection today, so every operation falls back:

| Operation | Official API (read 2026-12-27) | Today |
| --- | --- | --- |
| Listing draft | createDraftListing / updateListing, listings_w | Not connected: ChatGPT in Khaneil's browser while he watches, or Khaneil by hand |
| Publish | updateListing state=active, listings_w | Khaneil's own click; Atlas never sends it |
| Shop name and text, banner, icon, promotion | None verified | Supervised or by hand only |

The validator refuses: the wrong shop or a brand the shop does not sell, a stale approval, a missing
durable reference or hash, an asset the operation names but the package lacks, a receipt with no record,
a banner under 1200x300, a banner crop nobody checked, a non-square icon, a duplicate operation or one
already done, an API route with no connector (it names the fallback), spending over the ceiling, and
re-creating or re-publishing a listing that is already live. A supervised session's work is recorded as
a receipt (`observed`) with `standing: false`: it never permits the next write.

Known gap in the real record: the icon was reported only as a path in ChatGPT's own workspace, which is
not a durable reference, so the fixture fails that one check until the file is saved somewhere lasting.
