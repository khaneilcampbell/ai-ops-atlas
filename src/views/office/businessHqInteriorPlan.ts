import {BOH_FINISH} from "../map3d/bohFinish";
import {STATION_OFFICE_ID} from "./stationInteriorPlan";
import {OFFICE_COLORS as O} from "./palette";
import {WATERFRONT,terraceBreaks,terraceDepth} from "../map3d/bohWaterfront";
import {BOH_CIRCULATION,BOH_KEY,BOH_TIERS,isBohName} from "../map3d/businessHqPlan";
import {landmarkWorkplace} from "../../catalog/workplaces";
import {isAiAgent} from "../../catalog/roles";
import type {Agent} from "../../catalog/types";
import * as Kit from "./officeKit";

/**
 * Business Operations HQ inside "Enter building" (Khaneil, 2026-11-24: "the interior does not match the exterior").
 * Drawn from the building's own shape, not a generic tower: the dimensions below are the Blender build script's
 * (assets/business-operations-hq/build_business_operations_hq.py), in its model space (x east, y toward the back,
 * map units), scaled up by K into interior units. Five levels, one per storey band of the exterior:
 *   Lobby   the stepped podium (rear block, two front wings, the atrium between them): the concept diagram's ground
 *           floor plan, with the Vendor & Supplier Hub beside it;
 *   Floor 1 the podium's second storey round the open atrium, and the covered bridge to the hub's upper floor;
 *   Floor 2 the podium's rear block (the wings' roofs are café terraces outside the glass);
 *   Floor 3 the tower's lower tier (the podium roof round it is planted terrace);
 *   Floor 4 the upper tier, set in, with the planted step terrace round it.
 * The atrium stays open from the lobby to the rooflight, with the gold rings hanging in it. Green glass all round
 * with bronze mullions, warm stone for the cores and fascias, the gold portal round the atrium (Nov 29), and Atlas office furniture inside.
 */
export const BOH_OFFICE_ID="skyline-business:Business Operations HQ";                    // stable id: kept through the Nov 24 rename
/** Interior units per map unit. */
export const K=2.4;
/** Height of one level in the stack, and of its walls. */
export const LEVEL=4,WALL=3.2;

/** The exterior's footprints, model space [x0, x1, y0, y1] (build_business_operations_hq.py). */
export const SHAPE={
 rear:[-4.8,4.8,-1.7,5.6],                                   // deepened into the strip behind (2026-11-24)
 // Nov 25: the front grew BOH_GROW (1.45) toward the street, as the exterior's (build script GROW).
 wings:[[-4.4,-1.75,-4.45,-1.5],[1.75,4.4,-4.45,-1.5]],
 atrium:[-1.5,1.5,-4.5,-1.6],
 pylons:[[-2.1,-1.5,-4.8,-3.95],[1.5,2.1,-4.8,-3.95]],  // the broad stone frame round the atrium (script PYW), 0.3 proud of the glass (REVEAL)
 // The tower comes forward to the podium front and wraps the atrium (concept diagram front elevation).
 tier1:[-3.6,3.6,-4.35,4.6],
 tier2:[-2.8,2.8,-4.0,3.8],                                // set in .8 at the sides and back, .35 at the front (S2, S2F)
 annex:[8.0,11.4,-2.8,0.4],
 // The Investment Operations wing's lower block, four storeys on the west side (build script WX; BOH_MODEL.westWing).
 westWing:[-11.0,-4.6,-3.85,5.4],                           // Nov 25: out to the station bridge (no link block)
 // Its set-back upper block, four more storeys (build script WU; BOH_MODEL.westWingUpper), Nov 24: "make this side taller".
 westWingUpper:[-10.0,-4.6,-3.25,4.2],
 // Nov 24 (Khaneil: "the left side of the building needs connection for agents"): the glazed link between the wing
 // and the tower across the podium roof, wing floors 3 to 7 (build script WING_LINK).
 wingLink:[-4.6,-3.6,.3,1.5],
 // Nov 24 (Khaneil: "connected Business Operations campus"): the operations wing east of the HQ (build script OW;
 // BOH_MODEL.opsWing). Its front leg west of the corner, its east leg, the east leg's top-floor landing over the
 // annex's front edge, the ground-level podium joining it to the HQ, the skybridge, and the courtyard between.
 opsFront:[5.8,9.9,-7.75,-6.55],
 opsEast:[9.9,11.4,-7.75,-2.95],
 opsLanding:[9.9,11.4,-2.95,-2.3],
 opsPodium:[4.4,5.8,-7.75,-1.6],
 skybridge:[3.6,9.9,-2.85,-2.4],
 courtyard:[5.8,9.9,-6.55,-2.95],
 // Nov 25: the enclosed bridge from Business District Rail Station's concourse arrives at the west wing's west face on
 // Floor 2 (businessStationPlan.ts); [y0, y1] across its width, model space. A test ties it to the map.
 // Nov 25: where the bridge arrives in the map's "By district" grouping (the app's), which places the station a little
 // further north against the Center than the default grouping does.
 stationBridge:[3.91,4.71],
 bridge:[4.8,8.0,-1.6,-0.8],
 cores:[[-2.7,-1.7,-1.7,-0.5],[1.7,2.7,-1.7,-0.5]],
} as const;

/** A box: centre, size, colour and, for curved pieces, its turn about the vertical. */
export type Item={p:[number,number,number];s:[number,number,number];c:string;r?:number};
/** A room label; `goto` makes it a door into another building's interior (the station bridge). */
export type Label={name:string;sub:string;p:[number,number,number];goto?:string;gotoFloor?:number};
export type Seat={x:number;z:number;level:number;room:string};
export type Plant={x:number;z:number;y:number;r:number;c:string};
export interface HqLevel{level:number;title:string;solid:Item[];glass:Item[];lights:Item[];pieces:Kit.KitPiece[];labels:Label[];seats:Seat[];plants:Plant[];visitors:[number,number][]}

const C={slab:"#e7dfcf",marble:"#efe9dc",oak:O.oak,steel:O.steel,dark:O.dark,chair:O.chair,rug:O.rug,wall:O.wall,stone:BOH_FINISH.stone,bronze:BOH_FINISH.champagne,mullion:BOH_FINISH.mullion,gold:BOH_FINISH.gold,paving:"#ddd5c4",planter:"#d8cdb5",green:"#4f8a3c",purple:"#9b74c9",glass:BOH_FINISH.glass,water:"#79b8c4"};
type R=readonly [number,number,number,number];
const ix=(x:number)=>x*K,iz=(y:number)=>-y*K;
/** A box over a model-space rectangle, from y0 to y1 interior units. */
const over=([x0,x1,y0,y1]:R,y0i:number,y1i:number,c:string,inset=0):Item=>({p:[ix((x0+x1)/2),(y0i+y1i)/2,iz((y0+y1)/2)],s:[(x1-x0)*K-2*inset,y1i-y0i,(y1-y0)*K-2*inset],c});
const at=(x:number,y:number,z:number,w:number,h:number,d:number,c:string):Item=>({p:[x,y,z],s:[w,h,d],c});

/** A tower tier as the rectangles round the atrium: west and east of it at the front, and the full width behind. */
export function aroundAtrium([x0,x1,y0,y1]:R):R[]{const [ax0,ax1,,ay1]=SHAPE.atrium;return [[x0,ax0,y0,ay1],[ax1,x1,y0,ay1],[x0,x1,ay1,y1]];}

