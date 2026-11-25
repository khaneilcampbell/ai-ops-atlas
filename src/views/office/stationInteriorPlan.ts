import {BUSINESS_STATION,BUSINESS_STATION_NAME,canopyHeight} from "../map3d/businessStationPlan";
import {COMMUNITY,TRAIN_ENVELOPE} from "../map3d/hillsCommunityPlan";

/**
 * Inside Business District Rail Station (Khaneil, 2026-11-25): the same building as the map. Every position and size
 * comes from businessStationPlan.ts (BUSINESS_STATION) and every colour from its shared finishes (BUSINESS_STATION.colors,
 * which take the Business District's from bohFinish.ts), so changing the station there changes it inside and out;
 * stationInteriorDrift tests hold the two together.
 *
 * Two levels, as outside: L1, the sheltered platform beside the loop track (train berth, tactile edge, benches, the
 * canopy's columns clear of the train), the entrance hall facing Financial Park with its lit door and totems, the
 * step-free ramp, the glass lifts and the open stairs; L2, the concourse in tinted green-gray glass on dark-bronze
 * mullions over a warm-stone floor, with the information point under a ring light, a waiting lounge, planters,
 * ticket machines, a retail kiosk, restrooms, wayfinding signs, and the enclosed bridge to Business Operations
 * Center behind its stone portal. Over both, the sweeping ivory canopy with its bronze ribs and skylight.
 */
export const STATION_OFFICE_ID=`skyline-business:${BUSINESS_STATION_NAME}`;
/** Interior units per map unit across (as Business Operations Center's interior), level spacing and wall height. */
export const K=2.4;
export const LEVEL=4,WALL=3.2;
const S=BUSINESS_STATION,F=S.colors,cc=S.concourse;
/** Station-local (x along the track, z inland) to interior: centred on the concourse, the park side toward the camera. */
export const ix=(x:number)=>x*K,iz=(z:number)=>(z-3.0)*K;
/**
 * Map height above the terrace to interior height in the All levels stack: L1 (ground to the concourse floor) fills one
 * level, the concourse (floor to ceiling) its walls, and the canopy keeps the same stretch above the ceiling.
 */
export function interiorY(y:number){
 const l1=LEVEL/cc.floor,l2=WALL/(cc.ceiling-cc.floor);
 return y<=cc.floor?y*l1:LEVEL+(y-cc.floor)*l2;
}

export type Item={p:[number,number,number];s:[number,number,number];c:string};
export type Label={name:string;sub:string;p:[number,number,number];goto?:string;gotoFloor?:number};
/** Atlas AI Engineering Center's interior id (AIENG_OFFICE_ID in aiEngineeringPlan.ts; a literal, as below). */
export const AIENG_OFFICE_LITERAL="skyline-business:Atlas AI Engineering Center";
/** Business Operations Center's interior id (BOH_OFFICE_ID, kept as a literal so the two plans don't import each other). */
export const CENTER_OFFICE_ID="skyline-business:Business Operations HQ";
export interface StationLevel{
 level:number;title:string;
 /** Opaque parts, the clear glass, and the tinted green-gray glass of the concourse and bridge. */
 solid:Item[];glass:Item[];tinted:Item[];
 /** Parts that run between the levels (columns, stair flights): drawn only in the All levels stack. */
 tall:Item[];
 /** Ring lights (centre and radius), drawn as warm gold hoops. */
 rings:{p:[number,number,number];r:number}[];
 labels:Label[];visitors:[number,number][];
}

