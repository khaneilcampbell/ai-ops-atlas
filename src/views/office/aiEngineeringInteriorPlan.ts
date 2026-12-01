import {AIENG,AIENG_CIRCULATION,ANNEX,CAMPUS_LINK,COURT,HALL,TUNNEL,campusLevels,type CampusId,type CampusLevel} from "../map3d/aiEngineeringPlan";
import {cutDoor} from "./reachability";
import {AIENG_KEY} from "../map3d/aiEngineeringPlan";
import {landmarkWorkplace} from "../../catalog/workplaces";
import type {Agent} from "../../catalog/types";
import * as Kit from "./officeKit";
import {STATION_OFFICE_ID} from "./stationInteriorPlan";

/**
 * Inside AI Engineering Center (Khaneil, 2026-11-25), one building: its tower block, stepped west wing and front hall, each
 * part drawn level by level from its own campusLevels() entry and joined on the building's levels (aiEngLevel), every level on the
 * outline the exterior has at that height, in the same glass, ivory slabs, bronze fins and mullions. Each building's
 * lowest level is the Tunnel Concourse (B1): the whole underground loop that links the three, with the two light wells
 * and the two entry portals where they are on the map. Floor 2 of AI Engineering Center has the skybridge door to
 * Business District Rail Station, where the map's bridge lands. Drift tests tie it all to the exterior.
 *
 * Interior space: x east, z south, K per map unit, origin at the building's own centre; each level is LEVEL tall.
 */
export const K=2.4,LEVEL=4,WALL=3.2;
export type Item={p:[number,number,number];s:[number,number,number];c:string;r?:number};
export type Label={name:string;sub:string;p:[number,number,number];goto?:string;gotoFloor?:number};
/** A desk's chair an agent can sit at: interior x, z, the level and the room. */
export type Seat={x:number;z:number;level:number;room:string};
export interface AiEngLevel{level:number;name:string;floors:string;kind:CampusLevel['kind'];seats:Seat[];solid:Item[];glass:Item[];lights:Item[];pieces:Kit.KitPiece[];plants:{x:number;z:number;y:number;r:number;c:string}[];labels:Label[];visitors:[number,number][]}
type R=readonly [number,number,number,number];
const C=AIENG.colors,O={oak:"#b98a5a",dark:"#2c3330",screen:"#1d3b46",chair:"#6b7b74",rug:"#3f6e5a",rack:"#26302e",mission:"#163b4a"};

/** Each building's centre in campus model space (the interior's origin). */
export function campusCentre(id:CampusId):[number,number]{
 const [x0,x1,z0,z1]=id==='anchor'?AIENG.tiers[0].r:id==='annex'?ANNEX.tiers[0].r:HALL.r;return [(x0+x1)/2,(z0+z1)/2];
}

