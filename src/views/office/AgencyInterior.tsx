import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Canvas,useThree} from '@react-three/fiber';
import {Html,OrbitControls} from '@react-three/drei';
import type {OrbitControls as OrbitControlsImpl} from 'three-stdlib';
import * as THREE from 'three';
import {usePageVisible,usePowerProfile} from '../../lib/power';
import {useReducedMotion} from '../../lib/motion';
import {FramePacer} from '../map3d/pacer';
import {night as cityNight} from '../map3d/materials';
import type {LightMode} from '../map3d/living';
import {MarketingAgency} from '../map3d/MarketingAgency';
import {AGENCY_KEY,AGENCY_NAME} from '../map3d/marketingAgencyPlan';
import {buildingDisplayName} from '../../modules/names';
import CityOutside from './CityOutside';
import {lookHint,useInteriorTrackpad} from './useInteriorTrackpad';
import FloorLabel from './FloorLabel';
import AgencyCrowd from './AgencyCrowd';
import {agencyCrowd} from './agencyCrowdPlan';
import {leaveBuilding} from './store';
import {AGENCY_FLOORS,AGENCY_OWNER,AGENCY_ROOMS,INTERIOR,SLOT_HALF,atriumOpen,entranceX,flightEnd,slotX,stairLanding,stairSteps} from './agencyInteriorPlan';
import {catalog} from '../../catalog';
import type {Agent} from '../../catalog/types';
import {WorkplaceInspector} from './WorkplaceInspector';
import {agencyAssignedAgent} from './agencyWorkplaces';
import {furnish,seatedFigure} from './agencyFurnish';
import '../../styles/skyline.css';
/** The agency's display name; AGENCY_NAME stays its key for interiors and the city outside. */
const shown=()=>buildingDisplayName(AGENCY_KEY,AGENCY_NAME);

type Item={p:[number,number,number];s:[number,number,number];c:string;r?:number};
/** Everyone in the building, planned once: scripted paths, no AI. */
const CROWD=agencyCrowd();
const W=INTERIOR.width/2,D=INTERIOR.depth/2,H=INTERIOR.storey;
const CREAM='#efe8dc',COPPER='#a2552f';

/** Agents the catalog seats in this building, per room id. Static figures; seating is not live work. */
const SEATED=new Map(AGENCY_ROOMS.flatMap(r=>{const a=agencyAssignedAgent(r,catalog.agents);return a?[[r.id,a] as const]:[];}));
/** All the small furniture of a floor in one instanced mesh, coloured per piece. */
function Boxes({items,shadow=true}:{items:Item[];shadow?:boolean}){
 const ref=useRef<THREE.InstancedMesh>(null);
 useLayoutEffect(()=>{
  const mesh=ref.current;if(!mesh)return;const o=new THREE.Object3D(),c=new THREE.Color();
  items.forEach((it,i)=>{o.position.set(...it.p);o.rotation.set(0,it.r??0,0);o.scale.set(...it.s);o.updateMatrix();mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,c.set(it.c));});
  mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
 },[items]);
 if(!items.length)return null;
 return <instancedMesh ref={ref} args={[undefined,undefined,items.length]} castShadow={shadow} receiveShadow><boxGeometry/><meshStandardMaterial roughness={.62}/></instancedMesh>;
}

function Camera({all}:{all:boolean}){
 const controls=useRef<OrbitControlsImpl>(null);const {camera,invalidate,size}=useThree();
 // Narrow screens (iPhone) step back so the whole 38 m floor fits across.
 const far=size.width<size.height?Math.min(2.2,1.15/(size.width/size.height)**.75):1;
 useLayoutEffect(()=>{
  const eye=(all?[30,40,58]:[16,30,38]).map(v=>v*far) as [number,number,number];
  camera.position.set(...eye);
  const t=controls.current?.target;if(t){t.set(2,all?7:0,0);camera.lookAt(t);controls.current?.update();}
  invalidate();
 },[all,camera,invalidate,far]);
 useInteriorTrackpad(()=>controls.current,{x:INTERIOR.width/2,z:INTERIOR.depth/2});
 return <OrbitControls ref={controls} makeDefault minDistance={14} maxDistance={170} maxPolarAngle={Math.PI/2.25}/>;
}