/** Glass walls round a rectangle (model space) with bronze mullions about every 2.4 units and a stone fascia. */
/** A west wall at x from y0 to y1 with open gaps [g0, g1] in it (the way through to the Investment Operations wing). */
function westWall(x:number,y0:number,y1:number,gaps:[number,number][]):{glass:Item[];solid:Item[]}{
 const glass:Item[]=[],solid:Item[]=[];let y=y0;
 for(const [g0,g1] of [...gaps,[y1,y1] as [number,number]]){if(g0>y){const s=shell([x,x+1,y,g0],["n","s","e"]);glass.push(...s.glass);solid.push(...s.solid);}y=Math.max(y,g1);}
 return {glass,solid};
}
/** A wall on one side of a rectangle's edge (model space), with open gaps [a0, a1] along it. */
function wall(side:"n"|"s"|"e"|"w",at:number,a0:number,a1:number,gaps:[number,number][]):{glass:Item[];solid:Item[]}{
 const glass:Item[]=[],solid:Item[]=[];let a=a0;
 const piece=(p0:number,p1:number)=>{const r:R=side==="w"?[at,at+1,p0,p1]:side==="e"?[at-1,at,p0,p1]:side==="s"?[p0,p1,at,at+1]:[p0,p1,at-1,at];
  const sh=shell(r,(["n","s","e","w"] as const).filter(k=>k!==side));glass.push(...sh.glass);solid.push(...sh.solid);};
 for(const [g0,g1] of [...gaps].sort((x,y)=>x[0]-y[0])){if(g0>a)piece(a,g0);a=Math.max(a,g1);}
 if(a1>a)piece(a,a1);
 return {glass,solid};
}
/** The glazed link to the wing: a floor across the gap and glass on both sides, open at each end. */
function wingLink(x1:number,out:{solid:Item[];glass:Item[]}){
 const r:R=[SHAPE.wingLink[0],x1,SHAPE.wingLink[2],SHAPE.wingLink[3]],s=shell(r,["e","w"]);
 out.solid.push(over(r,-.3,0,C.slab),over(r,0,.02,"#e9e1cf",.05),...s.solid);out.glass.push(...s.glass);
}
function shell(r:R,skip:("n"|"s"|"e"|"w")[]=[]):{glass:Item[];solid:Item[]}{
 const [x0,x1,y0,y1]=r,glass:Item[]=[],solid:Item[]=[],t=.08;
 const sides:{k:"n"|"s"|"e"|"w";a:[number,number];b:[number,number]}[]=[{k:"n",a:[x0,y1],b:[x1,y1]},{k:"s",a:[x0,y0],b:[x1,y0]},{k:"w",a:[x0,y0],b:[x0,y1]},{k:"e",a:[x1,y0],b:[x1,y1]}];
 for(const s of sides){
  if(skip.includes(s.k))continue;
  const along=s.k==="n"||s.k==="s",len=(along?x1-x0:y1-y0)*K,cx=ix((s.a[0]+s.b[0])/2),cz=iz((s.a[1]+s.b[1])/2);
  glass.push(at(cx,WALL/2,cz,along?len:t,WALL,along?t:len,C.glass));
  solid.push(at(cx,WALL+.12,cz,along?len+.1:.3,.24,along?.3:len+.1,C.stone));                       // fascia
  const n=Math.max(1,Math.round(len/K));
  // As outside (bohWindowFrames): champagne-bronze fins on every other bay line, slim dark-bronze mullions between.
  for(let i=0;i<=n;i++){const f=-len/2+i*len/n,fin=i%2===0;solid.push(at(along?cx+f:cx,WALL/2,along?cz:cz+f,fin?.08:.05,WALL,fin?.16:.05,fin?C.bronze:C.mullion));}
 }
 return {glass,solid};
}
/** An oak desk with a dark screen and chair, facing -z (yaw 0) or +z (yaw π); returns its parts and seat. */
/** Nov 29 (Khaneil: "enhance interior building"; the Higgsfield interior concepts): the shared office kit (officeKit.ts). */
type KitOut={solid:Item[];seats:Seat[];glass?:Item[];lights?:Item[];plants?:Plant[];pieces?:Kit.KitPiece[]};
const kit=(out:KitOut):Kit.KitOut=>({solid:out.solid,seats:out.seats,glass:out.glass??[],lights:out.lights??[],plants:out.plants??[],pieces:out.pieces??[]});
/** A furnished zone over a model-space rectangle: an amenity (meeting room, lounge, café or booths) and desk pods on oak. */
function deskRows(r:R,level:number,room:string,out:KitOut,rows=2){
 const [x0,x1,y0,y1]=r,pick=[...room].reduce((n,ch)=>n+ch.charCodeAt(0),0)+level*3+Math.round(x0*5);
 Kit.officeZone(kit(out),ix(x0),ix(x1),iz(y1),iz(y0),level,room,pick,WALL,rows);
}
function meeting(cx:number,cz:number,out:{solid:Item[];lights?:Item[];pieces?:Kit.KitPiece[]}){
 const o=kit({...out,seats:[]});Kit.finish(o,cx-2.2,cx+2.2,cz-1.7,cz+1.7,Kit.KIT.rug,.034);
 out.solid.push(at(cx,.74,cz,3.2,.08,1.2,Kit.KIT.oakDark),at(cx,.37,cz,.3,.72,.6,C.steel));
 for(const dx of [-1.1,0,1.1])for(const s of [-1,1])out.solid.push(at(cx+dx,.45,cz+s*.95,.5,.1,.5,C.chair),at(cx+dx,.75,cz+s*1.2,.5,.6,.08,C.chair));
 Kit.pendant(o,cx,cz,WALL,.6,1.0);   // o shares out's lists
}
function planter(x:number,z:number,y:number,out:{solid:Item[];plants:Plant[];pieces?:Kit.KitPiece[]},c=C.green,r=.5){Kit.planter(kit({...out,seats:[]}),x,z,y,r,c===C.purple);}
/**
 * Getting between floors, on every level: the stair core west of the atrium (stone, with a door onto the floor and
 * a stair flight inside), and the lift in the east core, drawn by BusinessHqInterior with Atlas's shared lift
 * (BuildingCirculation ElevatorLanding and MovingLift) at LIFT: its landing on each floor, the car in the shaft.
 */
export const LIFT={x:ix(2.2)-8.5,z:iz(-1.1)} as const;   // the shared lift's landing sits 8.5 along x from its origin
function cores(level:number,out:{solid:Item[];labels:Label[]}){
 const r=SHAPE.cores[0],cz=iz((r[2]+r[3])/2);
 out.solid.push(over(r,0,WALL,C.stone),at(ix(r[1])+.03,1.1,cz,.06,2.2,1.3,C.dark));          // stair core and its door
 for(let k=0;k<5;k++)out.solid.push(at(ix(r[0])+.6+k*.3,.2+k*.4,cz,.3,.08,1.2,"#cfc6b2"));    // stair flight seen past the door
 out.labels.push({name:level===0?"Stairs · G":`Stairs · Floor ${level}`,sub:"Every floor, west of the atrium",p:[ix(-2.2),2.6,cz]});
}
/**
 * The Investment Operations wing on one level: its glass shell and a room per agent of the module it took over
 * from the Investment Operations Center (investment-operations, trade-journal, trading-reporting,
 * trading-risk-limits; read-only holdings, no trading). Levels 0 to 3 are its lower block; level 4 is its set-back
 * upper block (wing floors 4 to 7) over a planted terrace, level 5 its green roof.
 */
