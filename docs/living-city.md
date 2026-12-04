# Atlas Living City

Khaneil, 2026-12-04: agents live a full day in the city, not only work and go home. The Living City is a
layer on top of the daily routine planner (`src/routine/routine.ts`), not a second scheduler.

Plan and audit: the project doc "Atlas Living City: audit and phased plan".

## Phase 1: the Agent Lifestyle Engine (`src/lifestyle/`)

Pure logic, no screens, no timers, no storage, no AI calls.

- `states.ts`: the 13 lifestyle states (Working, Available, Commuting, Exploring, Socializing, Dining,
  Exercising, Shopping, Relaxing, Attending an event, Recreational travel, Resting, Returning home), read
  from a routine segment. Working is shown only while a verified run is running (`runWorking`).
- `profile.ts`: traits, social style, favourite outings (the routine's own `preferences()`), daily rhythm,
  preferred transport and how fast needs change. Seeded from the agent id, so nothing is saved.
- `needs.ts`: simulated energy, recreation and social satisfaction, 0 to 100, worked out from the day plan
  since 3 AM. A reload always gives the same values.
- `labels.ts`: the hover line ("Enjoying coffee", "Walking to the Commons", "Socializing with Eleanor").
- `engine.ts`: `lifestyleAt(routine, t)` returns state, label, place, next outing, next desk time, needs,
  work availability and recent outings.

## Rules

- Lifestyle is a simulation. It never starts a workflow, sends a message, buys anything or moves money.
- Real work still comes only from verified runs, and the routine still calls an agent back from any outing.
- Needs and profiles are derived, never stored. Saved choices keep the routine's existing storage keys.

## Phase 2: utility-based free-time choice (`src/lifestyle/utility.ts`)

The planner still makes its seeded, weighted pick, so the same day always plays out the same way. The map
passes `weigh: lifestyleWeigher(id)` to `planRoutine`, which re-weighs each ordinary free-time outing by:

- simulated needs (low social favours the café, low recreation the yacht, park or arena; a tired agent skips the arena),
- traits (quiet agents lean to calm places, sociable and active ones to busy places),
- its lunch break (the café, at a time that differs per agent),
- the walk there (weight halves at 8 minutes, never zero),
- cooldowns (the same place within 90 minutes, the same kind within 45).

Manual Free time requests are unchanged. Occupancy, friends present and city events join the score in
later phases.

## Phase 3: Product Marketplace and waterfront (`src/views/map3d/routinePlaces.ts`)

Two new kinds of outing, `marketplace` and `waterfront`, on the same place list as the café and the Commons:

- Product Marketplace: agents browse on the forecourt plaza beside the fountain for 7 to 18 minutes. It is
  simulated shopping: nothing is bought, and no Stripe, Shopify or other write tool is involved.
- Waterfront: agents stroll at the top of the marina boardwalk by the Transit Gateway for 5 to 12 minutes.

Both are in the Free time picker too, and the roster and agent card name them (the café was shown as
"Outside its building" before; it now says "At the café"). No building, road or district changed.

## Inside matches outside (`src/views/map3d/outingPresence.ts`)

Khaneil, 2026-12-04: "make sure system of agents matches exterior and interior of each building yacht plane etc."
One module answers "who is there now" from the published routines, and both sides read it:

- Gold Jet: `goldJetAboard` (from boarding until just before landing). The map hides them in the jet; the cabin
  seats them first in `JET_SEATS` with name tags, then fills the rest with unnamed passengers (`jetSeating`).
  The note names everyone aboard, even past the six passenger seats.
- Yacht: `yachtAboard` (the sailing). The map hides them while you ride; the main deck seats them on the aft
  deck at `YACHT_PLACES`, the same spots the map uses when you are not aboard. The note names them.
- Arena: `agentsInside(…, 'arena')` (a stay in progress). The map marks the building; the bowl seats them in
  the lower tier (`visitorSeats`), with clickable name tags.
- Every figure is drawn by `AgentFigure` with the agent's own city look (`cityFigureFor`), as on the map and in
  Circa Residences. All of it stays simulation: no tickets, bookings or purchases exist.
- `outingPresence.test.ts` ties the two sides (same people, seats inside the hull, out of the aisles).

## Getting around: Atlas cars and the train (`src/views/map3d/agentRides.ts`)

The day plan (`routine/routine.ts`) asks `env.trip` how to reach each outing. `CityRides` answers for every agent at
once, so two agents never share a car at the same time:

- **Auto** (the default, and what agents use for outings they pick themselves) walks short hops and books an Atlas car
  or the Atlas Loop train for longer ones. Free time requests can force **Walk**, **Car** or **Train** ("Travel by" in
  the Free time picker, `routine/freeTime.ts` `TRAVEL_CHOICES`).
- A trip is: walk to the kerb or platform, a short "Waiting for a ride" stay, the ride, then "Walking on to …". Lifestyle
  counts all of it as commuting.
- The first four city cars (`ATLAS_CARS` in `vehicles.ts`) are Atlas cars. A booked car leaves its loop for the trip
  (`DETOURS`), and the agent's badge rides on it. Cars only run while the map is moving and the window is focused; a
  replanned day lets go of trips it no longer takes (`beginPlan`/`endPlan`).
- All of it is simulation. No taxis, tickets or bookings exist.

## Inside the train (`src/views/map3d/trainShape.ts`)

Every station panel has **Enter train**. The map keeps drawing and its camera rides with the three carriages
(`views/office/TrainRide.tsx`), drawn open on the near side like the Gold Jet so you can see in.

- Outside and inside read one shape: `trainShape.ts` (`CARRIAGE`, `TRAIN_COLORS`, `TRAIN_CARRIAGES`). The map train in
  `HillsCommunity.tsx` and the cabin both use it; `trainInterior.test.ts` fails if they drift.
- Seats (`views/office/trainInteriorPlan.ts`) put a seated head in the window band and stay clear of the doors.
- Who is aboard comes from `outingPresence.ts` `trainAboard`, the same source the map badges use, so the note ("Carriage
  2: Sofia") and the seated figures match the map. Unnamed riders fill a few seats when the train carries riders.
- **Window seat view** looks down the aisle of carriage 2 and out of the far windows.

## City object registry (`src/views/map3d/cityObjects.ts`)

Step 4. Every bench, the café's seats, the arena stands, the yacht's aft deck, the marketplace displays and the
waterfront in one list, typed with the Interaction Engine's own object types and actions (`src/interaction/`: the city
adds `bench`, `display`, `grandstand` and `deck` to `OBJECT_TYPES`, with their actions in `OBJECT_ACTIONS`).

- Each object is one of the routine's free-time places, so there is no second list of places: `cityObjects(places)`
  reads `routinePlaces.ts`, and the map publishes it once laid out (`publishCityObjects`).
- **City spots** in the City agents panel: pick a spot (with how many are there now), pick an agent in its free time,
  choose Relax, Sit Down or Browse. That is a free-time request for that exact place (`freeTime.ts` `option` and
  `doing`), worked into the agent's day like any other; its card reads "Relaxing on Commons bench 3".
- Capacities match the insides: café seats from the café plan, the yacht's deck places (`YACHT_PLACES`), the arena's
  visitor seats (`ARENA_CAPACITY`). A full spot can't take another agent.
- Who is there comes from the day plan (`objectOccupants`), the same source the map draws. If the spot can't be
  reached before work, the agent goes to the nearest place of the same kind instead.
- Simulated only: no object starts work, sends a message or buys anything.

## Seeing riders through the car windows (`src/views/map3d/atlasPod.ts`)

The four Atlas cars are glass-cabin pods: corner pillars, a glass roof and glass on every side (`atlasPodGlass`, drawn
see-through in `living.tsx`), with one bench at the back. The agent riding sits on that bench, scaled to fit under the
roof (`ATLAS_POD.figure`), facing the way the car goes (`agentRides.ts` `carSeatAt`, `routinePose.ts`). One shape for
both: `atlasPod.test.ts` fails if the rider would stop fitting or anything opaque would block the windows.
