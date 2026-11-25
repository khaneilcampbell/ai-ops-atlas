import type {Inst} from './models';
import {COMMUNITY as C,TRAIN_ENVELOPE} from './hillsCommunityPlan';
import {stationPoint,type RailStop} from './perimeterRailPlan';
import type {BusinessHqPlan} from './businessHqPlan';
import {BOH_MODEL} from './businessHqPlan';
import {BOH_FINISH} from './bohFinish';

/**
 * Business District Rail Station (Khaneil, 2026-11-25, "Atlas Business District Rail Station" blueprint): the
 * Financial District stop on the perimeter railway, upgraded in place into a two-level station in the Business
 * District's language: a sweeping ivory canopy over a sheltered platform level (L1, the existing ground-level
 * platform and step-free ramp, unchanged so the train and its boarding path are too) and an upper glass concourse
 * (L2) on the land side, with lifts, a visible stair, waiting seats, an information point and wayfinding totems,
 * and an enclosed elevated bridge from the concourse to Business Operations Center's west (Investment Operations)
 * wing at its Floor 2. Nothing crosses the tracks at grade.
 *
 * Station-local frame, as the rest of the station (perimeterRailPlan stationPoint): x along the track, z inland
 * (the track at z = 0, the platform at z = .85), y above the terrace top. Everything is boxes on the shared
 * instanced geometry plus one canopy surface (BusinessStation.tsx).
 */
export const BUSINESS_STATION_KEY='service:financial-station';
export const BUSINESS_STATION_NAME='Business District Rail Station';
export const BUSINESS_STATION={
 /**
  * The glass arched hall (Khaneil, 2026-11-25 waterfront render): a barrel vault over the platform and concourse,
  * its axis along the track. Plan extent (local x, z); `spring` is the height of both long eaves and `rise` the
  * vault's rise above them (canopyHeight); `band` is the ivory cornice strip along each eave, glass everywhere else;
  * `bays` transverse bronze arch ribs; `arch` the grand arched entrance on the park side, centred on the door and
  * ramp, springing from the two land-side columns.
  */
 canopy:{x0:-4.6,x1:4.6,z0:-.75,z1:5.85,base:3.1,spring:3.1,rise:1.45,band:.45,bays:10,fascia:.08,arch:{half:1.95,z:5.75}},
 /** Upper concourse (L2): plan extent and floor/ceiling heights. Its floor is Business Operations Center's Floor 2. */
 concourse:{x0:-3.4,x1:3.4,z0:2.3,z1:5.3,floor:2*.7,ceiling:2*.7+1.45},
 /** Ground-floor entrance hall under the concourse: the main door faces the park; the step-free ramp passes through. */
 entrance:{x0:-1.7,x1:-.3,door:.75},
 ramp:{x0:.42,x1:1.58},
 /** Glass lifts: street to concourse, and concourse to platform. */
 lifts:[{x:-3.0,z:4.6,from:0,label:'Street to concourse'},{x:2.95,z:1.85,from:C.platformRise,label:'Concourse to platform'}],
 /** Stair from the entrance hall up to the concourse (x0, x1, z at the foot, z at the head). */
 stair:{x0:-2.55,x1:-1.95,zFoot:5.05,zHead:2.75},
 /** Stair from the concourse down to the platform's land edge. */
 platformStair:{x0:-1.4,x1:-.8,zHead:2.35,zFoot:1.45},
 /** Columns carrying the canopy: track side beyond the train's swing, land side behind the concourse. */
 columns:{x:[-4.15,-1.95,1.95,4.15],trackZ:-.72,landZ:5.62},
 totems:[-.35,2.35],
 /** The bridge leaves the concourse's east wall at this z and runs straight east to the Center's west wing. */
 bridge:{z:3.7,halfWidth:.4,wall:.62,pierEvery:2.3},
 /** The station's finishes, shared by the map and the interior (stationInteriorPlan): change them here, both follow. */
 colors:{ivory:'#f2ede1',underside:'#e4dccb',stone:BOH_FINISH.stone,floor:'#d6c6a6',bronze:BOH_FINISH.champagne,frame:BOH_FINISH.mullion,glass:'#7f948c',vault:'#d4e4de',tactile:'#d9b44a',train:'#f4f2ec',
  totem:'#1f3a30',glow:'#ffe2a8',oak:'#c49a6c',green:'#4f8a3c',seat:'#d9d1bf'},
} as const;

