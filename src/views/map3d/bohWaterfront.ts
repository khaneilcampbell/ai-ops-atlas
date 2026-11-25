import type {Inst} from './models';
import {BOH_FINISH} from './bohFinish';
import {BOH_HEIGHTS,BOH_MODEL} from './businessHqPlan';

/**
 * Business Operations Center's waterfront additions (Khaneil, 2026-11-25 concept render; "keep tower, add around it"):
 * built in code around the Blender model, which stays as it is (its tower, atrium, spire and curtain wall untouched).
 *
 * - Wave terraces: curved ivory slabs at every floor line of the Investment Operations wing's front, their edges
 *   flowing in a wave, each planted along its edge, with champagne-bronze fins between them in front of the glass.
 * - The top deck: the wing's upper roof, with two slim round residential towers side by side at the back, in the
 *   Center's own finishes (Nov 25: "match the building design"): its green-gray glass, champagne-bronze fins, an ivory
 *   balcony ring at every storey that lights up at night, an ivory round cap on a champagne crown, a pool, a glass canopy over a plaza, and a circular
 *   sunken garden with a ring path and a tree in the middle, facing the city.
 *
 * Model space as the build script and businessHqInteriorPlan: x east, y toward the back of the plot (map -z), heights
 * above the terrace top, origin at the Center's centre. The interior (businessHqInteriorPlan) reads the same constants.
 */
const W=BOH_MODEL.westWing,U=BOH_MODEL.westWingUpper,STOREY=BOH_HEIGHTS.storey;
export const WATERFRONT={
 storey:STOREY,
 /** Wave terraces: the face they stand on (y), its x span, the slab heights, and the wave of their depth. */
 terraces:[
  {face:W.y0,x0:W.x0,x1:W.x1,heights:[STOREY,2*STOREY,3*STOREY],depth:.32,wave:.18,period:3},
  {face:U.y0,x0:U.x0,x1:U.x1,heights:[W.h+.12+STOREY,W.h+.12+2*STOREY,W.h+.12+3*STOREY],depth:.26,wave:.12,period:2.7},
 ],
 slab:.07,
 /** The top deck: the upper block's roof garden (build script zu: wall top, .12 stone, the lawn's .03). */
 deck:{x0:U.x0,x1:U.x1,y0:U.y0,y1:U.y1,h:U.h+.12+.03},
 /** Two slim round towers side by side at the deck's back: centre x, y, radius, storeys. A GLB jacaranda stands between them. */
 towers:[{x:-8.95,y:2.6,r:.72,storeys:BOH_HEIGHTS.roundTower},{x:-5.6,y:2.6,r:.72,storeys:BOH_HEIGHTS.roundTower}],
 balcony:.13,
 pool:{x0:-7.4,x1:-5.2,y0:-1.3,y1:-.5},
 canopy:{x0:-7.4,x1:-5.1,y0:.1,y1:1.4,h:.6},
 sunken:{x:-8.6,y:.4,r:.75},
 colors:{slab:'#efe6d2',ring:'#efe6d2',towerGlass:BOH_FINISH.glass,cap:'#efe6d2',crown:BOH_FINISH.champagne,mullion:BOH_FINISH.mullion,green:'#5b8a4c',shrub:'#4a7a3e',bloom:'#b48bc9',path:'#e5dfd0',water:'#7fc4d6',trunk:'#7a6248',fin:BOH_FINISH.champagne,stone:BOH_FINISH.stone},
} as const;

/** A terrace slab's depth out from its face at x: a wave along the front. */
export function terraceDepth(t:typeof WATERFRONT.terraces[number],x:number){return t.depth+t.wave*Math.sin(2*Math.PI*(x-t.x0)/t.period);}
/** Where a terrace's pieces break along x: short straight runs that follow the wave. */
export function terraceBreaks(t:typeof WATERFRONT.terraces[number],n=14){return Array.from({length:n+1},(_,i)=>t.x0+(t.x1-t.x0)*i/n);}
/** A tower's top (the roof under its cap), above the terrace top. */
export const towerTop=(t:typeof WATERFRONT.towers[number])=>WATERFRONT.deck.h+t.storeys*STOREY;

