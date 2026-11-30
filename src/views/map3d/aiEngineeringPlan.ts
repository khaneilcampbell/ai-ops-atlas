import type {Inst} from './models';
import type {Scene3D} from './scene';
import {FINANCIAL,financialKey} from './financialPlan';
import {BOH_FINISH} from './bohFinish';
import {BUSINESS_STATION,BUSINESS_STATION_KEY} from './businessStationPlan';

/**
 * AI Engineering Center (Khaneil, 2026-11-25, concept board "ai-engineering-center-board"): on the Financial
 * District's original four-tower block, west of Business District Rail Station and Financial Park. A stepped podium
 * of planted terrace tiers in green-gray glass with ivory slab edges and bronze fins, a central tall glass volume in
 * an ivory frame, a double-height glazed public atrium facing the entrance plaza on the district's north walk (a warm
 * swirl light sculpture inside), a rooftop garden with a pergola, and an enclosed skybridge from the station
 * concourse's west wall to a portal on the podium's east face (businessStationPlan.ts draws the bridge).
 *
 * Model space: x east, z south (as the map), y up from the terrace top, origin at the block's centre. The interior
 * (office/aiEngineeringInteriorPlan.ts) reads the same constants; a drift test ties them together.
 *
 * Nov 25 (Khaneil, "Atlas AI Campus Expansion" board): the block is a three-building campus. AI Engineering Center, the
 * anchor (the tall glass tower with the bronze ribbon over a stepped podium), stands on the east half, beside the
 * station; the AI Operations Annex, a stepped, terraced mid-rise with a roof garden, on the west half; the lower AI
 * Operations Collaboration Hall, with glass vaults over its atrium and a planted roof edge, in front toward the city.
 * A shared court and the entrance plaza join them, and an underground pedestrian tunnel loop links all three, read on
 * the map through two glass entry portals and two glass light wells with trees in the court (and, with the map's
 * Inside toggle on, the loop itself, drawn through the ground). It stays inside the block, well clear of the tracks.
 *
 * The four towers it replaces lose only their map models (presentAiEngineering, like presentBusinessHq): their
 * records, modules, agents, names and the planned scene, roads and rail are unchanged, and clicks, search and links
 * for them land on this building.
 */
export const AIENG_KEY='service:ai-engineering-center';
export const AIENG_ID='ai-engineering-center';
/** Khaneil, Nov 25: "AI Engineering Center", no "Atlas" (Atlas AI Engineering Center is a former name). */
export const AIENG_NAME='AI Engineering Center';
/** The interior's id: stable, not built from the display name. */
export const AIENG_OFFICE_ID='skyline-business:ai-engineering-center';
/** The four Financial District towers whose block this is (Merrow Credit Union, Corvane Capital, Ravelle Advisors, Camton Hotel). */
export const AIENG_CLEARED_IDS=['insurance','business-finance','financial-planning','harbor-residence'] as const;
export const CLEARED_FOR_AIENG:readonly string[]=AIENG_CLEARED_IDS.map(id=>financialKey(id));

const F=.7;
type Rect=readonly [number,number,number,number];
/**
 * Nov 25 (Khaneil: "expand the building size"): the whole building grows out over its block toward the Team Residence
 * Towers' lot (west) and the district's street (south), as one stretch of the design: every plan position below is
 * written in its original numbers and placed through gx/gz. The east face, where the station's skybridge lands, and the
 * skybridge's line stay put (the fixed point), so the station and its bridge do not move; heights do not change.
 */
export const AIENG_GROW={east:5.2,bridgeZ:-3.77,sx:11.8/10.4,sz:10.9/8.17} as const;
const gx=(x:number)=>AIENG_GROW.east+(x-AIENG_GROW.east)*AIENG_GROW.sx,gz=(z:number)=>AIENG_GROW.bridgeZ+(z-AIENG_GROW.bridgeZ)*AIENG_GROW.sz;
const R=([x0,x1,z0,z1]:readonly number[])=>[gx(x0),gx(x1),gz(z0),gz(z1)] as const;
const P=([x,z]:readonly number[])=>[gx(x),gz(z)] as const;
/** A stepped glass building: tiers (outline and top height), an optional tower over them, its atrium on one face. */
export interface CampusBlock{tiers:readonly {r:Rect;top:number}[];tower?:{r:Rect;top:number};atrium:{x0:number;x1:number;h:number;depth:number};roof:Rect;pergola?:Rect;roofTrees?:readonly [number,number,string][]}
const COLORS={glass:BOH_FINISH.glass,frame:BUSINESS_STATION.colors.ivory,slab:'#efe6d2',fin:BOH_FINISH.champagne,mullion:BOH_FINISH.mullion,stone:BOH_FINISH.stone,
 green:'#5b8a4c',shrub:'#4a7a3e',bloom:'#b48bc9',paving:'#e3dccb',path:'#d8d0bd',trunk:'#7a6248',leaf:'#5f8f4e',glow:'#ffd89a',swirl:BOH_FINISH.gold,tunnel:'#f3d9a0'} as const;