/** The vault's height at a local point: a circular segment across the hall, the same all along it. */
export function canopyHeight(_x:number,z:number){
 const c=BUSINESS_STATION.canopy,half=(c.z1-c.z0)/2,zc=(c.z0+c.z1)/2,R=(half*half+c.rise*c.rise)/(2*c.rise);
 return c.spring-(R-c.rise)+Math.sqrt(Math.max(0,R*R-(z-zc)**2));
}
/** Glass or ivory: the vault is glass except an ivory cornice band along each eave. */
export function canopyIsGlass(_x:number,z:number){const c=BUSINESS_STATION.canopy;return z>c.z0+c.band&&z<c.z1-c.band;}

/** A straight piece of the hall's frame between two local points (x, y above the terrace, z), w wide and t thick. */
export interface FrameSeg{a:[number,number,number];b:[number,number,number];w:number;t:number;c:string;glass?:boolean}
/**
 * The hall's frame, shared by the map and the interior (stationInteriorPlan): bronze arch ribs across the vault,
 * bronze purlins along it, glass gable ends above the spring line (clear of the train) with bronze mullions, and the
 * grand arched entrance in ivory stone on the park side.
 */
export function stationFrame():FrameSeg[]{
 const S=BUSINESS_STATION,c=S.canopy,K=S.colors,out:FrameSeg[]=[],h=(z:number)=>canopyHeight(0,z),n=12,zs=(i:number)=>c.z0+(c.z1-c.z0)*i/n;
 for(let k=0;k<=c.bays;k++){const x=c.x0+(c.x1-c.x0)*k/c.bays;for(let i=0;i<n;i++)out.push({a:[x,h(zs(i))+.03,zs(i)],b:[x,h(zs(i+1))+.03,zs(i+1)],w:.06,t:.07,c:K.bronze});}
 for(const z of [c.z0,c.z0+c.band,(c.z0+c.z1)/2,c.z1-c.band,c.z1]){const edge=z===c.z0||z===c.z1;out.push({a:[c.x0,h(z)+(edge?-c.fascia:.03),z],b:[c.x1,h(z)+(edge?-c.fascia:.03),z],w:.07,t:edge?c.fascia+.02:.05,c:K.bronze});}
 for(const x of [c.x0,c.x1])for(let i=0;i<n;i++){const z0=zs(i),z1=zs(i+1),top=Math.min(h(z0),h(z1));
  if(top-c.spring>.04)out.push({a:[x,c.spring,(z0+z1)/2],b:[x,top,(z0+z1)/2],w:.03,t:z1-z0,c:K.glass,glass:true});
  if(i>0)out.push({a:[x,c.spring-.02,z0],b:[x,h(z0)+.02,z0],w:.045,t:.045,c:K.bronze});}
 // Grand arched entrance: ivory piers rising to a semicircular arch whose crown meets the vault's park-side eave.
 const A=c.arch,y0=h(A.z)-A.half-.02,m=14;
 for(const side of [-1,1])out.push({a:[side*A.half,0,A.z],b:[side*A.half,y0,A.z],w:.24,t:.24,c:K.ivory});
 for(let i=0;i<m;i++){const t0=Math.PI*i/m,t1=Math.PI*(i+1)/m;out.push({a:[Math.cos(t0)*A.half,y0+Math.sin(t0)*A.half,A.z],b:[Math.cos(t1)*A.half,y0+Math.sin(t1)*A.half,A.z],w:.24,t:.16,c:K.ivory});}
 out.push({a:[-.12,y0+A.half-.02,A.z+.02],b:[.12,y0+A.half-.02,A.z+.02],w:.27,t:.2,c:K.bronze});
 return out;
}
/** A frame piece as a box along its own length: centre, size [w, t, length] and turns (r about the vertical, rx tilt), YXZ order. */
export function segBox(a:readonly number[],b:readonly number[],w:number,t:number){
 const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],len=Math.hypot(dx,dy,dz),r=Math.atan2(dx,dz),rx=-Math.atan2(dy,Math.hypot(dx,dz));
 return {centre:[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2] as [number,number,number],s:[w,t,len] as [number,number,number],r,rx};
}

