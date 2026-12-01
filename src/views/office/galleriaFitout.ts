import type {Pt} from '../map3d/roads';
import {ATLAS_STYLE as A} from '../map3d/atlasStyle';
import {GALLERIA,GALLERIA_BASEMENT,GALLERIA_DOOR,GALLERIA_NOTCH,GALLERIA_UNITS,insidePoly,slabOutline,type GalleriaKind,type GalleriaUnit} from '../map3d/galleriaPlan';
import {CC_DESK_ROOMS,ccDesks} from './commandCenterInteriorPlan';
import {CC_STYLE} from '../../realism/designSystem';

/**
 * The Galleria's fit-out (moved from GalleriaInterior.tsx on Nov 29 so the map's Inside cutaway draws the very same
 * pieces): interior units and heights, shop furniture, walls and shopfronts, escalators and the stair.
 */
export const GALLERIA_IN={k:.42,heights:[3,4,3.6,3.2] as readonly number[]} as const;
/** Floor base heights: basement below the ground, then each storey stacked. */
export const BASE=[-GALLERIA_IN.heights[0],0,GALLERIA_IN.heights[1],GALLERIA_IN.heights[1]+GALLERIA_IN.heights[2]];
/** Plan metres to interior x/z: same turn as the map, so the entrance notch faces +x. */
export const toIn=([px,py]:Pt):Pt=>[-(px-40)*GALLERIA_IN.k,(py-30)*GALLERIA_IN.k];
export const ACCENT:Record<GalleriaKind,string>={shop:'#c9a35a',food:'#b8735a',market:'#4f7a52',service:'#a9b4a0',lobby:'#d0ad69',play:'#d98f6b',office:'#294237',parking:'#7d8682'};
export const FINISH:Record<GalleriaKind,string>={shop:'#d9c19a',food:'#efe6d6',market:'#e8e4da',service:'#d7d9d2',lobby:'#e6d6b4',play:'#c9dcc0',office:'#8aa08e',parking:'#6a706d'};

/** Plate (floor slab outline, plan metres) for a floor: basement box, ground, Floor 1, Floor 2. */
export const plateOf=(floor:number)=>floor===0?GALLERIA_BASEMENT:slabOutline(floor-1);
export const centroid=(p:Pt[]):Pt=>[p.reduce((a,q)=>a+q[0],0)/p.length,p.reduce((a,q)=>a+q[1],0)/p.length];
export const COLUMN_IN=toIn(GALLERIA.column);

export interface B {p:[number,number,number];s:[number,number,number];c:string;r?:number}
/** All of a floor's furniture boxes in one instanced mesh, so a floor stays a handful of draws. */
/** A wall box along a→b with its base at y. */
export const seg=(a:Pt,b:Pt,y:number,h:number,t:number,c:string):B=>({p:[(a[0]+b[0])/2,y,(a[1]+b[1])/2],s:[Math.hypot(b[0]-a[0],b[1]-a[1])+.02,h,t],c,r:-Math.atan2(b[1]-a[1],b[0]-a[0])});

/**
 * What stands in one unit, all as boxes: racks and a counter in a shop, tables in the food court,
 * long aisles and checkouts in the supermarket, desks in the management suite, play blocks, arcade
 * cabinets, and parked cars between the basement columns.
 */
