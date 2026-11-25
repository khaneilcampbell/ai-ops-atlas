import {financialDimensions,financialHeight} from './financialArchitecture';
import {financialBrand} from "./financialBrands";
import type {Point,Rect,Scene3D,Tree} from './scene';
import {pathClear,type Pt} from './roads';
import {distanceToRoad} from './highway';
import {airportFootprint} from './airport';
import {routeAround} from './routing';
import {CITY_SPACING,cityEnvelope} from './citySpacing';
import {CIRCA} from './circaPlan';
export const FINANCIAL_PARK_KEY='service:financial-park';
export const FINANCIAL_KEY='service:financial-district';
export const financialKey=(id:string)=>`service:financial:${id}`;
export const FINANCIAL={width:44,originalWidth:20,expansion:24,depth:15,streetZ:12.7,northWalkZ:11.95,promenadeZ:14.1,towerWidth:3,towerDepth:2.6,crossings:[10,20,34],parkTreeRadius:.65,perimeterTreeRadius:.6,park:{x:15.5,z:2.3,w:9,d:9.3}} as const;
const BUILDING_LAYOUT=[
 {id:'banks',name:'Banks',x:4,z:4,rise:1.32,style:'glass',role:'Account Review Analyst',purpose:'Planned read-only account overview from local statements or approved aggregated data.'},
 {id:'residence',name:'Residence',x:3.5,z:9,rise:1.24,style:'balcony',role:'Residence Planning Coordinator',purpose:'Planned residential spaces and household financial planning.'},
 {id:'budget',name:'Spending & Budget',x:14.5,z:9.5,rise:1.08,style:'stepped',role:'Budget Review Analyst',purpose:'Planned spending categories, budgets and variance reviews from local imports.'},
 {id:'investments',name:'Investments',x:9.8,z:6.8,rise:1.48,style:'crown',role:'Investment Records Analyst',purpose:'Planned read-only holdings and statement summaries. No trading or money movement.'},
 {id:'records',name:'Bills & Records',x:15.7,z:4.3,rise:1.12,style:'articulated',role:'Bills & Records Coordinator',purpose:'Planned subscription, bill, tax and receipt organization. No automatic payments.'},
 {id:'insurance',name:'Insurance',x:-20,z:4,rise:1.18,style:'articulated',role:'Insurance Records Analyst',purpose:'Planned local policy, coverage and renewal records. No purchases or provider messaging.'},
 {id:'business-finance',name:'Business Finance',x:-13,z:4.2,rise:1.35,style:'glass',role:'Business Finance Analyst',purpose:'Planned read-only business cash-flow and statement reviews from local imports.'},
 {id:'financial-planning',name:'Financial Planning',x:-20,z:9,rise:1.1,style:'stepped',role:'Financial Planning Analyst',purpose:'Planned budgeting and scenario reviews. No transactions or investment execution.'},
 {id:'harbor-residence',name:'Harbor Residence',x:-12.5,z:9.2,rise:1.22,style:'balcony',role:'Harbor Residence Coordinator',purpose:'Planned residential and household organization spaces. No financial services connected.'},
 // West waterfront parcel by the highway; already district-local, so no expansion offset.
 {id:'circa',name:'Ellipse Residences',x:CIRCA.x-FINANCIAL.expansion,z:CIRCA.z,rise:CIRCA.rise,style:'twin',role:'Residential Amenities Planning Coordinator',purpose:'Planned twin-tower residence.'},
] as const;
export const FINANCIAL_BUILDINGS=BUILDING_LAYOUT.map(b=>{const brand=financialBrand(b.id);return {...b,name:brand?.name??b.name,role:brand?.role??b.role,purpose:brand?.purpose??b.purpose};});
export interface FinancialPark extends Rect {
 paths:Pt[][];
 /** The water channel down the promenade's axis to the station (corner x/z, size, water height). */
 pools:(Rect&{rise:number})[];
 /** The round fountain at the channel's head, in front of the station's arched entrance. */
 fountain:{x:number;z:number;r:number};
 /** Low terraced garden pavilions flanking the axis: curving planted tiers, stepping up toward the middle. */
 terraces:(Rect&{tiers:number})[];
 trees:Pt[];
 /** Purple flowering trees among the groves (the city's blossom trees). */
 blossoms:Pt[];
 /** Benches: x, z and, optionally, the turn (radians, about the vertical) of the bench's back. */
 benches:([number,number]|[number,number,number])[];lights:Pt[];
 /** Curved pergola canopies over seating: arc centre, radius of the arc's middle line, start and end angle (radians, x = cos, z = sin), depth across. */
 pergolas:{x:number;z:number;r:number;a0:number;a1:number;depth:number}[];
 /** Paved arrival forecourt and promenade, flower beds, shrubs and a sculpture. */
 rings:{x:number;z:number;r:number}[];beds:(Rect&{c:string})[];shrubs:[number,number,number][];plazas:Rect[];sculptures:Pt[];
}
/**
 * Financial Park as the station's arrival garden (Khaneil, 2026-11-25, Integrated Rail Station & Financial Park blueprint):
 * (Nov 25, waterfront render: a water channel and fountain on the axis to the station's arched entrance, terraced
 * garden pavilions either side, purple flowering trees in the groves) a paved forecourt at Business District Rail Station's park front, a wide promenade straight from the station's door and
 * ramp to the district's walk (x 21.8 is still the ramp's walk, so the stairs land on it), still reflecting pools either
 * side, a curved pergola over seating in the west garden and a gently curved shade pergola on the east, small tree
 * groves and planting beds. Everything stays south of the station's frontage (local z > 4.8).
 */
