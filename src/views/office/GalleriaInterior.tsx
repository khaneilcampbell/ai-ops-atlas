import {Suspense,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import * as THREE from 'three';
import {Canvas,useThree} from '@react-three/fiber';
import {Html,OrbitControls} from '@react-three/drei';
import type {OrbitControls as OrbitControlsImpl} from 'three-stdlib';
import {usePageVisible,usePowerProfile,wake} from '../../lib/power';
import {FramePacer} from '../map3d/pacer';
import {type LightMode} from '../map3d/living';
import {night as cityNight} from '../map3d/materials';
import type {Pt} from '../map3d/roads';
import {slabGeometry,wallGeometry} from '../map3d/Galleria';
import {GLASS_PANE_M,GALLERIA_DOOR,GALLERIA_ATRIUM_LINE,GALLERIA_FLOORS,GALLERIA_KEY,GALLERIA_NAME,GALLERIA_UNITS,GALLERIA,galleriaDome,glassOutline,insidePoly,slabOutline,type GalleriaUnit} from '../map3d/galleriaPlan';
import {roomEdges} from '../../realism/ccArchitecture';
import {useInteraction} from '../../interaction/store';
import {ccRoomId,commandCenterRooms} from '../../interaction/commandCenterObjects';
import {NPC_DOING,NpcLife,npcIds} from '../../interaction/npcLife';
import {STATE_LABEL} from '../../interaction/types';
import {InteractionDriver} from './interaction/AgentFigures';
import {CcAgentCard,CcObjectPanel} from './CcAgentCard';
import CityOutside from './CityOutside';
import AgencyCrowd from './AgencyCrowd';
import NpcCrowd,{SeatedAgents,type SeatedFigure} from './NpcCrowd';
import type {CrowdPerson} from './agencyCrowdPlan';
import {useReducedMotion} from '../../lib/motion';
import {lookHint,useInteriorTrackpad} from './useInteriorTrackpad';
import {enterBuilding,leaveBuilding,takeArrivalFloor} from './store';
import {useFlag} from '../../lib/flags';
import {STRATEGY_NAME,STRATEGY_OFFICE_ID,STRATEGY_UNIT_ID} from '../../realism/strategyCenterPlan';
import {preloadMissionAssets,preloadStrategyAssets} from '../../realism/assets';
import {MISSION_NAME,MISSION_OFFICE_ID,MISSION_UNIT_ID} from '../../realism/missionControlPlan';
import '../../styles/skyline.css';
import '../../styles/strategy-center.css';
import {STAIR_REAL,BASEMENT_COLUMN,ATRIUM_HANDRAIL,ATRIUM_SHOE,BASE,BASEMENT_BAY,BASEMENT_CONCRETE,COLUMN_IN,FINISH,basementDetail,GALLERIA_IN,centroid,fitout,galleriaRuns,lobbyDoor,plateOf,runBoxes,seg,toIn,type B,type P3} from './galleriaFitout';
export {GALLERIA_IN,fitout,galleriaRuns,toIn};
export type {GalleriaRun} from './galleriaFitout';
const ALL=99;
import {ATLAS_STYLE as A} from '../map3d/atlasStyle';
import {buildingDisplayName} from '../../modules/names';
import {commandCenterSkin,type CommandCenterSkin} from '../map3d/commandCenterSkin';
import {useAtlas} from '../../state';
import {SeatedPerson} from './InteriorPrimitives';
import {IntelligenceCoreRing} from './IntelligenceCoreRing';
import {useRoomResponses} from './useRoomResponses';
import {ROOM_TONE_COLOR} from '../../intelligenceCore/smartBuilding';
import {IntelligenceCoreChip} from '../core/IntelligenceCoreChip';
import {useGraphics} from '../../realism/graphics';
import {useCcMaterials} from '../../realism/useCcMaterials';
import type {CcMaterials} from '../../realism/ccMaterials';
import {FACADE} from '../map3d/commandCenterFacade';
import {CC_DESK_ROOMS,roomTag,seatCommandCenterAgents} from './commandCenterInteriorPlan';
import CutawayRooms,{roomToInterior} from './CutawayRooms';
import {REAL_ROOM_UNITS,RUG_Y,missionLayout,workstationsLayout} from '../../realism/roomLayouts';
import {REAL_ROOM_FLOOR} from './galleriaFitout';
/** The name shown inside; GALLERIA_NAME stays the map key. */
const shown=()=>buildingDisplayName(GALLERIA_KEY,GALLERIA_NAME);

/** Interior units per plan metre: the 80 m building is about 34 units across. */
function Boxes({items,material}:{items:B[];material?:THREE.Material}){
 const ref=useRef<THREE.InstancedMesh>(null);
 useLayoutEffect(()=>{const m=ref.current;if(!m)return;const o=new THREE.Object3D(),c=new THREE.Color();
  items.forEach((b,i)=>{o.position.set(b.p[0],b.p[1]+b.s[1]/2,b.p[2]);o.rotation.set(0,b.r??0,0);o.scale.set(...b.s);o.updateMatrix();m.setMatrixAt(i,o.matrix);m.setColorAt(i,c.set(b.c));});
  m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;m.computeBoundingSphere();},[items]);
 if(!items.length)return null;
 return <instancedMesh key={items.length} ref={ref} args={[undefined,undefined,items.length]} castShadow receiveShadow><boxGeometry/>{material?<primitive object={material} attach="material"/>:<meshStandardMaterial roughness={.65}/>}</instancedMesh>;
}
const NO_ROOMS:readonly string[]=[];
function Floor({floor,y,labels,cutaway,night,picked,onPick,skin,cc,realRooms=NO_ROOMS}:{floor:number;y:number;labels:boolean;cutaway:boolean;night:boolean;picked?:string;onPick:(u:GalleriaUnit)=>void;skin:CommandCenterSkin;cc:CcMaterials|null;realRooms?:readonly string[]}){
 const responses=useRoomResponses();
const plate=useMemo(()=>plateOf(floor).map(toIn),[floor]);
 const atrium=useMemo(()=>floor>=2?GALLERIA_ATRIUM_LINE.map(toIn):undefined,[floor]);
 const geo=useMemo(()=>{
  const slab=slabGeometry(plate,y-.25,.25,atrium);
  // With the material library, the mullions keep the outside's real spacing (GLASS_PANE_M), so both sides show one grid.
  const glass=floor>=1?wallGeometry(glassOutline(floor-1).map(toIn),y,y+GALLERIA_IN.heights[floor]-.1,cc?GLASS_PANE_M*GALLERIA_IN.k:undefined):undefined;
  // The same dark metal band as outside, round the slab's edge (Floors 1 and 2 and their plates).
  const band=cc&&floor>=2?wallGeometry(plate,y-.25-FACADE.bandLap/GALLERIA.slab*.25,y+FACADE.bandLap/GALLERIA.slab*.25,FACADE.bandPanel/GALLERIA.slab*.25):undefined;
  return {slab,glass,band};
 },[plate,atrium,y,floor,cc]);
 useEffect(()=>()=>{geo.slab.dispose();geo.glass?.dispose();geo.band?.dispose();},[geo]);
 const units=useMemo(()=>GALLERIA_UNITS.filter(u=>u.floor===floor),[floor]);
 // With realism on (cc), the basement is sealed concrete with darker bays, as in the reference car parks.
 const basementReal=floor===0&&!!cc;
 const floors=useMemo(()=>units.map(u=>({id:u.id,c:basementReal&&u.kind==='parking'?BASEMENT_BAY:realRooms.includes(u.id)?REAL_ROOM_FLOOR:FINISH[u.kind],geo:slabGeometry(u.poly.map(toIn),y,.02)})),[units,y,realRooms,basementReal]);
 useEffect(()=>()=>{for(const f of floors)f.geo.dispose();},[floors]);
 const boxes=useMemo(()=>{
  const out:B[]=[];
  for(const u of units)out.push(...fitout(u,y,cutaway&&centroid(u.poly.map(toIn))[1]>2,realRooms));
  // Board-marked concrete columns in the realistic basement, not the stone of the floors above.
  if(basementReal)for(const b of out)if(b.c===A.stone)b.c=BASEMENT_COLUMN;
  // The lobby's front door and walkway in (GALLERIA_DOOR).
  if(floor===1)out.push(...lobbyDoor(y));
  if(basementReal)out.push(...basementDetail(y));
  // Glass balustrade with a warm rail round the atrium.
  // With realism (cc) it is the reference atrium's: a bronze shoe, the glass, and a wide walnut handrail.
  if(atrium)atrium.forEach((a,i)=>{const b=atrium[(i+1)%atrium.length];out.push(seg(a,b,y,1,.04,skin.glassTop),seg(a,b,y+1,.05,cc?.14:.08,cc?ATRIUM_HANDRAIL:skin.rail));if(cc)out.push(seg(a,b,y,.1,.1,ATRIUM_SHOE));});
  // Lift and stair core beside the north lobby (plan grid 6/F).
  const [lx,lz]=toIn([50,52]),coreH=GALLERIA_IN.heights[floor]-.2;out.push({p:[lx,y,lz],s:[1.8,coreH,1.6],c:cc?STAIR_REAL.core:'#b3beb8'});
  // With realism the core is limestone with a brass band at the cut, as the Strategy Center's trims.
  if(cc)out.push({p:[lx,y+coreH-.06,lz],s:[1.84,.06,1.64],c:STAIR_REAL.rail});
  return out;
 },[units,y,cutaway,atrium,floor,skin,realRooms,basementReal,cc]);
 return <group>
  <mesh geometry={geo.slab} receiveShadow castShadow><meshStandardMaterial color={floor===0?(basementReal?BASEMENT_CONCRETE:'#8a8f8b'):skin.plate} roughness={.5}/></mesh>
  {floors.map(f=><mesh key={f.id} geometry={f.geo} receiveShadow><meshStandardMaterial color={f.c} roughness={.75}/></mesh>)}
  {geo.glass&&(cc?<mesh geometry={geo.glass} material={cc.get('cutawayGlass')}/>:<mesh geometry={geo.glass}><meshStandardMaterial color={skin.glassTop} transparent opacity={.22} depthWrite={false} side={THREE.DoubleSide} emissive="#f0c27a" emissiveIntensity={night?.25:0}/></mesh>)}
  {geo.band&&cc&&<mesh geometry={geo.band} material={cc.get('bandGraphite')} castShadow/>}
  <Boxes items={boxes}/>
  {[-1,1].map(s=><pointLight key={s} position={[s*7,y+2.8,0]} color="#ffe5b4" intensity={night?24:3} distance={22} decay={2}/>)}
  {/* Phase 5: responsive rooms add the Intelligence Core's line for them (useRoomResponses.ts). */}
  {labels&&units.map(u=>{const [x,z]=centroid(u.poly.map(toIn));const r=responses.get(u.id);return <Html key={u.id} position={[x,y+3.2,z]} center><button className="skyline-room-label" aria-pressed={picked===u.id} title={r?`${u.name}: ${r.line}`:u.name} onClick={()=>onPick(u)}>{u.name}<span>{roomTag(u)}</span>{r&&<span className="room-core-line"><i style={{background:ROOM_TONE_COLOR[r.tone]}} aria-hidden/>{r.line}</span>}</button></Html>;})}
 </group>;
}

function Runs({floor,real=false}:{floor:number;real?:boolean}){const items=useMemo(()=>galleriaRuns(floor).flatMap(r=>runBoxes(r,real)),[floor,real]);return <Boxes items={items}/>;}

const SHIRTS=['#4f6b5d','#7a4b3a','#5d7a8c','#a1674a','#2f4a3a','#8c6a52','#3f5f86','#8c3b52'];
/**
 * Every person roaming the Command Center is a non-player character (Khaneil, 2026-11-30): visitors and staff who make
 * the building feel used, never Atlas agents (the agents sit at their desks under their own names). What each one is
 * doing comes from its path's id: b/st drivers, s strollers, e riders, x visitors, t staff, v visitors to a room.
 */
export function npcLabel(id:string){
 if(id.startsWith('st')||id.startsWith('b'))return 'Driver';
 if(id.startsWith('t'))return 'Staff';
 if(id.startsWith('e'))return 'Taking the escalator';
 if(id.startsWith('x'))return 'Visitor, coming and going';
 if(id.startsWith('v'))return 'Visitor';
 return 'Walking the gallery';
}
/** The atrium line pushed `k` plan metres outward: the gallery walk between the balustrade and the shopfronts. */
function gallery(k:number,floor?:number):Pt[]{
 const l=GALLERIA_ATRIUM_LINE,[cx,cy]=centroid(l);
 // Room fronts are glass now (Nov 30): on a floor, each point of the walk is pulled in toward the balustrade until it
 // is 0.6 m clear of every room, so strollers keep to the gallery instead of walking through Mission Control's glass.
 const rooms=floor===undefined?[]:GALLERIA_UNITS.filter(u=>u.floor===floor&&u.kind!=='parking').map(u=>u.poly);
 const clear=(p:Pt)=>rooms.every(r=>!insidePoly(r,p)&&r.every((a,i)=>{const b=r[(i+1)%r.length],dx=b[0]-a[0],dy=b[1]-a[1],L=dx*dx+dy*dy||1,t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L));return Math.hypot(p[0]-a[0]-dx*t,p[1]-a[1]-dy*t)>.6;}));
 return l.map(([x,y])=>{const d=Math.hypot(x-cx,y-cy)||1;let kk=k;while(kk>.9&&!clear([x+(x-cx)/d*kk,y+(y-cy)/d*kk]))kk-=.1;return toIn([x+(x-cx)/d*kk,y+(y-cy)/d*kk]);});
}
/**
 * Shoppers, staff and drivers on one floor (Khaneil, 2026-11-08), as AgencyCrowd paths at the floor's
 * own height: strollers circle the gallery walk, shoppers step from it into a shop and back, one
 * member of staff stands in each unit, and in the basement drivers walk from the lift to the cars.
 */