/** Colours of the rooms drawn from their realistic layout (realism/roomLayouts.ts): walnut walls (now the Blender kit's partition_low, kept for the map), bronze, graphite columns, stone floor. */
// From the design system (designSystem.ts), so the cutaway's walnut, graphite and brass are the building's own (Nov 30 audit).
export const REAL_ROOM_WALL=CC_STYLE.walnut,REAL_ROOM_COLUMN=CC_STYLE.graphite,REAL_ROOM_FRONT=CC_STYLE.brass,REAL_ROOM_FLOOR=CC_STYLE.graphiteLight;
export function fitout(u:GalleriaUnit,y:number,near:boolean,realRooms:readonly string[]=[]):B[]{
 const real=realRooms.includes(u.id);
 const poly=u.poly.map(toIn),out:B[]=[];
 const xs=poly.map(p=>p[0]),zs=poly.map(p=>p[1]),x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs);
 const inside=(x:number,z:number,pad=.5)=>[[0,0],[pad,0],[-pad,0],[0,pad],[0,-pad]].every(([dx,dz])=>insidePoly(poly,[x+dx,z+dz]));
 // Walls: every edge but the one facing the atrium, which is the glazed shopfront.
 const [cx,cz]=COLUMN_IN;let front=0,best=Infinity;
 poly.forEach((a,i)=>{const b=poly[(i+1)%poly.length],d=Math.hypot((a[0]+b[0])/2-cx,(a[1]+b[1])/2-cz);if(d<best){best=d;front=i;}});
 const wall=near?.9:2.8;
 // The lobby stays open on the two sides that meet the entrance notch, so the front door leads straight in (lobbyDoor).
 const [nx,nz]=toIn(GALLERIA_NOTCH),atNotch=(p:Pt)=>Math.hypot(p[0]-nx,p[1]-nz)<1e-6;
 // A realistic room's walls, glass front and door are the Blender kit's (realism/ccArchitecture.ts, drawn by CutawayRooms).
 if(u.kind!=='parking'&&!real)poly.forEach((a,i)=>{const b=poly[(i+1)%poly.length];if(u.kind==='lobby'&&(atNotch(a)||atNotch(b)))return;if(i===front){out.push(seg(a,b,y,.06,.08,ACCENT[u.kind]),seg(a,b,y+2.6,.3,.1,ACCENT[u.kind]));}else out.push(seg(a,b,y,wall,.12,'#f7f7f0'));});
 const grid=(step:number,each:(x:number,z:number,i:number)=>void,pad=.6)=>{let i=0;for(let x=x0+step/2;x<x1;x+=step)for(let z=z0+step/2;z<z1;z+=step)if(inside(x,z,pad))each(x,z,i++);};
 // Nov 29: Atlas Command Center's desk rooms get one desk and screen per seat (commandCenterInteriorPlan.ts), where its agents sit.
 const deskRoom=CC_DESK_ROOMS.findIndex(r=>r.unit===u.id);
 // A room with a realistic layout gets its real furniture from the cutaway (CutawayRooms.tsx), not boxes.
 // Mission Control's desks face the operations wall on the atrium side (+x), as in the realistic room (realism/missionControlPlan.ts).
 if(!real&&deskRoom>=0){const facing=deskRoom===0;for(const at of ccDesks(deskRoom)){const [x,z]=toIn(at);out.push(facing?{p:[x,y,z],s:[.6,.75,1.1],c:'#b28c56'}:{p:[x,y,z],s:[1.1,.75,.6],c:'#b28c56'},facing?{p:[x+.12,y+.75,z],s:[.04,.32,.5],c:'#18372b'}:{p:[x,y+.75,z-.12],s:[.5,.32,.04],c:'#18372b'});}}
 // Car parks: bay lines always; box cars unless the realistic layout parks the Blender sedan there (parkingBays).
 if(u.kind==='parking'){const {lines,cars}=parkingBays(u);for(const [x,z] of lines)out.push({p:[x,y,z],s:[.04,.01,2],c:'#f3efe4'});if(!real)for(const [x,z] of cars)out.push({p:[x,y,z],s:[.8,.55,1.7],c:['#b7c2c7','#2f3a45','#e8e4da','#8c3b34'][Math.abs(Math.round(x-.57+z))%4]},{p:[x,y+.55,z],s:[.7,.35,.9],c:'#26323a'});}
 else if(!real)switch(u.kind){
  case 'market':
   // Shelving aisles run north-south, checkouts line the shopfront.
   for(let x=x0+1.2;x<x1-.8;x+=1.5)for(let z=z0+1;z<z1-1;z+=.5)if(inside(x,z,.7))out.push({p:[x,y,z],s:[.5,1.5,.52],c:(Math.floor(z*2)%3===0)?'#e9e3d3':'#c9a35a'});
   grid(3.2,(x,z,i)=>{if(i%5===0)out.push({p:[x,y,z],s:[.9,.9,.6],c:'#294237'});},1.4);
   break;
  case 'food':grid(1.6,(x,z)=>{out.push({p:[x,y,z],s:[.8,.74,.8],c:'#f3eadb'});for(const d of [-.6,.6])out.push({p:[x+d,y,z],s:[.34,.46,.34],c:'#b8735a'});});break;
  case 'shop':grid(1.4,(x,z,i)=>out.push(i%3===0?{p:[x,y,z],s:[1.1,.95,.5],c:ACCENT.shop}:{p:[x,y,z],s:[.9,1.6,.3],c:'#e6dccb'}));break;
  case 'office':grid(1.5,(x,z,i)=>{out.push({p:[x,y,z],s:[1.1,.75,.6],c:'#b28c56'},{p:[x,y+.75,z-.12],s:[.5,.32,.04],c:'#18372b'});if(i%6===5)out.push({p:[x+.75,y,z],s:[.06,2.4,1.4],c:'#d4e9e6'});});break;
  case 'play':grid(1.3,(x,z,i)=>out.push(u.id.endsWith('arcade')?{p:[x,y,z],s:[.6,1.6,.55],c:['#294237','#4f7a52','#8c3b34'][i%3]}:{p:[x,y,z],s:[.9,.3+.25*(i%3),.9],c:['#e7b7c0','#d0ad69','#86b958','#7fa3a0'][i%4]}));break;
  case 'lobby':{const [lx,lz]=clearOfWalk(centroid(poly));out.push({p:[lx,y,lz],s:[2,1,.8],c:'#f3eadb'},{p:[lx,y+1,lz],s:[2.1,.06,.9],c:'#c9a35a'});break;}
  case 'service':grid(1.8,(x,z)=>out.push({p:[x,y,z],s:[1.2,2,.6],c:'#c9cfc6'}));break;
 }
 // Columns on the reference's 10 m grid that fall inside this unit.
 for(let px=10;px<80;px+=10)for(let py=10;py<60;py+=10){const [x,z]=toIn([px,py]);if(insidePoly(poly,[x,z])&&u.kind!=='market')out.push({p:[x,y,z],s:[.45,BASE[1]-BASE[0]-.3,.45],c:A.stone,...(real?{c:REAL_ROOM_COLUMN}:{})});}
 return out;
}

