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
/** The station's park front (local z): its ground-floor glass, where the forecourt apron starts. */
export const STATION_FRONT_Z=5.3;
export const BUSINESS_STATION_NAME='Business District Rail Station';
export const BUSINESS_STATION={
 /** The sweeping canopy: plan extent (local x, z) and its height profile (canopyHeight). */
 canopy:{x0:-4.6,x1:4.6,z0:-.75,z1:5.85,base:3.1,crown:.6,flick:.5,fascia:.08,
  /** Glass skylight band over the concourse (local z) along the crown, inside |x| < skyX. */
  skyZ0:2.35,skyZ1:4.85,skyX:3.5,
  /** Bronze ribs along the canopy at these z. */
  ribs:[.6,2.35,4.85]},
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
 columns:{x:[-4.15,-1.4,1.4,4.15],trackZ:-.72,landZ:5.62},
 totems:[-.35,2.35],
 /** The bridge leaves the concourse's east wall at this z and runs straight east to the Center's west wing. */
 bridge:{z:3.7,halfWidth:.4,wall:.62,pierEvery:2.3},
 /** Nov 25: the second enclosed bridge, from the concourse's west wall to AI Engineering Center (aiEngineeringPlan.ts), at this z. */
 westBridge:{z:3.0},
 /** The station's finishes, shared by the map and the interior (stationInteriorPlan): change them here, both follow. */
 colors:{ivory:'#f2ede1',underside:'#e4dccb',stone:BOH_FINISH.stone,floor:'#d6c6a6',bronze:BOH_FINISH.champagne,frame:BOH_FINISH.mullion,glass:'#7f948c',tactile:'#d9b44a',train:'#f4f2ec',
  totem:'#1f3a30',apron:'#ece5d3',glow:'#ffe2a8',oak:'#c49a6c',green:'#4f8a3c',seat:'#d9d1bf'},
} as const;

/** Canopy height at a local point: a crown along the station's middle, upturned eaves at both ends, a gentle cross camber. */
export function canopyHeight(x:number,z:number){
 const c=BUSINESS_STATION.canopy,half=(c.x1-c.x0)/2,u=x/half,v=(z-c.z0)/(c.z1-c.z0);
 const eave=Math.max(0,Math.abs(u)-.72)/.28;
 return c.base+c.crown*(1-u*u)+c.flick*eave*eave+.12*Math.sin(Math.PI*v);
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
 /** Nov 25: the west bridge to AI Engineering Center, when its east facade (world x) is given. */
 westBridge?:{from:[number,number];to:[number,number];y:number};
}

/** World point of a station-local point. */
const W=(stop:Pick<RailStop,'point'|'yaw'>,x:number,z:number)=>stationPoint(stop,x,z);
/**
 * Nov 29 (one hover for every building): the station's hover and pick box, the canopy's corners on the map (it turns
 * with the track), so the highlight frames the station itself rather than a fixed square.
 */
export function businessStationBox(stop:Pick<RailStop,'point'|'yaw'>){
 const c=BUSINESS_STATION.canopy,pts=[[c.x0,c.z0],[c.x1,c.z0],[c.x1,c.z1],[c.x0,c.z1]].map(([x,z])=>W(stop,x,z));
 const xs=pts.map(p=>p[0]),zs=pts.map(p=>p[1]),x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs);
 return {x:(x0+x1)/2,z:(z0+z1)/2,w:x1-x0,d:z1-z0,top:c.base+c.crown};
}

/**
 * The station's parts in world space (heights from `base`, the terrace top), and the bridge to the Center when the
 * Center is drawn. Pure: the same stop and plan always give the same parts.
 */
