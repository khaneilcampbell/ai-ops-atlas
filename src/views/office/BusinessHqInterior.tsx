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
import {BOH_KEY,BOH_NAME,BOH_TIERS,isBohName,planBusinessHq} from "../map3d/businessHqPlan";
import {landmarkWorkplace} from "../../catalog/workplaces";
import {isAiAgent} from "../../catalog/roles";
import {useAtlas} from "../../state";
import CityOutside from "./CityOutside";
import FloorLabel from "./FloorLabel";
import {Person,SeatedPerson} from "./InteriorPrimitives";
import {lookHint,useInteriorTrackpad} from "./useInteriorTrackpad";
import {enterBuilding,leaveBuilding,takeArrivalFloor} from "./store";
import {HQ_LEVELS,K,LEVEL,LIFT,SHAPE,hqLevel,type Item,type Plant} from "./businessHqInteriorPlan";
import {ElevatorLanding,MovingLift,type LiftFinish} from "./BuildingCirculation";
import "../../styles/skyline.css";

/** Every box of a level in one instanced mesh, coloured per piece (the Agency and Stadium interiors' pattern). */
function Boxes({items,glass=false}:{items:Item[];glass?:boolean}){
 const ref=useRef<THREE.InstancedMesh>(null);
 useLayoutEffect(()=>{
  const mesh=ref.current;if(!mesh)return;const o=new THREE.Object3D(),c=new THREE.Color();
  items.forEach((it,i)=>{o.position.set(...it.p);o.rotation.set(0,it.r??0,0);o.scale.set(...it.s);o.updateMatrix();mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,c.set(it.c));});
  mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
 },[items]);
 if(!items.length)return null;
 return <instancedMesh ref={ref} args={[undefined,undefined,items.length]} castShadow={!glass} receiveShadow={!glass}>
  <boxGeometry/>{glass?<meshStandardMaterial transparent opacity={.24} depthWrite={false} roughness={.08} metalness={.1}/>:<meshStandardMaterial roughness={.62}/>}
 </instancedMesh>;
}
/** Trees and shrubs as instanced spheres. */
function Plants({plants}:{plants:Plant[]}){
 const ref=useRef<THREE.InstancedMesh>(null);
 useLayoutEffect(()=>{
  const mesh=ref.current;if(!mesh)return;const o=new THREE.Object3D(),c=new THREE.Color();
  plants.forEach((p,i)=>{o.position.set(p.x,p.y,p.z);o.scale.setScalar(p.r);o.updateMatrix();mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,c.set(p.c));});
  mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
 },[plants]);
 if(!plants.length)return null;
 return <instancedMesh ref={ref} args={[undefined,undefined,plants.length]} castShadow><icosahedronGeometry args={[1,1]}/><meshStandardMaterial roughness={.9}/></instancedMesh>;
}

const EYES:{all:[number,number,number];one:[number,number,number]}={all:[40,38,56],one:[22,22,32]};
function Camera({all}:{all:boolean}){
 const controls=useRef<OrbitControlsImpl>(null);const {camera,invalidate,size}=useThree();
 const far=size.width<size.height?Math.min(2.2,1.15/(size.width/size.height)**.75):1;
 useLayoutEffect(()=>{
  camera.position.set(...(all?EYES.all:EYES.one).map(v=>v*far) as [number,number,number]);
  const t=controls.current?.target;if(t){t.set(0,all?9:0,0);camera.lookAt(t);controls.current?.update();}
  invalidate();
 },[all,camera,invalidate,far]);
 useInteriorTrackpad(()=>controls.current,{x:14,z:9});
 return <OrbitControls ref={controls} makeDefault minDistance={10} maxDistance={90} maxPolarAngle={Math.PI/2.25}/>;
}