/**
 * A car park's bays (interior x/z): a white line at each bay, and where a car is parked, its centre. The box cutaway and
 * the realistic one (roomLayouts.ts parkingLayout, the Blender sedan) both read this, so the cars stand in the same bays.
 */
export function parkingBays(u:GalleriaUnit):{lines:Pt[];cars:Pt[]}{
 const poly=u.poly.map(toIn),xs=poly.map(p=>p[0]),zs=poly.map(p=>p[1]),x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs);
 const inside=(x:number,z:number,pad:number)=>[[0,0],[pad,0],[-pad,0],[0,pad],[0,-pad]].every(([dx,dz])=>insidePoly(poly,[x+dx,z+dz]));
 const lines:Pt[]=[],cars:Pt[]=[];
 for(let x=x0+1;x<x1-.6;x+=1.15)for(const z of [z0+1.4,z1-1.4,(z0+z1)/2-1.4,(z0+z1)/2+1.4])if(inside(x,z,.3)){lines.push([x,z]);if(Math.round(x*3+z)%3!==0)cars.push([x+.57,z]);}
 return {lines,cars};
}

/** Basement finishes with Command Center realism: sealed concrete, as the reference's car parks. */
/** The atrium balustrade's walnut handrail and bronze shoe with realism, as the Strategy Center's walnut and bronze. */
// Walnut handrail and a brass shoe, the design system's (Nov 30 audit: they were near-misses of walnut and brass).
export const ATRIUM_HANDRAIL=CC_STYLE.walnut,ATRIUM_SHOE=CC_STYLE.brass;
export const BASEMENT_CONCRETE='#7b7d7a',BASEMENT_COLUMN='#a3a39c',BASEMENT_BAY='#6f726f',BASEMENT_SIGN='#1f3a2e',BASEMENT_LIGHT='#fff4dc',BASEMENT_STOP='#d9b44a',BASEMENT_EXIT='#3fae6a';
/**
 * Command Center realism's basement (Nov 30): forest-green wayfinding bands with a brass edge on every column of the
 * 10 m grid, yellow wheel stops at the bay ends, linear lights over the drive aisles and green exit signs at the lift
 * core and the stair. Only boxes, so it stays inside the floor's one instanced draw.
 */