/** A floor slab with the round atrium opening where the void runs through it. */
function slabGeometry(level:number){
 const s=new THREE.Shape();s.moveTo(-W,-D);s.lineTo(W,-D);s.lineTo(W,D);s.lineTo(-W,D);s.closePath();
 if(atriumOpen(level)){const h=new THREE.Path();h.absarc(INTERIOR.atrium.x,INTERIOR.atrium.z,INTERIOR.atrium.r,0,Math.PI*2,true);s.holes.push(h);}
 const g=new THREE.ExtrudeGeometry(s,{depth:INTERIOR.slab,bevelEnabled:false,curveSegments:48});
 // Shape y becomes world z; extrude downward from the floor surface.
 g.rotateX(Math.PI/2);return g;
}

function Floor({level,single,night,animate,onPick,onAgent}:{level:number;single:boolean;night:boolean;animate:boolean;onPick:(text:string)=>void;onAgent:(a:Agent)=>void}){
 const rooms=useMemo(()=>AGENCY_ROOMS.filter(r=>r.level===level),[level]);
 const crowd=useMemo(()=>CROWD.filter(p=>p.level===level),[level]);
 const seated=useMemo(()=>rooms.filter(r=>SEATED.has(r.id)),[rooms]);
 const figures=useMemo(()=>new Map(seated.map(r=>[r.id,seatedFigure(r)])),[seated]);
 const slab=useMemo(()=>slabGeometry(level),[level]);useEffect(()=>()=>slab.dispose(),[slab]);
 const {items}=useMemo(()=>{
  const items:Item[]=[];
  for(const r of rooms)items.push(...furnish(r).items);
  const wallH=single?H-.5:1.1,a=INTERIOR.atrium;
  // Cutaway shell: the north and west walls stand full height, the plaza and river sides are low sills.
  items.push({p:[0,wallH/2,-D+.12],s:[W*2,wallH,.24],c:CREAM},{p:[-W+.12,wallH/2,0],s:[.24,wallH,D*2],c:CREAM});
  items.push({p:[0,.3,D-.1],s:[W*2,.6,.2],c:CREAM},{p:[W-.1,.3,0],s:[.2,.6,D*2],c:CREAM});
  // The slot's two glass walls, framed in copper, with a doorway through each at mid-depth.
  for(const side of [-1,1])for(const [z0,z1] of [[-D,-1.4],[1.4,D]]){const n=6;for(let k=0;k<n;k++){const za=z0+(z1-z0)*k/n,zb=z0+(z1-z0)*(k+1)/n,zm=(za+zb)/2,xa=slotX(za)+side*SLOT_HALF,xb=slotX(zb)+side*SLOT_HALF,len=Math.hypot(xb-xa,zb-za),yaw=-Math.atan2(zb-za,xb-xa);
   items.push({p:[(xa+xb)/2,wallH/2,zm],s:[len,wallH,.06],c:'#c9a58a',r:yaw},{p:[(xa+xb)/2,wallH-.06,zm],s:[len,.12,.12],c:COPPER,r:yaw});}}
  // Slot floor: warm stone under the skylit light street.
  for(let k=0;k<8;k++){const za=-D+D*2*k/8,zb=-D+D*2*(k+1)/8,xm=(slotX(za)+slotX(zb))/2,len=Math.hypot(slotX(zb)-slotX(za),zb-za),yaw=-Math.atan2(zb-za,slotX(zb)-slotX(za));items.push({p:[xm,.016,(za+zb)/2],s:[len,.03,SLOT_HALF*2],c:'#cfa785',r:yaw});}
  // Lift core, glass with a copper frame.
  const l=INTERIOR.lift;items.push({p:[l.x,(single?H-.5:1.1)/2,l.z],s:[l.w,single?H-.5:1.1,l.d],c:'#cdb7a3'},{p:[l.x,.02,l.z+l.d/2+.4],s:[l.w+.6,.04,.6],c:COPPER});
  if(atriumOpen(level)){
   // Balustrade round the atrium edge.
   const gap=flightEnd(level-1),near=(t:number)=>Math.abs(Math.atan2(Math.sin(t-gap),Math.cos(t-gap)))<.32;
   for(let k=0;k<40;k++){const t=k/40*Math.PI*2;if(near(t))continue;const x=a.x+Math.cos(t)*(a.r+.05),z=a.z+Math.sin(t)*(a.r+.05);items.push({p:[x,.5,z],s:[.68,1,.05],c:'#d7c2ad',r:-t-Math.PI/2},{p:[x,1.02,z],s:[.68,.06,.1],c:COPPER,r:-t-Math.PI/2});}
  }
  if(level===0){
   // Round reception desk and a ring of seats in the atrium; the floor inlay marks the circle.
   for(let k=0;k<28;k++){const t=k/28*Math.PI*2;if(Math.abs(t-Math.PI/2)<.5)continue;items.push({p:[a.x+Math.cos(t)*1.4,.5,a.z+Math.sin(t)*1.4],s:[.34,1,.32],c:k%2?'#b9805d':COPPER,r:-t});}
   for(let k=0;k<64;k++){const t=k/64*Math.PI*2;items.push({p:[a.x+Math.cos(t)*a.r,.03,a.z+Math.sin(t)*a.r],s:[.42,.04,.12],c:COPPER,r:-t-Math.PI/2});}
   // Entrance under the copper sweep: mat and a pair of glass leaves.
   const ex=entranceX();items.push({p:[ex,.02,D-.9],s:[3,.04,1.4],c:'#5a3426'},{p:[ex-.8,1.2,D-.08],s:[1.5,2.4,.05],c:'#b9d2d4'},{p:[ex+.8,1.2,D-.08],s:[1.5,2.4,.05],c:'#b9d2d4'});
  }
  return {items};
 },[rooms,single,level]);
 // On a single-floor view the flight arriving from below shows through the void too.
 const arriving=useMemo(()=>single&&level>0&&atriumOpen(level)?stairSteps(level-1).map(st=>({p:[st.x,st.y-level*H-.09,st.z] as [number,number,number],s:[INTERIOR.stair.width,.18,.55] as [number,number,number],c:'#e9dccb',r:st.yaw})):[],[single,level]);
 const steps=useMemo(()=>level<INTERIOR.atrium.openTo?[...stairSteps(level).map(st=>({p:[st.x,st.y-level*H-.09,st.z],s:[INTERIOR.stair.width,.18,.55],c:'#e9dccb',r:st.yaw})),{...(()=>{const ln=stairLanding(level);return {p:[ln.x,ln.y-level*H-.12,ln.z] as [number,number,number],s:[ln.length,.24,ln.width] as [number,number,number],c:'#e9dccb',r:ln.yaw};})()}] as Item[]:[],[level]);
 return <group>
  <mesh geometry={slab} receiveShadow castShadow><meshStandardMaterial color={level===0?'#e4dccd':'#ece5d8'} roughness={.8}/></mesh>
  {/* Single-floor view: the lobby floor and its copper ring seen down through the atrium void. */}
  {single&&atriumOpen(level)&&<mesh position={[INTERIOR.atrium.x,-INTERIOR.slab-.6,INTERIOR.atrium.z]} rotation={[-Math.PI/2,0,0]} receiveShadow><circleGeometry args={[INTERIOR.atrium.r+.2,48]}/><meshStandardMaterial color="#d9c3a5" roughness={.8}/></mesh>}
  {atriumOpen(level)&&<mesh position={[INTERIOR.atrium.x,-INTERIOR.slab/2,INTERIOR.atrium.z]}><torusGeometry args={[INTERIOR.atrium.r,.09,6,64]}/><meshStandardMaterial color={COPPER} roughness={.35} metalness={.5}/></mesh>}
  <Boxes items={items}/><Boxes items={steps}/><Boxes items={arriving} shadow={false}/>
  {seated.map(r=><group key={r.id} onClick={e=>{e.stopPropagation();onAgent(SEATED.get(r.id)!);}}><Boxes items={figures.get(r.id)!}/></group>)}
  <AgencyCrowd people={crowd} animate={animate}/>
  <FloorLabel level={level} width={W*2} depth={D*2}/>
  {single&&rooms.map(r=>{const agent=SEATED.get(r.id);return <Html key={r.id} position={[r.x+r.w/2,2.6,r.z+r.d/2]} center zIndexRange={[8,0]}><button className="skyline-room-label" onClick={()=>agent?onAgent(agent):onPick(`${r.name} · ${r.role} · Planned, not running`)}>{r.name}<span>{agent?`${agent.registry?.title??agent.name} · Configured, not verified`:r.role}</span></button></Html>;})}
  {single&&level===0&&<Html position={[entranceX(),2.9,D]} center zIndexRange={[8,0]}><span className="skyline-room-label">Plaza entrance</span></Html>}
  {/* Warm downlights; the scene's only point lights, one per floor. */}
  <pointLight position={[INTERIOR.atrium.x,H-.8,INTERIOR.atrium.z]} color="#ffd9a8" intensity={night?40:8} distance={22} decay={2}/>
 </group>;
}

