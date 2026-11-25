import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {Canvas,useThree} from "@react-three/fiber";
import {Html,OrbitControls} from "@react-three/drei";
import type {OrbitControls as OrbitControlsImpl} from "three-stdlib";
import * as THREE from "three";
import {usePageVisible,usePowerProfile} from "../../lib/power";
import {useReducedMotion} from "../../lib/motion";
import {FramePacer} from "../map3d/pacer";
import {night as cityNight} from "../map3d/materials";
import type {LightMode} from "../map3d/living";
import {AIENG_NAME,AIENG_OFFICE_ID,CAMPUS_BUILDINGS,campusOf,planAiEngineering} from "../map3d/aiEngineeringPlan";
import CityOutside from "./CityOutside";
import FloorLabel from "./FloorLabel";
import {Person,SeatedPerson} from "./InteriorPrimitives";
import {useAtlas} from "../../state";
import {isAiAgent} from "../../catalog/roles";
import {landmarkWorkplace} from "../../catalog/workplaces";
import {AIENG_KEY} from "../map3d/aiEngineeringPlan";
import {lookHint,useInteriorTrackpad} from "./useInteriorTrackpad";
import {enterBuilding,leaveBuilding,takeArrivalFloor} from "./store";
import {K,LEVEL,campusCentre,campusLevel,campusLevelIds,type Item} from "./aiEngineeringInteriorPlan";
import "../../styles/skyline.css";

/** Every box of a level in one instanced mesh, coloured per piece (as the station's and the Center's interiors). */
function Boxes({items,glass=false,glow=false,night=false}:{items:Item[];glass?:boolean;glow?:boolean;night?:boolean}){
 const ref=useRef<THREE.InstancedMesh>(null);
 useLayoutEffect(()=>{
  const mesh=ref.current;if(!mesh)return;const o=new THREE.Object3D(),c=new THREE.Color();
  items.forEach((it,i)=>{o.position.set(...it.p);o.rotation.set(0,it.r??0,0);o.scale.set(...it.s);o.updateMatrix();mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,c.set(it.c));});
  mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
 },[items]);
 if(!items.length)return null;
 return <instancedMesh ref={ref} args={[undefined,undefined,items.length]} castShadow={!glass&&!glow} receiveShadow={!glass}>
  <boxGeometry/>{glass?<meshStandardMaterial transparent opacity={.3} depthWrite={false} roughness={.08} metalness={.2}/>:glow?<meshStandardMaterial roughness={.5} emissive="#ffe2a8" emissiveIntensity={night?1.1:.4}/>:<meshStandardMaterial roughness={.62}/>}
 </instancedMesh>;
}
function Plants({plants}:{plants:{x:number;z:number;y:number;r:number;c:string}[]}){
 return <>{plants.map((p,i)=><mesh key={i} position={[p.x,p.y,p.z]} scale={p.r} castShadow><icosahedronGeometry args={[1,1]}/><meshStandardMaterial color={p.c} roughness={.9}/></mesh>)}</>;
}

const EYES:{all:[number,number,number];one:[number,number,number]}={all:[30,34,42],one:[18,18,26]};
function Camera({all}:{all:boolean}){
 const controls=useRef<OrbitControlsImpl>(null);const {camera,invalidate,size}=useThree();
 const far=size.width<size.height?Math.min(2.2,1.15/(size.width/size.height)**.75):1;
 useLayoutEffect(()=>{
  camera.position.set(...(all?EYES.all:EYES.one).map(v=>v*far) as [number,number,number]);
  const t=controls.current?.target;if(t){t.set(0,all?8:0,0);camera.lookAt(t);controls.current?.update();}
  invalidate();
 },[all,camera,invalidate,far]);
 useInteriorTrackpad(()=>controls.current,{x:12,z:9});
 return <OrbitControls ref={controls} makeDefault minDistance={8} maxDistance={80} maxPolarAngle={Math.PI/2.25}/>;
}

/**
 * Inside AI Engineering Center: its six levels as an open cutaway (aiEngineeringInteriorPlan.ts), the city
 * round it at matching scale, a floor picker and labels for each space. Figures are visitors.
 */