export function campusLevel(id:CampusId,level:number,origin:[number,number]=campusCentre(id)):AiEngLevel{
 const L=campusLevels(id)[level],r=L.r,[cx,cz]=origin;
 const ix=(x:number)=>(x-cx)*K,iz=(z:number)=>(z-cz)*K;
 const over=([x0,x1,z0,z1]:R,y0:number,y1:number,c:string,inset=0):Item=>({p:[ix((x0+x1)/2),(y0+y1)/2,iz((z0+z1)/2)],s:[(x1-x0)*K-2*inset,y1-y0,(z1-z0)*K-2*inset],c});
 const at=(x:number,y:number,z:number,w:number,h:number,d:number,c:string):Item=>({p:[x,y,z],s:[w,h,d],c});
 const out:AiEngLevel={level,name:L.name,floors:L.floors,kind:L.kind,seats:[],solid:[],glass:[],lights:[],pieces:[],plants:[],labels:[],visitors:[]};
 // Nov 29 (Khaneil: "enhance interior building"): the Atlas office kit shared with Business Operations Center (officeKit.ts).
 const kit=():Kit.KitOut=>({solid:out.solid,glass:out.glass,lights:out.lights,plants:out.plants,seats:out.seats,pieces:out.pieces});
 // Glass walls round an outline: mullions, a champagne fin every other bay (Nov 29, as outside), openings [from, to] per face (map units).
 const shell=([x0,x1,z0,z1]:R,open:{e?:[number,number][];s?:[number,number][]}={},h=WALL)=>{
  const run=(along:"x"|"z",fixed:number,a0:number,a1:number,gaps:[number,number][]=[])=>{const cuts=[a0,...gaps.flat(),a1];
   for(let i=0;i<cuts.length;i+=2){const u=cuts[i],v=cuts[i+1];if(v-u<.05)continue;
    out.glass.push(along==="x"?over([u,v,fixed-.01,fixed+.01],0,h,C.glass):over([fixed-.01,fixed+.01,u,v],0,h,C.glass));
    const n=Math.max(1,Math.round((v-u)/.45));for(let k=0;k<=n;k++){const t=u+(v-u)*k/n,fin=k%2===0;
     out.solid.push(along==="x"?at(ix(t),h/2,iz(fixed),fin?.12:.06,h,fin?.3:.08,fin?C.fin:C.mullion):at(ix(fixed),h/2,iz(t),fin?.3:.08,h,fin?.12:.06,fin?C.fin:C.mullion));}}};
  run("x",z0,x0,x1);run("x",z1,x0,x1,open.s);run("z",x0,z0,z1);run("z",x1,z0,z1,open.e);
  for(const q of [[x0,x1,z0-.02,z0+.02],[x0,x1,z1-.02,z1+.02],[x0-.02,x0+.02,z0,z1],[x1-.02,x1+.02,z0,z1]] as R[])out.solid.push(over(q,h-.12,h,C.slab));
 };
 const desks=([x0,x1,z0,z1]:R,rows=2,_step=.75,room:string=L.name)=>{
  // Furnished zones (desk pods on oak, an amenity at the west end), clear of the lifts' spots.
  const lifts=AIENG_CIRCULATION.lifts.map(q=>[ix(q.at[0]),iz(q.at[1])]),pick=[...room].reduce((n,ch)=>n+ch.charCodeAt(0),0)+level*3+Math.round(x0*5);
  Kit.officeZone(kit(),ix(x0),ix(x1),iz(z0),iz(z1),level,room,pick,WALL,rows,(x,z)=>lifts.some(([lx,lz])=>Math.abs(lx-x)<1.6*K/2+.9&&Math.abs(lz-z)<1.4));};
 const [x0,x1,z0,z1]=r,mx=(x0+x1)/2,mz=(z0+z1)/2;
 out.solid.push(over(r,-.3,0,C.slab),over(r,0,.02,L.kind==='lobby'||L.kind==='tunnel'?C.stone:"#e9e1cf",.05));
 if(L.kind==='tunnel'){
  // The whole loop under the campus: a stone-floored corridor with lit ceiling strips and glass sides, the spurs to the
  // portals, the light wells (a glass dome overhead, a tree), and this building's lift and stair core.
  const seg=(a:readonly number[],b:readonly number[],w:number)=>{const len=Math.hypot(b[0]-a[0],b[1]-a[1]),ang=Math.atan2(b[0]-a[0],b[1]-a[1]);
   out.solid.push({p:[ix((a[0]+b[0])/2),.03,iz((a[1]+b[1])/2)],s:[w*K,.06,len*K+w*K],r:ang,c:C.paving});
   for(const s of [-1,1])out.glass.push({p:[ix((a[0]+b[0])/2)+Math.cos(ang)*s*w*K/2,1.2,iz((a[1]+b[1])/2)-Math.sin(ang)*s*w*K/2],s:[.06,2.4,len*K+w*K],r:ang,c:C.glass});
   out.lights.push({p:[ix((a[0]+b[0])/2),2.5,iz((a[1]+b[1])/2)],s:[.18,.05,len*K],r:ang,c:C.tunnel});};
  for(let i=0;i<TUNNEL.loop.length-1;i++)seg(TUNNEL.loop[i],TUNNEL.loop[i+1],TUNNEL.width);
  for(const g of TUNNEL.portals){seg(g.from,g.at,TUNNEL.width*.8);
   out.solid.push(at(ix(g.at[0]),1.2,iz(g.at[1]),.9,2.4,1.6,C.stone),at(ix(g.at[0]),2.5,iz(g.at[1]),1.4,.12,2.0,C.fin));
   out.labels.push({name:g.name,sub:"Stairs and lift up to the plaza",p:[ix(g.at[0]),2.9,iz(g.at[1])]});}
  for(const [wx,wz] of TUNNEL.wells){out.lights.push(at(ix(wx),2.7,iz(wz),TUNNEL.wellR*2*K,.05,TUNNEL.wellR*2*K,C.glow));
   out.solid.push(at(ix(wx),.3,iz(wz),1.4,.6,1.4,C.stone));out.plants.push({x:ix(wx),z:iz(wz),y:1.8,r:.8,c:C.leaf});}
  out.labels.push({name:"Light wells",sub:"Glass domes over the loop, trees growing up into the court",p:[ix(TUNNEL.wells[0][0]),3.0,iz(TUNNEL.wells[0][1])]},
   {name:"Tunnel loop",sub:"Underground walk joining the tower, the west wing and the front hall",p:[ix(-.1),2.8,iz(-1.6)]},
   {name:"Building core",sub:"Lift and stairs up to the ground floor",p:[ix(mx),2.2,iz(mz)]});
  out.solid.push(at(ix(mx),1.2,iz(mz),1.4,2.4,1.4,C.stone));
  out.visitors.push([ix(0),iz(-1.6)],[ix(TUNNEL.loop[1][0]),iz(1.0)]);
  return out;
 }
 if(L.kind==='lobby'){
  const a=id==='anchor'?AIENG.atrium:id==='annex'?ANNEX.atrium:{x0:HALL.entrance.x0,x1:HALL.entrance.x1,h:HALL.entrance.h,depth:.7};
  shell(r,{s:[[a.x0,a.x1]]});out.glass.push(over([a.x0,a.x1,z1-.01,z1+.01],0,WALL,C.glass));
  out.lights.push(over([a.x0+.05,a.x1-.05,z1-a.depth-.02,z1-a.depth],0,WALL,C.glow));
  const ax=(a.x0+a.x1)/2;
  if(id==='anchor'){const cz=iz(z1-a.depth/2);out.solid.push(at(ix(ax),.15,cz,1.4,.3,1.4,C.stone));out.lights.push(at(ix(ax),WALL/2,cz,.12,WALL-.4,.12,C.glow));
   for(let i=0;i<36;i++){const t=i/36,ang=t*Math.PI*5,rr=(.1+.2*Math.sin(Math.PI*t))*K;out.lights.push({p:[ix(ax)+Math.cos(ang)*rr,.4+t*(WALL-.8),cz+Math.sin(ang)*rr],s:[.36,.09,.14],r:-ang,c:C.swirl});}}
  out.pieces.push({k:"reception_desk",p:[ix(x0+.9),0,iz(z1-1.2)],r:Math.PI});                 // the kit's ivory-and-bronze reception
  for(let x=x0+.8;x<x1-.5;x+=1.4)out.solid.push(at(ix(x),1.6,iz(z0+.15),1.8,1.1,.1,O.screen),at(ix(x),.5,iz(z0+.45),1.2,1.0,.6,C.stone));
  Kit.lounge(kit(),ix(x1-1.0),iz(mz),2.8,2.4);                                                    // lounge by the glass
  out.labels.push({name:id==='anchor'?"Public atrium":id==='annex'?"West wing entrance":"Front hall atrium",sub:id==='anchor'?"Double height, with the swirl light sculpture":"Warm-lit glazed entrance",p:[ix(ax),2.6,iz(z1-a.depth/2)]},
   {name:"Reception",sub:"Welcome desk",p:[ix(x0+.9),2.0,iz(z1-1.2)]},{name:"Demo gallery",sub:"Live demos of Atlas agents and tools",p:[ix(mx),2.4,iz(z0+.5)]},{name:"Lounge",sub:"Seats by the glass",p:[ix(x1-1.0),1.6,iz(mz)]});
  if(id==='hall')for(const [vx0,vx1] of HALL.vaults)out.lights.push(over([vx0+.1,vx1-.1,HALL.vaultZ[0]+.1,HALL.vaultZ[1]-.1],WALL-.1,WALL-.05,C.glow));
  out.visitors.push([ix(mx-.6),iz(z1-.6)],[ix(mx+.8),iz(mz)]);
 }else if(L.kind==='collab'){
  // Collaboration and mission control: team tables, a curved bank of mission screens, a duty desk.
  const bridge=id==='anchor'&&L.y0===AIENG.bridge.floor*AIENG.storey,b=AIENG.bridge,hw=.4;shell(r,bridge?{e:[[b.z-hw,b.z+hw]]}:{});
  desks([x0,mx-.2,z0+.2,z1-.2],2,.8,"Collaboration");
  for(let k=0;k<5;k++){const t=(k-2)*.32;out.solid.push({p:[ix(mx+.9)+Math.sin(t)*2.2,1.6,iz(mz)-Math.cos(t)*2.2+1.2],s:[1.0,.9,.08],r:t,c:O.mission});out.lights.push({p:[ix(mx+.9)+Math.sin(t)*2.15,1.6,iz(mz)-Math.cos(t)*2.15+1.2],s:[.9,.75,.02],r:t,c:"#7fd4c8"});}
  out.solid.push(at(ix(mx+.9),.75,iz(mz)+.9,2.2,.08,.9,O.oak));
  out.labels.push({name:"Mission control",sub:"Live operations wall and duty desk",p:[ix(mx+.9),2.6,iz(mz)]},{name:"Collaboration floor",sub:"Team tables and project walls",p:[ix(x0+(mx-x0)/2),2.6,iz(mz)]});
  if(bridge){for(const z of [b.z-hw-.1,b.z+hw+.1])out.solid.push(at(ix(x1),(WALL-.2)/2,iz(z),.5,WALL-.2,.3,C.stone));
   out.solid.push(at(ix(x1),WALL-.1,iz(b.z),.5,.3,2*hw*K+.6,C.stone));out.lights.push(at(ix(x1)+.02,1.2,iz(b.z),.04,2.4,2*hw*K-.2,C.glow));
   out.solid.push(over([x1,x1+.9,b.z-hw-.04,b.z+hw+.04],-.3,0,C.stone));
   out.labels.push({name:"Station bridge",sub:"Walk through to Business District Rail Station →",p:[ix(x1+.5),2.4,iz(b.z)],goto:STATION_OFFICE_ID,gotoFloor:1});}
  if(id==='hall')for(const [vx0,vx1] of HALL.vaults)out.lights.push(over([vx0+.1,vx1-.1,HALL.vaultZ[0]+.1,HALL.vaultZ[1]-.1],WALL-.1,WALL-.05,C.glow));
  out.visitors.push([ix(mx),iz(mz)]);
 }else if(L.kind==='studios'){
  shell(r);desks([x0,x1,z0,z1],3,.9,"Engineering studios");
  out.labels.push({name:"AI engineering studios",sub:"Desks for building and testing agents",p:[ix(mx),2.6,iz(mz)]});
 }else if(L.kind==='lab'){
  // Secure compute lab: server racks with lit status strips, and the operations bench along the east glass.
  shell(r);
  for(const x of [x0+.4,x0+1.1])for(let z=z0+.4;z<=z1-.35;z+=.55){out.solid.push(at(ix(x),1.2,iz(z),.9,2.4,1.0,O.rack));out.lights.push(at(ix(x)+.46,1.4,iz(z),.02,1.6,.75,"#7fd4c8"));}
  desks([x1-.95,x1,z0,z1],2,.9,"Compute operations");
  out.labels.push({name:"Secure compute lab",sub:"Server racks · secure access",p:[ix(x0+.75),2.9,iz(z0+.3)]});
 }else if(L.kind==='exec'){
  shell(r);
  out.solid.push(at(ix(mx),.75,iz(mz),(x1-x0-.8)*K,.08,(z1-z0-1)*K,O.oak),at(ix(mx),1.7,iz(z0+.15),(x1-x0-.6)*K,1.3,.08,O.screen));
  for(let x=x0+.5;x<x1-.4;x+=.6)for(const s of [-1,1])out.solid.push(at(ix(x),.45,iz(mz)+s*((z1-z0)/2-.35)*K,.5,.9,.5,O.chair));
  {const o=kit();for(const t of [-.3,0,.3])Kit.pendant(o,ix(mx)+t*(x1-x0)*K,iz(mz),WALL,.7,.36);Kit.planter(o,ix(x0)+.6,iz(z0)+.6,0,.45,true);Kit.planter(o,ix(x1)-.6,iz(z1)-.6);}
  out.labels.push({name:"Executive project rooms",sub:"Boardroom and review rooms",p:[ix(mx),2.6,iz(mz)]});
 }else{
  // Roof garden: lawn, small trees, a bronze pergola over seating (the Hall's: its planted edge round the glass vaults).
  out.solid.push(over([x0+.1,x1-.1,z0+.1,z1-.1],0,.08,C.green));
  if(id==='hall'){for(const [vx0,vx1] of HALL.vaults){out.glass.push(over([vx0,vx1,HALL.vaultZ[0],HALL.vaultZ[1]],.08,HALL.vaultRise*K,C.glass));
    for(let x=vx0;x<=vx1+.01;x+=.4)out.solid.push(over([x-.02,x+.02,HALL.vaultZ[0],HALL.vaultZ[1]],HALL.vaultRise*K-.1,HALL.vaultRise*K,C.fin));}
   for(let x=x0+.5;x<x1-.3;x+=.8)for(const z of [z0+.27,z1-.27])out.plants.push({x:ix(x),z:iz(z),y:.4,r:.3,c:Math.round(x)%2?C.bloom:C.shrub});
   out.labels.push({name:"Shared roof garden",sub:"Planted edge round the glass vaults",p:[ix(mx),1.6,iz(mz)]});}
  else{const pg:R=id==="anchor"?AIENG.pergola.r:ANNEX.pergola!,ph=(id==='anchor'?AIENG.pergola.h:.54)*K,[px0,px1,pz0,pz1]=pg;
   for(const x of [px0,px1])for(const z of [pz0,pz1])out.solid.push(at(ix(x),ph/2,iz(z),.1,ph,.1,C.fin));
   for(let x=px0;x<=px1+.01;x+=.2)out.solid.push(at(ix(x),ph,iz((pz0+pz1)/2),.06,.08,(pz1-pz0)*K+.2,C.fin));
   out.solid.push(at(ix((px0+px1)/2),.3,iz((pz0+pz1)/2),Math.max(.4,(px1-px0-.5)*K),.4,.5,C.stone));
   for(const [x,z,c] of (id==="anchor"?AIENG.roofTrees:ANNEX.roofTrees!))out.plants.push({x:ix(x),z:iz(z),y:1.5,r:.7,c});
   if(id==='anchor')for(const x of [x0,x1])for(const z of [z0,z1])out.solid.push(at(ix(x),1.0,iz(z),.6,2.0,.6,C.frame));
   out.labels.push({name:id==='anchor'?"Rooftop garden":"Roof garden",sub:"Pergola, lawn and trees",p:[ix(mx),2.2,iz(mz)]});}
 }
 return out;
}
/** The levels of each campus building, bottom (the tunnel) to top. */
export const campusLevelIds=(id:CampusId)=>campusLevels(id).map((_,i)=>i);
/**
 * One building (Khaneil, Nov 25: "make the whole building ai engineering center"): which of AI Engineering Center's
 * levels each of its west wing's ('annex') and front hall's ('hall') levels is drawn on, by height (-1: the tunnel, which
 * the tower's level already draws whole).
 */
