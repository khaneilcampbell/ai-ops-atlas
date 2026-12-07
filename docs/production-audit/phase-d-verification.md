# Phase D: agent intelligence and workflow integrity

Production audit, 2026-12-07. Sources: `atlas.agent_runs` (7 days to 04:30 UTC), n8n settings and
executions (04:20 and 05:00 UTC), `catalog/*.yaml`. Full matrix for all 100 entries:
project files `ai-ops-atlas/production-audit/matrix.csv` (built by `build-matrix.py`).

## Answers

1. **15 of 23 working agents are operational: their own runs or their automations' runs succeeded
   in the last 7 days.** 25 of 57 contract plays are verified by a recorded run; the rest are configured
   or planned.
2. **Two n8n workflows were live while the catalog called them drafts.** Mission Reconciliation has run
   every 15 minutes since Dec 4 (273 runs) and Director Planner has been published, unused, since
   Dec 4. Both are now recorded truthfully in `catalog/ai-ops-atlas.yaml`.
3. **Two reconciliation loops made about 144 of n8n's ~196 runs a day.** Correction (17:45 UTC): they
   are not duplicates. Executive Schedule (every 30 minutes) reconciles Executive goals
   (`atlas.exec_goals`); Mission Reconciliation (every 15) reconciles organizational missions
   (`atlas.missions`). Khaneil switched Mission Reconciliation off on the first, wrong, framing; no
   mission was open for it to check (one in REVIEW), so nothing is affected today.

## Evidence levels

Operational = a successful run recorded in 7 days (its own, or an automation it owns).
Connected = linked and switched on, no run in 7 days. Configured = built, never run or off.
"Verified" is per play: a play counts only when a recorded run proves it.

## Working agents (retired excluded)

| Agent | Catalog | Evidence | Own runs ok/all (7d) | Owned automations ok/all (7d) | Plays verified | Contract | Gap |
|---|---|---|---|---|---|---|---|
| agent-operations-lead | active | Operational | 0/0 | 267/269 | 4/5 | yes | – |
| atlas-engineering-review | idle | Operational | 0/0 | 152/152 | 1/3 | yes | – |
| atlas-health-monitor | active | Operational | 0/0 | 156/167 | 3/5 | yes | – |
| atlas-release-manager | active | Operational | 0/0 | 111/159 | 1/5 | yes | – |
| benjaire-inquiry-manager | active | Operational | 0/0 | 16/16 | 2/4 | yes | – |
| benjaire-product-lab | active | Operational | 6/6 | – | 2/3 | yes | – |
| benjaire-product-lab-research | active | Operational | 1/1 | – | 0/0 | no | n8n keeps no failed runs |
| benjaire-shop-manager | active | Operational | 0/0 | 42/42 | 1/2 | yes | – |
| career-studio-lead | active | Operational | 0/0 | 8/8 | 1/4 | yes | – |
| commerce-operations-manager | active | Operational | 0/0 | 4/4 | 1/4 | yes | – |
| documentation-lead | active | Operational | 2/2 | 71/100 | 1/3 | yes | – |
| market-research | active | Operational | 0/0 | 38/38 | 2/2 | yes | – |
| repo-intelligence | idle | Operational | 0/0 | 144/148 | 1/2 | yes | – |
| site-builder | active | Operational | 0/0 | 143/143 | 3/4 | yes | – |
| soc-detection-lead | active | Operational | 0/0 | 9/9 | 1/3 | yes | – |
| benjaire-product-lab-brief | active | Configured | 0/0 | – | 0/0 | no | Active in catalog, no successful run in 7 days |
| benjaire-product-lab-competitors | active | Configured | 0/0 | – | 0/0 | no | Active in catalog, no successful run in 7 days |
| benjaire-product-lab-customers | active | Configured | 0/0 | – | 0/0 | no | Active in catalog, no successful run in 7 days |
| benjaire-product-lab-scoring | active | Configured | 0/0 | – | 0/0 | no | Active in catalog, no successful run in 7 days |
| github-profile-manager | active | Configured | 0/0 | – | 1/1 | yes | Active in catalog, no successful run in 7 days |
| trade-desk | idle | Configured | 0/0 | – | 0/2 | yes | – |
| benjaire-ops-monitor | active | Connected | 0/0 | – | 0/2 | yes | Active in catalog, no successful run in 7 days |
| development-hub-lead | active | Connected | 0/0 | – | 0/3 | yes | Active in catalog, no successful run in 7 days |

Automations (71): Operational 33, Connected 17, Configured 16, Retired 5.

## Findings

| # | Pri | Finding | Evidence | Action |
|---|---|---|---|---|
| D1 | P2 | Mission Reconciliation published since Dec 4 08:46 UTC; catalog said draft | n8n KVKqPrbPxAfB0V3u, 273 runs, 1 error (the first) | Catalog fixed (this PR) |
| D2 | P2 | Mission Reconciliation ran every 15 minutes with no open mission to check (≈96 runs/day) | KVKqPrbPxAfB0V3u; `tickAll` checks missions in AWAITING_APPROVAL, RUNNING, BLOCKED; none open | Switched off by Khaneil (17:41 UTC). Not a duplicate of Executive Schedule (that one reconciles Executive goals). New missions won't be swept for expired leases until it is back on |
| D3 | P3 | Director Planner published but never run; catalog said draft | aBSaGBj7FOq8oV5T, key-protected webhook, 0 runs | Catalog fixed; stays gated by `ATLAS_DIRECTOR_MODEL_PLANNING` |
| D4 | P2 | Executive Dispatch and Step Runner kept no runs at all; 22 switched-on workflows sent no failure alert | n8n settings `saveDataErrorExecution: none` | Fixed with Khaneil's OK (17:41 UTC); settings read back from n8n |
| D5 | P3 | Product Lab's four step agents (competitors, customers, scoring, brief) are listed as agents but only run inside Product Lab | 0 runs of their own, no contract | Recommend folding into Product Lab as steps (changes Agents tab counts, so Khaneil decides) |
| D6 | P3 | development-hub-lead and benjaire-ops-monitor are active with no runs and nothing they own ran | `agent_runs`, 7 days | Leave; listed as Connected here, not as working |
| D7 | P3 | github-profile-manager active, never run | `agent_runs` | Leave until Khaneil picks its autonomy level (open decision) |
| D8 | P3 | Agent animation and routines are simulation, never evidence | house rule | Unchanged; evidence above comes only from runs |

## Regression check

Catalog, registry and operations tests: 24 files, 211 tests pass after the catalog fix.

## Remaining risks

- P3: with Mission Reconciliation off, a new organizational mission is not swept for expired leases or the emergency stop on a schedule.
