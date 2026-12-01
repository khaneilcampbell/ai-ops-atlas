import type {Agent} from "../../catalog/types";
import {isAiAgent} from "../../catalog/roles";
import {landmarkWorkplace} from "../../catalog/workplaces";
import {GALLERIA_UNITS,insidePoly,type GalleriaUnit} from "../map3d/galleriaPlan";
import type {Pt} from "../map3d/roads";
import {COMMAND_CENTER_PROJECT} from "../map3d/commandCenterMove";

/**
 * Atlas Command Center inside the Library building (Khaneil, 2026-11-29: "make Atlas Library - Atlas Command
 * Center - transfer all data to that building"). Plain numbers, no three.js.
 *
 * The rooms are the Galleria's own units (galleriaPlan.ts), so the inside keeps the outside's shape, floors,
 * atrium and circulation; only what each room is for changes here. The Command Center's agents sit at desks on
 * Floor 2's Mission Control and agent workstations (Khaneil, Nov 30: the agents work on Floor 2); its automations get no desk, as in every office.
 */

/** Rooms that hold the Command Center's desks, in seating order, with a row and column spacing in plan metres. */
export const CC_DESK_ROOMS=[
 {unit:"F3-market",room:"Mission Control",x0:62,x1:73,y0:16,y1:46,step:5},
 {unit:"F3-office",room:"Agent workstations",x0:17,x1:38,y0:51,y1:56,step:5},
] as const;

/** Where a Command Center agent sits: plan metres on the Galleria's own plan, its floor and room. */
export interface CcSeat {agent:Agent;floor:number;room:string;at:Pt;i:number}

/** The desks a room offers: a grid inside its unit, kept inside the unit's outline. */
export function ccDesks(roomIndex:number):Pt[]{
 const r=CC_DESK_ROOMS[roomIndex],unit=GALLERIA_UNITS.find(u=>u.id===r.unit)!,out:Pt[]=[];
 for(let y=r.y0;y<=r.y1+1e-9;y+=r.step)for(let x=r.x0;x<=r.x1+1e-9;x+=r.step)if(insidePoly(unit.poly,[x,y]))out.push([x,y]);
 return out;
}

/** The Command Center's agents with a desk: its AI agents that are not working from another building. */
export const commandCenterAgents=(agents:readonly Agent[])=>agents.filter(a=>a.projectId===COMMAND_CENTER_PROJECT&&a.status!=="retired"&&isAiAgent(a)&&!landmarkWorkplace(a.id));

/** One desk per Command Center agent: Mission Control first, then the agent workstations, both on Floor 2. */
export function seatCommandCenterAgents(agents:readonly Agent[]):CcSeat[]{
 const desks=CC_DESK_ROOMS.flatMap((r,ri)=>ccDesks(ri).map(at=>({at,room:r.room,floor:GALLERIA_UNITS.find(u=>u.id===r.unit)!.floor})));
 return commandCenterAgents(agents).slice(0,desks.length).map((agent,i)=>({agent,i,...desks[i]}));
}

/** What a room shows under its name in the interior. */
export function roomTag(u:Pick<GalleriaUnit,"kind"|"id">){
 if(CC_DESK_ROOMS.some(r=>r.unit===u.id))return "Agent desks";
 if(u.id==="F3-play")return "Boardroom";
 if(u.id==="F3-arcade")return "Meeting table";
 if(u.id==="F3-jewellery")return "Review desks";
 if(u.id==="F3-leather")return "Lounge";
 return u.kind==="parking"?"Car park":u.kind==="service"?"Back of house":u.kind==="lobby"?"Entrance":"Planned room";
}