export function galleriaCrowd(floor:number,y:number,realRooms:readonly string[]=NO_ROOMS):CrowdPerson[]{
 const out:CrowdPerson[]=[],person=(id:string,path:[number,number,number][],dwell:number[],speed:number,phase:number,i:number):CrowdPerson=>({id,level:floor,color:SHIRTS[(i*5+floor)%SHIRTS.length],pose:path.length===1?'stand':'walk',path,dwell,speed,phase,role:'npc',label:npcLabel(id)});
 const units=GALLERIA_UNITS.filter(u=>u.floor===floor);
 if(floor===0){
  const [lx,lz]=toIn([50,52]);
  units.filter(u=>u.kind==='parking').slice(0,2).forEach((u,i)=>{const [x,z]=centroid(u.poly.map(toIn));for(const k of [0,1])out.push(person(`b${i}${k}`,[[lx,y,lz+1.2],[x+k*2-1,y,z]],[3,4],1.1,i*5+k*9,i*2+k));});
  // Drivers who parked climb the stair to the ground floor and come back down to their cars.
  const [st]=galleriaRuns(0),top=st.top;
  units.filter(u=>u.kind==='parking').slice(0,2).forEach((u,i)=>{const [x,z]=centroid(u.poly.map(toIn));
   out.push(person(`st${i}`,[[x,y,z+1],[st.foot[0]-.6,y,st.foot[2]],st.foot,top,[top[0]+1.2,top[1],top[2]],top,st.foot,[st.foot[0]-.6,y,st.foot[2]]],[3,0,0,0,6,0,0,0],.9,i*11,i+5));});
  return out;
 }
 // With realistic rooms the walk keeps every point (a coarser loop would cut the corners of rooms by the gallery).
 const walk=gallery(floor===1?2.5:3.5,realRooms.length?floor:undefined),ring:[number,number,number][]=walk.filter((_,i)=>realRooms.length>0||i%2===0).map(([x,z])=>[x,y,z]);
 for(let i=0;i<6;i++)out.push(person(`s${i}`,ring,ring.map((_,k)=>k===i%ring.length?2.5:0),.9+.1*(i%3),i*6.5,i));
 // Riders leave the floor: up one escalator, a turn on the floor above, and back down the other (from Floor 2, the reverse).
 const pairs=[...galleriaRuns(floor).map(r=>({r,below:false})),...(floor>1?galleriaRuns(floor-1):[]).map(r=>({r,below:true}))];
 const up=pairs.find(p=>p.r.kind==='up'&&!p.below)??pairs.find(p=>p.r.kind==='up'),down=pairs.find(p=>p.r.kind==='down'&&p.below===up?.below);
 if(up&&down){
  const [a,b]=up.below?[down.r.top,down.r.foot]:[up.r.foot,up.r.top],[c,d]=up.below?[up.r.foot,up.r.top]:[down.r.top,down.r.foot];
  const away=(q:P3,k:number):P3=>[q[0]+Math.sign(q[0]-COLUMN_IN[0])*k,q[1],q[2]];
  for(let i=0;i<3;i++){const start=ring[(i*3+1)%ring.length];
   out.push(person(`e${i}`,[start,away(a,.8),a,b,away(b,1.4),c,d,away(d,.8)],[3,0,0,0,5,0,0,0],1,i*9,i+11));}
 }
 // On the ground floor some shoppers walk out through the main entrance and back in later.
 if(floor===1){const door=toIn(GALLERIA_DOOR.at),outside=toIn([12,25.6]);
  // With the lobby walled in (realistic rooms), they go through its glass front's door, in the middle of that edge.
  const lobby=GALLERIA_UNITS.find(u=>u.id==='F1-lobby');const front=lobby&&realRooms.includes(lobby.id)?roomEdges(lobby).find(e=>e.kind==='front'):undefined;
  const via:P3[]=front?(()=>{const a=toIn(front.a),b=toIn(front.b),mx=(a[0]+b[0])/2,mz=(a[1]+b[1])/2,L=Math.hypot(b[0]-a[0],b[1]-a[1])||1;let nx=-(b[1]-a[1])/L,nz=(b[0]-a[0])/L;const [cx,cz]=COLUMN_IN;if(nx*(cx-mx)+nz*(cz-mz)<0){nx=-nx;nz=-nz;}const o=.45;return [[mx+nx*o,y,mz+nz*o],[mx-nx*o,y,mz-nz*o]];})():[];
  for(let i=0;i<3;i++){const start=ring[(i*4)%ring.length],there:P3[]=[start,...via,[door[0],y,door[1]]],back=[...there].reverse().slice(1,-1);
   out.push(person(`x${i}`,[...there,[outside[0]+i*.6,y,outside[1]+(i-1)*.8],...back],[2,...via.map(()=>0),0,9,...back.map(()=>0)],1.1,i*7,i+15));}}
 // A room drawn from its real layout has its own seats (and agents at its desks), so no extra figure stands in its furniture.
 units.filter(u=>u.kind!=='service'&&!realRooms.includes(u.id)).forEach((u,i)=>{
  const [x,z]=centroid(u.poly.map(toIn));
  out.push(person(`t${u.id}`,[[x+.6,y,z+.4]],[0],1,i,i+3));
  const [wx,wz]=walk.reduce((b,p)=>Math.hypot(p[0]-x,p[1]-z)<Math.hypot(b[0]-x,b[1]-z)?p:b,walk[0]);
  out.push(person(`v${u.id}`,[[wx,y,wz],[x-.5,y,z-.3]],[1.5,5+i%3*2],1,i*4.1,i+7));
 });
 return out;
}