export function financialPark():FinancialPark{
 // The axis is the station's: its arched entrance is centred on x 20.8 (station-local 0).
 // Its water stands just above the promenade's paving (.076), in a raised stone kerb.
 const pools=[{x:20.45,z:6.95,w:.7,d:3.55,rise:.1}];
 const beds:(Rect&{c:string})[]=[{x:15.8,z:4.15,w:1.3,d:.55,c:'#d98b9a'},{x:23.6,z:4.15,w:.75,d:.5,c:'#e6c35c'},{x:15.65,z:7.3,w:.4,d:.7,c:'#b48bc9'},{x:15.65,z:8.8,w:.4,d:.7,c:'#ece6d6'}];
 return {...FINANCIAL.park,
 paths:[[[21.8,FINANCIAL.northWalkZ],[21.8,4.55]],
  [[18.05,5.2],[23.5,5.2],[23.5,11.15],[18.05,11.15],[18.05,5.2]],
  [[17.65,8.4],[18.05,8.4]]],
 pools,fountain:{x:20.8,z:6.35,r:.5},
 terraces:[{x:18.4,z:6.1,w:.95,d:4.7,tiers:3},{x:22.2,z:6.1,w:.95,d:4.7,tiers:3}],
 trees:[[16.1,6.25],[16.9,10.15]],
 blossoms:[[16.9,6.25],[16.1,10.15],[16,5.05]],
 benches:[[16.02,9.03,Math.atan2(Math.cos(Math.PI*5/6),Math.sin(Math.PI*5/6))],[16.02,7.78,Math.atan2(Math.cos(Math.PI*7/6),Math.sin(Math.PI*7/6))],[24.1,7.4,Math.PI/2],[24.1,9.4,Math.PI/2]],
 lights:[[19.55,6.4],[19.55,8.4],[19.55,10.4],[17.6,4.6],[24.1,4.6]],
 pergolas:[{x:17.1,z:8.4,r:1.25,a0:Math.PI*125/180,a1:Math.PI*235/180,depth:.6},{x:36.1,z:8.4,r:12,a0:Math.PI-.167,a1:Math.PI+.167,depth:.55}],
 rings:[],
 beds,
 shrubs:[[15.75,6.9,.2],[15.75,9.9,.2],[24.25,6.1,.18],[24.25,10.7,.18],[17.5,10.9,.18],[17.5,5.9,.18]],
 plazas:[{x:17,z:4,w:7.4,d:1.5},{x:19.4,z:5.5,w:3.15,d:6.2},{x:16.45,z:7.75,w:1.25,d:1.3}],
 sculptures:[[17.15,8.4]]};}
