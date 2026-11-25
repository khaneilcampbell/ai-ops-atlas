import {AIENG,AIENG_LEVELS} from "../map3d/aiEngineeringPlan";
import {STATION_OFFICE_ID} from "./stationInteriorPlan";

/**
 * Inside AI Engineering Center (Khaneil, 2026-11-25): the board's six levels, one per entry of AIENG_LEVELS,
 * each drawn to the footprint the exterior has at that height (the podium, the set-back tiers, the glass tower), in
 * the same glass, ivory slabs, bronze fins and mullions. Floor 2's east glass has the skybridge door to Business
 * District Rail Station, where the map's bridge lands (AIENG.bridge). A drift test ties it all to the exterior.
 *
 * Interior space: x east, z south, both K per map unit, origin at the building's centre; each level is LEVEL tall.
 */
export const K=2.4,LEVEL=4,WALL=3.2;
export const ix=(x:number)=>x*K,iz=(z:number)=>z*K;
export type Item={p:[number,number,number];s:[number,number,number];c:string;r?:number};
export type Label={name:string;sub:string;p:[number,number,number];goto?:string;gotoFloor?:number};
/** A desk's chair an agent can sit at: interior x, z, the level and the room. */
export type Seat={x:number;z:number;level:number;room:string};
export interface AiEngLevel{level:number;name:string;floors:string;seats:Seat[];solid:Item[];glass:Item[];lights:Item[];plants:{x:number;z:number;y:number;r:number;c:string}[];labels:Label[];visitors:[number,number][]}
type R=readonly [number,number,number,number];
const C=AIENG.colors,O={oak:"#b98a5a",dark:"#2c3330",screen:"#1d3b46",chair:"#6b7b74",rug:"#3f6e5a",rack:"#26302e",white:"#f2efe8"};
const over=([x0,x1,z0,z1]:R,y0:number,y1:number,c:string,inset=0):Item=>({p:[ix((x0+x1)/2),(y0+y1)/2,iz((z0+z1)/2)],s:[(x1-x0)*K-2*inset,y1-y0,(z1-z0)*K-2*inset],c});
const at=(x:number,y:number,z:number,w:number,h:number,d:number,c:string):Item=>({p:[x,y,z],s:[w,h,d],c});

/** Glass walls round a footprint with mullions, a champagne fin every third bay, and openings [from, to] per face (map units). */
function shell([x0,x1,z0,z1]:R,out:AiEngLevel,open:{e?:[number,number][];s?:[number,number][]}={}){
 const run=(along:"x"|"z",fixed:number,a0:number,a1:number,gaps:[number,number][]=[])=>{
  const cuts=[a0,...gaps.flat(),a1];
  for(let i=0;i<cuts.length;i+=2){const u=cuts[i],v=cuts[i+1];if(v-u<.05)continue;
   out.glass.push(along==="x"?over([u,v,fixed-.01,fixed+.01],0,WALL,C.glass):over([fixed-.01,fixed+.01,u,v],0,WALL,C.glass));
   const n=Math.max(1,Math.round((v-u)/.45));for(let k=0;k<=n;k++){const t=u+(v-u)*k/n,fin=k%3===0;
    out.solid.push(along==="x"?at(ix(t),WALL/2,iz(fixed),fin?.12:.06,WALL,fin?.3:.08,fin?C.fin:C.mullion):at(ix(fixed),WALL/2,iz(t),fin?.3:.08,WALL,fin?.12:.06,fin?C.fin:C.mullion));}}};
 run("x",z0,x0,x1);run("x",z1,x0,x1,open.s);run("z",x0,z0,z1);run("z",x1,z0,z1,open.e);
 // A slim ivory head along the glass (no ceiling, so each level can be seen from above, as the other interiors).
 for(const [a0,a1,b0,b1] of [[x0,x1,z0-.02,z0+.02],[x0,x1,z1-.02,z1+.02],[x0-.02,x0+.02,z0,z1],[x1-.02,x1+.02,z0,z1]] as R[])out.solid.push(over([a0,a1,b0,b1],WALL-.12,WALL,C.slab));
}
function desks(r:R,out:AiEngLevel,rows=2,step=.75,room=out.name){const [x0,x1,z0,z1]=r;
 for(let i=0;i<rows;i++){const z=z0+(z1-z0)*(i+1)/(rows+1);for(let x=x0+.6;x<x1-.5;x+=step){out.solid.push(at(ix(x),.75,iz(z),1.2,.06,.7,O.oak),at(ix(x),.37,iz(z),.08,.74,.6,O.dark),at(ix(x),1.1,iz(z)-.2,.6,.38,.04,O.screen),at(ix(x),.45,iz(z)+.55,.45,.9,.45,O.chair));out.seats.push({x:ix(x),z:iz(z)+.55,level:out.level,room});}}}

