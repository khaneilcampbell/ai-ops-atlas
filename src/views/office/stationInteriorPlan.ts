import {BOH_FINISH} from "../map3d/bohFinish";
import {BUSINESS_STATION,BUSINESS_STATION_NAME} from "../map3d/businessStationPlan";
import {COMMUNITY} from "../map3d/hillsCommunityPlan";

/**
 * Inside Business District Rail Station (Khaneil, 2026-11-25): the same station as the map (businessStationPlan.ts),
 * in interior units, on two levels like the outside: L1, the sheltered platform beside the loop track with the
 * entrance hall, the step-free ramp, lifts and stairs; L2, the concourse with the information point, waiting seats,
 * planters, the lifts and stairs down, and the enclosed bridge to Business Operations Center. Same finishes as the
 * Business District (bohFinish.ts).
 */
export const STATION_OFFICE_ID=`skyline-business:${BUSINESS_STATION_NAME}`;
/** Interior units per map unit (as Business Operations Center's interior), level spacing and wall height. */
export const K=2.4;
export const LEVEL=4,WALL=3.2;
const S=BUSINESS_STATION;
/** Station-local (x along the track, z inland) to interior: centred on the concourse, the park side toward the camera. */
const ix=(x:number)=>x*K,iz=(z:number)=>(z-3.0)*K;

export type Item={p:[number,number,number];s:[number,number,number];c:string};
export type Label={name:string;sub:string;p:[number,number,number];goto?:string;gotoFloor?:number};
/** Business Operations Center's interior id (BOH_OFFICE_ID, kept as a literal so the two plans don't import each other). */
export const CENTER_OFFICE_ID="skyline-business:Business Operations HQ";
export interface StationLevel{level:number;title:string;solid:Item[];glass:Item[];labels:Label[];visitors:[number,number][]}

const C={stone:BOH_FINISH.stone,bronze:BOH_FINISH.champagne,mullion:BOH_FINISH.mullion,glass:BOH_FINISH.glass,gold:BOH_FINISH.gold,
 paving:"#ddd5c4",platform:"#ded8c7",track:"#8f8a80",rail:"#6d766e",oak:"#c49a6c",seat:"#d9d1bf",green:"#4f8a3c",totem:"#1f3a30",glow:"#ffe2a8",ivory:"#f2ede1"};
const at=(x:number,y:number,z:number,w:number,h:number,d:number,c:string):Item=>({p:[x,y,z],s:[w,h,d],c});
/** A box over a station-local rectangle, from y0 to y1 interior units. */
const over=(x0:number,x1:number,z0:number,z1:number,y0:number,y1:number,c:string):Item=>at(ix((x0+x1)/2),(y0+y1)/2,iz((z0+z1)/2),(x1-x0)*K,y1-y0,(z1-z0)*K,c);
/** Glass along one edge with mullions, leaving gaps (station-local, along x or z). */
function glassRun(out:{solid:Item[];glass:Item[]},along:"x"|"z",at0:number,a0:number,a1:number,gaps:[number,number][]=[],h=WALL){
 let a=a0;
 const piece=(p0:number,p1:number)=>{
  const g=along==="x"?over(p0,p1,at0-.02,at0+.02,0,h,C.glass):over(at0-.02,at0+.02,p0,p1,0,h,C.glass);out.glass.push({...g,p:[g.p[0],h/2,g.p[2]]});
  for(let m=p0;m<=p1+1e-6;m+=.6){const fin=Math.round((m-p0)/.6)%2===0;out.solid.push(along==="x"?at(ix(m),h/2,iz(at0),fin?.08:.05,h,fin?.16:.05,fin?C.bronze:C.mullion):at(ix(at0),h/2,iz(m),fin?.16:.05,h,fin?.08:.05,fin?C.bronze:C.mullion));}
 };
 for(const [g0,g1] of [...gaps].sort((p,q)=>p[0]-q[0])){if(g0>a)piece(a,g0);a=Math.max(a,g1);}
 if(a1>a)piece(a,a1);
}