/** The steel funnel rising through the atrium into the polycarbonate canopy, and the zig-zag escalators. */
/**
 * The funnel at full building height. On a single floor the building is drawn with that floor at y 0, so the funnel
 * drops by the floor's base and is cut at its ceiling: a slim stem low down, flaring only near the roof, as it really is.
 */
/** Nov 29 (concept): the same glass dome on bronze ribs as outside (galleriaDome), over the roof in the all-floors view. */
function Dome({y,night,skin,cc}:{y:number;night:boolean;skin:CommandCenterSkin;cc:CcMaterials|null}){
 const geo=useMemo(()=>{const d=galleriaDome(slabOutline(3).map(toIn),GALLERIA.dome.inset*GALLERIA_IN.k,GALLERIA.dome.rise*GALLERIA_IN.heights[3]/GALLERIA.storeys[2],GALLERIA.dome.rib*GALLERIA_IN.k,8,skin.domeRibEvery,skin.domeRingEvery);
  const surface=(arr:{positions:number[];indices:number[]})=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(arr.positions,3));g.setIndex(arr.indices);g.computeVertexNormals();return g;};
  return {dome:surface(d.glass),ribs:surface(d.ribs)};},[skin.domeRibEvery,skin.domeRingEvery]);
 useEffect(()=>()=>{geo.dome.dispose();geo.ribs.dispose();},[geo]);
 return <group position={[0,y,0]}>
  {cc?<><mesh geometry={geo.dome} material={cc.get('skylight')}/><mesh geometry={geo.ribs} material={cc.get('column')}/></>:<>
  <mesh geometry={geo.dome}><meshStandardMaterial color={skin.glassTop} transparent opacity={.22} depthWrite={false} roughness={.1} metalness={.3} side={THREE.DoubleSide} emissive={A.warm} emissiveIntensity={night?.25:0}/></mesh>
  <mesh geometry={geo.ribs}><meshStandardMaterial color={skin.rib} roughness={.35} metalness={.35} side={THREE.DoubleSide}/></mesh></>}
 </group>;
}
function Atrium({top,night,shift=0,ceiling}:{top:number;night:boolean;shift?:number;ceiling?:number}){
 const [x,z]=COLUMN_IN,R=GALLERIA.canopyR*GALLERIA_IN.k;
 const geo=useMemo(()=>new THREE.LatheGeometry(Array.from({length:16},(_,i)=>{const t=i/15;return new THREE.Vector2(.25+(R-.25)*t**2.6,t*top);}),28),[top,R]);
 useEffect(()=>()=>geo.dispose(),[geo]);
 const clip=useMemo(()=>ceiling===undefined?[]:[new THREE.Plane(new THREE.Vector3(0,-1,0),ceiling)],[ceiling]);
 return <group>
  <group position={[x,BASE[1]-shift,z]}>
   {/* A solid steel funnel (Khaneil, 2026-11-08); the gridshell ribs sit just proud of its skin. */}
   <mesh geometry={geo} castShadow><meshStandardMaterial color="#f1f2ec" roughness={.4} metalness={.15} side={THREE.DoubleSide} clippingPlanes={clip}/></mesh>
   <mesh geometry={geo} scale={[1.012,1,1.012]}><meshBasicMaterial color="#b9c1b5" wireframe clippingPlanes={clip}/></mesh>
   {!clip.length&&<mesh position={[0,top,0]}><cylinderGeometry args={[R+.1,R+.1,.08,40]}/><meshStandardMaterial color="#dce2d5" transparent opacity={.55} emissive="#d0ad69" emissiveIntensity={night?.8:0} depthWrite={false}/></mesh>}
  </group>
 </group>;
}