/**
 * The operations wing (Nov 24), inside as outside: the front leg (four storeys) on levels 0 to 3 with its planted roof
 * terrace on level 4; the east leg (five storeys) on levels 0 to 4, running on to its landing over the annex from
 * level 3 (the skybridge's floor) up, with its green roof on level 5; the podium link and the courtyard on level 0,
 * with the wing's own entrance on the street.
 */
function opsWing(level:number,out:{solid:Item[];glass:Item[];labels:Label[];seats:Seat[];plants:Plant[];visitors:[number,number][]}){
 const add=(s:{glass:Item[];solid:Item[]})=>{out.glass.push(...s.glass);out.solid.push(...s.solid);};
 const {opsFront:f,opsEast:e,opsLanding:l,opsPodium:p,skybridge:b,courtyard:c}=SHAPE;
 const floor=(r:R)=>out.solid.push(over(r,-.3,0,C.slab),over(r,0,.02,level===0?C.marble:Kit.KIT.stoneFloor,.05));
 const roof=(r:R,trees:[number,number][])=>{out.solid.push(over(r,-.3,0,C.paving),over([r[0]+.2,r[1]-.2,r[2]+.2,r[3]-.2],0,.06,C.green));for(const [x,y] of trees)planter(ix(x),iz(y),0,out,x<9?C.purple:C.green,.5);};
 if(level>=6)return;
 if(level===5){roof([e[0],e[1],e[2],l[3]],[[10.65,-4.9]]);out.labels.push({name:"Operations wing roof",sub:"Green roof on the east leg",p:[ix(10.65),2.2,iz(-5.3)]});return;}
 if(level===3){                                                                            // the front leg's top floor, open into the east leg
  floor(f);add(wall("s",f[2],f[0],f[1],[]));add(wall("n",f[3],f[0],f[1],[]));add(wall("w",f[0],f[2],f[3],[]));
  deskRows([f[0]+.2,f[1]-.1,f[2]+.1,f[3]-.1],3,"Operations wing",out,1);
 }
 if(level<=2){
  floor(f);floor(e);
  // Front leg open into the east leg; at street level open to the podium too, with the wing's own door on the street.
  add(level===0?wall("s",f[2],f[0],f[1],[[8.6,9.2]]):wall("s",f[2],f[0],f[1],[]));add(wall("n",f[3],f[0],f[1],[]));if(level>0)add(wall("w",f[0],f[2],f[3],[]));
  add(wall("e",e[1],e[2],e[3],[]));add(wall("s",e[2],e[0],e[1],[]));add(wall("n",e[3],e[0],e[1],[]));add(wall("w",e[0],e[2],e[3],[[f[2],f[3]]]));
  deskRows([f[0]+.2,f[1]-.1,f[2]+.1,f[3]-.1],level,"Operations wing",out,1);deskRows([e[0]+.1,e[1]-.1,-6.35,-3.2],level,"Operations wing",out,1);
  out.solid.push(over([10.2,11.1,-6.45,-5.85],0,WALL,C.stone));                                // the wing's stair core
  out.labels.push({name:"Operations wing",sub:level===0?"Its own entrance on the street":`Floor ${level} · three storeys on the street, four on the lane`,p:[ix(8.0),2.6,iz(-7.15)]});
 }
 if(level===0){
  // Its entrance: champagne canopy over the door on the street, as outside.
  out.solid.push(at(ix(8.9),3.0,iz(f[2])+ix(.35),ix(1.2),.2,ix(.7),C.bronze));
  out.labels.push({name:"Wing entrance",sub:"Under the champagne canopy",p:[ix(8.9),1.6,iz(f[2]-.6)]});
  // The podium link: one storey, open to the HQ's east wing and to the operations wing.
  floor(p);add(wall("s",p[2],p[0],p[1],[]));add(wall("n",p[3],p[0],p[1],[]));add(wall("e",p[1],p[2],p[3],[[f[2],f[3]]]));
  out.labels.push({name:"Podium link",sub:"Ground floor, HQ to operations wing",p:[ix(5.1),2.2,iz(-5.45)]});
  // The courtyard between the buildings: lawn, two trees, flowering shrubs.
  out.solid.push(over(c,-.3,.02,C.paving),over([c[0]+.15,c[1]-.15,c[2]+.15,c[3]-.1],0,.06,C.green));
  for(const [x,y] of [[6.3,-5.0],[8.4,-4.7]] as [number,number][])out.plants.push({x:ix(x),z:iz(y),y:1.4,r:.75,c:x>7?C.purple:C.green});
  out.labels.push({name:"Courtyard",sub:"Landscaped, under the skybridge",p:[ix(7.4),1.6,iz(-4.7)]});
  out.visitors.push([ix(7.0),iz(-4.3)]);
 }
 if(level===3||level===4){
  // The east leg's upper floors run on to its landing over the annex; the skybridge arrives on level 3, and the
  // front leg's roof terrace is on level 4.
  if(level===4)roof(f,[[7.0,-7.15]]);
  const top:R=[e[0],e[1],e[2],l[3]];floor(top);
  // On level 3 the front leg (still a floor) adjoins the east leg's west wall where they meet.
  add(wall("e",top[1],top[2],top[3],[]));add(wall("s",top[2],top[0],top[1],[]));add(wall("n",top[3],top[0],top[1],[]));
  add(wall("w",top[0],top[2],top[3],level===3?[[f[2],f[3]],[b[2],b[3]]]:[]));
  deskRows([e[0]+.1,e[1]-.1,-6.35,-3.4],level,"Operations wing",out,1);
  out.solid.push(over([10.2,11.1,-6.45,-5.85],0,WALL,C.stone));
  if(level===4)out.labels.push({name:"Operations wing",sub:"Top floor, east leg · roof terrace on the street leg",p:[ix(10.65),2.6,iz(-3.6)]});
 }
 if(level===3){
  // The skybridge: deck and glass walls, open at the tower and at the landing.
  const sb=wall("s",b[2],b[0],b[1],[]),nb=wall("n",b[3],b[0],b[1],[]);add(sb);add(nb);out.solid.push(over(b,-.3,0,C.stone),over(b,0,.02,"#e9e1cf",.03));
  out.labels.push({name:"Skybridge",sub:"Enclosed glass, tower to operations wing",p:[ix(6.8),2.4,iz(-2.6)]},{name:"Operations wing",sub:"Floor 3 · the skybridge arrives here",p:[ix(10.65),2.6,iz(-3.6)]});
 }
}
function westWing(level:number,out:{solid:Item[];glass:Item[];labels:Label[];seats:Seat[];plants:Plant[];visitors:[number,number][]}){
 const w=SHAPE.westWing,add=(s:{glass:Item[];solid:Item[]})=>{out.glass.push(...s.glass);out.solid.push(...s.solid);};
 const u=SHAPE.westWingUpper;
 if(level===5){                                                                            // the upper block's green roof
  out.solid.push(over(u,-.3,0,C.paving),over([u[0]+.35,u[1]-.3,u[2]+.35,u[3]-.35],0,.06,C.green));
  for(const [x,y] of [[-9.3,-2.45],[-7.0,2.4]] as [number,number][])planter(ix(x),iz(y),0,out,C.green,.55);
  out.labels.push({name:"Wing roof garden",sub:"On top of the Investment Operations wing",p:[ix(-7.6),2.2,iz(1.2)]});return;}
 if(level===4){                                                                            // floors 4 to 7: the set-back upper block
  out.solid.push(over(u,-.3,0,C.slab),over(u,0,.02,"#e9e1cf",.05));add(shell(u,["e"]));
  for(const r of [[w[0],w[1],w[2],u[2]],[w[0],u[0],u[2],w[3]],[u[0],w[1],u[3],w[3]]] as R[])out.solid.push(over(r,-.3,0,C.paving));  // the terrace round it
  for(const [x,y] of [[-9.6,-3.7],[-7.4,-3.7],[-5.6,-3.7],[-10.45,1.0],[-10.45,3.4]] as [number,number][])planter(ix(x),iz(y),0,out,x>-8&&y<-2?C.purple:C.green,.45);
  deskRows([-9.9,-4.8,-2.25,3.6],4,"Investment research",out,3);
  out.labels.push({name:"Investment research",sub:"Wing floors 4 to 7 · set back over a planted terrace",p:[ix(-7.6),2.6,iz(1.6)]},{name:"Wing terrace",sub:"On the lower block's roof",p:[ix(-7.6),1.6,iz(-2.15)]});
  return;}
 out.solid.push(over(w,-.3,0,C.slab),over(w,0,.02,level===0?C.marble:Kit.KIT.stoneFloor,.05));
 if(level===2){                                                                            // Floor 2: the station bridge's door, in the wing's west face
  const [b0,b1]=SHAPE.stationBridge,stub:R=[w[0]-1.0,w[0],b0,b1];
  add(shell(w,["e","w"]));add(wall("w",w[0],w[2],w[3],[[b0,b1]]));out.solid.push(over(stub,-.3,0,C.stone));
  for(const y of [b0,b1])add(wall(y===b0?"s":"n",y,stub[0],stub[1],[]));
  // The doorway as outside: a warm-stone portal and lit glass doors in the wing's west glass, the bridge beyond.
  for(const y of [b0,b1])out.solid.push(at(ix(w[0]),WALL/2,iz(y),.5,WALL,.3,C.stone));
  out.solid.push(at(ix(w[0]),WALL+.1,iz((b0+b1)/2),.5,.3,(b1-b0)*K+.6,C.stone));
  out.labels.push({name:"Station bridge",sub:"Walk through to Business District Rail Station →",p:[ix(w[0]-.5),2.4,iz((b0+b1)/2)],goto:STATION_OFFICE_ID,gotoFloor:1},{name:"Bridge link",sub:"The station bridge's door on the wing's west face",p:[ix(w[0]+.6),.9,iz(b0-.6)]});
 }
 else if(level>0)add(shell(w,["e"]));
 else{                                                                                    // ground floor: the wing's own door onto the court
  add(shell(w,["e","s"]));const d=WING_DOOR.x,half=DOOR.w/K/2;
  for(const [x0,x1] of [[w[0],d-half],[d+half,w[1]]] as [number,number][])add(shell([x0,x1,w[2],w[2]+1],["n","e","w"]));
  out.solid.push(at(ix(d)-DOOR.w/2,DOOR.h/2,iz(w[2]),.1,DOOR.h,.16,C.bronze),at(ix(d)+DOOR.w/2,DOOR.h/2,iz(w[2]),.1,DOOR.h,.16,C.bronze),at(ix(d),DOOR.h+.05,iz(w[2]),DOOR.w+.2,.1,.16,C.bronze));
 }
 const room=[["Investment Operations","Holdings and balances, read only"],["Portfolio and holdings","Positions and statement summaries"],["Trade journal and reporting","Agent trade records and reports"],["Risk limits","Limits review and committee room"]][level];
 if(level===3){meeting(ix(-7.6),iz(1.0),out);deskRows([-10.6,-4.6,2.6,4.4],3,room[0],out,1);}
 else deskRows([-10.6,-4.8,-3.05,4.2],level,room[0],out,3);
 if(level===2)for(const x of [-9.8,-8.6,-7.4,-6.2])out.solid.push(at(ix(x),1.0,iz(4.3),1.8,2.0,.5,C.oak));
 if(level===0){
  out.solid.push(at(ix(-9.3),.55,iz(-3.05),ix(1.6),1.1,.8,C.oak),at(ix(-9.3),1.12,iz(-3.05),ix(1.7),.08,.9,C.gold));   // reception desk, beside the door
  // The garden court outside: paving, a lawn with two flowering trees, a round fountain.
  out.solid.push(over([-11.0,-4.6,-8.15,-3.85],-.3,.02,C.paving),over([-10.3,-8.6,-7.85,-4.85],0,.06,C.green),at(ix(-6.4),.15,iz(-6.05),ix(1.2),.3,ix(1.2),C.stone),at(ix(-6.4),.2,iz(-6.05),ix(1.0),.3,ix(1.0),C.water));
  for(const y of [-6.95,-5.65])out.plants.push({x:ix(-9.45),z:iz(y),y:1.3,r:.7,c:C.purple});
  out.labels.push({name:"Garden court",sub:"In front of the wing",p:[ix(-7.6),1.6,iz(-6.05)]});
  out.visitors.push([ix(-7.0),iz(-2.65)]);
 }
 out.labels.push({name:room[0],sub:`${room[1]} · Investment Operations wing`,p:[ix(-7.6),2.6,iz(1.6)]});
}

