# Agent Interaction Engine

Atlas Living Intelligence, Phase 1 (Khaneil, 2026-11-30). Agents can walk to interactive objects, use them and
do real work there. The first room is the Atlas Strategy Center on Floor 2 of Atlas Command Center, and its 13
executive chairs are the first objects.

## What you can do

1. Open Atlas Command Center, go to Floor 2 and enter the Atlas Strategy Center (Settings > Labs > Strategy Center).
2. Tap a chair, or its name tag. The chair gets a gold outline and an action ring, and the chair panel opens. The
   panel shows who holds the chair and lets you pick an agent.
3. Choose an action:
   - **Sit Down**, **Attend Meeting** or **Relax**. The agent walks in from the door, goes around the table and
     lines up behind the chair, then sits.
   - **Work**. This files a real Task Center task for the agent. Nothing runs until you start the task in the
     Task Center, through its approval and secure n8n start.
   - **Stand Up**. The agent stands and frees the seat.
   - **Inspect**. Shows the chair, its usual sitter and its recent history.
4. Tap an agent to open its activity queue. It shows what the agent is doing now and where, the work task's real
   status, the agent's queue (reorder and cancel), its mode (Manual, Assisted or Autonomous) and its recent history.

## Architecture

| File | Role |
|---|---|
| `src/interaction/types.ts` | The data model: interactive objects (id, building, floor, room, type, actions, capacity, anchor, permissions, workflow binding), agent states, activities, behavior modes. |
| `src/interaction/actions.ts` | One table of actions shared by every building, split into simulated, work and UI actions. It also lists which actions each object type may offer (chair, computer, sofa, bed, whiteboard, presentation wall, bookshelf, server terminal, coffee machine, vehicle, recreation). |
| `src/interaction/stateMachine.ts` | The agent state machine: Idle, Navigating, Interacting, Sitting, Standing, Working, Attending meeting, Relaxing, Sleeping, Traveling, Waiting, Blocked, Error recovery. A change the machine doesn't allow throws. |
| `src/interaction/navigation.ts` | Room navigation built on the existing walk grid and A* (`views/office/walkNav.ts`), plus path sampling. |
| `src/interaction/engine.ts` | The engine. It holds room registration, availability and occupancy, requests, queues, cancel and reorder, modes, motion plans (walk, turn, sit, rise), timed actions, blocked-path recovery, Task Center work sync and persistence. |
| `src/interaction/store.ts` | The app's one engine, saved on the device, and the bridge that files work as Task Center tasks. Also the root runtime: task sync and a background tick. |
| `src/interaction/strategyCenterObjects.ts` | The Strategy Center's chairs and walk grid. Both come from `assets/strategy-center/plan.json`, the same file the Blender build reads. |
| `src/interaction/figureRig.ts` | Stand, sit and walk poses on the office's rigged agent figure. |
| `src/views/office/interaction/*` | The figures and frame driver, the gold chair outline, the action ring, the chair panel and the activity queue. |

### Decisions

- **Rooms register objects. Objects don't carry logic.** A room calls
  `engine.registerRoom(roomId, navigator, objects)` while it is open. All behavior lives in the engine and the
  shared action table, so a new object type only needs a list of actions and an anchor.
  `registerRoom` checks every object: id prefix, room, capacity, allowed actions, and approach and exit points on
  free floor.