/** White fins along the far side of each storey, so the cutaway still reads as the building outside. */
function Fins({floors,stacked,skin,cc}:{floors:number[];stacked:boolean;skin:CommandCenterSkin;cc:CcMaterials|null}){
 const items=useMemo(()=>floors.filter(f=>f>=1).flatMap(f=>{
  const edge=slabOutline(f).map(toIn),y=stacked?BASE[f]:0,H=GALLERIA_IN.heights[f];
  return edge.flatMap((a,i)=>{const b=edge[(i+1)%edge.length];if((a[1]+b[1])/2>1)return [];const h=H*(.35+.5*(.5+.5*Math.sin(i*.35+f*1.9)));return [{p:[a[0],y+H-h+.3,a[1]] as [number,number,number],s:[.06,h,.32] as [number,number,number],c:skin.innerFin,r:-Math.atan2(b[1]-a[1],b[0]-a[0])}];});
 }),[floors,stacked,skin]);
 return <Boxes items={items} material={cc?.get('finBronze')}/>;
}

/**
 * The NPCs on the Interaction Engine (phase 3): floors 1 to 3 draw the engine's NPCs where it has them, standing,
 * walking and sitting; the tag reads NPC and what each is doing.
 */
function EngineNpcs({floor}:{floor:number}){
 const engine=useInteraction();
 const people=useMemo(()=>npcIds(floor).map((id,i):SeatedFigure=>({id,x:0,y:0,z:0,yaw:0,color:SHIRTS[(i*5+floor)%SHIRTS.length],name:'NPC',engineOnly:true,
  detail:()=>{const a=engine.agents.get(id),cur=engine.current(id);if(!a)return 'Arriving';if(a.state==='navigating'||a.state==='traveling')return STATE_LABEL[a.state];return cur?NPC_DOING[cur.action]??STATE_LABEL[a.state]:'Looking around';}})),[floor,engine]);
 return <Suspense fallback={null}><SeatedAgents floor={floor} base={BASE[floor]} animate seats={people} onPick={()=>{}}/></Suspense>;
}
/**
 * Drives the NPCs' choices on a quarter-second timer, not on frames: the building view draws on demand, so with nobody
 * moving there would be no frame to start anyone. A choice wakes the engine, whose driver then keeps frames coming while
 * people walk. Floors off screen decide once a second (NpcLife).
 */