const at=(x:number,y:number,z:number,w:number,h:number,d:number,c:string):Item=>({p:[x,y,z],s:[w,h,d],c});
/** A box over a station-local rectangle, from y0 to y1 interior units. */
const over=(x0:number,x1:number,z0:number,z1:number,y0:number,y1:number,c:string):Item=>at(ix((x0+x1)/2),(y0+y1)/2,iz((z0+z1)/2),(x1-x0)*K,y1-y0,(z1-z0)*K,c);
/** Tinted glass along one edge on dark-bronze mullions every .6 (as outside), leaving gaps (station-local, along x or z). */
function glassRun(out:{solid:Item[];tinted:Item[]},along:"x"|"z",at0:number,a0:number,a1:number,gaps:[number,number][]=[],y0=0,h=WALL){
 let a=a0;
 const piece=(p0:number,p1:number)=>{
  out.tinted.push(along==="x"?over(p0,p1,at0-.02,at0+.02,y0,y0+h,F.glass):over(at0-.02,at0+.02,p0,p1,y0,y0+h,F.glass));
  for(let m=Math.ceil(p0/.6-1e-6)*.6;m<=p1+1e-6;m+=.6)out.solid.push(along==="x"?at(ix(m),y0+h/2,iz(at0),.06,h,.08,F.frame):at(ix(at0),y0+h/2,iz(m),.08,h,.06,F.frame));
 };
 for(const [g0,g1] of [...gaps].sort((p,q)=>p[0]-q[0])){if(g0>a)piece(a,g0);a=Math.max(a,g1);}
 if(a1>a)piece(a,a1);
}
/** A lit glass door in a gap, with a bronze frame (station-local, on the edge `at0` along x or z). */
function door(out:{solid:Item[]},along:"x"|"z",at0:number,a0:number,a1:number,h:number){
 const m=(a0+a1)/2,w=(a1-a0)*K;
 if(along==="x"){out.solid.push(at(ix(m),h/2,iz(at0),w-.1,h,.04,F.glow));for(const a of [a0,a1])out.solid.push(at(ix(a),h/2,iz(at0),.1,h+.1,.14,F.bronze));out.solid.push(at(ix(m),h+.05,iz(at0),w+.2,.1,.14,F.bronze));}
 else{out.solid.push(at(ix(at0),h/2,iz(m),.04,h,w-.1,F.glow));for(const a of [a0,a1])out.solid.push(at(ix(at0),h/2,iz(a),.14,h+.1,.1,F.bronze));out.solid.push(at(ix(at0),h+.05,iz(m),.14,.1,w+.2,F.bronze));}
}
/** A glass lift shaft with bronze corners and a car, one level tall. */
function lift(out:{solid:Item[];tinted:Item[]},x:number,z:number,car:boolean){
 const s=.48*K;out.tinted.push(at(ix(x),WALL/2,iz(z),s,WALL,s,F.glass));
 for(const dx of [-1,1])for(const dz of [-1,1])out.solid.push(at(ix(x)+dx*s/2,WALL/2,iz(z)+dz*s/2,.08,WALL,.08,F.bronze));
 out.solid.push(at(ix(x),WALL+.06,iz(z),s+.12,.12,s+.12,F.ivory));
 if(car)out.solid.push(at(ix(x),.9,iz(z),s*.8,1.6,s*.8,F.underside));
}
/** Open stair steps from (z0, y0) to (z1, y1) across x0..x1 (station-local z; interior y), with bronze rails. */
function flight(list:Item[],x0:number,x1:number,z0:number,z1:number,y0:number,y1:number,n=12){
 for(let i=0;i<n;i++){const t=(i+.5)/n,z=z0+(z1-z0)*t,y=y0+(y1-y0)*t;list.push(at(ix((x0+x1)/2),y-.08,iz(z),(x1-x0)*K,.16,Math.abs(z1-z0)*K/n+.02,F.floor));}
 for(const x of [x0,x1])for(let i=0;i<n;i+=2){const t=(i+.5)/n;list.push(at(ix(x),y0+(y1-y0)*t+.5,iz(z0+(z1-z0)*t),.05,1,.05,F.bronze));}
}