export interface BusinessStationParts{
 /** Opaque parts (stone, ivory, bronze, planters, furniture). */
 solid:Inst[];
 /** Clear glass (transparent): the skylight-like light glazing. */
 glass:Inst[];
 /** Tinted green-gray glass (transparent, denser): the concourse walls and the bridge. */
 tinted:Inst[];
 /** Lit parts (info point, totem faces, door). */
 lights:Inst[];
 /** The bridge's world-space ends: concourse door and the Center's wall, for tests and the interior. */
 bridge?:{from:[number,number];to:[number,number];y:number};
}

/** World point of a station-local point. */
const W=(stop:Pick<RailStop,'point'|'yaw'>,x:number,z:number)=>stationPoint(stop,x,z);

/**
 * The station's parts in world space (heights from `base`, the terrace top), and the bridge to the Center when the
 * Center is drawn. Pure: the same stop and plan always give the same parts.
 */
export function businessStationParts(stop:Pick<RailStop,'point'|'yaw'>,base:number,hq?:BusinessHqPlan):BusinessStationParts{
 const S=BUSINESS_STATION,K=S.colors,solid:Inst[]=[],glass:Inst[]=[],tinted:Inst[]=[],lights:Inst[]=[],angle=stop.yaw-Math.PI/2;
 // A box from local corner ranges; y from the terrace top.
 const box=(list:Inst[],x0:number,x1:number,z0:number,z1:number,y0:number,y1:number,c:string,rx=0)=>{
  const [wx,wz]=W(stop,(x0+x1)/2,(z0+z1)/2);list.push({p:[wx,base+y0,wz],s:[x1-x0,y1-y0,z1-z0],r:angle,rx,c});
 };
 const cc=S.concourse,ft=cc.floor,cl=cc.ceiling;
 // Concourse (L2): stone floor slab on bronze-trimmed edges, green-gray glass all round, bronze mullions, an ivory soffit.
 box(solid,cc.x0,cc.x1,cc.z0,cc.z1,ft-.12,ft,K.floor);                                         // warm stone floor
 box(solid,cc.x0-.03,cc.x1+.03,cc.z0-.03,cc.z1+.03,ft-.14,ft-.1,K.bronze);
 box(solid,cc.x0,cc.x1,cc.z0,cc.z1,cl,cl+.08,K.underside);
 for(const [z0,z1] of [[cc.z0,cc.z0+.04],[cc.z1-.04,cc.z1]] as const)box(tinted,cc.x0,cc.x1,z0,z1,ft,cl,K.glass);
 // East wall: the bridge's door.
 const bw=S.bridge.halfWidth;
 box(tinted,cc.x0,cc.x0+.04,cc.z0,cc.z1,ft,cl,K.glass);
 box(tinted,cc.x1-.04,cc.x1,cc.z0,S.bridge.z-bw,ft,cl,K.glass);box(tinted,cc.x1-.04,cc.x1,S.bridge.z+bw,cc.z1,ft,cl,K.glass);
 for(let x=cc.x0;x<=cc.x1+1e-6;x+=.6)for(const z of [cc.z0,cc.z1])box(solid,x-.025,x+.025,z-.03,z+.03,ft,cl,K.frame);
 for(const x of [cc.x0,cc.x1])for(let z=cc.z0+.6;z<cc.z1;z+=.6)if(x===cc.x0||Math.abs(z-S.bridge.z)>bw+.05)box(solid,x-.03,x+.03,z-.025,z+.025,ft,cl,K.frame);
 // Ground floor (L1 hall) under the concourse: glass front toward the park with the main door, the ramp passing through.
 const e=S.entrance,r=S.ramp;
 for(const [x0,x1] of [[cc.x0,e.x0],[e.x1,r.x0],[r.x1,cc.x1]] as const)box(glass,x0,x1,cc.z1-.04,cc.z1,.03,ft-.14,K.glass);
 box(glass,e.x0,e.x1,cc.z1-.04,cc.z1,e.door,ft-.14,K.glass);
 box(lights,e.x0+.05,e.x1-.05,cc.z1-.03,cc.z1+.005,.03,e.door-.03,K.glow);                       // the lit main door
 for(const x of [e.x0,e.x1])box(solid,x-.03,x+.03,cc.z1-.05,cc.z1+.02,.03,e.door+.04,K.bronze);
 box(solid,e.x0-.03,e.x1+.03,cc.z1-.05,cc.z1+.02,e.door,e.door+.05,K.bronze);
 // Canopy columns: ivory shafts on bronze bases, clear of the train on the track side.
 const top=(x:number,z:number)=>canopyHeight(x,z);
 for(const x of S.columns.x)for(const z of [S.columns.trackZ,S.columns.landZ]){
  box(solid,x-.07,x+.07,z-.07,z+.07,0,top(x,z),K.ivory);box(solid,x-.1,x+.1,z-.1,z+.1,0,.12,K.bronze);
 }
 // Lifts: glass shafts with bronze corners and an ivory head, open on the concourse side.
 for(const l of S.lifts){
  box(glass,l.x-.24,l.x+.24,l.z-.24,l.z+.24,l.from,cl+.05,K.glass);
  for(const dx of [-.24,.24])for(const dz of [-.24,.24])box(solid,l.x+dx-.025,l.x+dx+.025,l.z+dz-.025,l.z+dz+.025,l.from,cl+.05,K.bronze);
  box(solid,l.x-.27,l.x+.27,l.z-.27,l.z+.27,cl+.05,cl+.13,K.ivory);
 }
 // Stairs: stone flights with bronze rails, the hall up to the concourse, and the concourse down to the platform.
 // A flight from (z0, y0) to (z1, y1): a box of the flight's true length, centred on its middle and tilted to its slope.
 const flight=(x0:number,x1:number,z0:number,z1:number,y0:number,y1:number)=>{
  const dz=z1-z0,dy=y1-y0,len=Math.hypot(dz,dy),zc=(z0+z1)/2,yc=(y0+y1)/2,slope=Math.atan2(-dy,dz);
  box(solid,x0,x1,zc-len/2,zc+len/2,yc-.05,yc+.05,K.stone,slope);
  for(const x of [x0,x1])box(solid,x-.015,x+.015,zc-len/2,zc+len/2,yc+.3,yc+.34,K.bronze,slope);
 };
 const st=S.stair,ps=S.platformStair;
 flight(st.x0,st.x1,st.zFoot,st.zHead,0,ft);
 flight(ps.x0,ps.x1,ps.zHead,ps.zFoot,ft,C.platformRise);
 // The concourse: an information point, waiting benches, planters.
 box(solid,-.45,.45,3.55,3.85,ft,ft+.36,K.oak);box(lights,-.42,.42,3.56,3.84,ft+.36,ft+.39,K.glow);
 for(const x of [-2.4,-1.5,1.6,2.5])box(solid,x-.35,x+.35,4.75,4.95,ft,ft+.16,K.seat);
 for(const [x,z] of [[-3.05,2.6],[0,4.95],[3.05,2.6]] as const){box(solid,x-.17,x+.17,z-.17,z+.17,ft,ft+.22,K.stone);box(solid,x-.13,x+.13,z-.13,z+.13,ft+.22,ft+.46,K.green);}
 // Wayfinding totems either side of the walk to the park: dark green slabs with a lit face and a gold cap.
 for(const x of S.totems){box(solid,x-.12,x+.12,6.05,6.15,0,.85,K.totem);box(lights,x-.09,x+.09,6.15,6.16,.42,.75,K.glow);box(solid,x-.13,x+.13,6.04,6.16,.85,.89,K.bronze);}
 // The glass hall's frame (stationFrame): ribs, purlins, gable glass and the arched entrance, mapped to the map.
 for(const f of stationFrame()){
  const wa=W(stop,f.a[0],f.a[2]),wb=W(stop,f.b[0],f.b[2]),q=segBox([wa[0],base+f.a[1],wa[1]],[wb[0],base+f.b[1],wb[1]],f.w,f.t);
  // The shared box is lifted (its base at p.y), so step back half its thickness along its turned up-axis to centre it.
  const up=[Math.sin(q.rx)*Math.sin(q.r),Math.cos(q.rx),Math.sin(q.rx)*Math.cos(q.r)];
  (f.glass?glass:solid).push({p:[q.centre[0]-up[0]*f.t/2,q.centre[1]-up[1]*f.t/2,q.centre[2]-up[2]*f.t/2],s:q.s,r:q.r,rx:q.rx,c:f.c});
 }
 let bridge:BusinessStationParts['bridge'];
 if(hq){
  // The enclosed bridge: from the concourse's east door straight to the west wing's west face, at the concourse floor.
  // It runs on to the wing's glass (the curtain wall stands .05 inside the wing's footprint line), so it meets the
  // building instead of stopping short of it.
  const [fx,fz]=W(stop,cc.x1,S.bridge.z),wallX=hq.x+BOH_MODEL.westWing.x0+.05,toX=wallX,dir=Math.sign(toX-fx)||1,len=Math.abs(toX-fx),mid=(fx+toX)/2,hw=S.bridge.halfWidth,wall=S.bridge.wall;
  const seg=(list:Inst[],dz0:number,dz1:number,y0:number,y1:number,c:string,dx0=0,dx1=0)=>list.push({p:[mid+(dx0+dx1)/2*dir,base+y0,fz+(dz0+dz1)/2],s:[len+(dx1-dx0),y1-y0,dz1-dz0],c});
  seg(solid,-hw-.04,hw+.04,ft-.12,ft,K.floor);                                                     // deck, warm stone
  seg(solid,-hw-.05,hw+.05,ft-.16,ft-.12,K.bronze);                                                 // bronze soffit edge
  // Enclosed (Nov 25, "fix bridge": it read as an open rail): a solid ivory upstand along both sides, tinted
  // green-gray glass above it, a solid ivory roof slab with a bronze fascia, and bronze mullions both sides.
  const up=.16;
  for(const s of [-1,1])seg(solid,s*hw-.04,s*hw+.04,ft,ft+up,K.ivory);                             // upstands
  for(const s of [-1,1])seg(tinted,s*hw-.02,s*hw+.02,ft+up,ft+wall,K.glass);                       // glass walls
  seg(solid,-hw-.07,hw+.07,ft+wall,ft+wall+.09,K.ivory);                                           // roof slab
  for(const s of [-1,1])seg(solid,s*hw+s*.055-.015,s*hw+s*.055+.015,ft+wall-.02,ft+wall+.09,K.bronze);   // roof fascia
  for(let d=.35;d<len;d+=.55)for(const s of [-1,1])solid.push({p:[fx+dir*d,base+ft+up,fz+s*hw],s:[.035,wall-up,.05],c:K.frame});   // mullions
  // Piers: ivory, clear of the Center's west service lane and the walk below.
  const lane=BOH_GROUNDSafe(hq);
  for(let d=S.bridge.pierEvery;d<len-.6;d+=S.bridge.pierEvery){const x=fx+dir*d;if(lane&&x>lane[0]-.35&&x<lane[1]+.35)continue;solid.push({p:[x,base,fz],s:[.16,ft-.12,.3],c:K.ivory});}
  // A real joint at each end (Khaneil, Nov 25: "build a real connection"): a warm-stone portal round the bridge's
  // section standing proud of the facade, a bronze inner frame, and lit glass doors on the facade line. The
  // interiors have the same doors (businessHqInteriorPlan, stationInteriorPlan).
  const portal=(x:number,out:number)=>{                                                            // x: facade line; out: toward the bridge
   const x0=Math.min(x,x+out),x1=Math.max(x,x+out),jw=.12,top=ft+wall+.09;
   for(const s of [-1,1])solid.push({p:[(x0+x1)/2,base+ft-.12,fz+s*(hw+jw/2+.04)],s:[x1-x0,top-ft+.12+.06,jw],c:K.stone});   // jambs
   solid.push({p:[(x0+x1)/2,base+top,fz],s:[x1-x0,.12,2*(hw+jw+.04)],c:K.stone});                                      // header
   for(const s of [-1,1])solid.push({p:[x+out*.15,base+ft,fz+s*(hw-.02)],s:[.04,wall,.04],c:K.bronze});              // bronze frame
   solid.push({p:[x+out*.15,base+ft+wall-.05,fz],s:[.04,.05,2*hw],c:K.bronze});
   lights.push({p:[x+Math.sign(out)*.005,base+ft,fz],s:[.012,wall-.06,2*hw-.06],c:K.glow});                           // lit glass doors
  };
  portal(wallX,-dir*.28);portal(fx,dir*.28);
  bridge={from:[fx,fz],to:[toX,fz],y:ft};
 }
 return {solid,glass,tinted,lights,bridge};
}