/** The anchor, AI Engineering Center: storey height, the block's centre (district coordinates), and its own geometry. */
export const AIENG={
 storey:F,
 centre:{x:7.76,z:5.39},
 /** Stepped podium on the block's east half: tier 0 holds the lobby and Floor 2, where the skybridge lands on its east face. */
 tiers:[
  {r:R([.2,5.2,-4.4,.8]),top:3*F},
  {r:R([.6,4.8,-4.0,.4]),top:4*F},
  {r:R([1.0,4.4,-3.6,0]),top:5*F},
  {r:R([1.4,4.0,-3.2,-.4]),top:6*F},
 ],
 /** The tall glass tower in its ivory frame, with the bronze ribbon on its south face. */
 tower:{r:R([1.6,3.8,-2.9,-.7]),top:15*F},
 /** The double-height public atrium on the podium's south face, onto the shared court. */
 atrium:{x0:gx(1.6),x1:gx(3.8),h:2*F,depth:.9},
 /** The entrance apron in front of the front hall, and its paths on to the district's north walk (since the Nov 25 growth
  * the building reaches nearly to the walk, so the plaza is a narrow apron). */
 plaza:{r:[gx(-5.2),5.2,gz(4.4),gz(4.4)+.45] as const,walkZ:gz(4.4)+.9,paths:[gx(-3.76),gx(3.24)]},
 /** The skybridge's landing on the podium's east face: z of its centre line, and the floor it arrives on. */
 bridge:{z:gz(-3.77),floor:2},
 /** Rooftop garden and pergola on the tower's roof. */
 pergola:{r:R([2.0,3.4,-2.4,-1.2]),h:.62},
 /** Small trees in the rooftop garden: x, z, colour. */
 roofTrees:[[gx(1.95),gz(-1.0),COLORS.bloom],[gx(3.45),gz(-1.0),COLORS.leaf]] as readonly [number,number,string][],
 colors:COLORS,
} as const;
/** The anchor as a campus block. */
export const ANCHOR:CampusBlock={tiers:AIENG.tiers,tower:AIENG.tower,atrium:AIENG.atrium,roof:AIENG.tower.r};
/** AI Operations Annex: a stepped, terraced mid-rise with a roof garden on the block's west half. */
export const ANNEX:CampusBlock={tiers:[
  {r:R([-5.2,-.6,-4.4,.8]),top:3*F},{r:R([-4.8,-1.0,-4.0,.4]),top:4*F},{r:R([-4.4,-1.4,-3.6,0]),top:5*F},{r:R([-4.0,-1.8,-3.2,-.4]),top:6*F},{r:R([-3.6,-2.2,-2.8,-.8]),top:7*F}],
 atrium:{x0:gx(-3.6),x1:gx(-2.2),h:2*F,depth:.8},roof:R([-3.6,-2.2,-2.8,-.8]),pergola:R([-3.4,-2.4,-2.0,-1.6]),roofTrees:[[gx(-3.3),gz(-2.4),COLORS.bloom],[gx(-2.5),gz(-1.2),COLORS.leaf]]};
/** AI Operations Collaboration Hall: lower and wide, in front; its roof has two glass vaults over the atrium halls. */
export const HALL={r:R([-4.4,4.4,1.8,4.4]),top:2*F,corner:.55,vaults:[[gx(-3.4),gx(-.6)],[gx(.6),gx(3.4)]] as const,vaultZ:[gz(2.4),gz(3.8)] as const,vaultRise:.42,
 entrance:{x0:gx(-1.1),x1:gx(1.1),h:1.25}} as const;
/** The glazed link between the Annex and the anchor at ground level. */
// Nov 25 (Khaneil: "connect the buildings I dont want them separate"): the link runs the podiums' full depth and height,
// so the west wing and the tower block are one mass.
export const CAMPUS_LINK=R([-.6,.2,-4.4,.8]);
export const CAMPUS_LINK_H=3*F;
/** The shared court between the two towers' podiums and the Hall. */
export const COURT=R([-5.2,5.2,.8,1.8]);
/** Nov 25: the court is enclosed, a glass winter garden the front hall's height, joining both podiums to the hall; the
 * tunnel's light wells are rooflights on its roof. */
export const COURT_H=2*F;
/**
 * Getting agents everywhere (Khaneil, Nov 28: "add elevators and entrances for agents to be able to access all parts of
 * the buildings to work"), plan positions placed like the rest (P/gx/gz): a lift in each part, on the interior levels it
 * serves (0 the tunnel concourse, 1 ground, 2 the skybridge floor, ...); doors between the parts, the court and the link;
 * and the ways in. `line` is the wall a door stands in: 'x' a wall along z at its x, 'z' a wall along x at its z. Drawn
 * inside (aiEngineeringInteriorPlan.ts) and outside (glazed shafts, the court's street doors); a test walks every desk.
 */
export const AIENG_CIRCULATION={
 lifts:[
  {name:'Tower',at:P([2.7,-1.8]),levels:[0,1,2,3,4,5,6],top:15*F},
  {name:'West wing',at:P([-2.9,-1.8]),levels:[1,2,3,4],top:7*F},
  {name:'Front hall',at:P([0,2.95]),levels:[1,2,3],top:2*F},
 ],
 doors:[
  {name:'Court to tower block',at:P([2.7,.8]),line:'z',levels:[1]},
  {name:'Court to west wing',at:P([-2.9,.8]),line:'z',levels:[1]},
  {name:'Court to front hall',at:P([0,1.8]),line:'z',levels:[1]},
  {name:'Link to west wing',at:P([-.6,-1.8]),line:'x',levels:[1,2]},
  {name:'Link to tower block',at:P([.2,-1.8]),line:'x',levels:[1,2]},
 ],
 entrances:[
  {name:'Front hall entrance',at:P([0,4.4]),line:'z',level:1},
  {name:'Court west entrance',at:P([-5.2,1.3]),line:'x',level:1},
  {name:'Court east entrance',at:P([5.2,1.3]),line:'x',level:1},
  {name:'Station skybridge',at:[5.2,gz(-3.77)] as const,line:'x',level:2},
 ],
} as const;
/**
 * The underground pedestrian tunnel loop (below grade, `depth`): a closed loop through all three buildings, spurs to the
 * two glass entry portals (the Annex's west side, the Hall's east side), and two glass light wells in the court where the
 * loop's legs pass under it. Model space, like everything here.
 */
