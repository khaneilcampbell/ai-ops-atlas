import {STADIUM_SCALE,type StadiumPlan} from './stadiumPlan';
export {STADIUM_SCALE};
import type {Pt} from './roads';

// Three-free half of stadiumGeometry.ts: sizes, roof heights and plan points. The map's 2D layer and
// the detail panel read these at start-up, so keeping 'three' out of this file keeps the 3D engine
// out of the app's first download. stadiumGeometry.ts re-exports everything here.

/**
 * Atlas Stadium (Khaneil, 2026-11-07: steel-truss sports centre from Khaneil's reference screenshots): two
 * glass halls on a white podium under thin sloping roofs. The main arena hall's roof rises from
 * the entrance (east) to the far end (west) and curls up at the eaves and corners. It sits on
 * planar Warren trusses and a purlin grid, with white zig-zag bracing outside the glass and tree
 * columns at the corners. A lower practice hall stands off the north side, and a wide stair runs
 * on a diagonal from the forecourt up to the podium deck at the main gate.
 *
 * Every size lives here in design units: an 8 x 7 box, measured from its centre (x east, z south)
 * and from the terrace top. The map draws it STADIUM_SCALE times larger (stadiumPlan.ts). The main
 * hall mirrors across its long axis (z = 0). The practice hall and the diagonal stair break that
 * symmetry on purpose, as in the reference.
 */
export const STADIUM={
 /** Main hall glass line: x from x0 to x1, z from -z to z. */
 hall:{x0:-3.4,x1:2.6,z:1.85},
 /** White podium under the main hall, running east past the hall as the entrance deck. */
 podium:{h:.45,slab:.08,x0:-3.55,x1:3.4,z:1.95,inset:.18,column:.5},
 /** Main roof: a thin plane from `low` (east) to `high` (west), `over` past the glass, curling up by `curl` at the eaves. */
 roof:{low:1.75,high:2.45,over:.32,thick:.06,curl:.14,edge:.62,seg:{x:17,z:10}},
 /** Practice hall, north of the main hall (z0 is its far side), and its own podium and roof. */
 practice:{x0:-2,x1:-.4,z0:-2.95,z1:-2.05,low:1.05,high:1.3,over:.25,curl:.08,podium:{x0:-2.1,x1:-.3,z0:-3.08}},
 /** Planar trusses across the short span (Warren web), `panels` per truss, `depth` deep. */
 trusses:{main:14,practice:5,panels:8,depth:.2},
 /** Purlins along the length of each roof, under the sheeting. */
 purlins:{main:9,practice:5},
 /** Zig-zag bracing bays outside the glass: long faces, end faces, practice faces. */
 bracing:{long:10,short:6,practice:4,off:.07},
 /** Tree columns: a concrete pier that splits into `struts` splayed steel arms holding the eave. */
 trees:{struts:5,pier:.32,reach:.42,east:[-.62,.62]},
 /** Mullion spacing on every glass wall, and the transom heights above the podium. */
 mullion:.28,transoms:[.42,.84],
 /** Grand stair: one straight flight square to the entrance, from the gate up to the entrance deck. */
 stair:{steps:7,width:1.7},
 /**
  * Gates: the main gate is the grand stair's foot, `foot` east of the centre, where the roads and
  * walks from Profile Tower, the Financial District, the airport and Stadium Station arrive. Two
  * short side flights come down off the podium's long sides at x = side.x.
  */
 gate:{foot:4.45,width:1.2,side:{x:1.6,run:.45,steps:3,width:.7}},
 /**
  * The ring the grounds keep clear: pools, palms and street lights stay outside it. Its centre sits
  * `cx` west of the box centre, because the main hall grows west toward the ocean (Khaneil, 14:34) while
  * the entrance and the gate stay put.
  */
 ring:{cx:-.25,rx:4.38,rz:3.65},
 /** Slim light poles along the practice hall's north side. */
 poles:4,
} as const;