export interface WaterfrontParts{solid:Inst[];glass:Inst[];cyl:Inst[];balls:Inst[];water:Inst[];
 /** The towers' glass drums, and their balcony rings (lit at night). */
 drums:Inst[];rings:Inst[];
 /** Flat glass in the drums' material: the bridge link's walls. */
 panels:Inst[]}
/** The additions in world space, for the map: at the Center's centre (cx, cz) on the terrace (base). */
export function waterfrontParts(cx:number,cz:number,base:number):WaterfrontParts{
 const F=WATERFRONT,K=F.colors,out:WaterfrontParts={solid:[],glass:[],cyl:[],balls:[],water:[],drums:[],rings:[],panels:[]};
 const p=(x:number,h:number,y:number):[number,number,number]=>[cx+x,base+h,cz-y];
 const box=(list:Inst[],x0:number,x1:number,y0:number,y1:number,h0:number,h1:number,c:string,r=0)=>list.push({p:p((x0+x1)/2,h0,(y0+y1)/2),s:[Math.abs(x1-x0),h1-h0,Math.abs(y1-y0)],c,...(r?{r}:{})});
 // Wave terraces: per run, a slab out to the wave, a planted strip on its outer half, a shrub, and a fin to the slab above.
 for(const t of F.terraces){const xs=terraceBreaks(t);
  t.heights.forEach((h,k)=>{for(let i=0;i<xs.length-1;i++){const x0=xs[i],x1=xs[i+1],xm=(x0+x1)/2,d=terraceDepth(t,xm);
   box(out.solid,x0,x1,t.face-d,t.face,h-F.slab,h,K.slab);
   box(out.solid,x0,x1,t.face-d+.03,t.face-d*.45,h,h+.05,K.green);
   if(i%2===0)out.balls.push({p:p(xm,h+.1,t.face-d*.7),s:[.09,.08,.09],c:i%4===0?K.bloom:K.shrub});
   if(k<t.heights.length-1&&i%2===1)box(out.solid,xm-.02,xm+.02,t.face-d+.02,t.face-d+.06,h,t.heights[k+1]-F.slab,K.fin);}});}
 // The lower roof's front terrace (its planter is the model's): shrubs and flowers along it.
 for(let x=W.x0+.5;x<W.x1-.3;x+=.9)out.balls.push({p:p(x,W.h+.12+.22,W.y0+.25),s:[.14,.12,.14],c:x<-8?K.bloom:K.shrub});
 // The bridge link: a glazed block on the wing's west face, the lower block's height, in the Center's glass with
 // dark-bronze mullions, a stone base and an ivory stone cap; the station bridge runs into its west glass at Floor 2.
 {const L=BOH_MODEL.bridgeLink,h=W.h;
  box(out.solid,L.x0-.04,L.x1,L.y0-.04,L.y1+.04,0,.12,K.stone);
  box(out.panels,L.x0,L.x1,L.y0,L.y1,.12,h,K.towerGlass);
  box(out.solid,L.x0-.06,L.x1,L.y0-.06,L.y1+.06,h,h+.14,K.slab);
  for(let k=1;k<4;k++)box(out.solid,L.x0-.03,L.x0,L.y0,L.y1,k*STOREY-.03,k*STOREY+.03,K.mullion);
  for(let i=0;i<=4;i++){const y=L.y0+(L.y1-L.y0)*i/4;box(out.solid,L.x0-.03,L.x0,y-.025,y+.025,.12,h,i%2?K.mullion:K.fin);}
  for(const y of [L.y0,L.y1]){box(out.solid,L.x0-.04,L.x0+.03,y-.035,y+.035,.12,h,K.mullion);for(let k=1;k<4;k++)box(out.solid,L.x0,L.x1,y-.03,y+.03,k*STOREY-.03,k*STOREY+.03,K.mullion);}}
 // The top deck: paving, the pool, the glass canopy on bronze posts, a curving path, the sunken garden, the towers.
 const D=F.deck,pl=F.pool,cn=F.canopy,sg=F.sunken;
 box(out.solid,pl.x0-.08,pl.x1+.08,pl.y0-.08,pl.y1+.08,D.h,D.h+.06,K.stone);box(out.water,pl.x0,pl.x1,pl.y0,pl.y1,D.h+.06,D.h+.075,K.water);
 box(out.solid,cn.x0-.05,cn.x1+.05,cn.y0-.05,cn.y1+.05,D.h,D.h+.025,K.path);
 for(const x of [cn.x0,cn.x1])for(const y of [cn.y0,cn.y1])box(out.solid,x-.025,x+.025,y-.025,y+.025,D.h,D.h+cn.h,K.fin);
 box(out.glass,cn.x0,cn.x1,cn.y0,cn.y1,D.h+cn.h,D.h+cn.h+.03,K.towerGlass);
 for(const y of [cn.y0,cn.y1])box(out.solid,cn.x0,cn.x1,y-.02,y+.02,D.h+cn.h-.04,D.h+cn.h,K.fin);
 for(let i=0;i<10;i++){const a0=Math.PI*(.15+.07*i),a1=a0+Math.PI*.07,u=[sg.x+Math.cos(a0)*1.15,sg.y+Math.sin(a0)*1.15],v=[sg.x+Math.cos(a1)*1.15,sg.y+Math.sin(a1)*1.15];
  out.solid.push({p:p((u[0]+v[0])/2,D.h,(u[1]+v[1])/2),s:[.22,.03,Math.hypot(v[0]-u[0],v[1]-u[1])+.02],r:Math.atan2(v[0]-u[0],-(v[1]-u[1])),c:K.path});}
 // Sunken garden: a raised stone kerb, a step down, a ring path, a lawn and one tree in the middle.
 const n=18;for(let i=0;i<n;i++){const a0=i/n*Math.PI*2,a1=(i+1)/n*Math.PI*2;
  for(const [r,w,h,c] of [[sg.r,.1,.12,K.stone],[sg.r-.13,.12,.04,K.path]] as const){const u=[sg.x+Math.cos(a0)*r,sg.y+Math.sin(a0)*r],v=[sg.x+Math.cos(a1)*r,sg.y+Math.sin(a1)*r];
   out.solid.push({p:p((u[0]+v[0])/2,D.h,(u[1]+v[1])/2),s:[w,h,Math.hypot(v[0]-u[0],v[1]-u[1])+.02],r:Math.atan2(v[0]-u[0],-(v[1]-u[1])),c});}}
 for(const r of [0,Math.PI/6,Math.PI/3])out.solid.push({p:p(sg.x,D.h,sg.y),s:[(sg.r-.24)*1.93,.02,(sg.r-.24)*1.93],r,c:K.green});
 out.cyl.push({p:p(sg.x,D.h,sg.y),s:[.07,.42,.07],c:K.trunk});out.balls.push({p:p(sg.x,D.h+.55,sg.y),s:[.3,.26,.3],c:K.bloom});
 // The towers, in the Center's finishes: a green-gray glass drum on an ivory stone base, dark-bronze mullions round
 // it (every third a champagne fin, as on the wing), an ivory balcony ring at every storey (lit at night), a champagne crown band and an ivory round cap.
 for(const t of F.towers){const top=towerTop(t),fins=12;
  out.drums.push({p:p(t.x,D.h,t.y),s:[2*t.r,top-D.h,2*t.r],c:K.towerGlass});
  out.cyl.push({p:p(t.x,D.h,t.y),s:[2*(t.r+.04),.35,2*(t.r+.04)],c:K.stone});
  for(let i=0;i<fins;i++){const a=i/fins*Math.PI*2,fx=t.x+Math.cos(a)*(t.r+.015),fy=t.y+Math.sin(a)*(t.r+.015);
   out.solid.push({p:p(fx,D.h+.35,fy),s:[.035,top-D.h-.35,.05],r:Math.atan2(Math.cos(a),-Math.sin(a)),c:i%3===0?K.crown:K.mullion});}
  for(let k=1;k<=t.storeys;k++)out.rings.push({p:p(t.x,D.h+k*STOREY-.05,t.y),s:[2*(t.r+F.balcony),.05,2*(t.r+F.balcony)],c:K.ring});
  out.cyl.push({p:p(t.x,top,t.y),s:[2*(t.r+.05),.08,2*(t.r+.05)],c:K.crown});
  out.balls.push({p:p(t.x,top+.08,t.y),s:[t.r+.02,.32,t.r+.02],c:K.cap});}
 return out;
}