/** The Center's west service lane in world x (x0, x1), so bridge piers stand clear of it. */
function BOH_GROUNDSafe(hq:BusinessHqPlan):[number,number]|undefined{
 return [hq.x-11.9,hq.x-11.05];
}

/**
 * The canopy surface as a grid of world-space points (rows along z, columns along x), for one indexed mesh.
 * Thin and single-sided: the material is double-sided.
 */
export function canopyGrid(stop:Pick<RailStop,'point'|'yaw'>,base:number,nx=32,nz=13):{positions:number[];indices:number[];skylight:number[]}{
 const c=BUSINESS_STATION.canopy,positions:number[]=[],indices:number[]=[],skylight:number[]=[];
 for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){const x=c.x0+(c.x1-c.x0)*i/nx,z=c.z0+(c.z1-c.z0)*j/nz,[wx,wz]=W(stop,x,z);positions.push(wx,base+canopyHeight(x,z),wz);}
 for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const a=j*(nx+1)+i,b=a+1,d=a+nx+1,e=d+1;
  const xm=c.x0+(c.x1-c.x0)*(i+.5)/nx,zm=c.z0+(c.z1-c.z0)*(j+.5)/nz,sky=canopyIsGlass(xm,zm);
  (sky?skylight:indices).push(a,d,b,b,d,e);}
 return {positions,indices,skylight};
}

