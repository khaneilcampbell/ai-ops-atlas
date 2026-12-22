# Benjaire Creative & Marketing Studio (ATLAS-MKT-001)

Khaneil's brief of 2026-12-20: give Benjaire a working, measurable marketing operation for short-form
video, inside the existing Business Operations and Growth & Marketing Studio pieces of Atlas.

## What is built
| Piece | File | Rule it enforces |
| --- | --- | --- |
| Brand knowledge profile | `src/growth/marketing/brand.ts` | Every product, claim and call to action names its source (benjaire.com repo, NS-001 kit). No social handle is recorded until Khaneil gives one. Banned and internal wording is checked by `contentProblems`. |
| Content lifecycle | `lifecycle.ts` | Idea → Research → Production → Quality review → Your approval → Scheduled → Published → Performance review. Only a person approves, the approval names the file's sha256, and a re-render needs a new approval. |
| Social connections and publish gate | `publish.ts` | Official APIs only (Instagram API with Instagram Login, TikTok Content Posting API). Minimal scopes, extra scopes refused, token expiry watched, publishing pause (Khaneil only) and Atlas's emergency stop block everything, duplicates blocked per platform. No usable connection = manual package. TikTok without the audit = inbox draft only. |
| Marketing team | `team.ts` | Seven roles held by existing agents (Sofia, Nadia, Leila, Eleanor, Claire, Andre); content production is a scripted pipeline, not an agent. No permission added: memory access is read from `capabilities.ts`. |
| Campaigns | `campaigns.ts` | MKT-001, the first campaign: five packages, approved by Khaneil on 2026-12-20 (each approval names the file's sha256), scheduled Dec 21 to 27, $0 budget. |
| Marketing tab | `studio.ts` → `src/views/business/MarketingTab.tsx` | Business > Marketing, layout A "Journey" (Khaneil picked 2026-12-20): next post, accounts, results; publishing pause line; 1 Post this week's videos, 2 Connect the accounts, 3 Watch what works; brand, team, history and spend folded. Covers are 144x256 copies in `public/marketing/`. |
| Measurements | `metrics.ts` | Every number is verified, an estimate (method named) or unavailable (null, never zero). |
| Outside tools | `src/modules/integrationRegistry.ts` | Instagram, TikTok (P1, not connected) and YouTube Shorts (later, not authorized) profiles. |
| Context Bridge | `get_marketing_status` in `src/contextBridge/tools.ts` | Campaign stages, approvals, team and connection state for outside advisors. |

## Where the first campaign lives
Project files `ai-ops-atlas/mkt-001/`: one folder per post (MP4, SRT captions, 1080x1920 cover,
1080x1350 grid crop, captions.txt), `campaign.json`, `qa.json` (16 checks per file), the manual
publishing guide PDF, and `source/render.py` + `source/qa.py` (FFmpeg and Python, original synthesized
audio, brand fonts from Fontsource). Cost: $0.

## Platform facts (checked 2026-12-20)
- Instagram: publishing needs a professional account and `instagram_business_basic` +
  `instagram_business_content_publish`; 100 API posts per 24 hours; Meta fetches the video from a
  public HTTPS URL. https://developers.facebook.com/docs/instagram-platform/content-publishing/
- TikTok: direct posting needs `video.publish` and TikTok's app audit; unaudited apps post private
  only; URL pulls need a verified domain; drafts can go to the creator's inbox.
  https://developers.tiktok.com/docs/en/content-posting-api-get-started

## Not built yet (needs Khaneil)
- Buttons on the Marketing tab (approve, connect, pause): they need the server side below first, so the tab only shows state for now.
- Account connections: Khaneil's Instagram and TikTok handles, a Meta app and a TikTok developer app;
  token storage on the site server (never in the page or the repo).
- Moving campaigns and the publishing history to the Atlas database (a migration) once posts start.