export function aiEngLevel(level:number):AiEngLevel{
 const L=AIENG_LEVELS[level],r=L.r,out:AiEngLevel={level,name:L.name,floors:L.floors,seats:[],solid:[],glass:[],lights:[],plants:[],labels:[],visitors:[]};
 out.solid.push(over(r,-.3,0,C.slab),over(r,0,.02,level===0?C.stone:"#e9e1cf",.05));
 const a=AIENG.atrium,tz1=AIENG.tiers[0].r[3];
 if(level===0){
  // Public lobby and demo gallery: the double-height atrium on the plaza side with the swirl sculpture, reception,
  // demo screens along the walls and a lounge.
  shell(r,out,{s:[[a.x0,a.x1]]});
  out.glass.push(over([a.x0,a.x1,tz1-.01,tz1+.01],0,WALL,C.glass));
  out.lights.push(over([a.x0+.05,a.x1-.05,tz1-a.depth-.02,tz1-a.depth],0,WALL,C.glow));
  const cz=iz(tz1-a.depth/2);out.solid.push(at(0,.15,cz,1.5,.3,1.5,C.stone));out.lights.push(at(0,WALL/2,cz,.12,WALL-.4,.12,C.glow));
  for(let i=0;i<36;i++){const t=i/36,ang=t*Math.PI*5,rr=(.12+.22*Math.sin(Math.PI*t))*K;out.lights.push({p:[Math.cos(ang)*rr,.4+t*(WALL-.8),cz+Math.sin(ang)*rr],s:[.38,.09,.14],r:-ang,c:C.swirl});}
  out.solid.push(at(ix(-2.6),.55,iz(2.3),ix(1.6),1.1,.8,O.oak),at(ix(-2.6),1.12,iz(2.3),ix(1.7),.08,.9,C.fin));
  for(const x of [-4.2,-2.6,2.6,4.2])out.solid.push(at(ix(x),1.6,iz(-4.3),1.8,1.1,.1,O.screen),at(ix(x),.5,iz(-4.0),1.2,1.0,.6,C.stone));
  out.solid.push(at(ix(3.0),.25,iz(2.2),3.2,.5,1.4,O.rug),at(ix(3.0),.45,iz(1.6),2.6,.5,.5,O.chair),at(ix(3.0),.45,iz(2.8),2.6,.5,.5,O.chair));
  out.labels.push({name:"Public atrium",sub:"Double height, with the swirl light sculpture",p:[0,2.6,cz]},{name:"Reception",sub:"Welcome desk",p:[ix(-2.6),2.0,iz(2.3)]},
   {name:"Demo gallery",sub:"Live demos of Atlas agents and tools",p:[0,2.4,iz(-3.6)]},{name:"Lounge",sub:"Seats by the plaza",p:[ix(3.0),1.6,iz(2.2)]});
  out.visitors.push([ix(-1.2),iz(3.2)],[ix(1.8),iz(-2.8)]);
 }else if(level===1){
  // Collaboration floors, with the skybridge door to the station on the east glass.
  const b=AIENG.bridge,hw=.4;shell(r,out,{e:[[b.z-hw,b.z+hw]]});
  desks([-4.6,-.6,-3.8,3.8],out,3);
  for(const [x,z] of [[2.2,-1.6],[2.2,1.8]])out.solid.push(at(ix(x),.75,iz(z),2.4,.08,1.3,O.oak),at(ix(x),1.6,iz(z)-1.0,2.0,1.1,.06,O.screen));
  const x1=r[1];for(const z of [b.z-hw-.1,b.z+hw+.1])out.solid.push(at(ix(x1),(WALL-.2)/2,iz(z),.5,WALL-.2,.3,C.stone));
  out.solid.push(at(ix(x1),WALL-.1,iz(b.z),.5,.3,2*hw*K+.6,C.stone));out.lights.push(at(ix(x1)+.02,1.2,iz(b.z),.04,2.4,2*hw*K-.2,C.glow));
  out.solid.push(over([x1,x1+.9,b.z-hw-.04,b.z+hw+.04],-.3,0,C.stone));
  out.labels.push({name:"Collaboration floors",sub:"Team tables and project walls",p:[ix(-2.6),2.6,iz(0)]},{name:"Project walls",sub:"Planning screens",p:[ix(2.2),2.4,iz(0)]},
   {name:"Station bridge",sub:"Walk through to Business District Rail Station →",p:[ix(x1+.5),2.4,iz(b.z)],goto:STATION_OFFICE_ID,gotoFloor:1});
  out.visitors.push([ix(.8),iz(-.4)]);
 }else if(level===2){
  shell(r,out);desks([-3.6,3.6,-2.8,2.8],out,3,.9);
  out.labels.push({name:"Engineering studios",sub:"Desks for building and testing agents",p:[0,2.6,0]});
 }else if(level===3){
  // Secure compute lab: rows of server racks with lit status strips, behind a secure door.
  shell(r,out);
  for(const x of [-1.2,-.4,.4])for(let z=-1.2;z<=1.21;z+=.6){out.solid.push(at(ix(x),1.2,iz(z),.9,2.4,1.1,O.rack));out.lights.push(at(ix(x)+.46,1.4,iz(z),.02,1.6,.8,"#7fd4c8"));}
  // A monitoring bench along the east glass, where the lab's engineers sit.
  desks([.8,1.75,-1.4,1.4],out,2,.9,"Compute operations");
  out.labels.push({name:"Secure compute lab",sub:"Server racks · secure access",p:[0,2.9,iz(-1.4)]});
 }else if(level===4){
  shell(r,out);
  out.solid.push(at(0,.75,0,ix(2.2),.08,ix(1.1),O.oak),at(0,1.7,iz(-1.4),ix(2.4),1.3,.08,O.screen));
  for(const x of [-1.2,-.6,0,.6,1.2])for(const s of [-1,1])out.solid.push(at(ix(x),.45,s*ix(.85),.5,.9,.5,O.chair));
  out.labels.push({name:"Executive project rooms",sub:"Boardroom and review rooms",p:[0,2.6,iz(.6)]});
 }else{
  // Rooftop garden: lawn, small trees, the bronze pergola over seating, the ivory frame's crown round it.
  const [x0,x1,z0,z1]=r;out.solid.push(over([x0+.1,x1-.1,z0+.1,z1-.1],0,.08,C.green));
  for(const x of [x0,x1])for(const z of [z0,z1])out.solid.push(at(ix(x),1.0,iz(z),.6,2.0,.6,C.frame));
  const [px0,px1,pz0,pz1]=AIENG.pergola.r,ph=AIENG.pergola.h*K;
  for(const x of [px0,px1])for(const z of [pz0,pz1])out.solid.push(at(ix(x),ph/2,iz(z),.1,ph,.1,C.fin));
  for(let x=px0;x<=px1+.01;x+=.2)out.solid.push(at(ix(x),ph,0,.06,.08,iz(pz1)-iz(pz0)+.2,C.fin));
  out.solid.push(at(ix((px0+px1)/2),.3,0,ix(px1-px0-.6),.4,.5,C.stone));
  for(const [x,z,c] of [[1.3,-1.1,C.leaf],[1.3,1.1,C.leaf],[-1.4,1.2,C.bloom]] as const)out.plants.push({x:ix(x),z:iz(z),y:1.5,r:.7,c});
  out.labels.push({name:"Rooftop garden",sub:"Pergola, lawn and trees",p:[ix(-.3),2.2,0]});
 }
 return out;
}
export const AIENG_INTERIOR_LEVELS=AIENG_LEVELS.map((_,i)=>i);
