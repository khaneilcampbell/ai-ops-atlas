import type {Inst} from './models';
import type {Scene3D} from './scene';
import {financialKey} from './financialPlan';
import {BOH_FINISH} from './bohFinish';
import {BUSINESS_STATION} from './businessStationPlan';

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
/** Storey height, and the block's centre in the district's own coordinates (the four towers' block). */
export const AIENG={
 storey:F,
 centre:{x:7.76,z:5.39},
 /** Stepped podium: tier boxes [x0, x1, z0, z1] and their top heights. Tier 0 holds the lobby and Floor 2, where the skybridge lands. */
 tiers:[
  {r:[-5.2,5.2,-4.4,4.4] as const,top:3*F},
  {r:[-4.5,4.5,-3.7,3.7] as const,top:4*F},
  {r:[-3.8,3.8,-3.0,3.0] as const,top:5*F},
  {r:[-3.1,3.1,-2.3,2.3] as const,top:6*F},
 ],
 /** The central tall glass volume in its ivory frame, and its height. */
 tower:{r:[-1.8,1.8,-1.6,1.6] as const,top:15*F},
 /** The double-height public atrium on the podium's south face (the plaza side). */
 atrium:{x0:-1.6,x1:1.6,h:2*F,depth:1.2},
 /** The entrance plaza between the podium and the district's north walk. */
 plaza:{r:[-5.2,5.2,4.4,6.1] as const,walkZ:6.56,paths:[-3.76,3.24]},
 /** The skybridge's landing on the podium's east face: z of its centre line, and the floor it arrives on. */
 bridge:{z:-3.77,floor:2},
 /** Rooftop garden and pergola on the tower's roof. */
 pergola:{r:[-1.2,.6,-.9,.9] as const,h:.62},
 colors:{glass:BOH_FINISH.glass,frame:BUSINESS_STATION.colors.ivory,slab:'#efe6d2',fin:BOH_FINISH.champagne,mullion:BOH_FINISH.mullion,stone:BOH_FINISH.stone,
  green:'#5b8a4c',shrub:'#4a7a3e',bloom:'#b48bc9',paving:'#e3dccb',path:'#d8d0bd',trunk:'#7a6248',leaf:'#5f8f4e',glow:'#ffd89a',swirl:BOH_FINISH.gold},
} as const;

/**
 * Levels inside, bottom to top: the board's six floors, each with the block it fills and its height range on the
 * map (y0, y1). The interior draws one level per entry from these.
 */
export const AIENG_LEVELS=[
 {name:'Public Lobby & Demo Gallery',floors:'G–1',r:AIENG.tiers[0].r,y0:0,y1:2*F},
 {name:'Collaboration Floors',floors:'2–3',r:AIENG.tiers[0].r,y0:2*F,y1:4*F},
 {name:'Engineering Studios',floors:'4–5',r:AIENG.tiers[2].r,y0:4*F,y1:6*F},
 {name:'Secure Compute Lab',floors:'6–9',r:AIENG.tower.r,y0:6*F,y1:10*F},
 {name:'Executive Project Rooms',floors:'10–14',r:AIENG.tower.r,y0:10*F,y1:15*F},
 {name:'Rooftop Garden',floors:'Roof',r:AIENG.tower.r,y0:15*F,y1:15*F+1},
] as const;

export interface AiEngPlan {x:number;z:number}
/** The building's centre in world space, from the Financial District. */
export function planAiEngineering(scene:Pick<Scene3D,'financial'>):AiEngPlan|undefined{
 const f=scene.financial;if(!f)return undefined;
 return {x:f.x+AIENG.centre.x,z:f.z+AIENG.centre.z};
}
/** Its footprint (podium and plaza) in world space. */
export function aiEngFootprint(p:AiEngPlan){const [x0,x1,z0,z1]=AIENG.tiers[0].r;return {x:p.x+(x0+x1)/2,z:p.z+(z0+z1)/2,w:x1-x0,d:z1-z0,y1:AIENG.tower.top};}
/** The podium's east face in world x, where the skybridge ends, and the bridge's centre line in world z. */
export function aiEngBridgeLanding(p:AiEngPlan){return {x:p.x+AIENG.tiers[0].r[1],z:p.z+AIENG.bridge.z,y:AIENG.bridge.floor*F};}

/**
 * The drawn scene: the four towers' map models and the planting on the block go; the building stands there. The
 * planned scene (and with it every street, walk, the railway and other buildings) is unchanged.
 */
export function presentAiEngineering<S extends Pick<Scene3D,'financial'>>(scene:S):S&{aiEngineering?:AiEngPlan}{
 const p=planAiEngineering(scene),f=scene.financial;if(!p||!f)return scene;
 const [x0,x1,z0]=AIENG.tiers[0].r,pz1=AIENG.plaza.r[3],inside=(x:number,z:number)=>x>p.x+x0-.6&&x<p.x+x1+.6&&z>p.z+z0-.6&&z<p.z+pz1+.3;
 return {...scene,aiEngineering:p,financial:{...f,
  buildings:f.buildings.filter(b=>!(AIENG_CLEARED_IDS as readonly string[]).includes(b.id)),
  perimeterTrees:f.perimeterTrees.filter(([x,z])=>!inside(f.x+x,f.z+z))}};
}