/** The atrium's front on levels 0 to 3: see-through glass between the two stone pylons, with the bronze fins. */
/** The exterior's walk-in doorway in the atrium front (BOH_ENTRANCE.door: 0.6 wide), in interior units. */
export const DOOR={w:.6*K,h:2.4} as const;
/** The wing's own door onto the garden court (BOH_ENTRANCE.wing; build script WING_DOOR_X), model space x. */
export const WING_DOOR={x:-7.6} as const;
function atriumFront(out:{solid:Item[];glass:Item[]},level=1){
 const s=shell(SHAPE.atrium,["n","e","w"]);out.solid.push(...s.solid);
 if(level>0)out.glass.push(...s.glass);
 else{                                                                                    // lobby: glass either side of an open doorway
  const z=iz(SHAPE.atrium[2]),half=SHAPE.atrium[1]*K,side=half-DOOR.w/2;
  for(const sx of [-1,1])out.glass.push(at(sx*(DOOR.w/2+side/2),WALL/2,z,side,WALL,.08,C.glass));
  out.glass.push(at(0,(DOOR.h+WALL)/2,z,DOOR.w,WALL-DOOR.h,.08,C.glass));
  for(const sx of [-1,1])out.solid.push(at(sx*DOOR.w/2,DOOR.h/2,z,.1,DOOR.h,.16,C.bronze));
  out.solid.push(at(0,DOOR.h+.05,z,DOOR.w+.2,.1,.16,C.bronze));
  out.solid.push(at(0,3.0,z+ix(.53),ix(4.5),.24,ix(1.06),C.gold));                                  // the gold canopy outside, as on the exterior
 }
 for(const p of SHAPE.pylons)out.solid.push(over(p,0,LEVEL,C.gold)); // Nov 29: the gold portal, as outside
 for(const x of [-1,-.5,.5,1])out.solid.push(at(ix(x),LEVEL/2,iz(SHAPE.atrium[2])+.1,.08,LEVEL,.08,C.bronze));
}
/** The open atrium's edge on an upper level: a planted overlook with a gold rail along the tower's glass. */
function overlook(out:{solid:Item[];plants:Plant[]}){
 const [x0,x1]=SHAPE.atrium,y=SHAPE.atrium[3];
 out.solid.push(at(0,.55,iz(y)-.35,(x1-x0)*K,.1,.08,C.gold),at(0,.2,iz(y)-.2,(x1-x0)*K,.4,.35,C.planter));
 for(const x of [-2.4,0,2.4])out.plants.push({x,z:iz(y)-.2,y:.6,r:.35,c:C.green});
}