export const TUNNEL={
 loop:[P([-2.9,-1.6]),P([2.7,-1.6]),P([2.7,3.1]),P([-2.9,3.1]),P([-2.9,-1.6])],
 // (The west portal stands 0.5 off the grown west face, clear of the Team Residence Towers' lot.)
 portals:[{name:'West wing portal',at:[gx(-5.2)-.5,gz(-1.6)] as const,from:P([-2.9,-1.6])},{name:'Front hall portal',at:P([5.6,3.1]),from:P([2.7,3.1])}],
 wells:[P([-2.9,1.3]),P([2.7,1.3])],
 width:.7,depth:.9,wellR:.42,
} as const;

/**
 * The campus forecourt garden (Nov 25, Khaneil: "move these buildings to make space for the design"): the lake parcel the
 * Security & Infrastructure Center left, across the street in front of the Collaboration Hall, opened as the campus's
 * landscaped forecourt: a lawn, a central path on the line of the Hall plaza's east path, a long reflecting pool, tree
 * rows with purple flowering trees, planting beds, benches and lamps. Model space; it sits inside the freed parcel.
 */
export const FORECOURT={inset:.6,poolHalf:.4} as const;

/**
 * One building (Khaneil, Nov 25: "make the whole building ai engineering center"): the tower block ('anchor'), the stepped
 * terraces on the west half ('annex', its west wing) and the low front hall ('hall') are parts of AI Engineering Center,
 * one map key, name, panel and interior. The part ids name geometry only.
 */
export type CampusId='anchor'|'annex'|'hall';
export const CAMPUS_BUILDINGS=[
 {id:'anchor' as CampusId,key:AIENG_KEY,name:AIENG_NAME,officeId:AIENG_OFFICE_ID},
] as const;
export const campusOf=(officeId:string)=>CAMPUS_BUILDINGS.find(b=>b.officeId===officeId);

/** A level inside: what it is, its floors, the outline it fills and its height range on the map. */
export interface CampusLevel{name:string;floors:string;kind:'tunnel'|'lobby'|'collab'|'studios'|'lab'|'exec'|'roof';r:Rect;y0:number;y1:number}
const TUNNEL_LEVEL=(r:Rect):CampusLevel=>({name:'Tunnel Concourse',floors:'B1',kind:'tunnel',r,y0:-TUNNEL.depth,y1:0});
/** The anchor's levels, bottom to top (the board's floor stack), and the Annex's and the Hall's. */
export const AIENG_LEVELS:readonly CampusLevel[]=[
 TUNNEL_LEVEL(AIENG.tiers[0].r),
 {name:'Public Lobby & Demo Gallery',floors:'G–1',kind:'lobby',r:AIENG.tiers[0].r,y0:0,y1:2*F},
 {name:'Collaboration Floors',floors:'2–3',kind:'collab',r:AIENG.tiers[0].r,y0:2*F,y1:4*F},
 {name:'Engineering Studios',floors:'4–5',kind:'studios',r:AIENG.tiers[2].r,y0:4*F,y1:6*F},
 {name:'Secure Compute Lab',floors:'6–9',kind:'lab',r:AIENG.tower.r,y0:6*F,y1:10*F},
 {name:'Executive Project Rooms',floors:'10–14',kind:'exec',r:AIENG.tower.r,y0:10*F,y1:15*F},
 {name:'Rooftop Garden',floors:'Roof',kind:'roof',r:AIENG.tower.r,y0:15*F,y1:15*F+1},
];
export const ANNEX_LEVELS:readonly CampusLevel[]=[
 TUNNEL_LEVEL(ANNEX.tiers[0].r),
 {name:'Annex Lobby',floors:'G',kind:'lobby',r:ANNEX.tiers[0].r,y0:0,y1:2*F},
 {name:'Mission Control',floors:'2–3',kind:'collab',r:ANNEX.tiers[1].r,y0:2*F,y1:4*F},
 {name:'AI Engineering Studios',floors:'4–6',kind:'studios',r:ANNEX.tiers[3].r,y0:4*F,y1:7*F},
 {name:'Roof Garden',floors:'Roof',kind:'roof',r:ANNEX.roof,y0:7*F,y1:7*F+1},
];
export const HALL_LEVELS:readonly CampusLevel[]=[
 TUNNEL_LEVEL(HALL.r),
 {name:'Public Lobby & Demo Gallery',floors:'G',kind:'lobby',r:HALL.r,y0:0,y1:F},
 {name:'Collaboration Hall',floors:'1',kind:'collab',r:HALL.r,y0:F,y1:2*F},
 {name:'Shared Roof Garden',floors:'Roof',kind:'roof',r:HALL.r,y0:2*F,y1:2*F+1},
];
export const campusLevels=(id:CampusId)=>id==='anchor'?AIENG_LEVELS:id==='annex'?ANNEX_LEVELS:HALL_LEVELS;

/**
 * The campus's centre in world space; how far south of it the district's north walk runs (model z, where the plaza paths
 * end); and, where the freed parcel across the street is there, the forecourt garden's outline on it (model space).
 */
export interface AiEngPlan {x:number;z:number;walkZ?:number;forecourt?:Rect}
/** The campus's centre in world space, from the Financial District. */
export function planAiEngineering(scene:Pick<Scene3D,'financial'>&{communityRail?:Scene3D['communityRail']}):AiEngPlan|undefined{
 const f=scene.financial;if(!f)return undefined;
 // On the station's line: the skybridge leaves the concourse at the station's westBridge z and arrives at AIENG.bridge.z,
 // in every map grouping (the station sits a little differently against the district in each).
 const stop=scene.communityRail?.loop?.stops.find(s=>s.id===BUSINESS_STATION_KEY);
 const z=stop?stop.point[1]+BUSINESS_STATION.westBridge.z-AIENG.bridge.z:f.z+AIENG.centre.z;
 return {x:f.x+AIENG.centre.x,z,walkZ:f.z+FINANCIAL.northWalkZ-z};
}
const SITE=R([-5.2,5.2,-4.4,4.4]);
/** A part's footprint in world space: the whole building's site for 'anchor' (its label, camera and pick area), each part's own outline otherwise. */
export function aiEngFootprint(p:AiEngPlan,id:CampusId='anchor'){const [x0,x1,z0,z1]=id==='anchor'?SITE:id==='annex'?ANNEX.tiers[0].r:HALL.r,y1=id==='anchor'?AIENG.tower.top:id==='annex'?ANNEX.tiers[4].top:HALL.top+HALL.vaultRise;
 return {x:p.x+(x0+x1)/2,z:p.z+(z0+z1)/2,w:x1-x0,d:z1-z0,y1};}