export interface AiEngParts{solid:Inst[];glass:Inst[];panels:Inst[];lights:Inst[];balls:Inst[];cyl:Inst[]}
/** The building in world space: instanced boxes, cylinders and spheres in the shared palette. */
export function aiEngParts(p:AiEngPlan,base:number):AiEngParts{
 const A=AIENG,K=A.colors,out:AiEngParts={solid:[],glass:[],panels:[],lights:[],balls:[],cyl:[]};
 const box=(list:Inst[],x0:number,x1:number,z0:number,z1:number,y0:number,y1:number,c:string)=>list.push({p:[p.x+(x0+x1)/2,base+y0,p.z+(z0+z1)/2],s:[x1-x0,y1-y0,z1-z0],c});
 const shrub=(x:number,y:number,z:number,r:number,c:string=K.shrub)=>out.balls.push({p:[p.x+x,base+y+r*.8,p.z+z],s:[r,r*.85,r],c});
 const tree=(x:number,y:number,z:number,s=1,c:string=K.leaf)=>{out.cyl.push({p:[p.x+x,base+y,p.z+z],s:[.07*s,.42*s,.07*s],c:K.trunk});out.balls.push({p:[p.x+x,base+y+.62*s,p.z+z],s:[.3*s,.27*s,.3*s],c});};
 // A glass block: green-gray glass inside its outline, an ivory slab at every storey's floor line and its top,
 // dark-bronze mullions and a champagne fin every third bay on all four faces.
 const glassBlock=([x0,x1,z0,z1]:readonly number[],y0:number,y1:number,skipSouth?:[number,number])=>{
  // With skipSouth, the double-height atrium is carved out of the block's south face (no glass or floor slab in it).
  const cut=skipSouth&&{ax0:skipSouth[0],ax1:skipSouth[1],az:z1-A.atrium.depth,ah:A.atrium.h};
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
    if(skipSouth&&az===z1&&bz===z1&&x>skipSouth[0]-.05&&x<skipSouth[1]+.05&&y0<A.atrium.h)continue;
    const fin=i%3===0,dx=along==='x'?(fin?.05:.03):(fin?.14:.04),dz=along==='x'?(fin?.14:.04):(fin?.05:.03);
    box(out.solid,x-dx/2,x+dx/2,z-dz/2,z+dz/2,y0,y1,fin?K.fin:K.mullion);}}
 };
 // Stepped podium: tier 0 (lobby with the atrium, Floor 2 with the skybridge), then three set-back planted tiers.
 A.tiers.forEach((t,i)=>{const y0=i===0?0:A.tiers[i-1].top;glassBlock(t.r,y0,t.top,i===0?[A.atrium.x0,A.atrium.x1]:undefined);
  // The terrace each tier leaves on the one below: a planted strip and shrubs round the step.
  if(i>0){const [ox0,ox1,oz0,oz1]=A.tiers[i-1].r,[ix0,ix1,iz0,iz1]=t.r;
   for(const [a0,a1,b0,b1] of [[ox0+.1,ox1-.1,oz0+.1,iz0-.1],[ox0+.1,ox1-.1,iz1+.1,oz1-.1],[ox0+.1,ix0-.1,iz0,iz1],[ix1+.1,ox1-.1,iz0,iz1]])box(out.solid,a0,a1,b0,b1,y0+.1,y0+.16,K.green);
   for(let x=ix0;x<=ix1+.01;x+=.9)for(const z of [(oz0+iz0)/2,(oz1+iz1)/2])shrub(x,y0+.16,z,.12,(Math.round(x*10)%3===0)?K.bloom:K.shrub);}});
 // The roof of the top tier round the tower: a planted terrace too.
 {const t=A.tiers[3],[x0,x1,z0,z1]=t.r,[tx0,tx1,tz0,tz1]=A.tower.r,y=t.top+.1;
  for(const [a0,a1,b0,b1] of [[x0+.1,x1-.1,z0+.1,tz0-.1],[x0+.1,x1-.1,tz1+.1,z1-.1],[x0+.1,tx0-.1,tz0,tz1],[tx1+.1,x1-.1,tz0,tz1]])box(out.solid,a0,a1,b0,b1,y,y+.06,K.green);
  for(const [x,z] of [[-2.6,-1.9],[2.6,-1.9],[-2.6,1.9],[2.6,1.9]])tree(x,y+.06,z,.8);}
 // The central tall glass volume, in an ivory frame: corner piers and a crown.
 {const [x0,x1,z0,z1]=A.tower.r,y0=A.tiers[3].top,y1=A.tower.top;glassBlock(A.tower.r,y0,y1);
  for(const x of [x0,x1])for(const z of [z0,z1])box(out.solid,x-.14,x+.14,z-.14,z+.14,y0,y1+.35,K.frame);
  for(const z of [z0,z1])box(out.solid,x0-.14,x1+.14,z-.14,z+.14,y1+.2,y1+.4,K.frame);
  for(const x of [x0,x1])box(out.solid,x-.14,x+.14,z0-.14,z1+.14,y1+.2,y1+.4,K.frame);
  // Rooftop garden: a lawn, planters with small trees and a bronze pergola over seating.
  box(out.solid,x0+.1,x1-.1,z0+.1,z1-.1,y1+.1,y1+.16,K.green);
  for(const [x,z] of [[1.3,-1.1],[1.3,1.1],[-1.4,1.2]])tree(x,y1+.16,z,.75,x<0?K.bloom:K.leaf);
  const pg=A.pergola,[px0,px1,pz0,pz1]=pg.r;
  for(const x of [px0,px1])for(const z of [pz0,pz1])box(out.solid,x-.03,x+.03,z-.03,z+.03,y1+.16,y1+.16+pg.h,K.fin);
  for(let x=px0;x<=px1+.01;x+=.2)box(out.solid,x-.015,x+.015,pz0-.05,pz1+.05,y1+.16+pg.h,y1+.16+pg.h+.04,K.fin);
  box(out.solid,px0+.3,px1-.3,-.12,.12,y1+.16,y1+.3,K.stone);}
 // The double-height public atrium: clear glass in an ivory frame, a warm back wall, and the swirl light sculpture.
 {const a=A.atrium,z1=A.tiers[0].r[3];
  box(out.glass,a.x0,a.x1,z1-.02,z1+.01,0,a.h,K.glass);
  box(out.solid,a.x0-.12,a.x0,z1-.05,z1+.06,0,a.h+.1,K.frame);box(out.solid,a.x1,a.x1+.12,z1-.05,z1+.06,0,a.h+.1,K.frame);
  box(out.solid,a.x0-.12,a.x1+.12,z1-.05,z1+.06,a.h,a.h+.12,K.frame);
  box(out.solid,a.x0,a.x1,z1-a.depth,z1,0,.03,K.stone);                                        // the atrium's stone floor
  box(out.lights,a.x0+.05,a.x1-.05,z1-a.depth-.02,z1-a.depth,.05,a.h-.05,K.glow);
  // The swirl: a warm gold ribbon spiralling up round a slim lit core, on a stone plinth, in the atrium's middle.
  {const cz=z1-a.depth/2;box(out.solid,-.32,.32,cz-.32,cz+.32,.03,.12,K.stone);box(out.lights,-.025,.025,cz-.025,cz+.025,.12,a.h-.15,K.glow);
   for(let i=0;i<36;i++){const t=i/36,ang=t*Math.PI*5,r=.12+.22*Math.sin(Math.PI*t),x=Math.cos(ang)*r,z=cz+Math.sin(ang)*r;
    out.lights.push({p:[p.x+x,base+.18+t*(a.h-.4),p.z+z],s:[.16,.04,.06],r:-ang,c:K.swirl});}}
  // Lit doors in the middle of the atrium glass.
  box(out.lights,-.3,.3,z1+.01,z1+.02,.02,.55,K.glow);for(const x of [-.32,0,.32])box(out.solid,x-.02,x+.02,z1+.01,z1+.04,.02,.58,K.fin);box(out.solid,-.34,.34,z1+.01,z1+.04,.55,.6,K.fin);}
 // The entrance plaza: paving, two paths on to the north walk, trees in grates and planting beds.
 {const [x0,x1,z0,z1]=A.plaza.r;box(out.solid,x0,x1,z0,z1,0,.04,K.paving);
  for(const x of A.plaza.paths)box(out.solid,x-.25,x+.25,z1,A.plaza.walkZ,0,.04,K.path);
  box(out.solid,-1.0,1.0,z0,z1,.04,.05,K.stone);
  for(const x of [-4.4,-2.2,2.2,4.4]){tree(x,.04,5.4,.85,Math.abs(x)>3?K.bloom:K.leaf);box(out.solid,x-.22,x+.22,5.18,5.62,.04,.07,K.stone);}
  for(const [bx0,bx1] of [[-3.3,-2.7],[2.7,3.3],[-1.9,-1.3],[1.3,1.9]]){box(out.solid,bx0,bx1,4.75,5.95,.04,.12,K.stone);box(out.solid,bx0+.05,bx1-.05,4.8,5.9,.12,.17,K.green);
   for(const z of [5.0,5.35,5.7])shrub((bx0+bx1)/2,.17,z,.08,z===5.35?K.bloom:K.shrub);}}
 return out;
}