- **Anchors.** Each object has a position (the seat), a yaw (the user's facing), an approach point, an exit point
  and a height. Agents walk to the approach point, turn to face the object's way, then slide into the seat while
  the sit pose blends in. Standing up reverses this to the exit point.
- **No teleporting during interactions.** Motion is stepped at 0.1 s at most, so a long gap still walks the path.
  The only jumps are coming in at a room's door and moving between rooms (shown as Traveling).
- **Occupancy.** An agent walking to a chair reserves it, and an agent sitting in it occupies it. Both count
  against the chair's capacity, so two agents can't head for the same seat. A queued request is checked again when
  it starts, and the sit step checks again on arrival.
- **Simulated work and real work are kept apart.** Sit, Meeting and Relax are movement and posture only. They make
  no LLM call, start no workflow and send nothing off the device. Work files a Task Center task assigned to the
  agent and the building. The Task Center's approval, idempotency keys, secure start and run tracking do the rest,
  so the engine adds no second execution path. The agent's state follows that task:

  | Task status | Agent state |
  |---|---|
  | Queued or awaiting approval | Waiting |
  | Running | Working |
  | Blocked | Blocked |
  | Completed | The activity is done |
  | Failed | The activity failed |
  | Cancelled | The activity is cancelled |

  The work animation never stands in for a result. A task that completes while the agent is still walking over
  only counts once the agent is seated.
- **Queue rules.** Open-ended activities (Sit, Attend Meeting) give way to the next request. Work and timed
  activities (Relax) hold the queue until they end. You can cancel anything. Cancelling a walk stops the agent
  where it stands. A sit or stand that has started finishes first, so no one is left half seated.
- **Modes.**
  - Manual: the agent does only what you ask.
  - Assisted: when the agent is idle, Atlas suggests a free seat to relax in, and you confirm it.
  - Autonomous: after 20 s idle, the agent takes the nearest free seat to relax.

  All three are rule-based and local. Autonomous never starts work.
- **Recovery.** A blocked path retries once, then goes to Error recovery. That fails the activity with the reason,
  frees the reservation and settles the agent. If you reload mid-walk, the agent comes back standing where it was
  (or seated if it was mostly down), and the activity resumes from there.
- **Persistence.** The engine is saved in local storage under `atlas:interaction`, like the Task Center's tasks,
  and keeps the last 80 finished activities.

### Animation (what is real)

- **Looks.** A named agent is dressed from its avatar record, `registry/cityFigures.ts`, which its city character also uses (`views/office/interaction/figureDress.ts`). Skin, hair colour, a bald head, facial hair, glasses and clothes are recoloured in the shader from the GLB's one texture, so Andre Thompson comes in bald, with his grey goatee, dark moustache and charcoal henley. The figure keeps the model's short haircut and build, so long hair, locs and stripes don't show yet. Agents without a record wear the accent shirt.
- **Own 3D models.** An agent listed in `REALISTIC_MODELS` (`views/office/interaction/AgentFigures.tsx`) wears its own rigged GLB and plays its own Mixamo clips: walk (in place, timed to the stride), idle, sit, stand-to-sit and sit-to-stand (`interaction/clipRig.ts`). Andre Thompson is the first: `public/models/office/andre.glb`, his icon-style figure at 1.83 m, about 20k triangles. Everyone else uses the office figure below.
- **Sitting** uses the figure's own skeletal GLTF clip (`Chair_Sit_Idle` in `public/models/office/agent.glb`),
  sampled at its first frame, the same as the offices.
- **Walking** is a temporary procedural fallback. There is no walk clip in the repository, so the legs swing on
  the hip and knee axes that the sit clip bends them on, and the arms hang lower. The activity queue says so.
- **Sitting down and standing up** blend bone by bone between the two poses while the hips travel into the seat.
- To use a real walk clip later, add it to the GLB and play it in `figureRig.ts` `pose`.

### Performance and safety

- The engine re-renders React only on discrete changes (states, activities, occupancy). It doesn't re-render on
  every step of a walk.
- Figures pose themselves inside `useFrame`, and only when their sit blend or stride changes.
- The room keeps drawing on demand. The driver keeps frames coming only while someone is moving.
- The figure model is the office's cached GLB, about 360 KB, loaded once.
- More than 24 agents in a room draws only the 24 nearest the camera.
- There is no spatial index. With 13 chairs, a linear scan is cheaper than building one, and the walk grid is
  already a spatial structure.
- No AI inference runs for movement or simulated behavior.
- No secrets or workflow credentials are touched. Work goes through the Task Center, whose starts are signed on
  the server.

## Known limitations

- Phase 1 has one room, the Strategy Center. The engine doesn't run on other floors or outdoors yet.
- Agents avoid furniture, not each other. Two agents can pass through one another on the way to different chairs.
- Walking is procedural (see above), and there is no turn-in-place clip.
- Agents enter at the Strategy Center door. They don't yet walk there from their desks in Mission Control.
- Work runs only through the Task Center. #554's mission dispatch isn't on main yet, so Work doesn't use it.
- State lives on this device, like the Task Center's tasks. It isn't synced between the Mac app and the web page.

## Next steps

1. Register Mission Control's workstations as `computer` objects, so an agent can walk from its desk to the
   Strategy Center.
2. Add a real walk clip to the agent GLB, and play it in `figureRig.ts`.
3. Add local avoidance between agents: reservations on grid cells along each path, or simple steering.
4. Route Work through #554's mission dispatch for department missions once it merges, keeping the Task Center
   task as the record.
5. Schedules and meetings: an Attend Meeting that gathers several agents at one time, driven by the calendar or
   the mission engine.

## Phase 2: Atlas Command Center (Nov 30, Khaneil's interaction prompt)

Delivered in stacked PRs; this section grows with each.

### Step 1: every room's objects and one walking map per floor

- **Rooms are floors.** `src/interaction/commandCenterObjects.ts` registers each Command Center floor as an engine room
  (`command-center-f0` to `-f3`) while the building is open with Labs > Atlas Command Center realism. The Strategy
  Center keeps its own room; its chairs aren't registered twice.
- **Objects** come from the layouts the cutaway draws (`realism/roomLayouts.ts`), so an anchor is exactly where the
  model stands:

  | Floor | Objects |
  |---|---|
  | Floor 2 | Mission Control and the agent workstations' desks (`computer`, each reserved for the agent seated there), review desks, meeting chairs (meeting), quiet room lounge seats (`sofa`), the operations wall and screens (`presentation_wall`) |
  | Floor 1 | Knowledge Repository reading chairs, Output Library desks, 135 bookcases (`bookshelf`, browse) |
  | Ground | Reception, café and lobby lounge seats, office desks, reading and break-room chairs, two coffee machines (`coffee_machine`, a new Blender piece in `assets/cc-service`) |
  | Basement | 55 sedans (`vehicle`, drive), 60 server racks (`server_terminal`, inspect) |

  Seats step in from behind, or from the side or front when behind is blocked; standing objects from the side that
  faces the room. An object whose every approach is hemmed in by its own room's furniture isn't offered (four in all).
- **Walking map** (floor metres on the shared 10 cm walk grid): the slab less the atrium, every wall, glass front and
  outer glazing from `ccArchitecture.ts` (door gaps open), furniture footprints, columns, escalators and the lift and
  stair core, where agents arrive. Reachability is one flood fill from the core; the slab and atrium are rasterised once
  (building all four floors takes about half a second).
- **Doors** now stand where the front is clear inside (Mission Control's used to sit behind its operations wall), and
  basement rooms have open doorways.
- **Cost**: the engine ticks in about 0.07 ms a frame with every floor registered and six agents walking (Node, this
  Mac). No draws are added.

### Step 2: agents walk from their desks

- Each Command Center agent starts seated at its own desk (`engine.seatAt`, a starting place, not a move: nothing walks
  and no activity is filed). The engine draws them: `SeatedAgents` (views/office/NpcCrowd.tsx) poses the realistic
  people from the engine's position, heading and sit blend, plays their baked stride while they walk (stride phase by
  distance) and hides an agent who is on another floor. Agents the engine doesn't have stay seated at their desks.
- Tap an agent in the building view: its card offers **Attend meeting** (a free Strategy Center chair; the boardroom's
  chairs are on Floor 2's map), **Get coffee** (the café's or break room's machine on the ground floor) and **Back to
  desk**. All three are simulated: no AI call, no workflow, no task.
- **Between floors**: an agent stands, walks to the floor's lift and stair core, is Traveling for 2.5 s, and comes in
  at the other floor's core (the engine's room change now walks to the door first; the state machine allows walking
  into a trip). A desk can always be sat at again (`computer` offers Sit), and stays its agent's while it is away.

### Step 3: NPCs on the engine, and avoidance

- **NPCs are engine agents** with `npc:` ids (`src/interaction/npcLife.ts`): up to 10 on the ground floor, 8 on Floor 1
  and 6 on Floor 2. Each picks a nearby free thing to do (lounge seats: relax or sit; reading chairs: sit; bookcases:
  browse; coffee machines: make coffee), walks there on the floor's map, uses it (sitting 20 to 60 s; timed actions end
  by themselves) and moves on. They arrive from the lift and stair core, staggered.