export function businessStationParts(stop:Pick<RailStop,'point'|'yaw'>,base:number,hq?:BusinessHqPlan,aiEngFacadeX?:number,parkFront?:{x0:number;x1:number;z0:number}):BusinessStationParts{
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
 // West wall: with AI Engineering Center, the west bridge's door (Nov 25).
 const ww=aiEngFacadeX!==undefined?S.westBridge.z:undefined;
 if(ww===undefined)box(tinted,cc.x0,cc.x0+.04,cc.z0,cc.z1,ft,cl,K.glass);
 else{box(tinted,cc.x0,cc.x0+.04,cc.z0,ww-bw,ft,cl,K.glass);box(tinted,cc.x0,cc.x0+.04,ww+bw,cc.z1,ft,cl,K.glass);}
 box(tinted,cc.x1-.04,cc.x1,cc.z0,S.bridge.z-bw,ft,cl,K.glass);box(tinted,cc.x1-.04,cc.x1,S.bridge.z+bw,cc.z1,ft,cl,K.glass);
 for(let x=cc.x0;x<=cc.x1+1e-6;x+=.6)for(const z of [cc.z0,cc.z1])box(solid,x-.025,x+.025,z-.03,z+.03,ft,cl,K.frame);
 for(const x of [cc.x0,cc.x1])for(let z=cc.z0+.6;z<cc.z1;z+=.6)if((x===cc.x0&&(ww===undefined||Math.abs(z-ww)>bw+.05))||(x===cc.x1&&Math.abs(z-S.bridge.z)>bw+.05))box(solid,x-.03,x+.03,z-.025,z+.025,ft,cl,K.frame);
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
 for(const [x,z] of [[-3.05,3.95],[0,4.95],[3.05,2.6]] as const){box(solid,x-.17,x+.17,z-.17,z+.17,ft,ft+.22,K.stone);box(solid,x-.13,x+.13,z-.13,z+.13,ft+.22,ft+.46,K.green);}
 // Wayfinding totems either side of the walk to the park: dark green slabs with a lit face and a gold cap.
 for(const x of S.totems){box(solid,x-.12,x+.12,6.05,6.15,0,.85,K.totem);box(lights,x-.09,x+.09,6.15,6.16,.42,.75,K.glow);box(solid,x-.13,x+.13,6.04,6.16,.85,.89,K.bronze);}
 // Bronze fascia along the canopy's edge (its curve, in short straight pieces).
 const cn=S.canopy,segs=16;
 for(let i=0;i<segs;i++){const x0=cn.x0+(cn.x1-cn.x0)*i/segs,x1=cn.x0+(cn.x1-cn.x0)*(i+1)/segs;for(const z of [cn.z0,cn.z1,...cn.ribs]){const edge=z===cn.z0||z===cn.z1,y0=top(x0,z),y1=top(x1,z),xm=(x0+x1)/2,ym=(y0+y1)/2,len=Math.hypot(x1-x0,y1-y0);
  const [wx,wz]=W(stop,xm,z),h=edge?cn.fascia:.035;solid.push({p:[wx,base+ym-(edge?h/2:0),wz],s:[len+.02,h,edge?.06:.05],r:angle,rz:Math.atan2(y1-y0,x1-x0),c:K.bronze});}}
 // The canopy's end edges, across the station.
 for(const x of [cn.x0,cn.x1])for(let j=0;j<6;j++){const z0=cn.z0+(cn.z1-cn.z0)*j/6,z1=cn.z0+(cn.z1-cn.z0)*(j+1)/6,y0=top(x,z0),y1=top(x,z1);box(solid,x-.03,x+.03,z0,z1,(y0+y1)/2-cn.fascia,(y0+y1)/2,K.bronze);}
 // An enclosed bridge (Nov 25, "fix bridge" and "build a real connection"): from a concourse wall (local x) at local z
 // straight to a facade line (world x), at the concourse floor, with a stone portal and lit doors at both ends.
 const enclosed=(wallLocalX:number,zLocal:number,toX:number,lane?:[number,number])=>{
  const [fx,fz]=W(stop,wallLocalX,zLocal),dir=Math.sign(toX-fx)||1,len=Math.abs(toX-fx),mid=(fx+toX)/2,hw=S.bridge.halfWidth,wall=S.bridge.wall;
  const seg=(list:Inst[],dz0:number,dz1:number,y0:number,y1:number,c:string,dx0=0,dx1=0)=>list.push({p:[mid+(dx0+dx1)/2*dir,base+y0,fz+(dz0+dz1)/2],s:[len+(dx1-dx0),y1-y0,dz1-dz0],c});
  seg(solid,-hw-.04,hw+.04,ft-.12,ft,K.floor);                                                     // deck, warm stone
  seg(solid,-hw-.05,hw+.05,ft-.16,ft-.12,K.bronze);                                                 // bronze soffit edge
  // A solid ivory upstand along both sides, tinted green-gray glass above it, a solid ivory roof slab with a
  // bronze fascia, and bronze mullions both sides.
  const up=.16;
  for(const s of [-1,1])seg(solid,s*hw-.04,s*hw+.04,ft,ft+up,K.ivory);                             // upstands
  for(const s of [-1,1])seg(tinted,s*hw-.02,s*hw+.02,ft+up,ft+wall,K.glass);                       // glass walls
  seg(solid,-hw-.07,hw+.07,ft+wall,ft+wall+.09,K.ivory);                                           // roof slab
  for(const s of [-1,1])seg(solid,s*hw+s*.055-.015,s*hw+s*.055+.015,ft+wall-.02,ft+wall+.09,K.bronze);   // roof fascia
  for(let d=.35;d<len;d+=.55)for(const s of [-1,1])solid.push({p:[fx+dir*d,base+ft+up,fz+s*hw],s:[.035,wall-up,.05],c:K.frame});   // mullions
  // Piers: ivory, clear of a service lane below if there is one.
  for(let d=S.bridge.pierEvery;d<len-.6;d+=S.bridge.pierEvery){const x=fx+dir*d;if(lane&&x>lane[0]-.35&&x<lane[1]+.35)continue;solid.push({p:[x,base,fz],s:[.16,ft-.12,.3],c:K.ivory});}
  if(len<S.bridge.pierEvery+.6)solid.push({p:[mid,base,fz],s:[.16,ft-.12,.3],c:K.ivory});
  // A real joint at each end: a warm-stone portal round the bridge's section standing proud of the facade, a bronze
  // inner frame, and lit glass doors on the facade line. The interiors have the same doors.
  const portal=(x:number,out:number)=>{                                                            // x: facade line; out: toward the bridge
   const x0=Math.min(x,x+out),x1=Math.max(x,x+out),jw=.12,top=ft+wall+.09;
   for(const s of [-1,1])solid.push({p:[(x0+x1)/2,base+ft-.12,fz+s*(hw+jw/2+.04)],s:[x1-x0,top-ft+.12+.06,jw],c:K.stone});   // jambs
   solid.push({p:[(x0+x1)/2,base+top,fz],s:[x1-x0,.12,2*(hw+jw+.04)],c:K.stone});                                      // header
   for(const s of [-1,1])solid.push({p:[x+out*.15,base+ft,fz+s*(hw-.02)],s:[.04,wall,.04],c:K.bronze});              // bronze frame
   solid.push({p:[x+out*.15,base+ft+wall-.05,fz],s:[.04,.05,2*hw],c:K.bronze});
   lights.push({p:[x+Math.sign(out)*.005,base+ft,fz],s:[.012,wall-.06,2*hw-.06],c:K.glow});                           // lit glass doors
  };
  portal(toX,-dir*.28);portal(fx,dir*.28);
  return {from:[fx,fz] as [number,number],to:[toX,fz] as [number,number],y:ft};
 };
 // To Business Operations Center: it runs on to the glass of the Investment Operations wing's west face.
 const bridge=hq?enclosed(cc.x1,S.bridge.z,hq.x+BOH_MODEL.westWing.x0,BOH_GROUNDSafe(hq)):undefined;
 // Nov 25: to AI Engineering Center, from the west wall on to its podium's east glass, on the land side.
 const westBridge=aiEngFacadeX!==undefined?enclosed(cc.x0,S.westBridge.z,aiEngFacadeX):undefined;
 // Nov 25: where the station stands further north of Financial Park than the plan assumes (the "By district" grouping),
 // a paved apron runs from its park front on to the park's forecourt, so the arrival walk is continuous.
 if(parkFront){const front=STATION_FRONT_Z,gap=parkFront.z0-stop.point[1]-front;
  if(gap>.02)box(solid,parkFront.x0-stop.point[0],parkFront.x1-stop.point[0],front,front+gap+.02,0,.05,K.apron);}
 return {solid,glass,tinted,lights,bridge,westBridge};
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
  const xm=c.x0+(c.x1-c.x0)*(i+.5)/nx,zm=c.z0+(c.z1-c.z0)*(j+.5)/nz,sky=zm>c.skyZ0&&zm<c.skyZ1&&Math.abs(xm)<c.skyX;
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