function NpcLifeDriver({life,shown}:{life:NpcLife;shown:number}){
 const invalidate=useThree(s=>s.invalidate);
 useEffect(()=>{const t=setInterval(()=>{life.step(.25,shown);invalidate();},250);return ()=>clearInterval(t);},[life,shown,invalidate]);
 return null;
}

function FloorCrowd({floor,animate,realRooms=NO_ROOMS,real=false}:{floor:number;animate:boolean;realRooms?:readonly string[];real?:boolean}){
 // Floors 1 to 3 with realism: the NPCs are the engine's (EngineNpcs); the basement keeps its scripted drivers.
 return real&&floor>=1?<EngineNpcs floor={floor}/>:<ScriptedCrowd floor={floor} animate={animate} realRooms={realRooms} real={real}/>;
}
function ScriptedCrowd({floor,animate,realRooms=NO_ROOMS,real=false}:{floor:number;animate:boolean;realRooms?:readonly string[];real?:boolean}){
 const people=useMemo(()=>galleriaCrowd(floor,BASE[floor],realRooms),[floor,realRooms]);
 // With Command Center realism the NPCs are the Blender-processed base people (assets/cc-people); else the simple figures.
 // No capsule stand-ins while the models load (audit): the people appear when they're ready.
 return real?<Suspense fallback={null}><NpcCrowd people={people} floor={floor} animate={animate}/></Suspense>:<AgencyCrowd people={people} animate={animate}/>;
}