export function basementDetail(y:number):B[]{
 const out:B[]=[],[bx0,bz0]=toIn([0,0]),[bx1,bz1]=toIn([80,60]),x0=Math.min(bx0,bx1),x1=Math.max(bx0,bx1),z0=Math.min(bz0,bz1),z1=Math.max(bz0,bz1);
 const h=GALLERIA_IN.heights[0];
 for(let px=10;px<80;px+=10)for(let py=10;py<60;py+=10){const [x,z]=toIn([px,py]);out.push({p:[x,y+1.45,z],s:[.5,.3,.5],c:BASEMENT_SIGN},{p:[x,y+1.75,z],s:[.51,.03,.51],c:'#b08d57'});}
 // Wheel stops at both ends of each parking unit's bay rows (the same rows fitout's bay lines use).
 for(const u of GALLERIA_UNITS)if(u.floor===0&&u.kind==='parking'){const poly=u.poly.map(toIn),xs=poly.map(p=>p[0]),zs=poly.map(p=>p[1]),ux0=Math.min(...xs),ux1=Math.max(...xs),uz0=Math.min(...zs),uz1=Math.max(...zs);
  for(let x=ux0+1.57;x<ux1-.6;x+=1.15)for(const z of [uz0+.6,uz1-.6])if(insidePoly(poly,[x,z]))out.push({p:[x,y,z],s:[.6,.06,.08],c:BASEMENT_STOP});
  // Linear lights over the drive aisle down the middle of the unit.
  for(let x=ux0+1;x<ux1-.5;x+=2.3)out.push({p:[x,y+h-.12,(uz0+uz1)/2],s:[1.2,.04,.08],c:BASEMENT_LIGHT});}
 // Exit signs at the lift core and the stair foot.
 const [lx,lz]=toIn([50,52]);out.push({p:[lx-1.05,y+2.2,lz],s:[.06,.18,.5],c:BASEMENT_EXIT});
 out.push({p:[(x0+x1)/2,y+h-.3,z1-.2],s:[.6,.18,.04],c:BASEMENT_EXIT},{p:[(x0+x1)/2,y+h-.3,z0+.2],s:[.6,.18,.04],c:BASEMENT_EXIT});
 return out;
}

export type P3=[number,number,number];
/** One flight between floors: up and down escalators in a pair across the atrium, and a stair from the basement. */
export interface GalleriaRun {from:number;kind:'up'|'down'|'stair';foot:P3;top:P3}
/**
 * The flights that start on `floor` (Khaneil, 2026-11-08): each shopping floor pair has an up and a down escalator side by
 * side, crossing the atrium at 30°, and the basement has a stair beside the lift core up to the ground floor.
 */
export function galleriaRuns(floor:number):GalleriaRun[]{
 const [x,z]=COLUMN_IN,y=BASE[floor];
 if(floor===0){const [lx]=toIn([50,52]),rise=GALLERIA_IN.heights[0],run=rise/Math.tan(Math.PI*.2);// Halfway between two rows of the 10 m column grid, so no column stands in the flight.
  const sz=toIn([0,45])[1];return [{from:0,kind:'stair',foot:[lx+1.2,y,sz],top:[lx+1.2+run,y+rise,sz]}];}
 if(floor>2)return [];
 const rise=GALLERIA_IN.heights[floor],run=rise/Math.tan(Math.PI/6),dir=floor%2?1:-1,side=floor%2?1:-1,ez=z+side*2.6,dz=ez-side*1.25;
 return [{from:floor,kind:'up',foot:[x-dir*run/2,y,ez],top:[x+dir*run/2,y+rise,ez]},{from:floor,kind:'down',foot:[x-dir*run/2,y,dz],top:[x+dir*run/2,y+rise,dz]}];
}
/** The stair core in the Strategy Center's language with Command Center realism: limestone treads, walnut stringers, brass rails. */
export const STAIR_REAL={tread:['#cdbfa6','#d8ccb4'],stringer:CC_STYLE.walnut,rail:CC_STYLE.brass,core:'#cdbfa6'} as const;   // treads and core: the kit's limestone
/** A flight as boxes: treads climbing from foot to top, glass sides and warm handrails on escalators, solid stringers on the stair. */
export function runBoxes(r:GalleriaRun,real=false):B[]{
 const out:B[]=[],n=r.kind==='stair'?16:12,[fx,fy,fz]=r.foot,[tx,ty,tz]=r.top,run=Math.hypot(tx-fx,tz-fz),yaw=-Math.atan2(tz-fz,tx-fx);
 for(let i=0;i<n;i++){const t=(i+.5)/n,sx=fx+(tx-fx)*t,sz=fz+(tz-fz)*t,sy=fy+(ty-fy)*t;
  out.push({p:[sx,sy-.25,sz],s:[run/n+.02,.25,1],c:r.kind==='stair'?(real?STAIR_REAL.tread[i%2]:i%2?'#cfc8b8':'#d9d3c4'):(i%2?'#4a4f4c':'#555b57'),r:yaw});
  for(const k of [-.55,.55]){const ox=Math.sin(yaw)*k,oz=Math.cos(yaw)*k;
   if(r.kind==='stair')out.push({p:[sx+ox,sy-.3,sz+oz],s:[run/n+.02,.4,.06],c:real?STAIR_REAL.stringer:'#8e958f',r:yaw},{p:[sx+ox,sy+.85,sz+oz],s:[run/n+.02,.05,.05],c:real?STAIR_REAL.rail:'#3b4744',r:yaw});
   else out.push({p:[sx+ox,sy,sz+oz],s:[run/n+.02,.9,.04],c:A.glassTop,r:yaw},{p:[sx+ox,sy+.9,sz+oz],s:[run/n+.02,.06,.08],c:real?STAIR_REAL.rail:r.kind==='up'?'#c9a35a':'#8c6a52',r:yaw});}
 }
 return out;
}