/** One level of the station: 0 is the platform level (L1), 1 the concourse (L2). */
export function stationLevel(level:0|1):StationLevel{
 const out={solid:[] as Item[],glass:[] as Item[],labels:[] as Label[],visitors:[] as [number,number][]},cc=S.concourse;
 if(level===0){
  // The loop track (clear, nothing crosses it) and the sheltered platform on its land side.
  out.solid.push(over(-4.6,4.6,-.5,.5,-.3,0,C.track));
  for(const z of [-.18,.18])out.solid.push(over(-4.6,4.6,z-.03,z+.03,0,.08,C.rail));
  const p0=COMMUNITY.platformOffset-COMMUNITY.platformWidth/2,p1=COMMUNITY.platformOffset+COMMUNITY.platformWidth/2;
  out.solid.push(over(-COMMUNITY.platformLength/2,COMMUNITY.platformLength/2,p0,p1,-.3,.4,C.platform),over(-COMMUNITY.platformLength/2,COMMUNITY.platformLength/2,p0,p0+.06,.4,.42,C.gold));
  for(const x of [-2.6,-.9,.9,2.6])out.solid.push(over(x-.3,x+.3,1.1,1.25,.4,.85,C.seat));     // platform benches
  // The entrance hall under the concourse: glass front toward the park with the main door; the ramp passes through.
  out.solid.push(over(cc.x0,cc.x1,cc.z0,cc.z1,-.3,.02,C.stone));
  glassRun(out,"x",cc.z1,cc.x0,cc.x1,[[S.entrance.x0,S.entrance.x1],[S.ramp.x0,S.ramp.x1]]);
  glassRun(out,"z",cc.x0,cc.z0,cc.z1);glassRun(out,"z",cc.x1,cc.z0,cc.z1);
  out.solid.push(over(S.entrance.x0,S.entrance.x1,cc.z1-.02,cc.z1+.02,2.4,2.55,C.bronze));
  // The step-free ramp from the park to the platform.
  for(let i=0;i<8;i++){const z=1.45+i*.55;out.solid.push(over(S.ramp.x0,S.ramp.x1,z,z+.55,-.3,.4*(1-i/8)+.02,C.platform));}
  // Lifts and stairs.
  for(const l of S.lifts){out.glass.push(at(ix(l.x),WALL/2,iz(l.z),1.1,WALL,1.1,C.glass));out.solid.push(at(ix(l.x),WALL+.1,iz(l.z),1.25,.2,1.25,C.bronze));}
  out.solid.push(over(S.stair.x0,S.stair.x1,S.stair.zHead,S.stair.zFoot,0,.25,C.stone),over(S.platformStair.x0,S.platformStair.x1,S.platformStair.zFoot,S.platformStair.zHead,.4,.6,C.stone));
  // Wayfinding totems at the door.
  for(const x of S.totems)out.solid.push(over(x-.12,x+.12,6.05,6.15,0,2.2,C.totem),over(x-.09,x+.09,6.15,6.17,1.1,1.9,C.glow));
  out.labels.push(
   {name:"Platform A",sub:"Loop line · sheltered, step-free",p:[ix(-2.4),1.6,iz(.85)]},
   {name:"Entrance hall",sub:"From Financial Park · main door",p:[ix(-1.0),2.0,iz(4.4)]},
   {name:"Ramp",sub:"Park to platform, step-free",p:[ix(1.0),1.4,iz(3.6)]},
   {name:"Lift",sub:S.lifts[0].label,p:[ix(S.lifts[0].x),3.6,iz(S.lifts[0].z)]},
   {name:"Lift",sub:S.lifts[1].label,p:[ix(S.lifts[1].x),3.6,iz(S.lifts[1].z)]},
   {name:"Stairs",sub:"Up to the concourse",p:[ix((S.stair.x0+S.stair.x1)/2),1.6,iz(4.0)]});
  out.visitors.push([ix(-1.6),iz(1.0)],[ix(.4),iz(5.6)]);
  return {level,title:"Platform level (L1) · Sheltered platform",...out};
 }
 // L2: the concourse.
 out.solid.push(over(cc.x0,cc.x1,cc.z0,cc.z1,-.3,.02,C.stone));
 glassRun(out,"x",cc.z0,cc.x0,cc.x1);glassRun(out,"x",cc.z1,cc.x0,cc.x1);glassRun(out,"z",cc.x0,cc.z0,cc.z1);
 glassRun(out,"z",cc.x1,cc.z0,cc.z1,[[S.bridge.z-S.bridge.halfWidth,S.bridge.z+S.bridge.halfWidth]]);   // the bridge's door
 out.solid.push(over(-.45,.45,3.55,3.85,0,.9,C.oak),over(-.42,.42,3.56,3.84,.9,.96,C.glow));       // information point
 for(const x of [-2.4,-1.5,1.6,2.5])out.solid.push(over(x-.35,x+.35,4.75,4.95,0,.45,C.seat));      // waiting seats
 for(const [x,z] of [[-3.05,2.6],[0,4.95],[3.05,2.6]] as const)out.solid.push(over(x-.17,x+.17,z-.17,z+.17,0,.5,C.stone),over(x-.13,x+.13,z-.13,z+.13,.5,1.2,C.green));
 for(const x of [-1.2,1.2])out.solid.push(over(x-.18,x+.18,2.45,2.6,0,1.4,C.totem),over(x-.15,x+.15,2.6,2.62,.6,1.25,C.glow));  // ticket machines
 for(const l of S.lifts){out.glass.push(at(ix(l.x),WALL/2,iz(l.z),1.1,WALL,1.1,C.glass));out.solid.push(at(ix(l.x),WALL+.1,iz(l.z),1.25,.2,1.25,C.bronze));}
 out.solid.push(over(S.stair.x0,S.stair.x1,S.stair.zHead,S.stair.zFoot,-.3,0,C.paving),over(S.platformStair.x0,S.platformStair.x1,S.platformStair.zFoot,S.platformStair.zHead,-.3,0,C.paving));
 // The enclosed bridge, leaving east toward Business Operations Center (a stub: the Center has its own interior).
 const b=S.bridge;out.solid.push(over(cc.x1,cc.x1+2.2,b.z-b.halfWidth,b.z+b.halfWidth,-.3,0,C.stone));
 for(const s of [-1,1])out.glass.push({...over(cc.x1,cc.x1+2.2,b.z+s*b.halfWidth-.02,b.z+s*b.halfWidth+.02,0,2.4,C.glass),p:[ix(cc.x1+1.1),1.2,iz(b.z+s*b.halfWidth)]});
 out.labels.push(
  {name:"Concourse",sub:"Ticketing · information · waiting",p:[0,2.6,iz(4.3)]},
  {name:"Information",sub:"Help and wayfinding",p:[0,1.6,iz(3.7)]},
  {name:"To platforms",sub:"Stairs and lift down to Platform A",p:[ix(-1.1),1.8,iz(2.4)]},
  {name:"Bridge to Business Operations Center",sub:"Walk through to its west wing, Floor 2 →",p:[ix(cc.x1+1.2),2.4,iz(b.z)],goto:CENTER_OFFICE_ID,gotoFloor:2});
 // The doorway as outside: a warm-stone portal round the bridge's door in the east wall.
 for(const z of [b.z-b.halfWidth,b.z+b.halfWidth])out.solid.push(at(ix(cc.x1),WALL/2,iz(z),.3,WALL,.5,C.stone));
 out.solid.push(at(ix(cc.x1),WALL+.1,iz(b.z),.3,.3,b.halfWidth*2*K+.6,C.stone));
 out.visitors.push([ix(-1.8),iz(3.4)],[ix(2.0),iz(4.0)]);
 return {level,title:"Concourse (L2) · Ticketing and waiting",...out};
}
export const STATION_LEVELS=[0,1] as const;
