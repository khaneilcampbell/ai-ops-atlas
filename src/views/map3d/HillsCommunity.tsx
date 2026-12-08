import {walkOffCarriageways} from './streetPavement';
import {travellerAt,TRAVEL_CLOCK,type TravelPlan,type Traveller} from './travelLoops';
import {figureParts,hideGait,newGait,stepGait,type Gait} from './walkerFigure';
import {loopPoint,loopState,stationPoint,PERIMETER_RAIL} from './perimeterRailPlan';
import {commuterAt,planRailCommuters,planAirportCommuters} from './railCommuters';
import {agentAt,type CommutePlan} from './agentCommutes';
import {crowdLimit,planDistrictWalkers,walkerAt} from './districtWalkers';
import {useQualityLevel} from '../../lib/governor';
import type {FinancialPlan} from './financialPlan';
import {useMemo,useRef,useEffect,useState} from 'react';
import {AgentTag} from './AgentTag';
import type {AgentTagInfo} from './agentTagInfo';
import type {ThreeEvent} from '@react-three/fiber';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import {Instanced,type Inst,type PickHandlerSet,type useGeometries,type useMaterials} from './models';
import {TERRACE_H} from './scene';
import {CARRIAGE as CAR,TRAIN_COLORS as TC} from './trainShape';
import {trainLive,trainRide} from './trainRide';
import {ATLAS_STATION_KEY,COMMUNITY as C,communityKey,serviceRailDeck,railPoint,railServiceState,type CommunityPlan,type RailPlan} from './hillsCommunityPlan';
import {TRANSPORT} from './transportScale';
import {MANSION_COLORS} from './hillsMansion';
import {distanceToRoad,offsetRoad,roadIntersections} from './highway';
import {openWalk} from './connectionGeometry';
import {usePowerProfile,useWindowFocused} from '../../lib/power';
import {blocksArea,supportPoint,type Area} from './marinaPlan';
import {railCrossings,railCrossingParts} from './railCrossing';
import {mergeStationParts,parkStationParts,placeParkStation} from './parkStationPlan';
import {BUSINESS_STATION,BUSINESS_STATION_KEY,businessStationParts,canopyGrid} from './businessStationPlan';
import type {BusinessHqPlan} from './businessHqPlan';
import {aiEngBridgeLanding,type AiEngPlan} from './aiEngineeringPlan';
/** Bright shirt colours for the travellers on the loops, drawn unlit so they glow day and night. */
export const GLOW_SHIRTS=['#4fe3ff','#ffd24d','#6dff9e','#ff7ad1','#a98bff','#ff9b45'];
function useCommunityPalette(){return useMemo(()=>{const css=getComputedStyle(document.documentElement);return {green:css.getPropertyValue('--forest-700').trim()||'#294237',gold:css.getPropertyValue('--gold').trim()||'#c9a35a'};},[]);}
type Shared={g:ReturnType<typeof useGeometries>;m:ReturnType<typeof useMaterials>};
/** All neighborhood architecture is static and instanced. The original estate stays separate. */
export function HillsCommunity({plan:p,g,m,pick,night}:{plan?:CommunityPlan;pick:PickHandlerSet;night:boolean}&Shared){
 const palette=useCommunityPalette();
 const parts=useMemo(()=>{const solid:Inst[]=[],glass:Inst[]=[],plants:Inst[]=[],lights:Inst[]=[],keys:string[]=[];if(!p)return {solid,glass,plants,lights,keys};
 const box=(x:number,y:number,z:number,w:number,h:number,d:number,c:string):Inst=>({p:[p.x+x,TERRACE_H+y,p.z+z],s:[w,h,d],c});
 const strip=(a:[number,number],b:[number,number],w:number,y:number,h:number,c:string)=>{const len=Math.hypot(b[0]-a[0],b[1]-a[1]);solid.push({p:[(a[0]+b[0])/2,TERRACE_H+y,(a[1]+b[1])/2],s:[w,h,len+.015],r:Math.atan2(b[0]-a[0],b[1]-a[1]),c});};
 for(const path of p.streets)for(let i=1;i<path.length;i++)strip(path[i-1],path[i],TRANSPORT.cityWidth,.025,.035,'#424b50');
 for(let i=1;i<p.golfPath.length;i++)strip(p.golfPath[i-1],p.golfPath[i],.18,.06,.02,'#c7ccaf');
 for(const path of p.walks)for(let i=1;i<path.length;i++)strip(path[i-1],path[i],TRANSPORT.walkWidth,.07,.035,'#e3dfd2');
 // Village plaza and spa relaxation garden are kept away from the street.
 solid.push(box(10,.02,36.5,17.5,.04,2.6,'#ded8c8'),box(18.6,.015,41,1.1,.04,3.6,'#c9d9bd'));
 for(const x of [6.5,13.5]){solid.push(box(x,.05,36.5,1,.18,.5,'#b7b29d'),box(x,.23,36.7,1,.32,.07,palette.green));plants.push(box(x,.15,37.2,.4,.7,.4,'#64875d'));}
 // Gates frame separate pedestrian and driveway openings; residential frontages stay open.
 for(const z of [21.5,26.8])for(const [x,w]of [[1.5,1.5],[6.9,1.3],[12.9,1.3],[18.4,1.1]])solid.push(box(x,.05,z,w,.4,.1,'#c7c2b0'));
 solid.push(box(20.55,.05,22,.12,.8,.14,'#b9ad8d'),box(21.45,.05,22,.12,.8,.14,'#b9ad8d'),box(20.6,.05,22.3,.035,.6,.6,palette.green),box(21.4,.05,22.3,.035,.6,.6,palette.green));
 // Marked pedestrian crossing across the local access street, never the rail.
 for(const z of [20.5,26.35,29,34.5])for(let x=20.72;x<21.3;x+=.12)solid.push(box(x,.069,z,.06,.008,.48,'#f7f7f0'));
 for(let z=1.22;z<1.8;z+=.12)solid.push(box(7.95,.069,z,.48,.008,.06,'#f7f7f0'));
 for(const b of p.buildings){if(b.kind==='station'||b.kind==='golf')continue;
 const {x,z,w,d,h}=b,key=communityKey(b.id),house=b.kind==='house';
 // Mansion theme (hillsMansion.ts): stone plinth, white stacked volumes, a cantilevered slab, timber fin, glass bands.
 const M=MANSION_COLORS,low=h*.55,glassTint=night?'#ffe9b9':'#5f7f88';
 solid.push(box(x,0,z,w+.25,.12,d+.25,M.stone),box(x,.12,z,w,low,d,M.concrete),box(x,.12+low,z+.12,w+.3,.08,d+.35,M.concrete));
 solid.push(box(x+w*.12,.2+low,z-.1,w*.7,h-low-.08,d*.8,M.concrete),box(x+w*.12,.12+h,z-.05,w*.82,.08,d*.92,M.concrete),box(x-w/2-.03,.12,z,.06,h,d*.6,M.timber));
 for(const side of [-1,1]){glass.push(box(x,.25,z+side*(d/2+.02),w*.86,low-.22,.03,glassTint));keys.push(key);for(let k=1;k<4;k++)solid.push(box(x-w*.43+k*w*.86/4,.25,z+side*(d/2+.04),.035,low-.22,.035,M.frame));}
 glass.push(box(x+w*.12,.3+low,z-.1+d*.4+.02,w*.6,h-low-.3,.03,glassTint));keys.push(key);
 for(const [k,c]of [M.green,M.pink,M.green].entries())plants.push(box(x+w*.3+k*.35,.26+low,z+d/2+.12,.18,.12,.16,c));
 if(house){
 // A short garage drive meets the local street; the fourth home's drive meets the side street.
 if(b.id==='home-4')strip([p.x+x-w/2,p.z+z],[p.x+21,p.z+z],.65,.04,.025,'#888c83');else strip([p.x+x-.8,p.z+z+d/2],[p.x+x-.8,p.z+27],.65,.04,.025,'#888c83');
 solid.push(box(x-.7,.15,z+d/2+.05,.95,.8,.035,M.timber));}
 else solid.push(box(x,.14,z+d/2+.35,w*.9,.05,.7,'#d2c4a0'));
 // Dedicated front door and path, kept free of canopy columns and vegetation.
 glass.push(box(x+.65,.15,z+d/2+.05,.38,Math.min(.85,low-.1),.045,night?'#ffe9b9':'#3e3f3d'));keys.push(key);
 if(b.kind==='gym')solid.push(box(x+w*.12,h+.2,z-.05,w*.5,.35,d*.5,'#91b4b8'));
 if(b.id==='social')solid.push(box(x+w*.12,h+.2,z-.05,w*.5,.3,d*.5,MANSION_COLORS.timber));
 if(b.kind==='spa')solid.push(box(x+2.6,.06,z,.45,.025,1.6,'#83b5b7'));
 if(b.kind==='cafe')for(const dx of [-1.4,1.4]){solid.push(box(x+dx,.04,z+2.2,.06,.45,.06,palette.green),box(x+dx,.49,z+2.2,.5,.04,.5,'#c2b28b'));}
 if(b.kind==='spa')for(const dz of [-1,0,1])plants.push(box(x+2.5,.05,z+dz,.35,.55,.35,'#64875d'));
 }
 // Compact three-hole short course: golf boundaries do not double as public paths.
 solid.push(box(28,.025,37.4,8,.025,13.1,'#729668'));
 for(const [i,z]of [33,37,41].entries()){solid.push(box(28,.06,z,5,.02,2.8,'#8cae70'),box(29,.083,z,.95,.015,1.2,'#a7be7b'),box(26.2,.084,z+.5,.65,.015,.65,'#d8ccab'),box(29,.1,z,.025,.5,.025,'#d6ddd4'),box(29.16,.48,z,.3,.18,.025,i===1?'#c8a35a':'#eee7d1'));}
 for(const x of [23.9,32.1])solid.push(box(x,.03,37.4,.06,.35,13.4,palette.green));
 // Static tree-lined paths with clear sightlines at corners, doors, and crossings.
 for(const [x,z]of [[23,3],[32,11],[24,14],[31.8,16],[2,29],[7,29],[13,29],[18.5,29],[2,37.7],[18,36.6],[32,44.8],[23,45],[1,45.4],[7,45.4],[13,45.4]]){solid.push(box(x,.03,z,.1,.7,.1,'#827a60'));plants.push(box(x,.63,z,.85,1.1,.85,'#64875d'));}
 for(const z of [6,13,30,36,44]){solid.push(box(19.55,.04,z,.045,.65,.045,palette.green));lights.push(box(19.55,.69,z,.12,.1,.12,night?'#ffe6af':'#d5cfb6'));}
 return {solid,glass,plants,lights,keys};},[p,night,palette]);
 return <><Instanced items={parts.solid} geometry={g.box} material={m.plain}/><Instanced items={parts.glass} geometry={g.box} material={night?m.lamp:m.plain} pick={pick.of(parts.keys)}/><Instanced items={parts.plants} geometry={g.ball} material={m.plain}/><Instanced items={parts.lights} geometry={g.bead} material={night?m.lamp:m.plain}/></>;
}
/** Bullet carriage shell: underframe, skirt, body below and above the window band, accent lines, gangway. */
export const BULLET_BODY=(gold:string):Inst[]=>[{p:[0,-.07,0],s:[.42,.08,.8],c:TC.frame},{p:[0,CAR.bodyY,0],s:[CAR.width,CAR.bodyH,CAR.length],c:TC.shell},{p:[0,.12,0],s:[CAR.width+.005,.03,CAR.length],c:gold},{p:[0,.05,0],s:[CAR.width+.005,.015,CAR.length],c:TC.line},{p:[0,CAR.topY,0],s:[CAR.width,CAR.topH,CAR.length],c:TC.shell},{p:[0,.02,.55],s:[.4,.4,.1],c:TC.gangway}];
/** The rest of each carriage, in the carriage's frame (floor at C.railRise+.1): roof cap (ball), door leaf (hinged at
 * door.x, swings out a quarter turn), and the end cars' nose and windscreen (balls). Exported so the Transit Gateway can
 * size the train's clearance envelope from the real shapes (transitGateway.test.ts). */