/** Moves a lobby piece off the door's walkway (GALLERIA_DOOR), keeping it on the same side, so the way in stays clear. */
function clearOfWalk([px,pz]:[number,number],gap=1.6):[number,number]{
 const [dx,dz]=toIn(GALLERIA_DOOR.at),[tx,tz]=toIn(GALLERIA_DOOR.walkTo),vx=tx-dx,vz=tz-dz,L=Math.hypot(vx,vz);
 const t=Math.max(0,Math.min(1,((px-dx)*vx+(pz-dz)*vz)/(L*L))),cx=dx+vx*t,cz=dz+vz*t,ox=px-cx,oz=pz-cz,d=Math.hypot(ox,oz);
 if(d>=gap)return [px,pz];
 const nx=d>1e-6?ox/d:-vz/L,nz=d>1e-6?oz/d:vx/L;
 return [cx+nx*gap,cz+nz*gap];
}

/**
 * The Command Center lobby's front door and walkway, inside (GALLERIA_DOOR; Khaneil, 2026-11-29): a bronze-framed
 * double glass door in the ground-floor glass at the V-notch, a door mat, and a stone walkway with bronze edges from
 * the door in through the lobby to the atrium. Ground floor only; the map's exterior is unchanged.
 */
export function lobbyDoor(y:number):B[]{
 const D=GALLERIA_DOOR,K=D.colors,k=GALLERIA_IN.k,[dx,dz]=toIn(D.at),[tx,tz]=toIn(D.walkTo),half=D.width/2*k,out:B[]=[];
 // Door: the glass runs along plan y here, which is interior z, so the frame posts stand either side in z.
 for(const side of [-1,1])out.push({p:[dx,y,dz+side*(half+D.frame/2)],s:[D.frame*1.6,D.height,D.frame],c:K.frame},{p:[dx,y,dz+side*half/2],s:[.04,D.height-.1,half-.06],c:K.glass});
 out.push({p:[dx,y+D.height,dz],s:[D.frame*1.6,D.frame,2*half+2*D.frame],c:K.frame});
 // Walkway from the door (just inside it) to the atrium, with a mat at the door.
 const len=Math.hypot(tx-dx,tz-dz),yaw=-Math.atan2(tz-dz,tx-dx),ww=D.walkWidth*k,mx=(dx+tx)/2,mz=(dz+tz)/2;
 out.push({p:[mx,y,mz],s:[len,.025,ww],c:K.walk,r:yaw});
 for(const side of [-1,1]){const ox=Math.sin(yaw)*side*(ww/2),oz=Math.cos(yaw)*side*(ww/2);out.push({p:[mx+ox,y,mz+oz],s:[len,.04,.06],c:K.edge,r:yaw});}
 const ux=(tx-dx)/len,uz=(tz-dz)/len;out.push({p:[dx+ux*.55,y+.025,dz+uz*.55],s:[.7,.012,ww*.8],c:K.mat,r:yaw});
 return out;
}