/** The podium's east face in world x, where the skybridge ends, and the bridge's centre line in world z. */
export function aiEngBridgeLanding(p:AiEngPlan){return {x:p.x+AIENG.tiers[0].r[1],z:p.z+AIENG.bridge.z,y:AIENG.bridge.floor*F};}

/**
 * The drawn scene: the four towers' map models and the planting on the block go; the campus stands there. The
 * planned scene (and with it every street, walk, the railway and other buildings) is unchanged.
 */
export function presentAiEngineering<S extends Pick<Scene3D,'financial'>&{terraces?:Scene3D['terraces'];communityRail?:Scene3D['communityRail'];transportConnections?:Scene3D['transportConnections'];carBridges?:Scene3D['carBridges']}>(scene:S):S&{aiEngineering?:AiEngPlan}{
 const p0=planAiEngineering(scene),f=scene.financial;if(!p0||!f)return scene;
 // The forecourt garden on the freed parcel (the "By district" grouping moves the Security & Infrastructure Center south),
 // inset from its edges, its path on the line of the Hall plaza's east path.
 const freed=scene.terraces?.find(t=>t.id==='park:cleared:street-reserve:soc-lab'),inset=FORECOURT.inset;
 // The largest garden on the parcel that keeps clear of every street and walk running through or along it (.5 margin).
 const pts:[number,number][]=[...(scene.transportConnections??[]).flatMap(c=>[c.road,c.walk,...(c.frontage?[c.frontage]:[])]),...(scene.carBridges??[]).flatMap(b=>b.roads)]
  .flatMap(l=>l.slice(1).flatMap((q,i)=>{const a=l[i],n=Math.max(1,Math.ceil(Math.hypot(q[0]-a[0],q[1]-a[1])/.2));return Array.from({length:n+1},(_,k)=>[a[0]+(q[0]-a[0])*k/n-p0.x,a[1]+(q[1]-a[1])*k/n-p0.z] as [number,number]);}));
 let garden:Rect|undefined;
 if(freed){const X0=freed.x+inset-p0.x,X1=freed.x+freed.w-inset-p0.x,Z0=freed.z+inset-p0.z,Z1=freed.z+freed.d-inset-p0.z,st=.5,near=pts.filter(([x,z])=>x>X0-1&&x<X1+1&&z>Z0-1&&z<Z1+1);
  const clear=(r:Rect)=>!near.some(([x,z])=>x>r[0]-.5&&x<r[1]+.5&&z>r[2]-.5&&z<r[3]+.5);let best=0;
  for(let x0=X0;x0<X1-3;x0+=st)for(let x1=X1;x1>x0+3;x1-=st)for(let z0=Z0;z0<Z1-4;z0+=st)for(let z1=Z1;z1>z0+4;z1-=st){const area=(x1-x0)*(z1-z0);if(area<=best)break;const r:Rect=[x0,x1,z0,z1];if(clear(r)){best=area;garden=r;break;}}}
 const p:AiEngPlan={...p0,forecourt:garden};
 const [x0,x1,z0]=SITE,pz1=AIENG.plaza.r[3],inside=(x:number,z:number)=>x>p.x+x0-1.2&&x<p.x+x1+.6&&z>p.z+z0-.6&&z<p.z+pz1+.3;
 return {...scene,aiEngineering:p,financial:{...f,
  buildings:f.buildings.filter(b=>!(AIENG_CLEARED_IDS as readonly string[]).includes(b.id)),
  perimeterTrees:f.perimeterTrees.filter(([x,z])=>!inside(f.x+x,f.z+z))}};
}