export function hqLevel(level:number):HqLevel{
 const out={solid:[] as Item[],glass:[] as Item[],lights:[] as Item[],pieces:[] as Kit.KitPiece[],labels:[] as Label[],seats:[] as Seat[],plants:[] as Plant[],visitors:[] as [number,number][]};
 const add=(s:{glass:Item[];solid:Item[]})=>{out.glass.push(...s.glass);out.solid.push(...s.solid);};
 const slab=(r:R,c=C.slab)=>{out.solid.push(over(r,-.3,0,c),over(r,0,.02,level===0?C.marble:Kit.KIT.stoneFloor,.05));};
 let title:string;
 if(level===0){
  title="Lobby · Ground floor plan";
  slab(SHAPE.rear);for(const w of SHAPE.wings)slab(w);slab(SHAPE.atrium);
  add(shell(SHAPE.rear,["s","w"]));add(westWall(SHAPE.rear[0],SHAPE.rear[2],SHAPE.rear[3],[[SHAPE.rear[2],SHAPE.westWing[3]]]));
  // The east wing opens onto the podium link to the operations wing.
  add(shell(SHAPE.wings[0],["n"]));add(shell(SHAPE.wings[1],["n","e"]));
  atriumFront(out,0);
  // Main lobby: a green rug runs straight in from the doorway, through the security gates, to the lift and stairs.
  // The reception desk stands to the west of the rug, facing it, so the way in is clear.
  out.solid.push(at(0,.03,iz(-3.1),2.2,.02,6.7,C.rug),
   at(ix(-1.05)+.4,1.36,iz(-2.45),.05,.4,.6,C.dark),at(ix(-1.05)+.4,1.36,iz(-2.1),.05,.4,.6,C.dark));
  for(const x of [-1.7,-.65,.65,1.7])out.solid.push(at(x,.5,iz(-3.6),.12,1,.7,C.dark));           // security gates (a wide middle lane)
  out.solid.push(at(0,.04,iz(-5.05),ix(3.4),.04,1.6,C.stone));                                   // threshold under the canopy
  // Outside the entrance: the plaza and the reflecting pool with the gold rings (the exterior's, build script "Plaza").
  out.solid.push(over([-5.2,5.2,-7.55,-4.45],-.3,.02,C.paving),over([-1.9,1.9,-7.0,-5.6],0,.16,C.stone),over([-1.8,1.8,-6.9,-5.7],.02,.22,C.water));
  for(const s of [-1,1])for(const x of [2.7,3.75])planter(ix(s*x),iz(-6.15),0,out,x<3?C.purple:C.green,.55);
  out.labels.push({name:"Reflecting pool",sub:"Plaza, with the gold rings",p:[0,1.6,iz(-6.3)]});
  out.labels.push({name:"Main lobby",sub:"Security reception",p:[ix(-1.05),2.6,iz(-2.3)]},{name:"Double-height atrium",sub:"Open to the rooflight",p:[0,3.4,iz(-3.9)]});
  for(const s of [-1,1])planter(s*2.6,iz(-4.2),0,out);
  // Nov 29 (interior concept): a lounge either side of the rug, the name plaque on the lobby's back wall, and warm
  // pendants hanging down the atrium.
  {const o=kit(out);for(const s of [-1,1])Kit.lounge(o,s*2.6,iz(-2.6),2.6,2.2);
   out.pieces.push({k:"reception_desk",p:[ix(-1.05),0,iz(-2.3)],r:-Math.PI/2});   // the Blender reception desk: ivory stone arc, bronze top
   out.solid.push(at(0,3.6,iz(-1.72),3.0,.9,.06,C.bronze),at(0,3.6,iz(-1.75),2.6,.6,.03,C.mullion));
   for(const [w,y] of [[1.2,3.75],[.9,3.6],[.6,3.45]] as [number,number][])out.solid.push(at(0,y,iz(-1.77),w,.08,.02,C.gold));
   for(const [x,z,ceil] of [[-.9,-3.0,7.5],[.9,-3.3,6.6],[0,-2.6,8.4],[-.4,-3.9,5.8],[.5,-2.2,7.0]] as [number,number,number][])Kit.pendant(o,ix(x)/2,iz(z),ceil,.9,.32);}
  out.visitors.push([-1.4,iz(-3.0)],[1.2,iz(-2.3)],[.4,iz(-4.0)]);
  // West wing: business operations area. East wing: meeting rooms.
  deskRows(SHAPE.wings[0],0,"Business operations area",out);
  meeting(ix(3.05),iz(-2.975),out);out.solid.push(at(ix(1.85),WALL/2,iz(-2.975),.06,WALL,ix(2.85),C.glass));
  out.labels.push({name:"Business operations area",sub:"West wing",p:[ix(-3.05),2.4,iz(-2.975)]},{name:"Meeting rooms",sub:"East wing",p:[ix(3.05),2.4,iz(-2.975)]});
  // Rear west: finance and forecasting suite. Rear east: governance and compliance suite.
  deskRows([-4.8,-1.7,.6,3.0],0,"Finance and forecasting suite",out);deskRows([1.7,4.8,.6,3.0],0,"Governance and compliance suite",out);
  // Behind them, in the new depth: a staff café and a training room either side of a back entrance.
  out.glass.push(at(0,WALL/2,iz(3.1),ix(9.6),WALL,.08,C.glass));
  for(const x of [-3.9,-2.7,-1.5])for(const y of [3.9,4.9])out.solid.push(at(ix(x),.74,iz(y),1,.07,1,C.oak),at(ix(x),.37,iz(y),.1,.72,.1,C.steel));
  out.solid.push(at(ix(-3.2),.55,iz(5.35),ix(2.4),1.1,.6,C.oak),at(ix(-3.2),1.12,iz(5.35),ix(2.5),.08,.7,C.gold));
  meeting(ix(3.2),iz(4.3),out);out.solid.push(at(ix(3.2),1.6,iz(5.5),ix(2.2),1.2,.08,C.dark));
  planter(ix(-.8),iz(5.0),0,out);planter(ix(.8),iz(5.0),0,out);
  out.labels.push({name:"Staff café",sub:"Rear west, new wing",p:[ix(-3.0),2.4,iz(4.4)]},{name:"Training room",sub:"Rear east, new wing",p:[ix(3.2),2.4,iz(4.4)]});
  out.glass.push(at(ix(-3.25),WALL/2,iz(.55),ix(3.1),WALL,.08,C.glass),at(ix(3.25),WALL/2,iz(.55),ix(3.1),WALL,.08,C.glass)); // suites' glass fronts
  out.labels.push({name:"Finance and forecasting",sub:"Suite · rear west",p:[ix(-3.2),2.4,iz(1.8)]},{name:"Governance and compliance",sub:"Suite · rear east",p:[ix(3.2),2.4,iz(1.8)]});
  cores(0,out);
  // The Vendor & Supplier Hub beside it: receiving and storage on its ground floor.
  slab(SHAPE.annex);add(shell(SHAPE.annex));
  for(let i=0;i<3;i++)out.solid.push(at(ix(10.6),.6+i*.7,iz(-1.2),1.4,.06,ix(2.6),C.steel));      // storage racks
  for(const z of [-1.9,-.6])out.solid.push(at(ix(8.9),.45,iz(z),1.2,.9,1.2,C.oak));                // receiving crates
  out.labels.push({name:"Vendor & Supplier Hub",sub:"Receiving · Storage",p:[ix(9.7),2.6,iz(-1.2)]});
 }else if(level===1){
  title="Floor 1 · Business operations";atriumFront(out);
  slab(SHAPE.rear);for(const w of SHAPE.wings)slab(w);
  add(shell(SHAPE.rear,["s","w"]));add(westWall(SHAPE.rear[0],SHAPE.rear[2],SHAPE.rear[3],[[SHAPE.rear[2],SHAPE.westWing[3]]]));for(const w of SHAPE.wings)add(shell(w,["n"]));
  deskRows(SHAPE.wings[0],1,"Business operations",out);deskRows(SHAPE.wings[1],1,"Business operations",out);
  deskRows([-4.8,-2.8,-1.4,2.6],1,"Operations floor",out,3);deskRows([2.8,4.8,-1.4,2.6],1,"Operations floor",out,3);
  meeting(0,iz(1.6),out);
  // The new rear wing: the operations control room, a video wall facing curved rows of desks.
  out.solid.push(at(0,1.7,iz(5.35),ix(6.0),1.6,.1,C.dark),at(0,1.7,iz(5.3),ix(5.8),1.4,.02,"#2f6b5a"));
  deskRows([-3.0,3.0,3.3,4.6],1,"Operations control room",out,2);
  out.labels.push({name:"Operations control room",sub:"Video wall, new rear wing",p:[0,2.6,iz(4.1)]});
  overlook(out);cores(1,out);
  out.labels.push({name:"Business operations",sub:"Both wings and the floor behind",p:[ix(-3.4),2.4,iz(0.6)]},{name:"Atrium overlook",sub:"Planted rail over the lobby",p:[0,2.2,iz(-1.9)]});
  out.visitors.push([ix(-1.0),iz(.8)],[ix(1.2),iz(.2)]);
  // Covered bridge to the hub's upper floor (its work area).
  out.solid.push(over(SHAPE.bridge,-.2,0,C.stone));add(shell(SHAPE.bridge,["w","e"]));
  slab(SHAPE.annex);add(shell(SHAPE.annex));deskRows([8.3,11.1,-2.4,.1],1,"Hub work area",out);
  out.labels.push({name:"Covered bridge",sub:"To the Vendor & Supplier Hub",p:[ix(6.4),2.4,iz(-1.2)]},{name:"Hub work area",sub:"Vendor & Supplier Hub, upper floor",p:[ix(9.7),2.6,iz(-1.2)]});
 }else if(level===2){
  title="Floor 2 · Budget & Forecasting";atriumFront(out);
  slab(SHAPE.rear);add(shell(SHAPE.rear,["w"]));add(westWall(SHAPE.rear[0],SHAPE.rear[2],SHAPE.rear[3],[[SHAPE.rear[2],SHAPE.westWing[3]]]));
  for(const r of aroundAtrium(SHAPE.tier1).slice(0,2)){slab(r);add(shell(r,["n"]));}               // the tower's front, over the wings
  deskRows([-4.8,-1.7,-1.4,2.8],2,"Budget & Forecasting",out,3);deskRows([1.7,4.8,-1.4,2.8],2,"Budget & Forecasting",out,3);
  for(let i=0;i<6;i++)out.solid.push(at(ix(-2.5+i),1.1,iz(4.8),.7,2.2,.9,"#2b3430"),at(ix(-2.5+i),1.6,iz(4.34),.5,.04,.02,"#7fc4ac")); // data room racks
  out.glass.push(at(0,WALL/2,iz(3.6),ix(7.0),WALL,.08,C.glass));
  out.labels.push({name:"Data room",sub:"Forecast models and records, new rear wing",p:[0,2.6,iz(4.6)]});
  overlook(out);cores(2,out);
  // The wings' roofs: café terraces outside the glass.
  for(const w of SHAPE.wings){const sx=w[0]<0?-1:1,t:R=sx<0?[w[0],SHAPE.tier1[0],w[2],w[3]]:[SHAPE.tier1[1],w[1],w[2],w[3]];
   out.solid.push(over(t,-.3,0,C.paving));                                                  // the wing roof beside the tower
   const cx=ix((t[0]+t[1])/2),cz=iz(-2.95);
   out.solid.push(at(cx,.4,cz,.9,.06,.9,C.gold),at(cx,1.2,cz,.05,2.4,.05,C.dark),at(cx,2.35,cz,1.6,.08,1.6,C.stone));}
  out.labels.push({name:"Budget & Forecasting",sub:"Budget vs actual and cash forecasts",p:[ix(-3.2),2.4,iz(1.0)]},{name:"Café terraces",sub:"On the wings' roofs",p:[ix(3.05),2.6,iz(-2.95)]});
  out.visitors.push([ix(-.8),iz(1.2)]);
 }else if(level===3){
  title=`Floors ${BOH_TIERS.lower[0]}–${BOH_TIERS.lower[1]} · Governance & Compliance`;atriumFront(out);                         // the tower's lower tier (BOH_HEIGHTS.lowerTier storeys)
  for(const r of aroundAtrium(SHAPE.tier1))slab(r);add(shell(SHAPE.tier1,["w","e"]));
  add(wall("e",SHAPE.tier1[1],SHAPE.tier1[2],SHAPE.tier1[3],[[SHAPE.skybridge[2],SHAPE.skybridge[3]]]));add(westWall(SHAPE.tier1[0],SHAPE.tier1[2],SHAPE.tier1[3],[[SHAPE.wingLink[2],SHAPE.wingLink[3]]]));   // doors to the skybridge (east) and the wing link (west)
  wingLink(SHAPE.tier1[0],out);
  deskRows([-3.0,-.4,-.4,2.4],3,"Governance & Compliance",out,3);deskRows([.4,3.6,-.4,2.4],3,"Governance & Compliance",out,3);
  for(const x of [-2.6,-1.3,0,1.3,2.6])out.solid.push(at(ix(x),1.0,iz(4.2),1.8,2.0,.5,C.oak));     // compliance archive shelving
  out.labels.push({name:"Compliance archive",sub:"Policies and audit records",p:[0,2.4,iz(3.6)]});
  deskRows([-3.6,-1.5,-4.2,-1.7],3,"Governance & Compliance",out,1);deskRows([1.5,3.6,-4.2,-1.7],3,"Governance & Compliance",out,1);
  overlook(out);cores(3,out);
  // The podium's roof round the tower: planted terrace.
  for(const r of [[-4.8,-3.6,-1.7,5.6],[3.6,4.8,-1.7,5.6],[-3.6,3.6,4.6,5.6]] as R[])out.solid.push(over(r,-.3,0,C.paving));
  for(const s of [-1,1])for(const y of [-1.0,2.2,3.8,4.9])planter(ix(s*4.2),iz(y),0,out);         // clear of the wing link
  // The rear roof garden behind the tower: trees and the gold pergola over a bench.
  for(const x of [-2.8,-1.2,1.2,2.8])planter(ix(x),iz(5.15),0,out,Math.abs(x)<2?C.purple:C.green,.55);
  out.solid.push(at(0,1.5,iz(5.1),ix(1.3),.06,ix(.5),C.gold),at(0,.25,iz(5.1),ix(1.0),.5,.4,C.stone));
  out.labels.push({name:"Rear roof garden",sub:"Trees and a gold pergola",p:[0,2.2,iz(5.15)]});
  out.labels.push({name:"Governance & Compliance",sub:"Identity & Governance records",p:[0,2.4,iz(1.2)]},{name:"Planted terraces",sub:"On the podium roof",p:[ix(4.2),2.4,iz(.6)]},{name:"Wing link",sub:"Glazed walkway to the Investment Operations wing",p:[ix(-4.1),2.4,iz(.9)]});
  out.visitors.push([ix(1.0),iz(.2)]);
 }else if(level===4){
  title=`Floors ${BOH_TIERS.upper[0]}–${BOH_TIERS.upper[1]} · Executive floor`;                                                 // the upper tier and the set-back top floor
  for(const r of aroundAtrium(SHAPE.tier2))slab(r);add(shell(SHAPE.tier2,["w"]));add(westWall(SHAPE.tier2[0],SHAPE.tier2[2],SHAPE.tier2[3],[[SHAPE.wingLink[2],SHAPE.wingLink[3]]]));
  wingLink(SHAPE.tier2[0],out);out.labels.push({name:"Wing link",sub:"Glazed walkway to the wing's upper floors",p:[ix(-3.7),2.4,iz(.9)]});
  cores(4,out);
  meeting(0,iz(1.3),out);deskRows([-2.2,-.6,-.6,.9],4,"Executive offices",out,1);deskRows([.6,2.8,-.6,.9],4,"Executive offices",out,1);
  deskRows([-2.8,-1.6,-3.9,-1.7],4,"Executive offices",out,1);deskRows([1.6,2.8,-3.9,-1.7],4,"Executive offices",out,1);
  overlook(out);
  for(const r of [[-3.6,-2.8,-4.35,4.6],[2.8,3.6,-4.35,4.6],[-2.8,2.8,3.8,4.6],[-2.8,-2.1,-4.35,-4.0],[2.1,2.8,-4.35,-4.0]] as R[])out.solid.push(over(r,-.3,0,C.paving));
  // The new depth: an executive lounge with sofas facing the view over the rail and the bay.
  for(const x of [-2,0,2])out.solid.push(at(ix(x*.8),.32,iz(3.4),1.8,.45,.72,"#bcb19b"),at(ix(x*.8),.67,iz(3.72),1.8,.65,.14,"#d6cab3"));
  out.solid.push(at(0,.3,iz(2.9),2.2,.06,1.0,C.oak));
  out.labels.push({name:"Executive lounge",sub:"New rear wing, view over the bay",p:[0,2.4,iz(3.3)]});
  for(const s of [-1,1])for(const y of [-3.0,-1.6,.2,1.6])planter(ix(s*3.38),iz(y),0,out,C.green,.4);
  out.labels.push({name:"Boardroom",sub:"Executive floor",p:[0,2.4,iz(1.3)]},{name:"Step terrace",sub:"Planted, round the upper tier",p:[ix(3.38),2.2,iz(.3)]});
  out.labels.push({name:"Executive floor",sub:`Floors ${BOH_TIERS.upper[0]} to ${BOH_TIERS.upper[1]} share this plan`,p:[ix(-2.2),2.4,iz(-1.9)]});
 }else{
  // The roof, as the exterior has it: the roof garden on the top floor's deck with the gold pergola and planters,
  // the dark green plant room, the rooflight over the atrium with the stone portal header in front of it, the
  // stair core's head house (the lift stops at the top office floor).
  title="Roof · Roof garden";
  const deck:R=[-2.6,2.6,-3.8,3.6];                                                     // the set-back top floor's roof
  for(const r of aroundAtrium(deck))out.solid.push(over(r,-.3,0,C.paving));
  for(const [x0,x1,y0,y1] of [[deck[0],deck[1],deck[3]-.08,deck[3]],[deck[0],deck[0]+.08,deck[2],deck[3]],[deck[1]-.08,deck[1],deck[2],deck[3]]] as R[])out.solid.push(over([x0,x1,y0,y1],0,.6,C.stone)); // parapet
  out.glass.push(over([-1.5,1.5,-4.05,-1.65],.6,.66,C.glass));                                     // rooflight
  for(const x of [-.75,0,.75])out.solid.push(over([x-.03,x+.03,-4.05,-1.65],.58,.7,C.bronze));
  out.solid.push(over([-2.1,2.1,-4.8,-4.05],0,2.8,C.stone),at(0,1.9,iz(-4.8)-.04,ix(.84),1.4,.06,"#163b31"));  // portal header and emblem panel
  for(const [w,h] of [[.6,1.45],[.48,1.75],[.36,2.05]])out.solid.push(at(0,h,iz(-4.8)-.08,ix(w),.18,.04,C.gold));
  out.solid.push(over([.65,2.15,.85,3.0],0,2.0,"#163b31"),over([.6,2.2,.8,3.05],2.0,2.15,C.stone)); // plant room
  for(const x of [-1.9,-.3])for(const y of [-.5,1.0])out.solid.push(over([x-.04,x+.04,y-.04,y+.04],0,2.2,C.gold)); // pergola
  for(const y of [-.5,0,.5,1.0])out.solid.push(over([-2.05,-.15,y-.03,y+.03],2.2,2.3,C.gold));
  out.solid.push(over([-1.6,-.6,.1,.4],0,.45,C.stone));                                            // bench under it
  // Nov 29 (interior concept): a furnished terrace: sail shades on bronze masts over two table sets and a lounge.
  {const o=kit(out);for(const [x,y] of [[.8,-1.2],[-1.0,2.4]] as [number,number][]){const cx=ix(x),cz=iz(y);
    out.solid.push(at(cx,.74,cz,1.0,.06,1.0,Kit.KIT.oak),at(cx,.37,cz,.12,.72,.12,C.bronze));
    for(const [dx,dz] of [[-.8,0],[.8,0],[0,-.8],[0,.8]])out.solid.push(at(cx+dx,.45,cz+dz,.45,.08,.45,Kit.KIT.fabricLight),at(cx+dx*1.25,.7,cz+dz*1.25,dx?.08:.45,.45,dz?.08:.45,Kit.KIT.fabricLight));
    out.solid.push(at(cx-1.3,1.3,cz-1.3,.06,2.6,.06,C.bronze),at(cx+1.3,1.6,cz+1.3,.06,3.2,.06,C.bronze),{...at(cx,2.75,cz,2.9,.03,2.9,Kit.KIT.cream),r:Math.PI/4});}
   Kit.lounge(o,ix(1.4),iz(-2.9),2.8,2.0);}
  out.solid.push(over([-2.45,-.4,-1.3,-.9],0,.5,C.planter),over([-2.45,-2.05,-.9,3.3],0,.5,C.planter));
  for(const [x,y] of [[-2.25,-1.1],[-2.25,.6],[-2.25,2.4],[-1.4,3.25],[.4,3.3],[2.3,-1.1]] as [number,number][])out.plants.push({x:ix(x),z:iz(y),y:1.3,r:.6,c:Math.abs(x)<1?C.purple:C.green});
  cores(5,out);
  out.labels.push({name:"Roof garden",sub:"Planters and trees on the top floor's roof",p:[ix(-1.6),2.6,iz(2.4)]},{name:"Gold pergola",sub:"Over a bench",p:[ix(-1.1),3.0,iz(.2)]},
   {name:"Plant room",sub:"Dark green, white frame",p:[ix(1.4),2.9,iz(1.9)]},{name:"Rooflight",sub:"Daylight down the atrium",p:[0,1.6,iz(-2.9)]});
 }
 westWing(level,out);opsWing(level,out);waterfront(level,out);
 // Nov 28: the lifts that reach the wings, the operations wing and the hub (BOH_CIRCULATION), on every floor they serve:
 // a glass shaft in a warm-stone frame with the car's doors, and a label.
 for(const L of BOH_CIRCULATION.lifts)if((L.levels as readonly number[]).includes(level)){const x=ix(L.x),z=iz(L.y),w=1.3;
  out.glass.push(at(x,WALL/2,z,w,WALL,w,C.glass));out.solid.push(at(x,WALL+.06,z,w+.1,.12,w+.1,C.stone),at(x,1.1,z+w/2+.02,.7,2.2,.04,C.bronze));
  out.labels.push({name:`Lift · ${L.name}`,sub:`Every floor it serves, ${level===0?"from the ground":"to the ground"}`,p:[x,2.9,z]});}
 return {level,title,...out};
}