export default function AiEngineeringInterior({light,officeId=AIENG_OFFICE_ID}:{light:LightMode;officeId?:string}){
 const b=campusOf(officeId)??CAMPUS_BUILDINGS[0],name=b.name;
 const [floor,setFloor]=useState(()=>takeArrivalFloor()??-1);const [picked,setPicked]=useState<string|null>(null);
 const power=usePowerProfile(),visible=usePageVisible(),reduced=useReducedMotion(),isNight=light==="night",all=floor===-1;
 useEffect(()=>{cityNight.value=isNight?1:0;},[isNight]);
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.stopPropagation();leaveBuilding(true);}};window.addEventListener("keydown",close,true);return()=>window.removeEventListener("keydown",close,true);},[]);
 const ids=useMemo(()=>campusLevelIds(b.id),[b.id]),levels=useMemo(()=>ids.map(i=>campusLevel(b.id,i)),[b.id,ids]);
 const {catalog}=useAtlas();
 // Nov 25: the agents who moved in from the AI Engineering & Research Center (workspace.yaml `agents` on its landmark)
 // sit at desks: the owning lead and the profile manager in the Engineering Studios, the scouts and checkers on the
 // Secure Compute Lab's operations bench, then any free desk.
 const seated=useMemo(()=>{
  const here=b.id==='anchor'?catalog.agents.filter(a=>a.status!=="retired"&&landmarkWorkplace(a.id)?.key===AIENG_KEY):[],taken=new Set<string>();
  return here.map((a,i)=>{const want=levels.findIndex(l=>l.kind===(/lead|profile/.test(a.id)?'studios':'lab')),pool=levels.flatMap(l=>l.seats).filter(s=>!taken.has(`${s.level}:${s.x}:${s.z}`));
   const seat=pool.find(s=>s.level===want)??pool[0];if(!seat)return null;taken.add(`${seat.level}:${seat.x}:${seat.z}`);return {agent:a,seat,color:["#806c9e","#496e84","#b58b49","#5a8067","#8a5a4a"][i%5],ai:isAiAgent(a)};}).filter((x):x is NonNullable<typeof x>=>!!x);
 },[catalog.agents,levels,b.id]);
 const shown=all?levels:[levels[floor]];
 const title=all?"All floors · Open cutaway":`${levels[floor].name} · ${levels[floor].floors}`;
 return <section className={`skyline-interior ${isNight?"night":"day"}`} aria-label={`${name} interior`}>
  <Canvas style={{position:"absolute",inset:0,zIndex:0}} frameloop={visible?"demand":"never"} dpr={[1,power.maxDpr]} shadows="percentage" camera={{position:EYES.all,fov:40}}>
   <FramePacer profile={power} running={!reduced}/>
   <color attach="background" args={[isNight?"#101b2c":"#dbe2d8"]}/>
   <ambientLight color={isNight?"#c1cfed":"#ffffff"} intensity={isNight?.32:.78}/>
   <hemisphereLight args={[isNight?"#91abdc":"#eef6ff",isNight?"#303e35":"#8c7e64",isNight?.45:1.25]}/>
   <directionalLight color={isNight?"#99b8ed":"#fff4da"} position={[14,30,18]} intensity={isNight?.35:1.9} castShadow shadow-mapSize={[2048,2048]} shadow-camera-left={-26} shadow-camera-right={26} shadow-camera-top={26} shadow-camera-bottom={-26}/>
   <Camera all={all}/>
   <CityOutside allFloors={all} building={name} span={26} clearSpan={34} elevation={all?0:floor*LEVEL}
    anchorAt={s=>{const p=planAiEngineering(s),[cx,cz]=campusCentre(b.id);return p&&{x:p.x+cx,z:p.z+cz};}} scaleOverride={()=>K}/>
   {shown.map(l=><group key={l.level} position={[0,all?l.level*LEVEL:0,0]}>
    <pointLight position={[0,2.9,0]} color="#ffe2a4" intensity={isNight?30:5} distance={20} decay={2}/>
    <Boxes items={l.solid}/><Boxes items={l.glass} glass/><Boxes items={l.lights} glow night={isNight}/><Plants plants={l.plants}/>
    <FloorLabel level={l.level} width={(l.kind==='tunnel'?10.4:6)*K} depth={(l.kind==='tunnel'?8.8:5)*K} name={l.name}/>
    {l.visitors.map(([x,z],i)=><Person key={i} x={x} z={z} color="#5e796a"/>)}
    {seated.filter(s=>s.seat.level===l.level).map(s=><group key={s.agent.id} onClick={e=>{e.stopPropagation();setPicked(`${s.agent.name} · ${s.seat.room}, ${l.name}`);}}><SeatedPerson x={s.seat.x} z={s.seat.z} color={s.color}/></group>)}
    {!all&&l.labels.map(b=><Html key={b.name} position={b.p} center zIndexRange={[8,0]}><button className="skyline-room-label" onClick={()=>b.goto?enterBuilding(b.goto,false,b.gotoFloor):setPicked(`${b.name} · ${b.sub}`)}>{b.name}<span>{b.sub}</span></button></Html>)}
   </group>)}
  </Canvas>
  <header className="skyline-interior-head"><button onClick={()=>leaveBuilding(true)} aria-label={`Exit ${name} and return to city`}>← Exit building</button><div><small>{name.toUpperCase()} · {b.id==='anchor'?"AI ENGINEERING":`PART OF ${AIENG_NAME.toUpperCase()}`} · PLANNED</small><h2>{title}</h2></div></header>
  <nav className="skyline-floor-picker" aria-label={`Choose ${name} floor`}><strong>Floor navigation</strong>{[-1,...[...ids].reverse()].map(n=><button key={n} aria-pressed={floor===n} onClick={()=>{setFloor(n);setPicked(null);}}>{n===-1?"All floors":levels[n].name}</button>)}</nav>
  <aside className="skyline-interior-note">{picked??(all?`${levels.map(l=>l.name).join(", ")}, and the tunnel loop to the rest of the campus · ${lookHint()}`:`${levels[floor].labels.map(b=>b.name).join(" · ")} · Select a space`)}<span>Visual simulation · Figures are visitors · No live service is connected</span></aside>
 </section>;
}
