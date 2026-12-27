# Five-minute daily review (ATLAS-UX-005)

Khaneil's brief, Dec 25 2026: open Atlas, understand the organization's state, make the decisions
that need him and see real outcomes, without visiting many dashboards or watching agents. This page
is the engineering record: what exists, what was built first, where every number comes from, and what
is left. Main was `9f34060` (#835) when it was written.

## 1. What the daily experience is today (verified in code and production, Dec 25)

Atlas opens on Mission Control Overview (`state.tsx` default `startOn: "mission"`). Its first card is
**Today's briefing** (`views/missions/TodayJourney.tsx`, design A Dec 14, v2 Dec 21):

| Part | Built from | Status |
| --- | --- | --- |
| Three answers: what matters, what needs you, what happened | `commandCenter/today.ts` `buildToday` | live |
| Production line stage strip | `commandCenter/productionLine.ts` | live |
| 1 Needs you, 2 Running now, 3 Watch-outs, 4 Results and evidence, 5 Next action | `today.ts`, `ProductionLine.tsx` | live |
| Quick answers fold (tasks, runs, alerts, AI cost) | `views/CommandBrief.tsx` | live, folded |
| Needs you drawer + one count in header, switch badge, iPhone tabs | `commandCenter/needsYouList.ts` (UX-002) | live |
| Goal cards with mission truth words | `strategy/goalCard.ts` (UX-003A) | live |
| Daily executive brief (24 h verified results, cloud worker, failures, risks) | `server/missions/brief.ts`, `GET /api/missions/brief` (CONT-001) | **server only: no screen read it and the Mac couldn't reach it** |

What was missing for UX-005: no "since my last review" window; the verified-results brief wasn't on
any screen; Today mixed "completed" with "accepted"; and the brief itself had a counting bug (below).

### Production baseline (read-only, Supabase, Dec 25 07:27 UTC)

- Missions: 12 ever. 6 completed (4 live, 2 dry run), 4 cancelled, ATLAS-017 in review (dry run). 3 linked to a goal.
- Owner acceptances: 7 `mission.owner.accepted` events, latest Dec 21 (ATLAS-012).
- Deliverables last 7 days: 0 verified, 8 not yet checked. Deliverable reviews: 0.
- Agent runs: 90 in 24 h (0 failed); 1,146 in 7 days (14 failed).
- Approvals pending 0; decisions awaiting approval 0; atlas.tasks 20 queued, 0 done.
- Goals 18 (10 active); goal measurements **0 ever**. Live verified payments **0 ever**.
- Cloud worker `atlas-cloud-runtime-01` running, heartbeat 07:26 UTC.

### Bug found and fixed in this change

`brief.ts` counted accepted missions with `kind = 'owner.accepted'`, but the engine writes owner moves
as `mission.<event>` (`engine.ts` `moveMission`), so production has `mission.owner.accepted`. The brief
reported **0 accepted missions forever**, including ATLAS-012 on Dec 21. Its test inserted the wrong
kind by hand, so it passed. Fixed: the query reads `mission.owner.accepted`, the test inserts the real
kind (plus the old one, which must not count), and `engine.test.ts` now checks that accepting writes
exactly that kind.

## 2. UX-005A step 1 (this pull request): one briefing, no screen change yet

Khaneil's standing rule is to pick from mockups before any screen changes, so this step builds and
tests the briefing and the Mac read, and leaves the screen to his pick.

- `src/commandCenter/briefing.ts` `buildBriefing(todayInputs, { lastReview, site })` returns six sections
  in the brief's order: **Since your last review** (24 h on a first visit), **Accomplished**,
  **Failed or blocked**, **Needs your decision**, **Being worked on**, **Suggested next**, plus a
  source list with what was read and when, and a one-line headline.
- Every line carries one truth word: **Verified** (owner-accepted live mission, verified
  deliverable/review, measurement Khaneil verified, verified payment), **Recorded** (a state change or
  failure the system wrote down), **Not finished** (completed but not accepted, or still running),
  **Suggested** (Atlas's next step; Khaneil decides). An automation run is never a result.
- "Needs your decision" is `needsYouList` item for item, so its count can't differ from the header (test).
- Failures are listed once: a blocked mission the brief also reports isn't repeated; agent failures
  stay as Fix lines in Needs you.
- A source that can't be read makes its section say "Unknown", never "Nothing" or 0.
- `parseSiteBrief` reads the site's answer defensively: a part the site couldn't read stays unknown.
- Mac: `missions/client.ts` `fetchSiteBrief` reads `missions/brief` with the website sync key, no Touch ID
  (read only). Allowed in `server/missions/api.ts` `appMissionRoute` and `src-tauri/src/live.rs`
  `app_read_path` (both with tests). No new scheduled job, model call, store, permission or key.

## 3. Daily workflow (target)

```
Open Atlas (opens on Mission Control)  ->  Briefing headline: "2 things need you · 1 verified result · 1 blocked"
  1 Since your last review   (scan, ~30 s)
  2 Accomplished             (Verified vs Not finished, ~30 s)
  3 Failed or blocked        (each opens its mission, ~60 s)
  4 Needs your decision      (approve in place or open the record, ~2 min)
  5 Being worked on          (progress only, ~30 s)
  6 Suggested next           (start the next objective, ~30 s)
  -> "Mark reviewed" sets the next window
```

Counted from code paths (not timed with Khaneil): today the same review means the Today card, the
Needs you drawer, the Missions fold, each mission's receipt, Compass for goals, and the Intel status
page for runs and the worker: about 6 places and 10 to 14 clicks, and the 24 h verified brief isn't
visible anywhere. Target: 1 card, 0 page changes for reading, 1 click per decision. Measuring real
time needs a "Mark reviewed" timestamp (UX-005F), which doesn't exist yet: the gap is stated, not estimated.

## 4. Attention levels (UX-005D)

The brief's five levels already exist as UX-002's kinds: critical intervention = `intervention` (Fix,
urgent), approval = `approval`, review = `review`, informational = `information`, automatically
recoverable = `recoverable`. Only the first three are counted. UX-005D is therefore wording and
grouping on screen, not a new model. Critical alerts are never hidden; approvals still happen on the
record's own screen or inline only for inside-Atlas approvals.

## 5. Where every briefing line comes from

| Section | Records | Device |
| --- | --- | --- |
| Since your last review | `atlas.missions.updated_at`, decisions, `atlas.goal_measurements` | web + Mac |
| Accomplished | `mission_events mission.owner.accepted` (live), `mission_deliverables`, `deliverable_reviews`, `commerce_payments` verified, measurements with `owner_verified_at` | web + Mac (brief) |
| Failed or blocked | missions BLOCKED/FAILED/PAUSED/late (`today.ts blockedWork`), brief `attention.failed`, `agent_runs` failed, `runtime_workers` heartbeat | web + Mac |
| Needs your decision | `needsYouList` (decisions, mission plans, `atlas.approvals`, re-run proposals, attention, agent alerts) | web + Mac |
| Being worked on | missions RUNNING/APPROVED/PLANNING with `progress` | web + Mac |
| Suggested next | `buildToday().next` | web + Mac |

## 6. Human workload reduction assessment (UX-005E)

| Repetitive activity Khaneil does now | Class | How existing Atlas reduces it |
| --- | --- | --- |
| Checking several screens to learn what changed | Safe to automate | Briefing "since last review" (this change + screen pick) |
| Checking whether the cloud worker and runs are healthy | Safe to automate | Brief already reads heartbeat and failures; shown as one Failed line |
| Approving each continuous-program mission (CLOUD-001 etc.) | Requires explicit approval | Stays per mission (Khaneil decided Dec 20). Batching = governance change, needs his OK |
| Accepting completed missions | Requires human review | Briefing separates "Not finished" from "Verified" so only real reviews are asked |
| Closing 20 stale atlas.tasks | Assisted execution | Triage exists (`tasks/triage.ts`); close-out needs Khaneil's OK (UX-003) |
| Re-running failed CI | Assisted execution | Re-run proposals already in Needs you |
| Recording goal measurements | Suitable for assisted execution | 0 measurements ever: n8n/Stripe feeds exist but nothing writes them; needs a decision on which goals get a feed |
| Spending, outside messages, trades, deletes | Must remain human-controlled | Unchanged (OUTSIDE_KINDS open the record first) |

No autonomy, schedule, batching or permission change is made here.

## 7. Performance indicators: what can be shown honestly

| Indicator | Data today | Show? |
| --- | --- | --- |
| Mission success rate | 12 missions, 7 acceptances | Yes, as counts (small sample) |
| Verified deliverables | `mission_deliverables.verified`: 0 in 7 days | Yes (0 is real) |
| Blocked work | missions + tasks | Yes |
| Human interventions required | Needs you count | Yes |
| Infrastructure reliability | heartbeats, agent_runs failures | Yes (runs: 14 of 1,146 failed in 7 days) |
| Objective completion rate | 0 goal measurements | **Gap**: no measurement feed |
| Business outcomes | 0 verified payments | Yes, as 0 verified |
| Time saved through automation | nothing records manual time | **Gap**: don't estimate |
| Daily attention workload | no review timestamp | **Gap** until "Mark reviewed" (UX-005F) |

## 8. Backlog

| Step | Change | Needs |
| --- | --- | --- |
| UX-005A step 1 | Briefing logic + Mac read + brief fix | **this PR** |
| UX-005A step 2 | Show the briefing on Today, with "Mark reviewed" (device key, listed in data-consistency) | Khaneil's mockup pick |
| UX-005B | Prioritized daily objectives: goal, why, expected outcome, progress, dependency, owner, next step; "needs your confirmation" tag | pick; depends on goal measurements |
| UX-005C | Workforce outcomes: per agent working on / completed / deliverables / acceptance, from the AUTO-002 scorecard | pick |
| UX-005D | Attention wording (Critical / Approval / Review / FYI / Recovers on its own) and grouping | pick of wording |
| UX-005E | Act on the workload table (any batching or schedule change) | explicit approval per item |
| UX-005F | Five-minute validation: time and clicks from "opened" to "Mark reviewed", on the Mac | after A step 2 |

## 9. Risks and dependencies

- Thread 32 (UX-004) owns navigation and the single task list; #836 (UX-003 picker, truth words) also
  edits Mission Control and isn't on main yet: the screen step should branch after it merges.
- The brief window is a fixed 24 h; "since last review" filtering beyond 24 h uses the client records
  only (missions, decisions, measurements). A longer site window needs a query parameter and its own allow-list entry.
- Most "Accomplished" lines will read 0 until deliverables get reviewed and goals get measurements.
- Not seen in the installed Mac app: the Mac read is covered by tests on both sides; the macOS build
  on the branch is the proof step before merge.

## 12. UX-005A step 2 (Khaneil picked design B, Dec 25)

Today's briefing on Mission Control now reads `buildBriefing`: a headline (same Needs you count as the
header), then **Act** (Needs your decision, Failed or blocked with the production line's watch-outs,
Suggested next) and **Read** (Since your last review, Accomplished, Being worked on with the running
mission cards). One column on iPhone, decisions first. The production line strip, Goals and their work,
and Quick answers sit below. **Mark reviewed** stores one time on the device (`atlas:briefingReviewed`);
the next briefing starts from it. Decision lines keep their verb (Approve, Decide, Review, Fix) instead of
a truth word, since the verb is what Khaneil does. Checks: `visual/today.web.ts`, `visual/attention-model.web.ts`.