/** The train's clearance under the canopy and between the columns, for tests. */
export const STATION_CLEARANCE={trainTop:TRAIN_ENVELOPE.top,trainHalfWidth:TRAIN_ENVELOPE.halfWidth} as const;

/**
 * Trees and shrubs under the station and its bridge come out of the drawn scene (Nov 25: a park tree stood up
 * through the bridge deck). The rectangle covers the station's footprint and the bridge's corridor with a margin.
 */
export function clearForBusinessStation<T extends {communityRail?:{loop?:{stops:RailStop[]}};businessHq?:BusinessHqPlan;trees:{x:number;z:number}[];bushes:{x:number;z:number}[];financial?:{x:number;z:number;perimeterTrees:[number,number][]}}>(scene:T):T{
 const stop=scene.communityRail?.loop?.stops.find(s=>s.id===BUSINESS_STATION_KEY);if(!stop)return scene;
 const parts=businessStationParts(stop,0,scene.businessHq),b=parts.bridge,S=BUSINESS_STATION;
 const inStation=(x:number,z:number)=>{const tx=Math.sin(stop.yaw),tz=Math.cos(stop.yaw),dx=x-stop.point[0],dz=z-stop.point[1],lx=tx*dx+tz*dz,lz=-tz*dx+tx*dz;return Math.abs(lx)<4.9&&lz>-1&&lz<S.canopy.z1+.3;};
 const inBridge=(x:number,z:number)=>!!b&&x>Math.min(b.from[0],b.to[0])-.3&&x<Math.max(b.from[0],b.to[0])+.3&&Math.abs(z-b.from[1])<S.bridge.halfWidth+.9;
 const keep=(p:{x:number;z:number})=>!inStation(p.x,p.z)&&!inBridge(p.x,p.z);
 // The Financial District's own perimeter trees too (one stood beside the station's ramp, under the bridge).
 const f=scene.financial,financial=f&&{...f,perimeterTrees:f.perimeterTrees.filter(([x,z])=>keep({x:f.x+x,z:f.z+z}))};
 return {...scene,...(financial?{financial}:{}),trees:scene.trees.filter(keep),bushes:scene.bushes.filter(keep)};
}

