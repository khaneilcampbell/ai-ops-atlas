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
import {Stadium} from '../map3d/Stadium';
import {STADIUM_KEY,STADIUM_NAME} from '../map3d/stadiumPlan';
import {buildingDisplayName} from '../../modules/names';
/** The name shown inside; STADIUM_NAME stays the map key. */
const shown=()=>buildingDisplayName(STADIUM_KEY,STADIUM_NAME);
import {stadiumCentre} from '../map3d/stadiumGeometry';
import CityOutside from './CityOutside';
import {lookHint,useInteriorTrackpad} from './useInteriorTrackpad';
import FloorLabel from './FloorLabel';
import {leaveBuilding} from './store';
import {CONCOURSE_SPACES,STADIUM_INTERIOR as I,STADIUM_STATUS,STADIUM_VIEWS,concourseMid,onRing,visitorSeats} from "./stadiumInteriorPlan";
import {AgentFigure} from './AgentFigure';
import {agentsInside} from '../map3d/outingPresence';
import {useRoutines} from '../../routine/useRoutineOps';
import {cityFigureFor} from '../../registry/cityFigures';
import {identityFor} from '../../registry/identity';
import {catalog} from '../../catalog';
import {AgentAvatar} from '../../components/AgentIdentity';
import '../../styles/skyline.css';
import {SURROUND,bowlItems,concourseItems} from './stadiumFitout';

type Item={p:[number,number,number];s:[number,number,number];c:string;r?:number};
/** All the boxes of one view in one instanced mesh, coloured per piece (the AgencyInterior pattern). */
function Boxes({items,shadow=true}:{items:Item[];shadow?:boolean}){
 const ref=useRef<THREE.InstancedMesh>(null);
 useLayoutEffect(()=>{
  const mesh=ref.current;if(!mesh)return;const o=new THREE.Object3D(),c=new THREE.Color();
  items.forEach((it,i)=>{o.position.set(...it.p);o.rotation.set(0,it.r??0,0);o.scale.set(...it.s);o.updateMatrix();mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,c.set(it.c));});
  mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
 },[items]);
 if(!items.length)return null;
 return <instancedMesh ref={ref} args={[undefined,undefined,items.length]} castShadow={shadow} receiveShadow><boxGeometry/><meshStandardMaterial roughness={.66}/></instancedMesh>;
}

const VIEW_EYES:{[k:number]:[number,number,number]}={[-1]:[34,46,62],0:[26,40,44],1:[20,36,40]};
function Camera({view}:{view:number}){
 const controls=useRef<OrbitControlsImpl>(null);const {camera,invalidate,size}=useThree();
 // Narrow screens (iPhone) step back so the whole bowl fits across.
 const far=size.width<size.height?Math.min(2.2,1.15/(size.width/size.height)**.75):1;
 useLayoutEffect(()=>{
  camera.position.set(...VIEW_EYES[view].map(v=>v*far) as [number,number,number]);
  const t=controls.current?.target;if(t){t.set(0,view===1?1.5:0,0);camera.lookAt(t);controls.current?.update();}
  invalidate();
 },[view,camera,invalidate,far]);
 useInteriorTrackpad(()=>controls.current,{x:I.glass.rx,z:I.glass.rz});
 return <OrbitControls ref={controls} makeDefault minDistance={12} maxDistance={180} maxPolarAngle={Math.PI/2.2}/>;
}

/**
 * Inside Atlas Stadium: an open cutaway of the concourse and the seating bowl, the plaza and city
 * outside at matching scale, a view picker and labels for each space. A planned venue: no
 * events, tickets, attendance, scores or schedules exist, and nobody is shown inside.
 */
