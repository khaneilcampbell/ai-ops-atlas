# Command Center in the Strategy Center look (Blender pass, Nov 30)

Khaneil, 2026-11-30 17:44: "act a senior engineer create and use prompt to use blender to turn Atlas command
center too look like the strategy center". This is the prompt that work ran from, and what it found.

## The prompt

> You are the senior graphics engineer on AI Ops Atlas, working on Khaneil's Mac with Blender 5.3 (headless builds
> and Blender MCP). The Atlas Strategy Center is the design standard: fluted walnut acoustic walls with charcoal
> reveals and skirting, dark polished stone floors, graphite-framed floor-to-ceiling glass on the exterior's 2.8 m
> pane grid, bronze-framed glass doors, brass trims, warm linear LED.
>
> Make every furnished Command Center room read as the same building in the floor cutaway, where all of them are
> seen at once:
>
> 1. Audit what each room already has (furniture from `roomLayouts.ts` is in place) and what still reads as
>    generic boxes.
> 2. Build the missing pieces in Blender with the shared kit (`assets/realism-kit/kit.py`), never by hand: the
>    cutaway-height walnut partition, the exterior glazing with its mullions on the 2.8 m grid, the atrium glass
>    front, a bronze-framed double glass door, and an area rug for seating groups. Named material slots only,
>    AO baked into vertex colours, quantized GLBs, `build.json` updated by the script.
> 3. Place them from the plan, not by eye: each room's outline in `galleriaPlan.ts` gives its walls; the edge
>    facing the atrium is the glass front with the door, edges on the building's glass line are glazing, the rest
>    are walnut partitions. Modules stretch under 3% (the glazing keeps the pane grid). Don't move a unit, desk,
>    chair or anchor.
> 4. Floors: the Strategy Center's polished stone in every furnished room; rugs only under seating.
> 5. Keep the exterior and the interior consistent in the same change.
> 6. Budget: at most +15% draw calls on any floor probe; one draw per material per floor (instanced across rooms).
> 7. Prove it: unit tests, lint, typecheck, build, and before/after cutaway shots at 1512 and 390 with the probe
>    numbers. Load every floor into a review `.blend` with a camera per floor and leave it open in Blender.

## What already matched, what didn't

| Already on the standard | Still generic before this pass |
|---|---|
| Furniture in all 18 furnished rooms (`buildingLayouts`) | Walls: 2.1 m flat walnut-coloured boxes |
| Exterior skin, curtain-wall glass and fins (`commandCenterSkin`, `ccMaterials`) | Atrium side: a thin brown strip and a header, no glass, no door |
| Basement concrete and wayfinding, atrium handrail | Outer walls: solid, where the Strategy Center has glass |
| Strategy Center and Mission Control interiors | Floors: one flat grey colour, no stone |

See `README.md` milestone 6 for the result and the numbers.