/**
 * Inside the Benjaire Marketing Agency: four floors in an open cutaway, the city and the plaza
 * outside at matching scale, a floor picker and room labels. Rooms whose agent the catalog seats here
 * (Benjaire Product Lab, an n8n agent) show it at a desk with its inspector; every other role is planned.
 */
export default function AgencyInterior({light}:{light:LightMode}){
 const [floor,setFloor]=useState(-1);const [picked,setPicked]=useState<string|null>(null);const [agent,setAgent]=useState<Agent|null>(null);
 const power=usePowerProfile(),visible=usePageVisible(),reduced=useReducedMotion(),isNight=light==='night';
 useEffect(()=>{cityNight.value=isNight?1:0;},[isNight]);
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();leaveBuilding(true);}};window.addEventListener('keydown',close,true);return()=>window.removeEventListener('keydown',close,true);},[]);
 const all=floor===-1,levels=all?Array.from({length:INTERIOR.levels},(_,i)=>i):[floor];
 const pick=useMemo(()=>({keys:[] as string[],over:()=>{},out:()=>{},click:()=>{}}),[]);
 return <section className={`skyline-interior ${isNight?'night':'day'}`} aria-label={`${shown()} interior`}>
  <Canvas style={{position:'absolute',inset:0,zIndex:0}} frameloop={visible ? "demand" : "never"} dpr={[1,power.maxDpr]} shadows="percentage" camera={{position:[30,40,58],fov:40}}>
   <FramePacer profile={power} running={!reduced}/>
   <color attach="background" args={[isNight?'#101b2c':'#dbe2d8']}/>
   <ambientLight color={isNight?'#c1cfed':'#ffffff'} intensity={isNight?.3:.75}/>
   <hemisphereLight args={[isNight?'#91abdc':'#eef6ff',isNight?'#303e35':'#8c7e64',isNight?.45:1.25]}/>
   <directionalLight color={isNight?'#99b8ed':'#fff4da'} position={[14,30,18]} intensity={isNight?.35:1.9} castShadow shadow-mapSize={[2048,2048]} shadow-camera-left={-30} shadow-camera-right={30} shadow-camera-top={30} shadow-camera-bottom={-30}/>
   <Camera all={all}/>
   <CityOutside allFloors={all} building={AGENCY_NAME} elevation={floor>0?floor*H:0} anchorAt={s=>s.agency&&{x:s.agency.cx,z:s.agency.cz}}
    extras={({scene,g,m})=><MarketingAgency plan={scene.agency} g={g} m={m} pick={pick} night={isNight} building={false}/>}/>
   {levels.map(level=><group key={level} position={[0,all?level*H:0,0]}><Floor level={level} single={!all} night={isNight} animate={!reduced} onPick={t=>{setAgent(null);setPicked(t);}} onAgent={a=>{setPicked(null);setAgent(a);}}/></group>)}
  </Canvas>
  <header className="skyline-interior-head"><button onClick={()=>leaveBuilding(true)} aria-label={`Exit ${shown()} and return to city`}>← Exit building</button><div><small>{shown().toUpperCase()} · BRAND, CONTENT & CAMPAIGNS</small><h2>{all?'All floors · Open cutaway':floor===0?AGENCY_FLOORS[0]:`Floor ${floor} · ${AGENCY_FLOORS[floor]}`}</h2></div></header>
  <nav className="skyline-floor-picker" aria-label={`Choose ${shown()} floor`}><strong>Floor navigation</strong>{[-1,3,2,1,0].map(n=><button key={n} aria-pressed={floor===n} onClick={()=>{setFloor(n);setPicked(null);setAgent(null);}}>{n===-1?'All floors':n===0?'Lobby':`Floor ${n}`}</button>)}</nav>
  <aside className="skyline-interior-note">{picked??(all?`Lobby + 3 floors round a central atrium · ${lookHint()}`:`${AGENCY_ROOMS.filter(r=>r.level===floor).map(r=>r.name).join(' · ')} · Select a room`)}<span>{`Owning agent: ${AGENCY_OWNER} · Planned, not running · ${SEATED.size} Benjaire Product Lab agents seated (gold), configured in n8n, not verified · No ad, email or social accounts connected · Other people shown are scripted illustrations, not running agents`}</span></aside>
  {agent&&<WorkplaceInspector agent={agent} onClose={()=>setAgent(null)}/>}
 </section>;
}