/**
 * The waterfront additions inside (Nov 25 concept render; map: bohWaterfront.ts, from the same constants): the wing's
 * wave terraces outside its front on Floors 1 to 3 and, on the upper block's level, its three upper terraces at their
 * floors' share of the storey; on the roof, the top deck's pool, glass canopy, sunken garden and the two round towers.
 */
function waterfront(level:number,out:{solid:Item[];glass:Item[];labels:Label[];plants:Plant[]}){
 const F=WATERFRONT,c=F.colors;
 const terrace=(t:typeof F.terraces[number],y:number)=>{const xs=terraceBreaks(t);
  for(let i=0;i<xs.length-1;i++){const x0=xs[i],x1=xs[i+1],xm=(x0+x1)/2,d=terraceDepth(t,xm);
   out.solid.push(over([x0,x1,t.face-d,t.face],y-.12,y,c.slab),over([x0,x1,t.face-d+.03,t.face-d*.45],y,y+.12,c.green));
   if(i%2===0)out.plants.push({x:ix(xm),z:iz(t.face-d*.7),y:y+.3,r:.22,c:i%4===0?c.bloom:c.shrub});}};
 const [lower,upper]=F.terraces;
 if(level>=1&&level<=3)terrace(lower,0);
 if(level===4){upper.heights.forEach((_,k)=>terrace(upper,WALL*(k+1)/4));
  out.labels.push({name:"Wave terraces",sub:"Planted balconies on every floor of the wing's front",p:[ix(-7.6),1.2,iz(upper.face-.6)]});}
 if(level===5){const y=.06,pl=F.pool,cn=F.canopy,sg=F.sunken;
  out.solid.push(over([pl.x0-.08,pl.x1+.08,pl.y0-.08,pl.y1+.08],y,y+.15,c.stone),over([pl.x0,pl.x1,pl.y0,pl.y1],y+.15,y+.19,c.water));
  out.solid.push(over([cn.x0-.05,cn.x1+.05,cn.y0-.05,cn.y1+.05],y,y+.05,c.path));
  for(const x of [cn.x0,cn.x1])for(const yy of [cn.y0,cn.y1])out.solid.push(over([x-.03,x+.03,yy-.03,yy+.03],y,y+cn.h/F.storey*WALL,c.fin));
  out.glass.push(over([cn.x0,cn.x1,cn.y0,cn.y1],y+cn.h/F.storey*WALL,y+cn.h/F.storey*WALL+.06,c.towerGlass));
  const ring=(cx:number,cy:number,r:number,w:number,h0:number,h1:number,col:string,n=18,list=out.solid)=>{for(let i=0;i<n;i++){const a0=i/n*Math.PI*2,a1=(i+1)/n*Math.PI*2,u=[cx+Math.cos(a0)*r,cy+Math.sin(a0)*r],v=[cx+Math.cos(a1)*r,cy+Math.sin(a1)*r];
   list.push({p:[ix((u[0]+v[0])/2),(h0+h1)/2,iz((u[1]+v[1])/2)],s:[w*K,h1-h0,Math.hypot(v[0]-u[0],v[1]-u[1])*K+.05],r:Math.atan2(v[0]-u[0],-(v[1]-u[1])),c:col});}};
  ring(sg.x,sg.y,sg.r,.1,y,y+.3,c.stone);ring(sg.x,sg.y,sg.r-.13,.12,y,y+.1,c.path);
  out.solid.push(over([sg.x-(sg.r-.24)*.95,sg.x+(sg.r-.24)*.95,sg.y-(sg.r-.24)*.95,sg.y+(sg.r-.24)*.95],y,y+.05,c.green));
  out.solid.push(at(ix(sg.x),.7,iz(sg.y),.18,1.3,.18,c.trunk));out.plants.push({x:ix(sg.x),z:iz(sg.y),y:1.7,r:.75,c:c.bloom});
  // The two round towers' lobbies, in the Center's finishes as outside: its glass, dark-bronze mullions with a champagne
  // fin every third, an ivory balcony ring at the roof line, a warm-stone lift core.
  F.towers.forEach((t,i)=>{ring(t.x,t.y,t.r,.04,y,y+WALL,c.towerGlass,20,out.glass);ring(t.x,t.y,t.r+F.balcony/2,F.balcony,WALL-.1,WALL,c.ring,20);
   out.solid.push(over([t.x-t.r,t.x+t.r,t.y-t.r,t.y+t.r],y,y+.05,c.ring),over([t.x-.18,t.x+.18,t.y-.18,t.y+.18],y,WALL,c.stone));
   for(let k=0;k<12;k++){const a=k/12*Math.PI*2;out.solid.push(at(ix(t.x+Math.cos(a)*t.r),y+WALL/2,iz(t.y+Math.sin(a)*t.r),.1,WALL,.1,k%3===0?c.crown:c.mullion));}  // mullions and fins, as outside
   out.labels.push({name:`Residence tower ${i===0?"west":"east"}`,sub:`${t.storeys} storeys of apartments above the deck · lift lobby`,p:[ix(t.x),2.4,iz(t.y)]});});
  out.labels.push({name:"Top deck",sub:"Pool, glass canopy and the sunken garden",p:[ix(-7.0),1.6,iz(-.2)]},{name:"Sunken garden",sub:"Ring path round a flowering tree",p:[ix(sg.x),2.2,iz(sg.y)]});}
}