export const TRAIN_ROOF:Inst={p:[0,.47,0],s:[.25,.08,.5],c:'#f4f4ef'};
export const TRAIN_DOOR={x:.26,y:.16,z:CAR.doorZ,leaf:{p:[0,0,.09],s:[.014,.4,CAR.doorW],c:TC.door} as Inst};
export const TRAIN_NOSE=(end:1|-1):Inst[]=>[{p:[0,.2,end*.5],s:[.25,.27,.8],c:'#f4f4ef'},{p:[0,.4,end*.7],s:[.18,.09,.34]}];
const NO_WALKS:[[number,number],[number,number]][]=[];
/** Ground-level track, platforms and ramps share the same sampled route as the train. */
export function CommunityRail({plan:p,travel,agents,community,financial,roads,clearRoads=[],keepClear=[],land,walks=NO_WALKS,bothSides,g,m,pick,moving,night,agentTag,onAgentHover,businessHq,aiEngineering,stationOpen}:{plan?:RailPlan;
  /** Nov 29: Inside on, the Business District Rail Station gives way to its own interior (CenterCutaways). */
  stationOpen?:boolean;
  /** Business Operations Center, which the Business District Rail Station's bridge reaches (businessStationPlan.ts). */
  businessHq?:BusinessHqPlan;
  /** Nov 25: AI Engineering Center, whose skybridge leaves the station concourse's west wall. */
  aiEngineering?:AiEngPlan;
  /** The card for the agent under the pointer (map3d/agentTag.ts), and who is under it. */
  agentTag?:AgentTagInfo|null;onAgentHover?:(agentId:string|null)=>void;
  /** Loop stop with a platform on both sides (Events Arena Station's harbour platform): the train opens its doors both ways there. */
  bothSides?:number;travel?:TravelPlan;agents?:CommutePlan;community?:CommunityPlan;financial?:FinancialPlan;roads:[number,number][][];
  /** The city's land: the track runs on the ground here and on a low trestle with piers only where it is over water. */
  land?:{x:number;z:number;w:number;d:number}[];
  /** Ground walks (such as the forecourt walk to the yacht dock) that cross the track get a level crossing. */
  walks?:[[number,number],[number,number]][];
  /** Drives the walks must open for but that draw their own crossings (the Galleria's driveways). */
  clearRoads?:[number,number][][];keepClear?:Area[];pick:PickHandlerSet;moving:boolean;night:boolean}&Shared){
 const power=usePowerProfile(),focused=useWindowFocused(),carriages=useRef<(THREE.Group|null)[]>([]),doors=useRef<(THREE.Group|null)[]>([]),bodies=useRef<THREE.InstancedMesh>(null),heads=useRef<THREE.InstancedMesh>(null),legs=useRef<THREE.InstancedMesh>(null),arms=useRef<THREE.InstancedMesh>(null),glowShirts=useRef<THREE.InstancedMesh>(null),gaits=useRef<Gait[]>([]),lastPlaced=useRef<number|undefined>(undefined),riders=useRef<(THREE.Group|null)[]>([]),elapsed=useRef(0),service=useRef<THREE.Group>(null);
 const enabled=moving&&focused&&power.idleFps>15;
 const deck=useMemo(()=>p?.loop?{...p,route:p.loop.route,lengths:p.loop.lengths,length:p.loop.length}:p?serviceRailDeck(p):undefined,[p]);
 const trainGlass=useMemo(()=>new THREE.MeshStandardMaterial({color:night?'#f5dfb1':'#9ec6c8',transparent:true,opacity:.38,depthWrite:false,roughness:.35,emissive:night?'#ffe2a6':'#000000',emissiveIntensity:night?.2:0}),[night]);
 useEffect(()=>()=>trainGlass.dispose(),[trainGlass]);
 const stationGlass=useMemo(()=>new THREE.MeshStandardMaterial({color:'#ffffff',transparent:true,opacity:.42,depthWrite:false,roughness:.15,metalness:.3,emissive:night?'#ffe2a6':'#000000',emissiveIntensity:night?.25:0}),[night]);
 useEffect(()=>()=>stationGlass.dispose(),[stationGlass]);
 // Every perimeter loop stop wears the Dubai-style shell and glazed skybridge from #158 (Khaneil, 2026-11-07).
 // The Financial District stop is the Business District Rail Station (Nov 25): its own two-level station replaces the shell there.
 const station=useMemo(()=>{if(!p)return undefined;if(!p.loop)return parkStationParts(p.financial,TERRACE_H);const local=parkStationParts([0,0],TERRACE_H);return mergeStationParts(p.loop.stops.filter(stop=>stop.id!==BUSINESS_STATION_KEY).map(stop=>placeParkStation(local,stop)));},[p]);
 const business=useMemo(()=>{const stop=p?.loop?.stops.find(s=>s.id===BUSINESS_STATION_KEY);if(!stop)return undefined;
  const fore=financial?.park.plazas.find(q=>q.w>5),parkFront=financial&&fore?{x0:financial.x+fore.x,x1:financial.x+fore.x+fore.w,z0:financial.z+fore.z}:undefined;
  const parts=businessStationParts(stop,TERRACE_H,businessHq,aiEngineering&&aiEngBridgeLanding(aiEngineering).x,parkFront),grid=canopyGrid(stop,TERRACE_H);
  const surface=(index:number[])=>{const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(grid.positions,3));geo.setIndex(index);geo.computeVertexNormals();return geo;};
  return {...parts,canopy:surface(grid.indices),skylight:surface(grid.skylight),keys:(n:number)=>Array.from({length:n},()=>BUSINESS_STATION_KEY)};},[p,businessHq,aiEngineering,financial]);
 useEffect(()=>()=>{business?.canopy.dispose();business?.skylight.dispose();},[business]);
 // Dark green-gray glass for the concourse and the bridge: denser than the platform glass, so the enclosure reads.
 const tintedGlass=useMemo(()=>new THREE.MeshStandardMaterial({color:'#ffffff',transparent:true,opacity:.62,depthWrite:false,roughness:.12,metalness:.25,emissive:night?'#ffd89a':'#000000',emissiveIntensity:night?.3:0}),[night]);
 useEffect(()=>()=>tintedGlass.dispose(),[tintedGlass]);
 const canopyMat=useMemo(()=>new THREE.MeshStandardMaterial({color:BUSINESS_STATION.colors.ivory,roughness:.45,metalness:.05,side:THREE.DoubleSide}),[]);
 useEffect(()=>()=>canopyMat.dispose(),[canopyMat]);
 const palette=useCommunityPalette();
 const parts=useMemo(()=>{const solid:Inst[]=[],lights:Inst[]=[],platforms:Inst[]=[],paths:Inst[]=[],stationKeys:string[]=[];if(!p)return {solid,lights,platforms,paths,stationKeys};
 const track=deck!;
 // Without land rects (older callers) everything counts as land: no piers, no parapets.
 const onLand=(x:number,z:number)=>!land||land.some(r=>x>=r.x-.05&&x<=r.x+r.w+.05&&z>=r.z-.05&&z<=r.z+r.d+.05);
 const box=(x:number,y:number,z:number,w:number,h:number,d:number,c:string):Inst=>({p:[x,TERRACE_H+y,z],s:[w,h,d],c});
 const strip=(a:[number,number],b:[number,number],w:number,y:number,h:number,c:string,target=solid)=>target.push({p:[(a[0]+b[0])/2,TERRACE_H+y,(a[1]+b[1])/2],s:[w,h,Math.hypot(b[0]-a[0],b[1]-a[1])+.015],r:Math.atan2(b[0]-a[0],b[1]-a[1]),c});
 // A ballast bed set into the ground; where a side runs over water the same bed is a trestle deck on piers.
 for(let i=1;i<track.route.length;i++){const a=track.route[i-1],b=track.route[i],wet=!onLand((a[0]+b[0])/2,(a[1]+b[1])/2);strip(a,b,wet?1.08:C.bedWidth,C.railRise-.2,.2,wet?'#c5beaa':'#9d978b');}
 for(const offset of [-.18,.18]){const line=offsetRoad(track.route,offset);for(let i=1;i<line.length;i++)strip(line[i-1],line[i],.028,C.railRise+.045,.05,'#718785');}
 for(const offset of [-.51,.51]){
  if(p.loop){for(let d=0;d<p.loop.length;d+=.5){const end=Math.min(p.loop.length,d+.5),mid=(d+end)/2;if(offset>0&&p.loop.stops.some(s=>Math.min(Math.abs(mid-s.distance),p.loop!.length-Math.abs(mid-s.distance))<4.4))continue;const a=loopPoint(p.loop,d),b=loopPoint(p.loop,end);if(onLand((a.x+b.x)/2,(a.z+b.z)/2))continue;const normal=(q:typeof a):[number,number]=>[q.x-Math.cos(q.yaw)*offset,q.z+Math.sin(q.yaw)*offset];strip(normal(a),normal(b),.035,C.railRise+.45,.04,palette.green);}}
  else{const line=offsetRoad(track.route,offset);for(let i=1;i<line.length;i++){const at=track.lengths[i];if(at<5||at>track.length-5||onLand(line[i][0],line[i][1]))continue;strip(line[i-1],line[i],.035,C.railRise+.45,.04,palette.green);}}
 }

 for(let d=.3;d<track.length;d+=.48){const q=railPoint(track,d);solid.push({...box(q.x,C.railRise,q.z,.66,.035,.08,'#6d766e'),r:q.yaw});}
 // Piers and parapet posts only where the track is over water; on land it lies on its bed.
 for(let d=3;d<track.length;d+=PERIMETER_RAIL.supportSpacing){const q=railPoint(track,d);if(onLand(q.x,q.z))continue;const pier=supportPoint(track,d,keepClear);if(pier&&roads.every(path=>distanceToRoad([pier.x,pier.z],path)>1.4))solid.push({p:[pier.x,-1.2,pier.z],s:[.25,TERRACE_H+C.railRise+1,.4],c:'#bdb59e'});for(const side of [-1,1])if((!p.loop||side>0||!p.loop.stops.some(s=>Math.min(Math.abs(d-s.distance),p.loop!.length-Math.abs(d-s.distance))<4.4)))solid.push(box(q.x+Math.cos(q.yaw)*side*.51,C.railRise,q.z-Math.sin(q.yaw)*side*.51,.035,.45,.035,palette.green));}
 const stops=p.loop?p.loop.stops.map(s=>({point:s.point,key:s.id,stop:s})):[p.hills,p.financial,...(p.airportLeg?[p.airportLeg.financial]:[])].map((point,index)=>({point,key:index===0?ATLAS_STATION_KEY:index===1?'service:financial-station':'service:airport-station',stop:undefined}));
 for(const [index,item]of stops.entries()){
  const [x,z]=p.loop?[0,0]:item.point,key=item.key;
  const begins=[solid.length,lights.length,platforms.length,paths.length];
  // The platform is a solid kerb from the ground up, beside the ground-level track.
  platforms.push(box(x,-.02,z+.85,C.platformLength,C.platformRise+.02,C.platformWidth,'#ded8c7'));stationKeys.push(key);
  solid.push(box(x,C.platformRise+.005,z+.38,C.platformLength,.015,.07,'#d0ad69'));
  // Loop stops (and the old Financial Park stop) have the Dubai-style shell instead of the flat canopy (parkStationPlan).
  const shell=!!p.loop||index===1;
  if(!shell)solid.push(box(x,C.platformRise+1.15,z+.85,C.platformLength+.2,.08,.8,'#d9e3df'));
  for(const dx of [-3.5,3.5])solid.push(box(x+dx,C.platformRise,z+1.25,.07,1.15,.07,palette.green));
  // With the platform at ground level a gentle step-free ramp replaces the tall stair and the lift tower.
  solid.push(box(x+1,-.02,z+1.45,1,C.platformRise+.02,.5,'#ded8c7'),box(x+1,.035,z+5.9,1,.07,.7,'#ded8c7'));
  for(let i=0;i<15;i++)solid.push(box(x+1,-.02,z+1.7+i*.28,1,C.platformRise*(1-i/15)+.02,.29,'#d6d0bd'));
  for(const dx of [-.58,.58]){solid.push({...box(x+1+dx,C.platformRise/2+.6,z+3.8,.035,.035,Math.hypot(C.platformRise,4.2),palette.green),rx:Math.atan2(C.platformRise,4.2)});}
  for(const dx of [-.58,.58])for(let i=0;i<15;i++)solid.push(box(x+1+dx,C.platformRise*(1-i/15),z+1.7+i*.28,.035,.6,.035,palette.green));
  for(const [dx,w]of [[-1.75,4.3],[2.75,2.3]])solid.push(box(x+dx,C.platformRise+.55,z+1.38,w,.035,.035,palette.green));
  for(const dx of [-2,2])lights.push(box(x+dx,C.platformRise+1.08,z+.85,.8,.025,.12,night?'#ffe6b7':'#e4dfcf'));
  if(item.stop){
   // Rotate the complete platform assembly, including stairs and lift, into its route frame.
   const stop=item.stop,angle=stop.yaw-Math.PI/2;
   for(const [items,begin]of [[solid,begins[0]],[lights,begins[1]],[platforms,begins[2]],[paths,begins[3]]] as [Inst[],number][])for(let i=begin;i<items.length;i++){const v=items[i],at=stationPoint(stop,v.p[0],v.p[2]);items[i]={...v,p:[at[0],v.p[1],at[1]],r:(v.r??0)+angle};}
   for(const dx of [-3.5,3.5]){const at=stationPoint(stop,dx,.85);if(!onLand(at[0],at[1])&&!blocksArea(keepClear,at[0],at[1],.15,.15))solid.push({p:[at[0],-1.2,at[1]],s:[.22,TERRACE_H+C.platformRise+1,.22],c:'#bdb59e'});}
  }

 }
 // Level crossings where a ground walk or a street meets the ground-level track (Khaneil, 2026-11-15), such as the
 // forecourt walk to the yacht dock: a flush deck between the rails, white edges and a signal post on each approach.
 const roadSegs=[...roads,...clearRoads].flatMap(r=>r.slice(1).map((b,k)=>[r[k],b] as [[number,number],[number,number]]));
 for(const c of railCrossings(track.route,walks,roadSegs))if(onLand(c.at[0],c.at[1]))for(const part of railCrossingParts(c,night))solid.push({p:[part.p[0],TERRACE_H+part.p[1],part.p[2]],s:part.s,c:part.c,r:part.r});
 const streetSegs=[...roads,...clearRoads].flatMap(r=>r.slice(1).map((b,k)=>[r[k],b] as [[number,number],[number,number]]));
 // Station walks open where a road or drive crosses them, so the raised path never stands in the road like a wall (Khaneil, 2026-11-08).
 for(const path of (p.loop?p.loop.stops.map(s=>s.walk):[p.financialWalk,p.hillsWalk,...(p.airportWalk?[p.airportWalk]:[])]))for(let i=1;i<path.length;i++)if(path[i][1]===0&&path[i-1][1]===0){
  // No slab on any carriageway, along, across or at a bend (crossings keep their zebra): Khaneil, 2026-11-13.
  for(const [a,b] of walkOffCarriageways([path[i-1][0],path[i-1][2]],[path[i][0],path[i][2]],streetSegs,TRANSPORT.walkWidth))paths.push(...openWalk(a,b,TRANSPORT.walkWidth,.075,.03,'#e3dfd2',[...roads,...clearRoads],TRANSPORT.cityWidth/2+.06,TERRACE_H));
 }
 for(const path of (p.loop?p.loop.stops.map(s=>s.walk):[p.financialWalk,p.hillsWalk,...(p.airportWalk?[p.airportWalk]:[])])){const ground=path.filter(point=>point[1]===0).map(point=>[point[0],point[2]] as [number,number]);for(const road of roads)for(const crossing of roadIntersections(road,ground)){let nearest=1;for(let i=2;i<road.length;i++)if(distanceToRoad(crossing,[road[i-1],road[i]])<distanceToRoad(crossing,[road[nearest-1],road[nearest]]))nearest=i;const a=road[nearest-1],b=road[nearest],yaw=Math.atan2(b[0]-a[0],b[1]-a[1]);for(let d=-.55;d<=.55;d+=.14)solid.push({...box(crossing[0]+Math.cos(yaw)*d,.061,crossing[1]-Math.sin(yaw)*d,.065,.005,.48,'#f7f7f0'),r:yaw});}}
 return {solid,lights,platforms,paths,stationKeys};},[p,roads,clearRoads,keepClear,land,walks,night,palette,deck]);
 // Simulated people, all drawn as two instanced meshes (bodies and heads): Khaneil's twelve rail
 // commuters first, then the AI agents walking between their Circa apartments and workplaces
 // (agentCommutes.ts, always drawn), then Financial District people riding to Hills places and
 // office workers walking the sidewalk between towers, interleaved so a smaller crowd keeps both kinds.
 const commuters=useMemo(()=>p?.loop?undefined:planRailCommuters(community,financial,p),[community,financial,p]);
 const airportCommuters=useMemo(()=>planAirportCommuters(commuters,p),[commuters,p]);
 const walkers=useMemo(()=>planDistrictWalkers(financial),[financial]);
 // The perimeter loop's people are the travel loops' travellers (travelLoops.ts): the same figures, on longer trips.
 const loopPassengers=useMemo(()=>p?.loop?travel?.travellers??[]:undefined,[p,travel]);
 const people=useMemo<{loopRider?:Traveller;rider?:NonNullable<typeof commuters>["commuters"][number];airportRider?:NonNullable<typeof commuters>["commuters"][number];walker?:typeof walkers[number];agent?:CommutePlan["commutes"][number]}[]>(()=>{if(loopPassengers)return [...loopPassengers.map(loopRider=>({loopRider})),...(agents?.commutes??[]).map(agent=>({agent})),...walkers.map(walker=>({walker}))];if(!commuters)return [];const riders=commuters.commuters,base=riders.slice(0,12),extra=riders.slice(12),out:{loopRider?:Traveller;rider?:typeof riders[number];airportRider?:typeof riders[number];walker?:typeof walkers[number];agent?:CommutePlan['commutes'][number]}[]=[...(airportCommuters?.commuters??[]).map(airportRider=>({airportRider})),...base.map(rider=>({rider})),...(agents?.commutes??[]).map(agent=>({agent}))];
  for(let i=0;i<Math.max(extra.length,walkers.length);i++){if(extra[i])out.push({rider:extra[i]});if(walkers[i])out.push({walker:walkers[i]});}return out;},[commuters,airportCommuters,loopPassengers,walkers,agents]);
 const count=people.length,qualityLevel=useQualityLevel(),agentCount=agents?.commutes.length??0,limit=crowdLimit(count,{qualityLevel,saver:power.pauseInBackground,base:Math.max(12,loopPassengers?.length??0)+agentCount});
 // Travellers on the loops wear glowing shirts (Khaneil, 2026-11-13), so their trips are easy to follow: their torsos are
 // drawn unlit in bright colours from this mesh instead of the plain one. They are the first people in the list.
 const glowing=loopPassengers?.length??0,glowShirt=useMemo(()=>new THREE.MeshBasicMaterial({color:'#ffffff',toneMapped:false}),[]);
 useEffect(()=>()=>glowShirt.dispose(),[glowShirt]);
 useEffect(()=>{const colors=['#304d67','#8c7760','#64856c','#7a4f5a','#4f6f7a','#a08a5c'],trousers=['#2f3a44','#3b3530','#2c3b33'],c=new THREE.Color();for(let i=0;i<count;i++){const agent=!!people[i]?.agent,shirt=agent?palette.gold:i<glowing?GLOW_SHIRTS[i%GLOW_SHIRTS.length]:colors[i%colors.length];if(i<glowing)glowShirts.current?.setColorAt(i,c.set(shirt));bodies.current?.setColorAt(i,c.set(shirt));heads.current?.setColorAt(i,c.set(agent?palette.green:'#c6ad8f'));for(const k of [0,1]){arms.current?.setColorAt(i*2+k,c.set(shirt));legs.current?.setColorAt(i*2+k,c.set(trousers[i%trousers.length]));}}for(const mesh of [bodies.current,heads.current,arms.current,legs.current,glowShirts.current])if(mesh?.instanceColor)mesh.instanceColor.needsUpdate=true;},[count,people,palette,glowing]);
 const figure=useMemo(()=>({torso:new THREE.Matrix4(),head:new THREE.Matrix4(),legs:[new THREE.Matrix4(),new THREE.Matrix4()] as [THREE.Matrix4,THREE.Matrix4],arms:[new THREE.Matrix4(),new THREE.Matrix4()] as [THREE.Matrix4,THREE.Matrix4]}),[]),hidden=useMemo(()=>new THREE.Matrix4().makeScale(0,0,0).setPosition(0,-10,0),[]);
 const placePeople=(seconds:number)=>{
  const body=bodies.current,head=heads.current,leg=legs.current,arm=arms.current;if((!commuters&&!loopPassengers)||!body||!head||!leg||!arm)return {outbound:false,back:false};
  let outbound=false,back=false;body.count=head.count=limit;leg.count=arm.count=limit*2;
  // Seconds since the last placement, for the walking stride (0 on the first, or when the clock goes back).
  const dt=lastPlaced.current===undefined?0:Math.max(0,seconds-lastPlaced.current);lastPlaced.current=seconds;
  for(let i=0;i<limit;i++){const {rider,airportRider,loopRider,walker,agent}=people[i],at=loopRider?travellerAt(loopRider,seconds):airportRider?commuterAt(airportCommuters!,airportRider,seconds):rider?commuterAt(commuters!,rider,seconds):agent?agentAt(agent,seconds):walkerAt(walker!,seconds);
   const gait=gaits.current[i]??=newGait();
   if(!at.visible){if('riding' in at&&at.riding==='train')outbound=true;if('where' in at&&at.where==='aboard'){if(!('direction' in at)||at.direction==='outbound')outbound=true;else back=true;}hideGait(gait);body.setMatrixAt(i,hidden);if(i<glowing)glowShirts.current?.setMatrixAt(i,hidden);head.setMatrixAt(i,hidden);for(const k of [0,1]){leg.setMatrixAt(i*2+k,hidden);arm.setMatrixAt(i*2+k,hidden);}continue;}
   // Travellers on the marina and the yacht walk below or above the terrace on real surfaces (absolute heights).
   const y=agent?TERRACE_H+.105+at.y:'absolute' in at&&at.absolute&&at.y<0?TERRACE_H+at.y+.085:TERRACE_H+(at.y>0?Math.ceil(at.y/(C.platformRise/15))*(C.platformRise/15)+.02:.105);
   // Arms and legs swing with the distance walked and settle when the person stands (walkerFigure.ts).
   figureParts(at.x,y,at.z,at.yaw,stepGait(gait,at.x,at.z,dt),figure);if(i<glowing){body.setMatrixAt(i,hidden);glowShirts.current?.setMatrixAt(i,figure.torso);}else body.setMatrixAt(i,figure.torso);head.setMatrixAt(i,figure.head);
   for(const k of [0,1]){leg.setMatrixAt(i*2+k,figure.legs[k]);arm.setMatrixAt(i*2+k,figure.arms[k]);}
  }
  for(const mesh of [body,head,leg,arm,glowShirts.current])if(mesh)mesh.instanceMatrix.needsUpdate=true;
  // People move every frame, so the pointer's hit test re-measures them (only when Khaneil points).
  body.boundingSphere=head.boundingSphere=null;return {outbound,back};
 };
 useEffect(()=>{placePeople(elapsed.current);});
 // Pointing at (or on a phone tapping) an AI agent walking outside names it (AgentTag), so it is known away from its desk.
 const [tagIndex,setTagIndex]=useState<number|null>(null);
 const overAgent=(e:ThreeEvent<PointerEvent|MouseEvent>)=>{const i=e.instanceId,agent=i!=null&&i<limit?people[i]?.agent:undefined;if(!agent||i==null)return;e.stopPropagation();if(i!==tagIndex){setTagIndex(i);onAgentHover?.(agent.agentId);}};
 const leaveAgent=()=>{if(tagIndex===null)return;setTagIndex(null);onAgentHover?.(null);};
 useEffect(()=>()=>{TRAVEL_CLOCK.live=false;},[]);
 // While you ride the train (TrainRide) its interior stands in for the carriages; a still train (reduced motion) still
 // tells the interior where it stands.
 useFrame(()=>{carriages.current.forEach((car,i)=>{if(!car)return;car.visible=!trainRide.active;if(!enabled)trainLive.carriages[i]={x:car.position.x,y:car.position.y,z:car.position.z,yaw:car.rotation.y};});});
 useFrame((_,delta)=>{if(!p||!deck||!enabled)return;elapsed.current+=Math.min(delta,.15);if(p.loop){TRAVEL_CLOCK.t=elapsed.current;TRAVEL_CLOCK.live=true;TRAVEL_CLOCK.wall=Date.now();}const state=p.loop?loopState(elapsed.current,p.loop):railServiceState(elapsed.current,p),aboard=placePeople(elapsed.current);if(service.current&&p.loop)service.current.userData={visualSimulation:true,elapsed:elapsed.current,station:'station' in state?state.station:-1};riders.current.forEach(r=>{if(r)r.visible=p.loop?aboard.outbound||aboard.back:('phase' in state&&((state.phase==='outbound'||state.phase==='airport-outbound')&&aboard.outbound||(state.phase==='return'||state.phase==='airport-return')&&aboard.back));});carriages.current.forEach((car,i)=>{if(!car)return;const q=p.loop?loopPoint(p.loop,state.distance+(i-1)*C.carriageSpacing):railPoint(deck,(p.airportLeg?.length??0)+2.5+state.distance+(i-1)*C.carriageSpacing);car.position.set(q.x,TERRACE_H+C.railRise+.1,q.z);car.rotation.y=q.yaw;
   // Published for the train interior (TrainRide), which stands in for the carriages while you ride.
   trainLive.carriages[i]={x:q.x,y:TERRACE_H+C.railRise+.1,z:q.z,yaw:q.yaw};});trainLive.riders=p.loop?aboard.outbound||aboard.back:false;trainLive.station='station' in state?state.station:-1;trainLive.stationName=p.loop&&trainLive.station>=0?p.loop.stops[trainLive.station].name:undefined;trainLive.moving=!!('moving' in state&&state.moving);const both=p.loop&&'station' in state&&bothSides!==undefined&&state.station===bothSides;doors.current.forEach((door,i)=>{if(door)door.rotation.y=state.doors*Math.PI/2*(p.loop&&!both?(i%2?0:-1):(i%2?1:-1));});});
 if(!p||!deck)return null;
 return <><group name="atlas-perimeter-railway"><Instanced items={parts.solid} geometry={g.box} material={m.plain}/><Instanced items={parts.paths} geometry={g.box} material={m.plain}/><Instanced items={parts.platforms} geometry={g.box} material={m.plain} pick={pick.of(parts.stationKeys)}/><Instanced items={parts.lights} geometry={g.box} material={night?m.lamp:m.plain}/>
 </group>{station&&<><Instanced items={station.metal} geometry={g.box} material={m.metal}/><Instanced items={station.accents} geometry={g.box} material={m.plain}/><Instanced items={station.glass} geometry={g.box} material={stationGlass} shadow={false}/></>}
 {business&&!stationOpen&&<group name="business-district-rail-station"><mesh geometry={business.canopy} material={canopyMat} castShadow receiveShadow/><mesh geometry={business.skylight} material={stationGlass}/>
  <Instanced items={business.solid} geometry={g.box} material={m.plain} pick={pick.of(business.keys(business.solid.length))}/>
  <Instanced items={business.glass} geometry={g.box} material={stationGlass} shadow={false} pick={pick.of(business.keys(business.glass.length))}/>
  <Instanced items={business.tinted} geometry={g.box} material={tintedGlass} shadow={false} pick={pick.of(business.keys(business.tinted.length))}/>
  <Instanced items={business.lights} geometry={g.box} material={night?m.lamp:m.plain}/></group>}
 <group name="atlas-passenger-train" ref={service}>{[0,1,2].map(i=>{const start=p.loop?loopPoint(p.loop,(i-1)*C.carriageSpacing):railPoint(deck,(p.airportLeg?.length??0)+2.5+(i-1)*C.carriageSpacing);return <group key={i} ref={node=>{carriages.current[i]=node;}} position={[start.x,TERRACE_H+C.railRise+.1,start.z]} rotation={[0,start.yaw,0]}>
  {/* Bullet train: low white body, a continuous window band, gold line, and gangways between cars. */}
  <Instanced geometry={g.box} material={m.plain} items={BULLET_BODY(palette.gold)}/>
  <Instanced geometry={g.ball} material={m.plain} items={[TRAIN_ROOF]}/>
  <Instanced geometry={g.box} material={trainGlass} items={[-1,1].map(side=>({p:[side*(CAR.width/2+.006),CAR.windowY,0],s:[.015,CAR.windowH,CAR.windowLen],c:night?TC.glassNight:TC.glassDay} as Inst))}/>
  {[-1,1].map((side,k)=><group key={side} ref={node=>{doors.current[i*2+k]=node;}} position={[side*TRAIN_DOOR.x,TRAIN_DOOR.y,TRAIN_DOOR.z]} rotation={[0,0,0]}><Instanced geometry={g.box} material={m.plain} items={[TRAIN_DOOR.leaf]}/></group>)}
  <group ref={node=>{riders.current[i]=node;}} visible={false}><Instanced geometry={g.box} material={m.plain} items={[-.2,.2].map(z=>({p:[0,.16,z],s:[.06,.09,.06],c:palette.green}))}/><Instanced geometry={g.bead} material={m.plain} items={[-.2,.2].map(z=>({p:[0,.25,z],s:[.035,.035,.035],c:'#c6ad8f'}))}/></group>
  {i!==1&&<><Instanced geometry={g.ball} material={m.plain} items={[TRAIN_NOSE(i===0?-1:1)[0]]}/><Instanced geometry={g.ball} material={m.darkGlass} items={[TRAIN_NOSE(i===0?-1:1)[1]]}/></>}
 </group>;})}</group>
 {count>0&&<><instancedMesh name="rail-commuters" ref={bodies} args={[g.box,m.plain,count]} castShadow frustumCulled={false} onPointerMove={agentCount?overAgent:undefined} onClick={agentCount?overAgent:undefined} onPointerOut={agentCount?leaveAgent:undefined}/><instancedMesh ref={heads} args={[g.bead,m.plain,count]} frustumCulled={false} onPointerMove={agentCount?overAgent:undefined} onClick={agentCount?overAgent:undefined} onPointerOut={agentCount?leaveAgent:undefined}/>{tagIndex!==null&&agentTag&&people[tagIndex]?.agent?.agentId===agentTag.agentId&&<AgentTag mesh={bodies} index={tagIndex} info={agentTag}/>}<instancedMesh name="rail-commuter-legs" ref={legs} args={[g.box,m.plain,count*2]} frustumCulled={false}/><instancedMesh name="rail-commuter-arms" ref={arms} args={[g.box,m.plain,count*2]} frustumCulled={false}/>{glowing>0&&<instancedMesh name="travel-glow-shirts" ref={glowShirts} args={[g.box,glowShirt,glowing]} frustumCulled={false}/>}</>}
 </>;
}
