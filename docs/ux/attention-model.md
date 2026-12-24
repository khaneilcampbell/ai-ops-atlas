# One attention model (ATLAS-UX-002, Dec 24)

Atlas has one answer to "what needs me?". It is computed once, in `src/commandCenter/needsYouList.ts`, from
the lines in `src/commandCenter/today.ts` `needsYou`, and every global count reads it.

## The five kinds

| Kind | What it is | Counted | Examples |
|---|---|---|---|
| approval | Something waiting for Khaneil's OK | yes | mission plan, mission step, atlas.approvals row, decision awaiting approval, GitHub re-run proposal |
| review | Finished work waiting to be checked | yes | mission in Review |
| intervention | A problem only Khaneil can fix | yes | high-severity attention (failed agent run, failing CI, agent flagged in its manifest), open agent alert (failing or silent) |
| information | Worth knowing, nothing to do | no | an agent quiet longer than its schedule, an active project with no push in 60 days, a manifest note |
| recoverable | Atlas reads it again on its own | no | a repository Atlas couldn't read this time (it shows saved data and retries on the next refresh) |

Information and recoverable items are listed under the Needs you drawer as "Not counted" and in full on Mission Control.

## Rules

- **One thing, one line.** An atlas.approvals row that belongs to a decision or a mission plan is shown on its owner, which
  approves it the owner's way (a plan is decided and then advanced). A running mission's "N steps to approve" line gives way to
  the step approval rows when every one is listed. An agent's failed run, its open alert and its repository's failing CI are one
  Fix line.
- **A dash is never a zero.** The count is `–` when missions, decisions or Compass approvals weren't read (or are still loading)
  and nothing was found in the rest. When something was found, the number shows and the label says "At least N".
- **Same number everywhere.** Header Needs you button, the Mission Control badge on the view switch, the iPhone Mission and
  Needs you tab badges, the drawer and Today's "Needs you" step all read `useNeedsYou(attention, alerts)` in `App.tsx`, or
  `useTodayInputs(attention, alerts)` with the same inputs.
- **Sync.** Missions are a shared store. The stored strategy (Compass approvals) refreshes on the `approval` change event,
  so an approval decided in the drawer or on Compass updates Today and the header together.
- **Subsets say their scope.** Agents → Team "Agents that need you", Automations → Board "Automations that need you",
  Tasks "Tasks that need you", Decisions "Decisions that need you". The header status button covers CI, GitHub sync and live
  updates only and says "N system issues".
- **Gates unchanged.** Only atlas.approvals rows of kind `other` and mission plans approve in place; anything that leaves
  Atlas opens its record first. The server re-checks every decision. No grant or permission changed.

## Tests

- `src/commandCenter/needsYouList.test.ts`: none waiting, several, duplicates across sources, unreachable and loading
  sources, approve then recount, notes never counted.
- `visual/attention-model.web.ts` (Mac build through `visual/macBridge.ts`, desktop 1512 and iPhone 390): every global
  count, the drawer and Today agree; duplicates show once; approving in place drops every count by one; an unreachable
  source shows the banner and never a bare zero.

## Agent and automation counts (step 2)

Every "Agents & automations" tile reads `workforceSummary` in `src/catalog/essentialRoles.ts`, built on
`workforceCounts`: current professional AI agents plus current automations. Skills (they run inside an agent)
and retired entries are named in the label and never added. Intel → Activity used to show the whole catalog
(105 = 29 + 76, retired and skills included). It now shows 88 = 18 AI agents + 70 automations, the same figures
as Agents → Team. Grid tiles and the repository panel use the same summary. `src/catalog/workforce.test.ts`
fails if any of those screens goes back to counting the catalog. Map plaques still use `residentsLabel` with
their lots and are left for a map change.