/** Main roof height at (x, z) above the terrace, before its thickness: the slope plus the curled eaves. */
export type RoofSpec={x0:number;x1:number;z0:number;z1:number;low:number;high:number;curl:number;edge:number};
export const mainRoof:RoofSpec={x0:STADIUM.hall.x0-STADIUM.roof.over,x1:STADIUM.hall.x1+STADIUM.roof.over,z0:-STADIUM.hall.z-STADIUM.roof.over,z1:STADIUM.hall.z+STADIUM.roof.over,low:STADIUM.roof.low,high:STADIUM.roof.high,curl:STADIUM.roof.curl,edge:STADIUM.roof.edge};
export const P=STADIUM.practice;
export const practiceRoof:RoofSpec={x0:P.x0-P.over,x1:P.x1+P.over,z0:P.z0-P.over,z1:P.z1+P.over,low:P.low,high:P.high,curl:P.curl,edge:STADIUM.roof.edge};
export const ease=(n:number,edge:number)=>{const t=Math.max(0,Math.min(1,(n-edge)/(1-edge)));return t*t;};
export function roofAt(r:RoofSpec,x:number,z:number){
 const cx=(r.x0+r.x1)/2,cz=(r.z0+r.z1)/2,hx=(r.x1-r.x0)/2,hz=(r.z1-r.z0)/2;
 const t=Math.max(0,Math.min(1,(r.x1-x)/(r.x1-r.x0))),nx=Math.min(1,Math.abs(x-cx)/hx),nz=Math.min(1,Math.abs(z-cz)/hz);
 // Upswept eaves: most along the long sides, a little at the ends, most of all at the four tips.
 const ex=ease(nx,r.edge),ez=ease(nz,r.edge);
 return r.low+(r.high-r.low)*t**1.2+r.curl*(ez+.5*ex+ex*ez);
}
export const mainRoofAt=(x:number,z:number)=>roofAt(mainRoof,x,z);
export const practiceRoofAt=(x:number,z:number)=>roofAt(practiceRoof,x,z);
/** Highest point of the roof above the terrace: the main roof's curled west tips. */
export const stadiumCrown=()=>(STADIUM.roof.high+2.5*STADIUM.roof.curl)*STADIUM_SCALE;
export const stadiumCentre=(a:Pick<StadiumPlan,'x'|'z'|'w'|'d'>):Pt=>[a.x+a.w/2,a.z+a.d/2];
/** Centre of the grounds' ring, in world units. */
export const stadiumRingCentre=(a:Pick<StadiumPlan,'x'|'z'|'w'|'d'>):Pt=>{const [x,z]=stadiumCentre(a);return [x+STADIUM.ring.cx*STADIUM_SCALE,z];};
/** Street-level point where the grand stair lands: every stadium road and walk ends here. */
export const stadiumGate=(a:Pick<StadiumPlan,'x'|'z'|'w'|'d'>):Pt=>{const [x,z]=stadiumCentre(a);return [x+STADIUM.gate.foot*STADIUM_SCALE,z];};
/** Where the two side flights land, as offsets from the centre, in design units: north, then south. */
export function sideGateFeet():Pt[]{
 const {x,run}=STADIUM.gate.side,z=STADIUM.podium.z+run;
 return [[x,-z],[x,z]];
}
/** Foot and top of the grand stair, in design units: it climbs straight west from the main gate to the deck. */
export function stairLine(){
 const foot:Pt=[STADIUM.gate.foot,0],top:Pt=[STADIUM.podium.x1,0];
 return {foot,top,len:foot[0]-top[0]};
}
/** Tree column piers, in design units: the main hall's four corners and two on the entrance face. */
export function treeColumns():Pt[]{
 const H=STADIUM.hall,o=.18,out:Pt[]=[];
 for(const x of [H.x0-o,H.x1+o])for(const z of [-H.z-o,H.z+o])out.push([x,z]);
 for(const z of STADIUM.trees.east)out.push([H.x1+o,z]);
 return out;
}
/** x of each main-hall truss, evenly across the roof, just inside its ends. */
export const trussXs=(n:number=STADIUM.trusses.main,r:RoofSpec=mainRoof)=>Array.from({length:n},(_,k)=>r.x0+.2+(r.x1-r.x0-.4)*k/(n-1));

/**
 * The plaza on the stadium lot, in world units: a ring of trees (drawn as palms) round the
 * building with planted beds between them, and lit bollards round the ring and along the main
 * approach. The gates and their approaches stay open.
 */
export function stadiumPlaza(a:Pick<StadiumPlan,'x'|'z'|'w'|'d'>){
 const [cx,cz]=stadiumCentre(a),[rx0]=stadiumRingCentre(a),K=STADIUM_SCALE,R=STADIUM.ring,G=STADIUM.gate,trees:Pt[]=[],beds:Pt[]=[],bollards:Pt[]=[];
 const feet=sideGateFeet().map(([x,z]):Pt=>[cx+x*K,cz+z*K]),gate=stadiumGate(a);
 const open=(p:Pt,pad:number)=>Math.abs(p[1]-cz)<G.width*K/2+pad&&p[0]>cx||feet.some(f=>Math.hypot(p[0]-f[0],p[1]-f[1])<pad+.6);
 const ring=(grow:number,n:number,phase:number,out:Pt[],pad:number)=>{
  for(let k=0;k<n;k++){const t=(k+phase)/n*Math.PI*2,p:Pt=[rx0+(R.rx*K+grow)*Math.cos(t),cz+(R.rz*K+grow)*Math.sin(t)];if(!open(p,pad))out.push(p);}
 };
 ring(1.05,26,0,trees,.5);ring(1.05,10,.5,beds,.45);ring(.4,20,.25,bollards,.25);
 // Two lines of bollards lead from the main gate to the edge of the lot.
 for(let x=gate[0]+.2;x<a.x+a.w+1.8;x+=.45)for(const side of [-1,1])bollards.push([x,cz+side*(G.width*K/2+.35)]);
 return {trees,beds,bollards};
}