export interface AiEngParts{solid:Inst[];glass:Inst[];panels:Inst[];lights:Inst[];balls:Inst[];cyl:Inst[]}
const empty=():AiEngParts=>({solid:[],glass:[],panels:[],lights:[],balls:[],cyl:[]});
/** The campus in world space, per building (each selects its own building) plus the shared court, plaza and tunnel, and the tunnel's x-ray. */
export interface CampusParts{anchor:AiEngParts;annex:AiEngParts;hall:AiEngParts;shared:AiEngParts;xray:Inst[]}
export function aiEngCampusParts(p:AiEngPlan,base:number):CampusParts{
 const K=COLORS,parts:CampusParts={anchor:empty(),annex:empty(),hall:empty(),shared:empty(),xray:[]};
 const kit=(out:AiEngParts)=>{
  const box=(list:Inst[],x0:number,x1:number,z0:number,z1:number,y0:number,y1:number,c:string)=>list.push({p:[p.x+(x0+x1)/2,base+y0,p.z+(z0+z1)/2],s:[x1-x0,y1-y0,z1-z0],c});
  const shrub=(x:number,y:number,z:number,r:number,c:string=K.shrub)=>out.balls.push({p:[p.x+x,base+y+r*.8,p.z+z],s:[r,r*.85,r],c});
  const tree=(x:number,y:number,z:number,s=1,c:string=K.leaf)=>{out.cyl.push({p:[p.x+x,base+y,p.z+z],s:[.07*s,.42*s,.07*s],c:K.trunk});out.balls.push({p:[p.x+x,base+y+.62*s,p.z+z],s:[.3*s,.27*s,.3*s],c});};
  return {box,shrub,tree};
 };
 // A glass block: green-gray glass, an ivory slab at every storey's line and its top, dark-bronze mullions and a
 // champagne fin every other bay (Nov 29; was every third); an atrium can be carved out of its south face (no glass or slab in it).
 const glassBlock=(out:AiEngParts,[x0,x1,z0,z1]:Rect,y0:number,y1:number,atrium?:CampusBlock['atrium'])=>{const {box}=kit(out);
  const cut=atrium&&{ax0:atrium.x0,ax1:atrium.x1,az:z1-atrium.depth,ah:atrium.h};
  const fill=(list:Inst[],ya:number,yb:number,c:string,e=0)=>{
   if(!cut||ya>=cut.ah){box(list,x0+e,x1-e,z0+e,z1-e,ya,yb,c);return;}
   const top=Math.min(yb,cut.ah);
   box(list,x0+e,cut.ax0,z0+e,z1-e,ya,top,c);box(list,cut.ax1,x1-e,z0+e,z1-e,ya,top,c);box(list,cut.ax0,cut.ax1,z0+e,cut.az,ya,top,c);
   if(yb>cut.ah)box(list,x0+e,x1-e,z0+e,z1-e,cut.ah,yb,c);};
  fill(out.panels,y0,y1,K.glass,.03);
  for(let y=y0+F;y<y1-.01;y+=F)fill(out.solid,y-.03,y+.03,K.slab);
  box(out.solid,x0-.06,x1+.06,z0-.06,z1+.06,y1-.04,y1+.1,K.slab);
  const faces:[number,number,number,number,'x'|'z'][]=[[x0,x1,z0,z0,'x'],[x0,x1,z1,z1,'x'],[x0,x0,z0,z1,'z'],[x1,x1,z0,z1,'z']];
  for(const [ax,bx,az,bz,along] of faces){const len=along==='x'?bx-ax:bz-az,n=Math.max(2,Math.round(len/.45));
   for(let i=1;i<n;i++){const t=i/n,x=along==='x'?ax+(bx-ax)*t:ax,z=along==='x'?az:az+(bz-az)*t;
    if(atrium&&az===z1&&bz===z1&&x>atrium.x0-.05&&x<atrium.x1+.05&&y0<atrium.h)continue;
    // Nov 29 (Higgsfield concept): a champagne fin every other bay, so the wings read as the concept's bronze bands.
    const fin=i%2===0,dx=along==='x'?(fin?.05:.03):(fin?.14:.04),dz=along==='x'?(fin?.14:.04):(fin?.05:.03);
    box(out.solid,x-dx/2,x+dx/2,z-dz/2,z+dz/2,y0,y1,fin?K.fin:K.mullion);}}
 };
 // Stepped, planted tiers; the terrace each tier leaves on the one below is a planted strip with shrubs.
 const stepped=(out:AiEngParts,b:CampusBlock)=>{const {box,shrub}=kit(out);
  b.tiers.forEach((t,i)=>{const y0=i===0?0:b.tiers[i-1].top;glassBlock(out,t.r,y0,t.top,i===0?b.atrium:undefined);
   if(i>0){const [ox0,ox1,oz0,oz1]=b.tiers[i-1].r,[ix0,ix1,iz0,iz1]=t.r;
    for(const [a0,a1,b0,b1] of [[ox0+.1,ox1-.1,oz0+.1,iz0-.1],[ox0+.1,ox1-.1,iz1+.1,oz1-.1],[ox0+.1,ix0-.1,iz0,iz1],[ix1+.1,ox1-.1,iz0,iz1]])if(a1>a0&&b1>b0)box(out.solid,a0,a1,b0,b1,y0+.1,y0+.16,K.green);
    for(let x=ix0;x<=ix1+.01;x+=.9)for(const z of [(oz0+iz0)/2,(oz1+iz1)/2])shrub(x,y0+.16,z,.11,(Math.round(x*10)%3===0)?K.bloom:K.shrub);}});
 };
 // An atrium: clear glass in an ivory frame, a stone floor, a warm back wall and lit doors.
 const atriumFront=(out:AiEngParts,a:CampusBlock['atrium'],z1:number,swirl:boolean)=>{const {box}=kit(out),cx=(a.x0+a.x1)/2;
  box(out.glass,a.x0,a.x1,z1-.02,z1+.01,0,a.h,K.glass);
  box(out.solid,a.x0-.12,a.x0,z1-.05,z1+.06,0,a.h+.1,K.frame);box(out.solid,a.x1,a.x1+.12,z1-.05,z1+.06,0,a.h+.1,K.frame);
  box(out.solid,a.x0-.12,a.x1+.12,z1-.05,z1+.06,a.h,a.h+.12,K.frame);
  box(out.solid,a.x0,a.x1,z1-a.depth,z1,0,.03,K.stone);
  box(out.lights,a.x0+.05,a.x1-.05,z1-a.depth-.02,z1-a.depth,.05,a.h-.05,K.glow);
  if(swirl){const cz=z1-a.depth/2;box(out.solid,cx-.3,cx+.3,cz-.3,cz+.3,.03,.12,K.stone);box(out.lights,cx-.025,cx+.025,cz-.025,cz+.025,.12,a.h-.15,K.glow);
   for(let i=0;i<36;i++){const t=i/36,ang=t*Math.PI*5,r=.1+.2*Math.sin(Math.PI*t);out.lights.push({p:[p.x+cx+Math.cos(ang)*r,base+.18+t*(a.h-.4),p.z+cz+Math.sin(ang)*r],s:[.15,.04,.06],r:-ang,c:K.swirl});}}
  box(out.lights,cx-.3,cx+.3,z1+.01,z1+.02,.02,.55,K.glow);for(const x of [cx-.32,cx,cx+.32])box(out.solid,x-.02,x+.02,z1+.01,z1+.04,.02,.58,K.fin);box(out.solid,cx-.34,cx+.34,z1+.01,z1+.04,.55,.6,K.fin);
 };
 // ---- AI Engineering Center (anchor): stepped podium, the tall tower in its ivory frame with the bronze ribbon, roof garden.
 {const out=parts.anchor,A=AIENG,{box,tree}=kit(out);stepped(out,ANCHOR);atriumFront(out,A.atrium,A.tiers[0].r[3],true);
  const t=A.tiers[3],[x0,x1,z0,z1]=t.r,[tx0,tx1,tz0,tz1]=A.tower.r,y=t.top+.1;
  for(const [a0,a1,b0,b1] of [[x0+.1,x1-.1,z0+.1,tz0-.1],[x0+.1,x1-.1,tz1+.1,z1-.1],[x0+.1,tx0-.1,tz0,tz1],[tx1+.1,x1-.1,tz0,tz1]])if(a1>a0&&b1>b0)box(out.solid,a0,a1,b0,b1,y,y+.06,K.green);
  const y0=t.top,y1=A.tower.top;glassBlock(out,A.tower.r,y0,y1);
  for(const x of [tx0,tx1])for(const z of [tz0,tz1])box(out.solid,x-.13,x+.13,z-.13,z+.13,y0,y1+.35,K.frame);
  for(const z of [tz0,tz1])box(out.solid,tx0-.13,tx1+.13,z-.13,z+.13,y1+.2,y1+.4,K.frame);
  for(const x of [tx0,tx1])box(out.solid,x-.13,x+.13,tz0-.13,tz1+.13,y1+.2,y1+.4,K.frame);
  // The bronze ribbon: a sinuous champagne band rising up the tower's south face.
  {const n=24;for(let i=0;i<n;i++){const a=i/n,b2=(i+1)/n,xa=(tx0+tx1)/2+Math.sin(a*Math.PI*1.6)*(tx1-tx0)*.32,xb=(tx0+tx1)/2+Math.sin(b2*Math.PI*1.6)*(tx1-tx0)*.32,ya=y0+(y1-y0)*a,yb=y0+(y1-y0)*b2;
   out.solid.push({p:[p.x+(xa+xb)/2,base+(ya+yb)/2,p.z+tz1+.07],s:[.14,Math.hypot(xb-xa,yb-ya)+.02,.06],rz:-Math.atan2(xb-xa,yb-ya),c:K.fin});}}
  box(out.solid,tx0+.1,tx1-.1,tz0+.1,tz1-.1,y1+.1,y1+.16,K.green);
  for(const [x,z,c] of A.roofTrees)tree(x,y1+.16,z,.7,c);
  const pg=A.pergola,[px0,px1,pz0,pz1]=pg.r;
  for(const x of [px0,px1])for(const z of [pz0,pz1])box(out.solid,x-.03,x+.03,z-.03,z+.03,y1+.16,y1+.16+pg.h,K.fin);
  for(let x=px0;x<=px1+.01;x+=.2)box(out.solid,x-.015,x+.015,pz0-.05,pz1+.05,y1+.16+pg.h,y1+.16+pg.h+.04,K.fin);
  box(out.solid,px0+.25,px1-.25,(pz0+pz1)/2-.12,(pz0+pz1)/2+.12,y1+.16,y1+.3,K.stone);}
 // ---- AI Operations Annex: stepped, terraced mid-rise, roof garden with trees and a pergola.
 {const out=parts.annex,{box,tree}=kit(out);stepped(out,ANNEX);atriumFront(out,ANNEX.atrium,ANNEX.tiers[0].r[3],false);
  const top=ANNEX.tiers[4].top,[x0,x1,z0,z1]=ANNEX.roof;box(out.solid,x0+.1,x1-.1,z0+.1,z1-.1,top+.1,top+.16,K.green);
  for(const [x,z,c] of ANNEX.roofTrees!)tree(x,top+.16,z,.7,c);
  const [px0,px1,pz0,pz1]=ANNEX.pergola!;
  for(const x of [px0,px1])for(const z of [pz0,pz1])box(out.solid,x-.025,x+.025,z-.025,z+.025,top+.16,top+.7,K.fin);
  for(let x=px0;x<=px1+.01;x+=.2)box(out.solid,x-.015,x+.015,pz0-.05,pz1+.05,top+.7,top+.74,K.fin);}
 // ---- The glazed link between the Annex and the anchor.
 {const out=parts.anchor,[x0,x1,z0,z1]=CAMPUS_LINK;glassBlock(out,CAMPUS_LINK,0,CAMPUS_LINK_H);kit(out).box(out.solid,x0,x1,z0,z1,CAMPUS_LINK_H+.1,CAMPUS_LINK_H+.16,K.green);
  // Nov 28: the lifts' glazed shafts, ground to each part's top (seen through its glass), in ivory corner posts; and the
  // court's two street doors: lit glass doors under a champagne canopy (AIENG_CIRCULATION).
  for(const L of AIENG_CIRCULATION.lifts){const [lx,lz]=L.at,w=.27,{box:b}=kit(out);b(out.glass,lx-w,lx+w,lz-w,lz+w,0,L.top,K.glass);
   for(const sx of [-1,1])for(const sz of [-1,1])b(out.solid,lx+sx*w-.03,lx+sx*w+.03,lz+sz*w-.03,lz+sz*w+.03,0,L.top,K.frame);}
  for(const e of AIENG_CIRCULATION.entrances.filter(e=>e.name.startsWith('Court'))){const [ex,ez]=e.at,o=Math.sign(ex),{box:b}=kit(out);
   b(out.lights,ex+o*.01-.005,ex+o*.01+.005,ez-.3,ez+.3,0,.62,K.glow);b(out.solid,Math.min(ex,ex+o*.5),Math.max(ex,ex+o*.5),ez-.45,ez+.45,.78,.84,K.fin);}
  // The enclosed court (winter garden): glass, slab lines and a planted roof edge, flush with both podiums and the hall.
  const [cx0,cx1,cz0,cz1]=COURT;glassBlock(out,COURT,0,COURT_H);kit(out).box(out.solid,cx0+.1,cx1-.1,cz0+.05,cz0+.25,COURT_H+.1,COURT_H+.18,K.green);kit(out).box(out.solid,cx0+.1,cx1-.1,cz1-.25,cz1-.05,COURT_H+.1,COURT_H+.18,K.green);}
 // ---- AI Operations Collaboration Hall: low, wide, with rounded ends, warm glazing, a planted roof edge, two glass
 // vaults over its atrium halls on bronze ribs, and its glazed entrance on the plaza.
 {const out=parts.hall,H=HALL,{box,shrub}=kit(out),[x0,x1,z0,z1]=H.r,c=H.corner;
  glassBlock(out,H.r,0,H.top,{x0:H.entrance.x0,x1:H.entrance.x1,h:H.entrance.h,depth:.7});
  for(const x of [x0,x1])for(const z of [z0,z1])out.cyl.push({p:[p.x+x,base,p.z+z],s:[2*c,H.top+.1,2*c],c:K.frame});
  // Planted roof edge round the vaults.
  box(out.solid,x0+.1,x1-.1,z0+.1,z1-.1,H.top+.1,H.top+.14,K.paving);
  for(const [a0,a1,b0,b1] of [[x0+.15,x1-.15,z0+.15,z0+.4],[x0+.15,x1-.15,z1-.4,z1-.15],[x0+.15,x0+.4,z0+.4,z1-.4],[x1-.4,x1-.15,z0+.4,z1-.4]])box(out.solid,a0,a1,b0,b1,H.top+.14,H.top+.22,K.green);
  for(let x=x0+.5;x<x1-.3;x+=.8)for(const z of [z0+.27,z1-.27])shrub(x,H.top+.22,z,.1,Math.round(x)%2?K.bloom:K.shrub);
  // Glass vaults: a segmental glass barrel over each hall, ribs every .3.
  for(const [vx0,vx1] of H.vaults){const [vz0,vz1]=H.vaultZ,R=H.vaultRise,n=8;
   for(let i=0;i<n;i++){const t0=i/n,t1=(i+1)/n,za=vz0+(vz1-vz0)*t0,zb=vz0+(vz1-vz0)*t1,ya=H.top+.14+R*Math.sin(Math.PI*t0),yb=H.top+.14+R*Math.sin(Math.PI*t1);
    out.glass.push({p:[p.x+(vx0+vx1)/2,base+(ya+yb)/2,p.z+(za+zb)/2],s:[vx1-vx0,.02,Math.hypot(zb-za,yb-ya)+.01],rx:-Math.atan2(yb-ya,zb-za),c:K.glass});
    for(let x=vx0;x<=vx1+.01;x+=.4)out.solid.push({p:[p.x+x,base+(ya+yb)/2,p.z+(za+zb)/2],s:[.035,.035,Math.hypot(zb-za,yb-ya)+.02],rx:-Math.atan2(yb-ya,zb-za),c:K.fin});}
   box(out.lights,vx0+.1,vx1-.1,vz0+.1,vz1-.1,H.top+.05,H.top+.08,K.glow);}
  atriumFront(out,{x0:H.entrance.x0,x1:H.entrance.x1,h:H.entrance.h,depth:.7},z1,false);}
 // ---- Shared: the court, the plaza, the tunnel's entry portals, light wells and the lit inlay that traces the loop.
 {const out=parts.shared,{box,tree,shrub}=kit(out),[cx0,cx1,cz0,cz1]=COURT;
  box(out.solid,cx0,cx1,cz0,cz1,0,.04,K.paving);
  for(const [b0,b1] of [[-1.9,-.9],[.9,1.6],[3.7,4.7],[-4.7,-3.9]]){const bx0=gx(b0),bx1=gx(b1),[z0,z1]=[gz(1.05),gz(1.55)];box(out.solid,bx0,bx1,z0,z1,.04,.12,K.stone);box(out.solid,bx0+.05,bx1-.05,z0+.05,z1-.05,.12,.17,K.green);shrub((bx0+bx1)/2,.17,(z0+z1)/2,.09,K.bloom);}
  const [x0,x1,z0,z1]=AIENG.plaza.r;box(out.solid,x0,x1,z0,z1,0,.04,K.paving);
  for(const x of AIENG.plaza.paths)box(out.solid,x-.25,x+.25,z1,p.walkZ??AIENG.plaza.walkZ,0,.04,K.path);
  box(out.solid,gx(-1.0),gx(1.0),z0,z1,.04,.05,K.stone);
  // (The plaza's trees and lavender beds went with the Nov 25 growth: the front hall now stands where they were.)
  // Light wells: rooflights on the enclosed court's roof (a stone ring, a glass dome on bronze ribs), over a tree growing
  // up inside the court from the tunnel below.
  // (Part of the building since the court was enclosed: drawn with the tower block, so they go with it when Inside opens it.)
  {const out=parts.anchor,{tree}=kit(out);
  for(const [wx,wz] of TUNNEL.wells){const R=TUNNEL.wellR,n=16,wb=base+COURT_H+.1;
   for(let i=0;i<n;i++){const a=i/n*Math.PI*2,b2=(i+1)/n*Math.PI*2,u=[wx+Math.cos(a)*R,wz+Math.sin(a)*R],v=[wx+Math.cos(b2)*R,wz+Math.sin(b2)*R];
    out.solid.push({p:[p.x+(u[0]+v[0])/2,wb,p.z+(u[1]+v[1])/2],s:[.09,.14,Math.hypot(v[0]-u[0],v[1]-u[1])+.02],r:Math.atan2(v[0]-u[0],v[1]-u[1]),c:K.stone});}
   out.balls.push({p:[p.x+wx,wb+.14,p.z+wz],s:[R-.03,R*.75,R-.03],c:'#cfe3dc'});
   for(let k=0;k<4;k++){const a=k*Math.PI/4;out.solid.push({p:[p.x+wx,wb+.14+R*.38,p.z+wz],s:[.025,.025,2*R-.02],r:a,rx:0,c:K.fin});}
   tree(wx,-.2,wz,.75,K.leaf);out.lights.push({p:[p.x+wx,wb+.13,p.z+wz],s:[R*1.6,.01,R*1.6],c:K.glow});}}
  // Entry portals: a glass canopy pavilion over the stair down, ivory frame and bronze edge, lit inside.
  for(const g of TUNNEL.portals){const [px,pz]=g.at,w=.32,d=.42,h=.6;
   box(out.solid,px-w-.04,px+w+.04,pz-d-.04,pz+d+.04,0,.06,K.stone);
   for(const sx of [-1,1])for(const sz of [-1,1])box(out.solid,px+sx*w-.035,px+sx*w+.035,pz+sz*d-.035,pz+sz*d+.035,.06,h,K.frame);
   box(out.glass,px-w,px+w,pz-d,pz+d,.06,h,K.glass);box(out.solid,px-w-.06,px+w+.06,pz-d-.06,pz+d+.06,h,h+.07,K.fin);
   box(out.lights,px-w+.06,px+w-.06,pz-d+.06,pz+d-.06,.07,.09,K.glow);}
  // The lit inlay tracing the loop where it runs under open ground (court, plaza edges, the portal spurs).
  const seg=(list:Inst[],a:readonly number[],b:readonly number[],y:number,w:number,h:number,c:string)=>{const len=Math.hypot(b[0]-a[0],b[1]-a[1]);list.push({p:[p.x+(a[0]+b[0])/2,base+y,p.z+(a[1]+b[1])/2],s:[w,h,len+w],r:Math.atan2(b[0]-a[0],b[1]-a[1]),c});};
  const open=(z:number)=>z>COURT[2]&&z<COURT[3];
  for(let i=0;i<TUNNEL.loop.length-1;i++){const a=TUNNEL.loop[i],b=TUNNEL.loop[i+1],n=20;
   for(let k=0;k<n;k++){const u=[a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n],v=[a[0]+(b[0]-a[0])*(k+1)/n,a[1]+(b[1]-a[1])*(k+1)/n];
    if(open((u[1]+v[1])/2))seg(out.lights,u,v,.045,.07,.012,K.tunnel);}}
  // From each building's face out to its portal.
  for(const g of TUNNEL.portals){const face=g.at[0]<0?ANNEX.tiers[0].r[0]:HALL.r[1];seg(out.lights,[face,g.at[1]],g.at,.045,.07,.012,K.tunnel);}
  // The x-ray (Inside toggle on): the tunnel itself, drawn through the ground: corridor, spurs, wells and portals.
  const tw=TUNNEL.width,ty=-TUNNEL.depth;
  for(let i=0;i<TUNNEL.loop.length-1;i++)seg(parts.xray,TUNNEL.loop[i],TUNNEL.loop[i+1],ty,tw,TUNNEL.depth-.08,K.tunnel);
  for(const g of TUNNEL.portals)seg(parts.xray,g.from,g.at,ty,tw*.8,TUNNEL.depth-.08,K.tunnel);
  for(const [wx,wz] of TUNNEL.wells)parts.xray.push({p:[p.x+wx,base+ty,p.z+wz],s:[2*TUNNEL.wellR,TUNNEL.depth,2*TUNNEL.wellR],c:'#fff3c8'});
  // The forecourt garden on the freed parcel across the street.
  if(p.forecourt){const [fx0,fx1,fz0,fz1]=p.forecourt,ax=(fx0+fx1)/2,mz=(fz0+fz1)/2,[px0,px1,pz0,pz1]=[ax-FORECOURT.poolHalf,ax+FORECOURT.poolHalf,fz0+1.7,fz1-1.6];
   box(out.solid,fx0,fx1,fz0,fz1,0,.05,K.green);
   box(out.solid,ax-.35,ax+.35,fz0,fz1,.05,.08,K.paving);box(out.solid,fx0+.2,fx1-.2,fz0+.6,fz0+1.1,.05,.08,K.paving);box(out.solid,fx0+.2,fx1-.2,fz1-1.1,fz1-.6,.05,.08,K.paving);
   box(out.solid,px0-.1,px1+.1,pz0-.1,pz1+.1,.05,.13,K.stone);box(out.lights,px0,px1,pz0,pz1,.13,.14,'#7fc4d6');
   for(const x of [...new Set([fx0+.6,Math.min(fx0+1.6,ax-1.0),Math.max(fx1-1.6,ax+1.0),fx1-.6])])for(let z=fz0+1.8;z<fz1-1.4;z+=1.3)tree(x,.05,z,.85,Math.round(z*3+x)%3===0?K.bloom:K.leaf);
   if(fx1-fx0>4)for(const [bx0,bx1] of [[ax-1.5,ax-.7],[ax+.7,ax+1.5]])for(const z of [mz-1.5,mz+.6]){box(out.solid,bx0,bx1,z,z+.9,.05,.14,K.stone);box(out.solid,bx0+.05,bx1-.05,z+.05,z+.85,.14,.19,K.green);shrub((bx0+bx1)/2,.19,z+.45,.1,K.bloom);}
   for(const z of [fz0+.9,mz,fz1-.9])for(const s of [-1,1]){box(out.solid,ax+s*.5-.02,ax+s*.5+.02,z-.02,z+.02,.05,.4,K.mullion);out.lights.push({p:[p.x+ax+s*.5,base+.4,p.z+z],s:[.07,.05,.07],c:K.glow});}}}
 return parts;
}
/** The anchor alone (tests and the interior's checks). */
export function aiEngParts(p:AiEngPlan,base:number):AiEngParts{return aiEngCampusParts(p,base).anchor;}