/** Rooms agents can be seated in, in seat order: the first desks on each level. */
export function hqSeats():Seat[]{return [0,1,2,3,4].flatMap(l=>hqLevel(l).seats);}
/** The levels shown inside: Lobby, Floors 1 and 2 (podium), the two tower tiers, and the roof. */
export const HQ_LEVELS=[0,1,2,3,4,5] as const;

/**
 * Who sits where (shared by the interior and the map's Inside cutaway, Nov 28): agents whose workplace is the Center, in
 * catalog order, at the desks of their floor (landmark agents: Floor 1, Business operations), or the first free desk.
 */
export function seatBohAgents(agents:readonly Agent[],levels:readonly {seats:Seat[]}[]){
 const here=agents.filter(a=>isAiAgent(a)&&a.status!=="retired"&&(isBohName(a.workplace?.building)||(!a.workplace&&landmarkWorkplace(a.id)?.key===BOH_KEY))),taken=new Set<string>();
 return here.map((a,i)=>{const want=a.workplace?Number(a.workplace.floor)||0:1,pool=levels.flatMap(l=>l.seats).filter(s=>!taken.has(`${s.level}:${s.x}:${s.z}`));
  const seat=pool.find(s=>s.level===want)??pool[0];if(!seat)return null;taken.add(`${seat.level}:${seat.x}:${seat.z}`);return {agent:a,seat,i};}).filter((x):x is NonNullable<typeof x>=>!!x);
}
