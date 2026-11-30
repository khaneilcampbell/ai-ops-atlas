# Command Center and NPC design-consistency audit (Nov 30)

Khaneil, 2026-11-30 20:03: "create prompt and run to clean up find any design inconsistence for atlas command center and
the npcs". The prompt below is what the audit ran from; `src/realism/consistencyAudit.test.ts` runs its measurable checks
on every test run, so a regression shows up as a failing test, not a screenshot someone has to notice.

## The prompt

> You are auditing Atlas Command Center (Labs > Atlas Command Center realism) for design inconsistencies, with the
> Strategy Center as the standard. Check, measure and fix; don't restyle what already matches.
>
> 1. **Scale**: furniture, architecture, seated agents and roaming NPCs share one scale in the cutaway. People are real
>    height next to real chairs and desks.
> 2. **Ground**: everything stands on the surface under it. Nothing sinks into the raised stone room floors or floats
>    above them: furniture, rugs, seated agents.
> 3. **Paths**: no NPC route passes through a wall, glass front or partition; people enter rooms through doors only,
>    and drivers reach the cars without crossing the basement rooms.
> 4. **Figures**: no geometric capsule or peg figure is left where realism is on; roaming people are labelled NPC,
>    desk agents keep their names; the same base people, tints and label style everywhere.
> 5. **Materials**: one palette (walnut, stone, limestone, graphite, bronze, glass) inside and out; outside matches
>    inside (Khaneil's Nov 24 rule).
> 6. **Records**: changelog files named for their branch; registry, licences and build fingerprints complete.
> 7. **Budget**: every floor within +15% draw calls of the original baseline.
>
> Report every finding with what was wrong, the fix, and how it is now checked; list what is left and why.

## Findings and fixes

See README milestone 7.