- **Shared occupancy, agents first**: desks, the meeting and boardroom chairs, screens, server racks and cars refuse
  NPCs; everywhere else an NPC can't take a seat someone holds or is heading for.
- **No real work, nothing saved**: the engine refuses Work for an `npc:` id; NPCs and their activities are left out of
  the saved snapshot (`atlas:interaction` keeps only agents), and they leave with the building (`dropNpcs`). Their
  choices come from a fixed seed, so the building's day plays the same each visit.
- **Avoidance**: walkers in the same room closer than 0.5 m step aside across their way, half the overlap each, only
  onto free floor; seated people never move. (Tested: walkers stay more than 0.3 m apart.)
- **Cost**: the floor on screen decides every frame, the others once a second; the basement keeps its scripted drivers.
  Draws are unchanged: NPCs are the same instanced base people.
- The tag reads "NPC" and what each is doing (Relaxing, Browsing the shelves, Making coffee, Walking).

### Step 4: action poses and panels

- **Poses** (`assets/cc-people/build_cc_people.py`, baked by the same scripted rig as the walk and sit): `relax` (seated,
  leaning back), `browse` (reaching toward a shelf) and `coffee` (holding a cup). The building view plays the action's
  pose once a person has settled: Relax leans back, Browse reaches, Make Coffee holds the cup; walking still plays the
  stride and sitting the sit pose. Still one instanced draw per base person (six morph targets now, about 200 KB a model).
- **Panels** in the building view:
  - Tap an agent: its card (Attend meeting, Get coffee, Back to desk), its queue with Cancel, and what it did last.
  - Tap an NPC: its tag pins ("NPC" and what it is doing).
  - Tap a piece of furniture that is an engine object: what it is, its room and floor, who is using it or on the way,
    and its simulated actions for the agent you picked (each disabled with the reason when it isn't available). Work
    stays the Task Center's.
- **Review**: the Blender review file shows every floor's objects (a sphere where each is used, a cone where people step
  in), alongside the NPCs.