/** Circa's waterfront parcel, world coordinates, joined to the district's west edge. */
export interface CircaSite extends Rect {street:Pt[];sidewalk:Pt[]}
export interface FinancialPlan extends Rect {circa?:CircaSite;perimeterTrees:Pt[];park:FinancialPark;originalX:number;referenceHeight:number;road:Pt[];walk:Pt[];street:Pt[];sidewalk:Pt[];buildings:(Omit<typeof FINANCIAL_BUILDINGS[number],'x'>&{x:number;height:number;approach:Pt[]})[]}
/** Conservative live tower envelope includes every existing crown style, including HQ spires. */
export function headquartersEnvelope(towers:Scene3D['towers']){
 return Math.max(1,...towers.map(t=>t.height+.27+Math.max(2.1,.42+t.size*.5,t.size*.3+.45,1.4)));
}
export function planFinancial(s:Pick<Scene3D,'stadium'|'land'|'towers'|'kiosks'|'airport'|'terraces'|'carBridges'|'paving'>&{coreLand?:Rect[]}):FinancialPlan|undefined{
 const stadium=s.stadium;if(!stadium)return;
 const core=cityEnvelope(s.coreLand??s.terraces);if(!core)return;
 const w=FINANCIAL.width,d=FINANCIAL.depth,x=core.x-CITY_SPACING.financialWestOffset,originalX=x+FINANCIAL.expansion;
 const z=Math.min(core.z,stadium.z-2)-d-CITY_SPACING.gap;
 const park=financialPark();
 if(s.land.some(r=>x<r.x+r.w&&x+w>r.x&&z<r.z+r.d&&z+d>r.z))return;
 const site={x:x-CIRCA.siteWidth,z,w:CIRCA.siteWidth,d},westFree=!s.land.some(r=>site.x<r.x+r.w&&site.x+site.w>r.x&&site.z<r.z+r.d&&site.z+site.d>r.z);
 const referenceHeight=headquartersEnvelope(s.towers),buildings=FINANCIAL_BUILDINGS.filter(b=>b.id!=='circa'||westFree).map(b=>({...b,x:b.x+FINANCIAL.expansion,height:financialHeight(b.id,referenceHeight,b.rise),approach:[] as Pt[]}));
 // Circa stays the district's tallest however tall the headquarters (and so the others) grow.
 const twin=buildings.find(b=>b.id==='circa');if(twin)twin.height=Math.max(twin.height,...buildings.filter(b=>b!==twin).map(b=>b.height+financialDimensions(b.id).top-financialDimensions(twin.id).top+CIRCA.lead));
 const blocks=[...s.towers,...s.kiosks].map(b=>({x:b.x,z:b.z,w:b.size,d:b.size}));
 blocks.push({x:stadium.x+stadium.w/2,z:stadium.z+stadium.d/2,w:stadium.w,d:stadium.d});
 if(s.airport){const r=airportFootprint(s.airport);blocks.push({x:r.x+r.w/2,z:r.z+r.d/2,w:r.w,d:r.d});}
 const towerBoxes=buildings.map(b=>({x:x+b.x,z:z+b.z,w:financialDimensions(b.id).w,d:financialDimensions(b.id).d}));
 for(let i=0;i<buildings.length;i++){const b=buildings[i];b.approach=routeAround([x+b.x,z+b.z+financialDimensions(b.id).d/2+.35],[x+b.x,z+FINANCIAL.northWalkZ],towerBoxes.filter((_,j)=>i!==j),.35)??[];if(!b.approach.length)return;}
 const perimeterTrees:Pt[]=[];
 for(const offset of [0,FINANCIAL.expansion])for(const [px,pz]of [[1.2,1.4],[7.7,2],[18.6,2],[1,10.8],[7,10.8],[13,10.8],[18.7,10.9]]){
  const local:Pt=[px+offset,pz],world:Pt=[x+local[0],z+local[1]],radius=FINANCIAL.perimeterTreeRadius;
  if(local[0]>park.x-radius&&local[0]<park.x+park.w+radius)continue;
  if(Math.abs(pz-FINANCIAL.northWalkZ)<radius+.35)continue;
  if(towerBoxes.some(b=>Math.abs(world[0]-b.x)<b.w/2+radius+.1&&Math.abs(world[1]-b.z)<b.d/2+radius+.1))continue;
  if(buildings.some(b=>distanceToRoad(world,b.approach)<radius+.35))continue;
  perimeterTrees.push(local);
 }
 blocks.push(...towerBoxes);
 // Join the nearest original local street, rather than a long stadium-side detour.
 // Of the northmost street points, prefer one where a north-south street ends, so the district road
 // carries that avenue straight on instead of jogging over to a tower's driveway (Khaneil, 2026-11-08).
 const streets=s.carBridges.flatMap(b=>b.roads).flat().sort((a,b)=>a[1]-b[1]);
 const avenueEnds=s.carBridges.flatMap(b=>b.roads).flatMap(r=>r.slice(1).flatMap((q,i)=>Math.abs(q[0]-r[i][0])<1e-6&&Math.abs(q[1]-r[i][1])>1e-6?[q[1]<r[i][1]?q:r[i]]:[]));
 const north=streets[0]?.[1];
 const access=avenueEnds.filter(p=>Math.abs(p[1]-north)<1e-6).sort((a,b)=>a[0]-b[0])[0]??streets[0];if(!access)return;
 const entry:Pt=[Math.max(x+.6,Math.min(x+w-.6,access[0])),z+FINANCIAL.streetZ],walkEntry:Pt=[entry[0]+.9,z+FINANCIAL.promenadeZ];
 // Straight on when the avenue line clears every building by a street's own clearance (the same
 // one the district streets keep); otherwise route round with the wider margin.
 const road=Math.abs(access[0]-entry[0])<1e-6&&pathClear([access,entry],blocks,.3)?[access,entry]:routeAround(access,entry,blocks,.4);
 const paths=s.paving.map(p=>[p.x+p.w/2,p.z+p.d/2] as Pt).sort((a,b)=>Math.hypot(a[0]-walkEntry[0],a[1]-walkEntry[1])-Math.hypot(b[0]-walkEntry[0],b[1]-walkEntry[1]));
 const walk=paths.slice(0,8).map(p=>routeAround(p,walkEntry,blocks,.35)).find((p):p is Pt[]=>!!p);if(!road||!walk)return;
 const circa:CircaSite|undefined=westFree?{...site,street:[[x+.6,z+FINANCIAL.streetZ],[x-CIRCA.siteWidth+.5,z+FINANCIAL.streetZ]],sidewalk:[[x+.6,z+FINANCIAL.promenadeZ],[x-CIRCA.siteWidth+.4,z+FINANCIAL.promenadeZ]]}:undefined;
 return {x,z,w,d,circa,perimeterTrees,park,originalX,referenceHeight,buildings,road,walk,street:[[x+w-.6,entry[1]],entry,[x+.6,entry[1]]],sidewalk:[[x+.6,walkEntry[1]],walkEntry,[x+w-.6,walkEntry[1]]]};
}

/**
 * Financial Park in the city's planting (Khaneil, 2026-11-13: "do the same for Financial park"): its palms are the
 * lit avenue palm at the street palms' size, and its shrubs the city's LA shrubs. Landscape draws them.
 */
export function financialParkPlanting(a:Pick<FinancialPlan,'x'|'z'|'park'>,y:number):{trees:Tree[];bushes:Point[]}{
 return {
  // Small leafy groves (blueprint), not palms: round crowns the size of the neighbourhood trees.
  trees:[...a.park.trees.map(([x,z])=>({x:a.x+x,y,z:a.z+z,s:.3,kind:'round' as const})),...a.park.blossoms.map(([x,z])=>({x:a.x+x,y,z:a.z+z,s:.3,kind:'blossom' as const}))],
  // Only the shrubs inside the park loop, beside the benches; the loose ones on the north lawn read as scattered.
  bushes:a.park.shrubs.filter(([,z])=>z>4.55).map(([x,z,r])=>({x:a.x+x,y,z:a.z+z,s:r*.7})),
 };
}