export const PART_LEVELS:{annex:readonly number[];hall:readonly number[]}={annex:[-1,1,2,3,4],hall:[-1,1,2,3]};
const PART_NAME={annex:"west wing",hall:"front hall"} as const;
/** AI Engineering Center's level: the tower block's, with the west wing's and the front hall's spaces at that height. */
export function aiEngLevel(level:number):AiEngLevel{
 const out=campusLevel('anchor',level),origin=campusCentre('anchor');
 for(const id of ['annex','hall'] as const)PART_LEVELS[id].forEach((to,j)=>{if(to!==level)return;const p=campusLevel(id,j,origin);
  out.solid.push(...p.solid);out.glass.push(...p.glass);out.lights.push(...p.lights);out.plants.push(...p.plants);out.visitors.push(...p.visitors);
  out.seats.push(...p.seats.map(s=>({...s,level})));out.labels.push(...p.labels.map(b=>({...b,name:`${b.name} (${PART_NAME[id]})`})));});
 // Nov 25 ("connect the buildings"): the enclosed court joins the podiums and the front hall on the ground floor, and the
 // full-depth link joins the west wing and the tower block up to Floor 2, as outside (COURT, CAMPUS_LINK).
 const [ox,oz]=origin,box=([x0,x1,z0,z1]:R,y0:number,y1:number,c:string):Item=>({p:[((x0+x1)/2-ox)*K,(y0+y1)/2,((z0+z1)/2-oz)*K],s:[(x1-x0)*K,y1-y0,(z1-z0)*K],c});
 const spaces:[R,string,string][]=[];
 if(level===1)spaces.push([COURT,"Winter garden court","Enclosed glass court joining the tower block, the west wing and the front hall"]);
 if(level===1||level===2)spaces.push([CAMPUS_LINK,"Link","Glazed link between the west wing and the tower block"]);
 for(const [r,name,sub] of spaces){const [x0,x1,z0,z1]=r;
  out.solid.push(box(r,-.3,0,C.slab),box(r,0,.02,C.stone));
  // Glass on its outer faces only: the court's west and east ends, the link's north end (it is open to the parts).
  for(const q of (r===COURT?[[x0-.01,x0+.01,z0,z1],[x1-.01,x1+.01,z0,z1]]:[[x0,x1,z0-.01,z0+.01]]) as R[])out.glass.push(box(q,0,WALL,C.glass));
  out.labels.push({name,sub,p:[((x0+x1)/2-ox)*K,2.4,((z0+z1)/2-oz)*K]});}
 // Nov 28 (Khaneil: "add elevators and entrances for agents"): a lift in each part on every level it serves (a glass shaft
 // in an ivory frame, the car's bronze doors, a label), and doorways cut where the parts, the court and the link meet and
 // where agents come in (AIENG_CIRCULATION).
 for(const L of AIENG_CIRCULATION.lifts)if((L.levels as readonly number[]).includes(level)){const x=(L.at[0]-ox)*K,z=(L.at[1]-oz)*K,w=1.3;
  out.glass.push({p:[x,WALL/2,z],s:[w,WALL,w],c:C.glass});out.solid.push({p:[x,WALL+.06,z],s:[w+.1,.12,w+.1],c:C.frame},{p:[x,1.1,z+w/2+.02],s:[.7,2.2,.04],c:C.fin});
  out.labels.push({name:`Lift · ${L.name}`,sub:level===0?"Up from the tunnel concourse":"Every floor of this part",p:[x,2.9,z]});}
 for(const d of [...AIENG_CIRCULATION.doors.filter(d=>(d.levels as readonly number[]).includes(level)),...AIENG_CIRCULATION.entrances.filter(e=>e.level===level)]){
  const x=(d.at[0]-ox)*K,z=(d.at[1]-oz)*K;out.glass=cutDoor(out.glass,d.line,x,z,1.3);out.solid=cutDoor(out.solid,d.line,x,z,1.3);}
 return out;
}
export const AIENG_INTERIOR_LEVELS=campusLevelIds('anchor');
/** The glazed link to the Annex and the shared court, for the tests' reference. */
export const CAMPUS_GROUND={link:CAMPUS_LINK,court:COURT} as const;

/**
 * Who sits where in AI Engineering Center (shared by the interior and the map's Inside cutaway, Nov 28): the agents who
 * moved in from the AI Engineering & Research Center, the lead and the profile manager in the Engineering Studios, the
 * scouts and checkers in the Secure Compute Lab, then any free desk.
 */
export function seatAiEngAgents(agents:readonly Agent[],levels:readonly AiEngLevel[]){
 const here=agents.filter(a=>a.status!=="retired"&&landmarkWorkplace(a.id)?.key===AIENG_KEY),taken=new Set<string>();
 return here.map((a,i)=>{const want=levels.findIndex(l=>l.kind===(/lead|profile/.test(a.id)?'studios':'lab')),pool=levels.flatMap(l=>l.seats).filter(s=>!taken.has(`${s.level}:${s.x}:${s.z}`));
  const seat=pool.find(s=>s.level===want)??pool[0];if(!seat)return null;taken.add(`${seat.level}:${seat.x}:${seat.z}`);return {agent:a,seat,i};}).filter((x):x is NonNullable<typeof x>=>!!x);
}