export default function StadiumInterior({light}:{light:LightMode}){
 const [view,setView]=useState(-1);const [picked,setPicked]=useState<string|null>(null);
 const power=usePowerProfile(),visible=usePageVisible(),reduced=useReducedMotion(),isNight=light==='night',all=view===-1;
 useEffect(()=>{cityNight.value=isNight?1:0;},[isNight]);
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();leaveBuilding(true);}};window.addEventListener('keydown',close,true);return()=>window.removeEventListener('keydown',close,true);},[]);
 const concourse=useMemo(()=>view!==1?concourseItems(all):[],[view,all]);
 const bowl=useMemo(()=>view!==0?bowlItems(all):[],[view,all]);
 const pick=useMemo(()=>({keys:[] as string[],over:()=>{},out:()=>{},click:()=>{}}),[]);
 const mid=concourseMid(),title=all?'All · Open cutaway':STADIUM_VIEWS[view];
 // The agents the city map marks inside the arena now, seated in the lower tier (outingPresence.ts, the map's own read).
 const routines=useRoutines();
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const id=window.setInterval(()=>setNow(Date.now()),20_000);return()=>window.clearInterval(id);},[]);
 const visitors=useMemo(()=>agentsInside(routines,'arena',now),[routines,now]);
 const seats=useMemo(()=>visitorSeats(visitors.length),[visitors.length]);
 const names=visitors.map(id=>identityFor(id,catalog.agents).name.split(' ')[0]);
 return <section className={`skyline-interior ${isNight?'night':'day'}`} aria-label={`${shown()} interior`}>
  <Canvas style={{position:'absolute',inset:0,zIndex:0}} frameloop={visible?"demand":"never"} dpr={[1,power.maxDpr]} shadows="percentage" camera={{position:VIEW_EYES[-1],fov:40}}>
   <FramePacer profile={power} running={!reduced}/>
   <color attach="background" args={[isNight?'#101b2c':'#dbe2d8']}/>
   <ambientLight color={isNight?'#c1cfed':'#ffffff'} intensity={isNight?.32:.75}/>
   <hemisphereLight args={[isNight?'#91abdc':'#eef6ff',isNight?'#303e35':'#8c7e64',isNight?.45:1.25]}/>
   <directionalLight color={isNight?'#99b8ed':'#fff4da'} position={[16,34,20]} intensity={isNight?.35:1.9} castShadow shadow-mapSize={[2048,2048]} shadow-camera-left={-34} shadow-camera-right={34} shadow-camera-top={34} shadow-camera-bottom={-34}/>
   <Camera view={view}/>
   <CityOutside allFloors={all} building={STADIUM_NAME} span={16} clearSpan={I.glass.rx*2} anchorAt={s=>s.stadium&&(()=>{const [x,z]=stadiumCentre(s.stadium);return {x,z};})()}
    extras={({scene,g,m})=><Stadium plan={scene.stadium} site={scene.stadiumSite} g={g} m={m} pick={pick} night={isNight} building={false}/>}/>
   <mesh position={[0,-.18,0]} receiveShadow><boxGeometry args={[I.glass.rx*2+.4,.33,I.glass.rz*2+.4]}/><meshStandardMaterial color="#e2e2dd" roughness={.85}/></mesh>
   {/* The court's surround, out to the first row of seats. */}
   {view!==0&&<mesh position={[0,.02,0]} receiveShadow><boxGeometry args={[I.seatsInner.rx*2,.04,I.seatsInner.rz*2]}/><meshStandardMaterial color={SURROUND} roughness={.9}/></mesh>}
   <Boxes items={concourse}/><Boxes items={bowl}/>
   {view!==0&&visitors.map((id,i)=>{const p=seats[i],who=identityFor(id,catalog.agents);return p&&<group key={id} position={[p.x,p.y,p.z]} rotation={[0,p.yaw,0]}>
    <AgentFigure figure={cityFigureFor(id)} height={1.6} seatY={.42}/>
    <Html position={[0,1.9,0]} center zIndexRange={[9,0]}><button className="circa-resident-chip" onClick={()=>setPicked(`${who.name} · ${who.role} · At the arena (simulated free time, not work)`)} aria-label={`${who.name}, AI agent, at the arena`}><AgentAvatar identity={who} size={22}/><b>{who.name.split(' ')[0]}</b></button></Html>
   </group>;})}
   <FloorLabel level={view<0?0:view} width={I.glass.rx*2} depth={I.glass.rz*2} name={all?'Concourse and bowl':title}/>
   {view===0&&CONCOURSE_SPACES.map(s=>{const [x,z]=onRing(mid,s.angle);return <Html key={s.id} position={[x,3.4,z]} center zIndexRange={[8,0]}><button className="skyline-room-label" onClick={()=>setPicked(`${s.name} · ${s.what} · ${STADIUM_STATUS}`)}>{s.name}</button></Html>;})}
   {view===1&&[['Show court','One court with its lines and net, empty',[0,2,0]],['Lower tier','Seat rows nearest the court',[0,3.4,I.seatsInner.rz+2]],['Hospitality boxes','Glass-fronted boxes between the lower and upper tiers',[0,8,-(I.seatsOuter.rz-1.5)]],['Roof trusses','Exposed steel trusses under the sloping roof',[I.glass.rx-3,I.glassH,0]]].map(([name,what,p])=><Html key={name as string} position={p as [number,number,number]} center zIndexRange={[8,0]}><button className="skyline-room-label" onClick={()=>setPicked(`${name} · ${what} · ${STADIUM_STATUS}`)}>{name as string}<span>{what as string}</span></button></Html>)}
   {/* The view's only point light: a warm wash over the court, or over the concourse ring. */}
   <pointLight position={view===0?[0,6,0]:[0,16,0]} color="#ffe6bf" intensity={isNight?(view===0?60:140):10} distance={view===0?40:48} decay={1.6}/>
  </Canvas>
  <header className="skyline-interior-head"><button onClick={()=>leaveBuilding(true)} aria-label={`Exit ${shown()} and return to city`}>← Exit building</button><div><small>{shown().toUpperCase()} · SPORTS AND EVENTS VENUE</small><h2>{title}</h2></div></header>
  <nav className="skyline-floor-picker" aria-label={`Choose ${shown()} view`}><strong>Floor navigation</strong>{[-1,1,0].map(n=><button key={n} aria-pressed={view===n} onClick={()=>{setView(n);setPicked(null);}}>{n===-1?'All':STADIUM_VIEWS[n]}</button>)}</nav>
  <aside className="skyline-interior-note">{picked??(all?`Concourse inside the glass, and the seating bowl round the show court · ${lookHint()}`:view===0?'Gates, stair cores, escalators, food kiosks, the shop, first aid and restrooms · Select a space':'An octagonal bowl round one show court, two tiers with aisles, hospitality boxes and the roof trusses · Select a part')}<span>{`${STADIUM_STATUS} · No tickets, attendance, scores or schedules · ${names.length?`${names.join(', ')} ${names.length===1?'is':'are'} here on free time, as on the city map (simulated)`:'No agents are here now'} · A schematic of the venue, not a seat-by-seat model`}</span></aside>
 </section>;
}