function GalleriaCamera({mode}:{mode:number}){
 const controls=useRef<OrbitControlsImpl>(null);const {camera,invalidate,size}=useThree();
 const far=size.width<size.height?1.8:1;
 useLayoutEffect(()=>{
  wake(1000);const all=mode===ALL;
  camera.position.set(...((all?[30,30,36]:[22,24,28]).map(v=>v*far)) as [number,number,number]);
  const t=controls.current?.target;if(t){t.set(0,all?3:0,0);camera.lookAt(t);controls.current?.update();}invalidate();
 },[mode,camera,invalidate,far]);
 useInteriorTrackpad(()=>controls.current,{x:17,z:13});
 return <OrbitControls ref={controls} makeDefault minDistance={8} maxDistance={80} maxPolarAngle={Math.PI/2.15}/>;
}

/**
 * Atlas Command Center inside the Library building (the Galleria, Nov 29): the basement car park, the ground-floor
 * Command Center, the Knowledge Repository and Output Library on Floor 1 and offices on Floor 2, round the funnel atrium.
 * The Command Center's agents sit at their desks (commandCenterInteriorPlan.ts).
 */
export default function GalleriaInterior({light}:{light:LightMode}){
 const reduced=useReducedMotion();
 const [mode,setMode]=useState(()=>takeArrivalFloor()??ALL);
 // Realism Engine pilot (Settings > Labs): the Briefing room on Floor 2 opens as Atlas Strategy Center.
 const strategy=useFlag('strategyCenter');
 // Command Center realism (Labs, Nov 30): the flagship skin (shared with the exterior) and Mission Control on Floor 2.
 const realism=useFlag('commandCenterRealism');
 const skin=useMemo(()=>commandCenterSkin(realism,shown()),[realism]);
 // The shared Command Center material library (ccMaterials.ts), the same objects the map's exterior uses.
 const {spec}=useGraphics();
 const [picked,setPicked]=useState<GalleriaUnit|null>(null);
 const [agentNote,setAgentNote]=useState<string|null>(null);
 // The agent picked in the cutaway (realism): its card offers the Interaction Engine's actions (phase 2).
 const [agentPick,setAgentPick]=useState<string|null>(null);
 // The Interaction Engine object picked in the cutaway (phase 4): a tapped piece of furniture that is one.
 const [objPick,setObjPick]=useState<string|null>(null);
 const {catalog}=useAtlas();
 const seated=useMemo(()=>seatCommandCenterAgents(catalog.agents),[catalog.agents]);
 // With Command Center realism, Floor 2's rooms are drawn from their real layouts (CutawayRooms), and each agent sits in
 // its own chair there: desks fill in order, so the i-th agent in a room has that room's i-th seat.
 const seatOf=useMemo(()=>{
  if(!realism)return (s:(typeof seated)[number]):[number,number]=>{const [x,z]=toIn(s.at);return [x,z+.55];};
  const rooms=[missionLayout(()=>true),workstationsLayout(()=>true)],order=new Map<string,number>();
  for(const r of CC_DESK_ROOMS)seated.filter(q=>q.room===r.room).forEach((q,i)=>order.set(q.agent.id,i));
  return (s:(typeof seated)[number]):[number,number]=>{const L=rooms[CC_DESK_ROOMS.findIndex(r=>r.room===s.room)],seat=L?.seats[order.get(s.agent.id)??-1];if(!seat){const [x,z]=toIn(s.at);return [x,z+.55];}return roomToInterior(L.centre,seat.at);};
 },[realism,seated]);
 // Which way each agent's desk faces (its seat's yaw in the room layout), so a seated figure faces its screens.
 const yawOf=useMemo(()=>{
  if(!realism)return ()=>0;
  const rooms=[missionLayout(()=>true),workstationsLayout(()=>true)],order=new Map<string,number>();
  for(const r of CC_DESK_ROOMS)seated.filter(q=>q.room===r.room).forEach((q,i)=>order.set(q.agent.id,i));
  return (s:(typeof seated)[number])=>rooms[CC_DESK_ROOMS.findIndex(r=>r.room===s.room)]?.seats[order.get(s.agent.id)??-1]?.yaw??0;
 },[realism,seated]);
 // Command Center on the Interaction Engine (phase 1): with realism on, each floor registers its objects (desks, chairs,
 // lounge seats, bookcases, screens, coffee, servers, cars) and its walking map while the building is open. Built just
 // after the interior first draws, so opening the building doesn't wait on it.
 const engine=useInteraction();
 // The NPCs' day (phase 3): one controller per visit, a fixed seed; the NPCs leave with the building.
 const npcLife=useMemo(()=>realism?new NpcLife(engine):null,[realism,engine]);
 // For the visual checks and debugging, as Mission Control's __missionControl: what the engine holds in this building.
 useEffect(()=>{(window as unknown as {__ccInteraction?:object}).__ccInteraction={stats:()=>{const ag=[...engine.agents.values()];return {objects:[...engine.objects.keys()].filter(k=>k.startsWith('command-center-f')).length,rooms:[...engine.rooms.keys()].filter(k=>k.startsWith('command-center-f')),agents:ag.filter(a=>!a.agentId.startsWith('npc:')).map(a=>({id:a.agentId,room:a.roomId,state:a.state})),npcs:ag.filter(a=>a.agentId.startsWith('npc:')).map(a=>({id:a.agentId,room:a.roomId,state:a.state,x:+a.x.toFixed(1),z:+a.z.toFixed(1)}))};}};},[engine]);
 useEffect(()=>()=>{engine.dropNpcs();},[engine,npcLife]);
 useEffect(()=>{
  if(!realism)return;
  let offs:(()=>void)[]=[];
  const t=setTimeout(()=>{offs=commandCenterRooms(catalog.agents).map(r=>{const off=engine.registerRoom(r.roomId,r.nav,r.objects);engine.resume(r.roomId);return off;});
   // Each Command Center agent starts at its own desk (phase 2), unless the engine already has it somewhere.
   for(const r of CC_DESK_ROOMS){const floor=GALLERIA_UNITS.find(u=>u.id===r.unit)!.floor;seated.filter(q=>q.room===r.room).forEach((q,i)=>engine.seatAt(q.agent.id,`${ccRoomId(floor)}:${r.unit}-desk-${i}`));}
  },50);
  return ()=>{clearTimeout(t);for(const off of offs)off();};
 },[engine,realism,catalog.agents,seated]);
 // A tapped piece: the floor's object whose anchor is nearest (within 1.6 m), if any.
 const pickPiece=(floor:number,x:number,z:number)=>{let best:string|null=null,d=1.6;for(const o of engine.objects.values()){if(o.roomId!==ccRoomId(floor))continue;const q=Math.hypot(o.anchor.position[0]-x,o.anchor.position[1]-z);if(q<d){d=q;best=o.id;}}setObjPick(best);};
 const power=usePowerProfile(),visible=usePageVisible(),isNight=light==='night';
 const cc=useCcMaterials(realism,spec.textureSize,isNight);
 useEffect(()=>{cityNight.value=isNight?1:0;},[isNight]);
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();leaveBuilding(true);}};window.addEventListener('keydown',close,true);return()=>window.removeEventListener('keydown',close,true);},[]);
 const floors=mode===ALL?[0,1,2,3]:[mode];
 const info=GALLERIA_FLOORS.find(f=>f.floor===mode);
 const title=mode===ALL?'All floors · Open cutaway':info!.title;
 const offset=(f:number)=>mode===ALL?BASE[f]:0;
 return <section className={`skyline-interior mall-interior galleria-interior ${isNight?'night':'day'}`} aria-label={`${shown()} interior`}>
  <Canvas style={{position:'absolute',inset:0,zIndex:0}} frameloop={visible?'demand':'never'} dpr={[1,power.maxDpr]} shadows="percentage" camera={{position:[26,24,30],fov:42}} onCreated={({gl})=>{gl.localClippingEnabled=true;}}>
   <FramePacer profile={power} running={!reduced}/>
   {realism&&<InteractionDriver/>}
   {realism&&npcLife&&<NpcLifeDriver life={npcLife} shown={mode===ALL?-1:mode}/>}
   <color attach="background" args={[isNight?'#101b2c':'#dbe2d8']}/>
   <hemisphereLight args={[isNight?'#91abd0':'#f4f7ee',isNight?'#1a2a22':'#8a9a82',isNight?.85:1.2]}/>
   <directionalLight position={[-14,30,18]} intensity={isNight?.5:1.6} castShadow shadow-mapSize={[2048,2048]} shadow-camera-left={-22} shadow-camera-right={22} shadow-camera-top={22} shadow-camera-bottom={-22}/>
   <GalleriaCamera mode={mode}/>
   {/* The city on every floor: an upper floor is drawn at y 0, so the city drops by that floor's height to stay level with the street; the basement keeps the street at its own level, like the Marketplace. */}
   <CityOutside building={GALLERIA_NAME} span={34} clearSpan={44} scaleOverride={(s)=>s.galleria?GALLERIA_IN.k/s.galleria.s:undefined} anchorAt={s=>{if(!s.galleria)return;const [x,z]=s.galleria.toMap([40,30]);return {x,z};}} allFloors={mode===ALL} elevation={mode>=2&&mode!==ALL?BASE[mode]:0}/>
   {floors.map(f=><group key={f} position={[0,offset(f)-BASE[f],0]}>
    <Floor skin={skin} cc={cc} realRooms={realism?REAL_ROOM_UNITS:undefined} floor={f} y={BASE[f]} labels={mode!==ALL} cutaway night={isNight} picked={picked?.id} onPick={u=>{if(strategy&&u.id===STRATEGY_UNIT_ID){enterBuilding(STRATEGY_OFFICE_ID,true);return;}if(realism&&u.id===MISSION_UNIT_ID){enterBuilding(MISSION_OFFICE_ID,true);return;}setAgentNote(null);setPicked(u);}}/>
    {realism&&<CutawayRooms floor={f} y={BASE[f]} spec={spec} night={isNight} agents={catalog.agents} onPiece={pickPiece}/>}
    <FloorCrowd floor={f} animate={!reduced} realRooms={realism?REAL_ROOM_UNITS:undefined} real={realism}/>
    <Runs floor={f} real={realism}/>
    {realism?<Suspense fallback={null}><SeatedAgents floor={f} base={BASE[f]} animate={!reduced} seats={seated.filter(s=>s.floor===f).map((s):SeatedFigure=>{const [x,z]=seatOf(s);return {id:s.agent.id,x,y:BASE[f]+(f>0?RUG_Y*GALLERIA_IN.k:0),z,yaw:yawOf(s),color:SHIRTS[s.i%SHIRTS.length],name:s.agent.name,detail:`Agent · ${s.room}`};})} onPick={q=>{setPicked(null);setAgentPick(q.id);setAgentNote(`${q.name} · ${seated.find(s=>s.agent.id===q.id)?.room}, ${GALLERIA_FLOORS[f].label}`);}}/></Suspense>
    :seated.filter(s=>s.floor===f).map(s=>{const [x,z]=seatOf(s);return <group key={s.agent.id} position={[0,BASE[f],0]} onClick={e=>{e.stopPropagation();setPicked(null);setAgentNote(`${s.agent.name} · ${s.room}, ${GALLERIA_FLOORS[f].label}`);}}><SeatedPerson x={x} z={z} color={SHIRTS[s.i%SHIRTS.length]}/></group>;})}
    {mode===ALL&&<Html position={[-18,BASE[f]+.3,0]} center><span className="skyline-room-label building-floor-label">{GALLERIA_FLOORS[f].label}</span></Html>}
   </group>)}
   {mode===ALL&&<Dome skin={skin} cc={cc} y={BASE[3]+GALLERIA_IN.heights[3]} night={isNight}/>}
   {mode!==0&&<Atrium top={BASE[3]+GALLERIA_IN.heights[3]+.6} night={isNight} shift={mode===ALL?0:BASE[mode]} ceiling={mode===ALL?undefined:GALLERIA_IN.heights[mode]-.05}/>}
   {/* Phase 1 Intelligence Core: a status ring at the funnel's foot on the ground floor (IntelligenceCoreRing.tsx). */}
   {(mode===ALL||mode===1)&&<IntelligenceCoreRing/>}
   <Fins skin={skin} cc={cc} floors={floors} stacked={mode===ALL}/>
  </Canvas>
  <header className="skyline-interior-head"><button onClick={()=>leaveBuilding(true)} aria-label={`Exit ${shown()} and return to city`}>← Exit building</button><div><small>{shown().toUpperCase()} · {seated.length} AGENT DESKS</small><h2>{title}</h2></div><IntelligenceCoreChip/></header>
  <nav className="skyline-floor-picker" aria-label={`Choose ${shown()} floor`}><strong>Floor navigation</strong>
   {[ALL,3,2,1,0].map(n=><button key={n} aria-pressed={mode===n} onClick={()=>{setMode(n);setPicked(null);setAgentNote(null);}}>{n===ALL?'All floors':GALLERIA_FLOORS[n].label}</button>)}</nav>
  {(strategy||realism)&&(mode===3||mode===ALL)&&<div className="cc-realism-ctas">{realism&&<button className="residence-visit-cta" onPointerEnter={preloadMissionAssets} onFocus={preloadMissionAssets} onClick={()=>enterBuilding(MISSION_OFFICE_ID,true)}>Enter {MISSION_NAME} · Floor 2</button>}{strategy&&<button className="residence-visit-cta" onPointerEnter={preloadStrategyAssets} onFocus={preloadStrategyAssets} onClick={()=>enterBuilding(STRATEGY_OFFICE_ID,true)}>Enter {STRATEGY_NAME} · Floor 2</button>}</div>}
  {realism&&objPick&&<CcObjectPanel objectId={objPick} agentId={agentPick} agentName={agentPick?catalog.agents.find(a=>a.id===agentPick)?.name??agentPick:null} onClose={()=>setObjPick(null)}/>}
  {realism&&agentPick&&<CcAgentCard agentId={agentPick} name={catalog.agents.find(a=>a.id===agentPick)?.name??agentPick} onClose={()=>{setAgentPick(null);setAgentNote(null);}}/>}
  <aside className="skyline-interior-note">{agentNote?<>{agentNote}<span>Agent desk · Runs and status are in the building panel.</span></>:picked?<>{picked.name}<span>{picked.note}</span></>:mode===ALL?<>Basement car park and three floors round a funnel atrium: the Command Center, the Knowledge Repository and Output Library, and offices · {lookHint()}<span>The rooms are visual; the agents at the desks are the Command Center's own, from the catalog.</span></>:<>{info!.summary}<span>Select a room to see what it is for.</span></>}</aside>
 </section>;
}