/** One level of the station: 0 is the platform level (L1), 1 the concourse (L2). */
export function stationLevel(level:0|1):StationLevel{
 const out={solid:[] as Item[],glass:[] as Item[],tinted:[] as Item[],tall:[] as Item[],rings:[] as StationLevel["rings"],labels:[] as Label[],visitors:[] as [number,number][]};
 if(level===0){
  // The loop track, kept clear, with the train berthed at the platform (the map's train: white cars, a tinted window band, a gold line).
  out.solid.push(over(S.canopy.x0,S.canopy.x1,-.5,.5,-.3,0,F.underside));
  for(const z of [-.18,.18])out.solid.push(over(S.canopy.x0,S.canopy.x1,z-.03,z+.03,0,.08,F.frame));
  const floorY=interiorY(COMMUNITY.railRise+.1),topY=interiorY(TRAIN_ENVELOPE.top),hw=TRAIN_ENVELOPE.halfWidth-.05;
  for(let i=-1;i<=1;i++){const x=i*COMMUNITY.carriageSpacing,l=COMMUNITY.carriageLength/2;
   out.solid.push(over(x-l,x+l,-hw,hw,floorY,topY,F.train),over(x-l,x+l,hw-.01,hw+.01,(floorY+topY)/2-.05,(floorY+topY)/2+.04,F.bronze));
   out.tinted.push(over(x-l+.08,x+l-.08,-hw-.01,hw+.01,(floorY+topY)/2+.08,topY-.25,F.glass));}
  // The platform: warm stone with the tactile strip and gold edge line along the track.
  const p0=COMMUNITY.platformOffset-COMMUNITY.platformWidth/2,p1=COMMUNITY.platformOffset+COMMUNITY.platformWidth/2,py=interiorY(COMMUNITY.platformRise);
  out.solid.push(over(-COMMUNITY.platformLength/2,COMMUNITY.platformLength/2,p0,p1,-.3,py,F.floor),
   over(-COMMUNITY.platformLength/2,COMMUNITY.platformLength/2,p0+.06,p0+.16,py,py+.02,F.tactile),over(-COMMUNITY.platformLength/2,COMMUNITY.platformLength/2,p0,p0+.04,py,py+.03,F.bronze));
  for(const x of [-2.6,-.9,.9,2.6])out.solid.push(over(x-.3,x+.3,1.1,1.25,py,py+.45,F.seat),over(x-.3,x+.3,1.22,1.27,py+.45,py+.9,F.seat));
  // The canopy's columns, as outside: track side beyond the train's swing, land side behind the concourse.
  for(const x of S.columns.x)for(const z of [S.columns.trackZ,S.columns.landZ]){
   out.tall.push(at(ix(x),interiorY(canopyHeight(x,z))/2,iz(z),.32,interiorY(canopyHeight(x,z)),.32,F.ivory),at(ix(x),.15,iz(z),.45,.3,.45,F.bronze));}
  // The entrance hall under the concourse: warm-stone floor, tinted glass toward the park with the lit main door and the ramp's opening.
  out.solid.push(over(cc.x0,cc.x1,cc.z0,cc.z1,-.3,.02,F.floor));
  glassRun(out,"x",cc.z1,cc.x0,cc.x1,[[S.entrance.x0,S.entrance.x1],[S.ramp.x0,S.ramp.x1]]);
  glassRun(out,"z",cc.x0,cc.z0,cc.z1);glassRun(out,"z",cc.x1,cc.z0,cc.z1);
  door(out,"x",cc.z1,S.entrance.x0,S.entrance.x1,interiorY(S.entrance.door));
  // The step-free ramp from the park to the platform.
  for(let i=0;i<8;i++){const z=1.45+i*.55;out.solid.push(over(S.ramp.x0,S.ramp.x1,z,z+.55,-.3,py*(1-i/8)+.02,F.floor));}
  for(const x of [S.ramp.x0,S.ramp.x1])out.solid.push(over(x-.02,x+.02,1.45,5.9,.9,.95,F.bronze));
  // Wayfinding totems at the door, outside.
  for(const x of S.totems)out.solid.push(over(x-.12,x+.12,6.05,6.15,0,2.2,F.totem),over(x-.09,x+.09,6.15,6.17,1.1,1.9,F.glow),over(x-.13,x+.13,6.04,6.16,2.2,2.3,F.bronze));
  // Glass lifts (both start on this level) and the open stairs up to the concourse and from it down to the platform.
  lift(out,S.lifts[0].x,S.lifts[0].z,true);lift(out,S.lifts[1].x,S.lifts[1].z,true);
  flight(out.tall,S.stair.x0,S.stair.x1,S.stair.zFoot,S.stair.zHead,0,LEVEL);
  flight(out.tall,S.platformStair.x0,S.platformStair.x1,S.platformStair.zFoot,S.platformStair.zHead,py,LEVEL,8);
  flight(out.solid,S.stair.x0,S.stair.x1,S.stair.zFoot,S.stair.zFoot-(S.stair.zFoot-S.stair.zHead)*.35,0,LEVEL*.35,4);   // its first steps, in the level view
  out.labels.push(
   {name:"Platform A",sub:"Loop line · sheltered, step-free",p:[ix(-2.4),2.2,iz(.85)]},
   {name:"Train",sub:"Berthed at the platform · doors open while stopped",p:[0,2.6,iz(0)]},
   {name:"Entrance hall",sub:"From Financial Park · main door",p:[ix(-1.0),2.0,iz(4.4)]},
   {name:"Ramp",sub:"Park to platform, step-free",p:[ix(1.0),1.4,iz(3.6)]},
   {name:"Lift",sub:S.lifts[0].label,p:[ix(S.lifts[0].x),3.6,iz(S.lifts[0].z)]},
   {name:"Lift",sub:S.lifts[1].label,p:[ix(S.lifts[1].x),3.6,iz(S.lifts[1].z)]},
   {name:"Stairs",sub:"Up to the concourse",p:[ix((S.stair.x0+S.stair.x1)/2),1.6,iz(4.0)]});
  out.visitors.push([ix(-1.6),iz(1.0)],[ix(.4),iz(5.6)]);
  return {level,title:"Platform level (L1) · Sheltered platform",...out};
 }
 // L2: the concourse, warm-stone floor in tinted glass on dark-bronze mullions, the ivory soffit above.
 out.solid.push(over(cc.x0,cc.x1,cc.z0,cc.z1,-.3,.02,F.floor));
 const b=S.bridge;
 const wb=S.westBridge;
 glassRun(out,"x",cc.z0,cc.x0,cc.x1);glassRun(out,"x",cc.z1,cc.x0,cc.x1);glassRun(out,"z",cc.x0,cc.z0,cc.z1,[[wb.z-b.halfWidth,wb.z+b.halfWidth]]);
 glassRun(out,"z",cc.x1,cc.z0,cc.z1,[[b.z-b.halfWidth,b.z+b.halfWidth]]);
 // Information point under a ring light.
 out.solid.push(over(-.45,.45,3.55,3.85,0,.9,F.oak),over(-.47,.47,3.53,3.87,.9,.96,F.bronze),over(-.42,.42,3.56,3.84,.96,1.0,F.glow));
 out.rings.push({p:[0,WALL-.3,iz(3.7)],r:1.4});
 // Waiting lounge: sofas with backs and two low tables, a planter between them.
 for(const [x0,x1] of [[-1.6,-.4],[.4,1.6]] as const){out.solid.push(over(x0,x1,4.6,4.95,0,.45,F.seat),over(x0,x1,4.9,5.0,.45,1.0,F.seat),over(x0+.25,x1-.25,4.25,4.45,0,.4,F.oak));}
 out.solid.push(over(-.17,.17,4.7,5.04,0,.5,F.stone),over(-.13,.13,4.74,5.0,.5,1.25,F.green));
 for(const [x,z] of [[-3.05,3.95],[3.05,2.6]] as const)out.solid.push(over(x-.17,x+.17,z-.17,z+.17,0,.5,F.stone),over(x-.13,x+.13,z-.13,z+.13,.5,1.25,F.green));
 // Ticket machines either side of the way down to the platforms.
 for(const x of [-1.2,1.2])out.solid.push(over(x-.18,x+.18,2.45,2.6,0,1.4,F.totem),over(x-.15,x+.15,2.6,2.62,.6,1.25,F.glow));
 // Retail kiosk (east, by the bridge) and the restrooms block (south-east corner).
 out.solid.push(over(1.8,2.6,2.5,2.95,0,.9,F.oak),over(1.75,2.65,2.45,3.0,1.9,2.0,F.bronze),over(1.9,2.5,2.5,2.52,1.2,1.75,F.glow));
 out.solid.push(over(2.7,3.35,4.35,5.25,0,WALL,F.underside));for(const z of [4.55,5.0])out.solid.push(over(2.68,2.7,z-.12,z+.12,0,1.8,F.oak));
 // Lifts (their landings) and the stair openings with bronze balustrades.
 lift(out,S.lifts[0].x,S.lifts[0].z,false);lift(out,S.lifts[1].x,S.lifts[1].z,false);
 out.solid.push(over(S.stair.x0,S.stair.x1,S.stair.zHead,S.stair.zFoot,-.3,0,F.underside),over(S.platformStair.x0,S.platformStair.x1,S.platformStair.zHead,cc.z0+.25,-.3,0,F.underside));
 for(const x of [S.stair.x0-.03,S.stair.x1+.03])out.solid.push(over(x-.02,x+.02,S.stair.zHead,S.stair.zFoot,0,1.0,F.bronze));
 // Wayfinding signs hung from the soffit: dark green with a lit face.
 const signs:[string,string,number,number][]=[["Platforms A/B","Stairs and lift down",-1.1,2.45],["Ticketing","Machines and help",1.2,2.95],["Business Operations Center (Bridge)","East door →",3.0,3.7],["AI Engineering Center (Bridge)","← West door",-3.0,3.0],["Exit to Financial Park","Down to the entrance hall",-2.25,5.0]];
 for(const [,,x,z] of signs)out.solid.push(over(x-.45,x+.45,z-.03,z+.03,WALL-.9,WALL-.55,F.totem),over(x-.4,x+.4,z+.03,z+.04,WALL-.85,WALL-.6,F.glow),over(x-.01,x+.01,z-.01,z+.01,WALL-.55,WALL,F.bronze));
 // The enclosed bridges, as outside: warm-stone deck, ivory upstands, tinted glass, the ivory roof slab with a bronze
 // fascia, and the stone portal with a bronze frame and lit doors in the concourse wall. East: to Business Operations
 // Center. West (Nov 25): to Atlas AI Engineering Center.
 const run=2.2,up=interiorY(cc.floor+.16)-LEVEL,wall=interiorY(cc.floor+b.wall)-LEVEL;
 const stub=(wx:number,dir:1|-1,z:number)=>{const a0=Math.min(wx,wx+dir*run),a1=Math.max(wx,wx+dir*run);
  out.solid.push(over(a0,a1,z-b.halfWidth-.04,z+b.halfWidth+.04,-.3,0,F.floor));
  for(const s of [-1,1]){out.solid.push(over(a0,a1,z+s*b.halfWidth-.04,z+s*b.halfWidth+.04,0,up,F.ivory));out.tinted.push(over(a0,a1,z+s*b.halfWidth-.02,z+s*b.halfWidth+.02,up,wall,F.glass));
   for(let d=.35;d<run;d+=.55)out.solid.push(over(wx+dir*d-.02,wx+dir*d+.02,z+s*b.halfWidth-.03,z+s*b.halfWidth+.03,up,wall,F.frame));
   out.solid.push(over(a0,a1,z+s*(b.halfWidth+.055)-.015,z+s*(b.halfWidth+.055)+.015,wall-.05,wall+.25,F.bronze));}
  out.solid.push(over(a0,a1,z-b.halfWidth-.07,z+b.halfWidth+.07,wall,wall+.25,F.ivory));
  const p0=Math.min(wx-dir*.05,wx+dir*.2),p1=Math.max(wx-dir*.05,wx+dir*.2);
  for(const zz of [z-b.halfWidth-.1,z+b.halfWidth+.1])out.solid.push(over(p0,p1,zz-.06,zz+.06,0,wall+.35,F.stone));
  out.solid.push(over(p0,p1,z-b.halfWidth-.16,z+b.halfWidth+.16,wall+.35,wall+.65,F.stone));
  door(out,"z",wx,z-b.halfWidth,z+b.halfWidth,wall);};
 stub(cc.x1,1,b.z);stub(cc.x0,-1,wb.z);
 out.labels.push(
  {name:"Concourse",sub:"Ticketing · information · waiting",p:[ix(-2.4),2.6,iz(3.4)]},
  {name:"Information",sub:"Help and wayfinding, under the ring light",p:[0,1.6,iz(3.7)]},
  {name:"Waiting lounge",sub:"Seats facing the park",p:[0,1.4,iz(4.6)]},
  {name:"Retail kiosk",sub:"Coffee and essentials",p:[ix(2.2),2.3,iz(2.7)]},
  {name:"Restrooms",sub:"Accessible",p:[ix(3.0),2.4,iz(4.8)]},
  {name:"To platforms",sub:"Stairs and lift down to Platform A",p:[ix(-1.1),1.8,iz(2.4)]},
  ...signs.map(([name,sub,x,z]):Label=>({name:`Sign · ${name}`,sub,p:[ix(x),WALL-.3,iz(z)]})),
  {name:"Bridge to Business Operations Center",sub:"Walk through to its west wing, Floor 2 →",p:[ix(cc.x1+1.2),2.4,iz(b.z)],goto:CENTER_OFFICE_ID,gotoFloor:2},
  {name:"Bridge to AI Engineering Center",sub:"← Walk through to its Collaboration Floors",p:[ix(cc.x0-1.2),2.4,iz(wb.z)],goto:AIENG_OFFICE_LITERAL,gotoFloor:1});
 out.visitors.push([ix(-1.8),iz(3.4)],[ix(2.0),iz(4.0)]);
 return {level,title:"Concourse (L2) · Ticketing and waiting",...out};
}
export const STATION_LEVELS=[0,1] as const;