/** The HQ's lift in its own finish: warm stone pad and sides, emerald back wall, bronze doors, gold trim and button. */
const HQ_LIFT:LiftFinish={pad:"#ece2cd",back:"#1f5c4c",sides:"#ece2cd",trim:"#c9a45a",doors:"#5c4833",button:"#c9a45a",car:"#e9dfc6",carWall:"#1f5c4c"};
const RING_Z=-(SHAPE.atrium[2]+SHAPE.atrium[3])/2*K;
/** The tower tiers' floor ranges, from the shared heights (BOH_TIERS), so the labels follow the exterior. */
const TIER_NAMES={lower:`Floors ${BOH_TIERS.lower[0]}–${BOH_TIERS.lower[1]}`,upper:`Floors ${BOH_TIERS.upper[0]}–${BOH_TIERS.upper[1]}`};
const COLORS=["#806c9e","#496e84","#b58b49","#5a8067","#8a5a4a","#4f6f8f"];

/**
 * Inside Business Operations HQ: an open cutaway of the real building (businessHqInteriorPlan.ts), the city around it
 * at matching scale, a floor picker and labels for each space. Agents whose workplace card names the HQ sit at its
 * desks; the other figures are visitors.
 */
export default function BusinessHqInterior({light}:{light:LightMode}){
 const [floor,setFloor]=useState(()=>takeArrivalFloor()??-1);const [picked,setPicked]=useState<string|null>(null);
 const power=usePowerProfile(),visible=usePageVisible(),reduced=useReducedMotion(),isNight=light==="night",all=floor===-1;
 useEffect(()=>{cityNight.value=isNight?1:0;},[isNight]);
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.stopPropagation();leaveBuilding(true);}};window.addEventListener("keydown",close,true);return()=>window.removeEventListener("keydown",close,true);},[]);
 const levels=useMemo(()=>HQ_LEVELS.map(hqLevel),[]);
 const {catalog}=useAtlas();
 // Agents whose workplace is the HQ, seated in order at the desks of their floor (or the first free desk).
 const seated=useMemo(()=>{
  // Its workplace card names the building, or it operates a landmark the building houses (workspace.yaml `agents`).
  const here=catalog.agents.filter(a=>isAiAgent(a)&&a.status!=="retired"&&(isBohName(a.workplace?.building)||(!a.workplace&&landmarkWorkplace(a.id)?.key===BOH_KEY))),taken=new Set<string>();
  return here.map((a,i)=>{const want=a.workplace?Number(a.workplace.floor)||0:1,                                    // landmark agents: Floor 1, Business operations
   pool=levels.flatMap(l=>l.seats).filter(s=>!taken.has(`${s.level}:${s.x}:${s.z}`));
   const seat=pool.find(s=>s.level===want)??pool[0];if(!seat)return null;taken.add(`${seat.level}:${seat.x}:${seat.z}`);return {agent:a,seat,color:COLORS[i%COLORS.length]};}).filter((x):x is NonNullable<typeof x>=>!!x);
 },[catalog.agents,levels]);
 const shown=all?levels:[levels[floor]];
 const title=all?"All floors · Open cutaway":levels[floor].title;
 return <section className={`skyline-interior ${isNight?"night":"day"}`} aria-label={`${BOH_NAME} interior`}>
  <Canvas style={{position:"absolute",inset:0,zIndex:0}} frameloop={visible?"demand":"never"} dpr={[1,power.maxDpr]} shadows="percentage" camera={{position:EYES.all,fov:40}}>
   <FramePacer profile={power} running={!reduced}/>
   <color attach="background" args={[isNight?"#101b2c":"#dbe2d8"]}/>
   <ambientLight color={isNight?"#c1cfed":"#ffffff"} intensity={isNight?.32:.78}/>
   <hemisphereLight args={[isNight?"#91abdc":"#eef6ff",isNight?"#303e35":"#8c7e64",isNight?.45:1.25]}/>
   <directionalLight color={isNight?"#99b8ed":"#fff4da"} position={[18,32,22]} intensity={isNight?.35:1.9} castShadow shadow-mapSize={[2048,2048]} shadow-camera-left={-34} shadow-camera-right={34} shadow-camera-top={34} shadow-camera-bottom={-34}/>
   <Camera all={all}/>
   <CityOutside allFloors={all} building={BOH_NAME} span={24} clearSpan={80} elevation={all?0:floor*LEVEL}
    anchorAt={s=>{const p=planBusinessHq(s);return p&&{x:p.x,z:p.z};}} scaleOverride={()=>K}/>
   {shown.map(l=><group key={l.level} position={[0,all?l.level*LEVEL:0,0]}>
    <pointLight position={[0,2.9,0]} color="#ffe2a4" intensity={isNight?36:6} distance={22} decay={2}/>
    <Boxes items={l.solid}/><Boxes items={l.glass} glass/><Plants plants={l.plants}/>
    {/* The lift: a landing with doors, call button and floor sign on every level (doors open as the car arrives). */}
    {l.level<=4&&<group position={[LIFT.x,0,LIFT.z]}><ElevatorLanding level={l.level} reduced={reduced} labels={!all} lobbyWalk={false} visitor={false} finish={HQ_LIFT} top={4} name={l.level===0?"G · Lobby":`Floor ${l.level}`}/></group>}
    <FloorLabel level={l.level} width={SHAPE.rear[1]*2*K} depth={(SHAPE.rear[3]-SHAPE.wings[0][2])*K} name={l.level===0?"Lobby":l.level===5?"Roof":l.level===3?TIER_NAMES.lower:l.level===4?TIER_NAMES.upper:`Floor ${l.level}`}/>
    {l.visitors.map(([x,z],i)=><Person key={i} x={x} z={z} color="#5e796a"/>)}
    {seated.filter(s=>s.seat.level===l.level).map(s=><group key={s.agent.id} onClick={e=>{e.stopPropagation();setPicked(`${s.agent.name} · ${s.seat.room}, ${l.level===0?"Lobby":`Floor ${l.level}`}`);}}><SeatedPerson x={s.seat.x} z={s.seat.z} color={s.color}/></group>)}
    {!all&&l.labels.map(b=><Html key={b.name} position={b.p} center zIndexRange={[8,0]}><button className="skyline-room-label" onClick={()=>b.goto?enterBuilding(b.goto,false,b.gotoFloor):setPicked(`${b.name} · ${b.sub}`)}>{b.name}<span>{b.sub}</span></button></Html>)}
   </group>)}
   {/* The gold rings hang in the open atrium; the rooflight closes it at the top. */}
   {(all||floor===0)&&[0,Math.PI/2].map(r=><mesh key={r} position={[0,1.05,4.85*K]} rotation={[0,r,0]}><torusGeometry args={[.75,.08,8,32]}/><meshStandardMaterial color="#c9a45a" metalness={.4} roughness={.35}/></mesh>)}
   {(all?[1.6,2.9]:[]).map(h=><mesh key={h} position={[0,h*LEVEL,RING_Z]} rotation={[Math.PI/2,0,0]}><torusGeometry args={[1.7,.08,8,40]}/><meshStandardMaterial color="#c9a45a" metalness={.4} roughness={.35}/></mesh>)}
   {all&&<group position={[LIFT.x,0,LIFT.z]}><MovingLift reduced={reduced} finish={HQ_LIFT} top={4}/></group>}
  </Canvas>
  <header className="skyline-interior-head"><button onClick={()=>leaveBuilding(true)} aria-label={`Exit ${BOH_NAME} and return to city`}>← Exit building</button><div><small>{BOH_NAME.toUpperCase()} · BUSINESS OPERATIONS · PLANNED</small><h2>{title}</h2></div></header>
  <nav className="skyline-floor-picker" aria-label={`Choose ${BOH_NAME} floor`}><strong>Floor navigation</strong>{[-1,5,4,3,2,1,0].map(n=><button key={n} aria-pressed={floor===n} onClick={()=>{setFloor(n);setPicked(null);}}>{n===-1?"All floors":n===0?"Lobby":n===5?"Roof":n===3?TIER_NAMES.lower:n===4?TIER_NAMES.upper:`Floor ${n}`}</button>)}</nav>
  <aside className="skyline-interior-note">{picked??(all?`Stepped podium, open atrium and two tower tiers, the operations wing across the courtyard by its skybridge, the Vendor & Supplier Hub beside it · ${lookHint()}`:`${levels[floor].labels.map(b=>b.name).join(" · ")} · Select a space`)}<span>{seated.length?`${seated.length} agent${seated.length===1?"":"s"} at desks here · Placement does not indicate live activity`:"Prepared workspaces · No agents have the HQ as their workplace yet · Other figures are visitors"}</span></aside>
 </section>;
}