/**
 * The canopy over the station, in interior units for the All levels stack: the map's own surface (canopyHeight) on the
 * same plan, the skylight band in glass, and bronze ribs along it.
 */
export function interiorCanopy(nx=32,nz=13){
 const c=S.canopy,positions:number[]=[],indices:number[]=[],skylight:number[]=[],ribs:Item[]=[];
 for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){const x=c.x0+(c.x1-c.x0)*i/nx,z=c.z0+(c.z1-c.z0)*j/nz;positions.push(ix(x),interiorY(canopyHeight(x,z)),iz(z));}
 for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const a=j*(nx+1)+i,b=a+1,d=a+nx+1,e=d+1,xm=c.x0+(c.x1-c.x0)*(i+.5)/nx,zm=c.z0+(c.z1-c.z0)*(j+.5)/nz;
  (zm>c.skyZ0&&zm<c.skyZ1&&Math.abs(xm)<c.skyX?skylight:indices).push(a,d,b,b,d,e);}
 for(const z of [c.z0,c.z1,...c.ribs])for(let i=0;i<16;i++){const x0=c.x0+(c.x1-c.x0)*i/16,x1=c.x0+(c.x1-c.x0)*(i+1)/16,y=interiorY((canopyHeight(x0,z)+canopyHeight(x1,z))/2)+.09;ribs.push(at(ix((x0+x1)/2),y,iz(z),(x1-x0)*K+.05,.1,.12,F.bronze));}
 return {positions,indices,skylight,ribs};
}
