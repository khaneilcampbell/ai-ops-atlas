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
import {BUSINESS_STATION_KEY,BUSINESS_STATION_NAME} from "../map3d/businessStationPlan";
import {stationPoint} from "../map3d/perimeterRailPlan";
import CityOutside from "./CityOutside";
import FloorLabel from "./FloorLabel";
import {Person} from "./InteriorPrimitives";
import {lookHint,useInteriorTrackpad} from "./useInteriorTrackpad";
import {enterBuilding,leaveBuilding,takeArrivalFloor} from "./store";
import {K,LEVEL,STATION_LEVELS,interiorCanopy,stationLevel,type Item} from "./stationInteriorPlan";
import {BUSINESS_STATION} from "../map3d/businessStationPlan";

/** The sweeping ivory canopy over the station, as on the map, with its glass skylight and bronze ribs. */
function Canopy({y}:{y:number}){
 const c=useMemo(()=>{const g=interiorCanopy(),make=(index:number[])=>{const geo=new THREE.BufferGeometry();geo.setAttribute("position",new THREE.Float32BufferAttribute(g.positions,3));geo.setIndex(index);geo.computeVertexNormals();return geo;};return {roof:make(g.indices),sky:make(g.skylight),ribs:g.ribs,panes:g.panes};},[]);
 useEffect(()=>()=>{c.roof.dispose();c.sky.dispose();},[c]);
 return <group position={[0,y,0]}>
  <mesh geometry={c.roof} castShadow><meshStandardMaterial color={BUSINESS_STATION.colors.ivory} roughness={.45} side={THREE.DoubleSide}/></mesh>
  <mesh geometry={c.sky}><meshStandardMaterial color={BUSINESS_STATION.colors.vault} transparent opacity={.38} depthWrite={false} roughness={.1} metalness={.2} side={THREE.DoubleSide}/></mesh>
  <Boxes items={c.ribs}/><Boxes items={c.panes} glass/></group>;
}
import "../../styles/skyline.css";

/** Every box of a level in one instanced mesh, coloured per piece (as Business Operations Center's interior). */
function Boxes({items,glass=false,tint=false}:{items:Item[];glass?:boolean;tint?:boolean}){
 const ref=useRef<THREE.InstancedMesh>(null);
 useLayoutEffect(()=>{
  const mesh=ref.current;if(!mesh)return;const o=new THREE.Object3D(),c=new THREE.Color();
  items.forEach((it,i)=>{o.position.set(...it.p);o.rotation.set(it.rx??0,it.r??0,0,"YXZ");o.scale.set(...it.s);o.updateMatrix();mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,c.set(it.c));});
  mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
 },[items]);
 if(!items.length)return null;
 return <instancedMesh ref={ref} args={[undefined,undefined,items.length]} castShadow={!glass} receiveShadow={!glass}>
  <boxGeometry/>{glass||tint?<meshStandardMaterial transparent opacity={tint?.55:.24} depthWrite={false} roughness={.08} metalness={tint?.25:.1}/>:<meshStandardMaterial roughness={.62}/>}
 </instancedMesh>;
}

const EYES:{all:[number,number,number];one:[number,number,number]}={all:[20,22,30],one:[15,15,22]};
function Camera({all}:{all:boolean}){
 const controls=useRef<OrbitControlsImpl>(null);const {camera,invalidate,size}=useThree();
 const far=size.width<size.height?Math.min(2.2,1.15/(size.width/size.height)**.75):1;
 useLayoutEffect(()=>{
  camera.position.set(...(all?EYES.all:EYES.one).map(v=>v*far) as [number,number,number]);
  const t=controls.current?.target;if(t){t.set(0,all?2:0,0);camera.lookAt(t);controls.current?.update();}
  invalidate();
 },[all,camera,invalidate,far]);
 useInteriorTrackpad(()=>controls.current,{x:9,z:6});
 return <OrbitControls ref={controls} makeDefault minDistance={8} maxDistance={60} maxPolarAngle={Math.PI/2.25}/>;
}

/**
 * Inside Business District Rail Station: the platform level and the concourse as an open cutaway (stationInteriorPlan.ts),
 * the city round it at matching scale, a floor picker and labels for each space. Figures are visitors.
 */
export default function StationInterior({light}:{light:LightMode}){
 const [floor,setFloor]=useState(()=>takeArrivalFloor()??-1);const [picked,setPicked]=useState<string|null>(null);
 const power=usePowerProfile(),visible=usePageVisible(),reduced=useReducedMotion(),isNight=light==="night",all=floor===-1;
 useEffect(()=>{cityNight.value=isNight?1:0;},[isNight]);
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.stopPropagation();leaveBuilding(true);}};window.addEventListener("keydown",close,true);return()=>window.removeEventListener("keydown",close,true);},[]);
 const levels=useMemo(()=>STATION_LEVELS.map(stationLevel),[]);
 const shown=all?levels:[levels[floor]];
 const title=all?"All levels · Open cutaway":levels[floor].title;
 return <section className={`skyline-interior ${isNight?"night":"day"}`} aria-label={`${BUSINESS_STATION_NAME} interior`}>
  <Canvas style={{position:"absolute",inset:0,zIndex:0}} frameloop={visible?"demand":"never"} dpr={[1,power.maxDpr]} shadows="percentage" camera={{position:EYES.all,fov:40}}>
   <FramePacer profile={power} running={!reduced}/>
   <color attach="background" args={[isNight?"#101b2c":"#dbe2d8"]}/>
   <ambientLight color={isNight?"#c1cfed":"#ffffff"} intensity={isNight?.32:.78}/>
   <hemisphereLight args={[isNight?"#91abdc":"#eef6ff",isNight?"#303e35":"#8c7e64",isNight?.45:1.25]}/>
   <directionalLight color={isNight?"#99b8ed":"#fff4da"} position={[14,26,18]} intensity={isNight?.35:1.9} castShadow shadow-mapSize={[2048,2048]} shadow-camera-left={-24} shadow-camera-right={24} shadow-camera-top={24} shadow-camera-bottom={-24}/>
   <Camera all={all}/>
   <CityOutside allFloors={all} building={BUSINESS_STATION_NAME} span={16} clearSpan={30} elevation={all?0:floor*LEVEL}
    anchorAt={s=>{const stop=s.communityRail?.loop?.stops.find(x=>x.id===BUSINESS_STATION_KEY);if(!stop)return undefined;const [x,z]=stationPoint(stop,0,3.0);return {x,z};}} scaleOverride={()=>K}/>
   {shown.map(l=><group key={l.level} position={[0,all?l.level*LEVEL:0,0]}>
    <pointLight position={[0,2.9,0]} color="#ffe2a4" intensity={isNight?30:5} distance={18} decay={2}/>
    <Boxes items={l.solid}/><Boxes items={l.glass} glass/><Boxes items={l.tinted} tint/>{all&&<Boxes items={l.tall}/>}
    {l.rings.map((r,i)=><mesh key={i} position={r.p} rotation={[Math.PI/2,0,0]}><torusGeometry args={[r.r,.07,8,48]}/><meshStandardMaterial color={BUSINESS_STATION.colors.bronze} emissive={BUSINESS_STATION.colors.glow} emissiveIntensity={isNight?1.2:.5}/></mesh>)}
    <FloorLabel level={l.level} width={6.8*K} depth={6.8*K} name={l.level===0?"Platform level":"Concourse"}/>
    {l.visitors.map(([x,z],i)=><Person key={i} x={x} z={z} color="#5e796a"/>)}
    {!all&&l.labels.map(b=><Html key={b.name+b.sub} position={b.p} center zIndexRange={[8,0]}><button className="skyline-room-label" onClick={()=>b.goto?enterBuilding(b.goto,false,b.gotoFloor):setPicked(`${b.name} · ${b.sub}`)}>{b.name}<span>{b.sub}</span></button></Html>)}
   </group>)}
   {/* Over both levels, as outside (the single-level views leave it off so the rooms can be seen from above). */}
   {all&&<Canopy y={0}/>}
  </Canvas>
  <header className="skyline-interior-head"><button onClick={()=>leaveBuilding(true)} aria-label={`Exit ${BUSINESS_STATION_NAME} and return to city`}>← Exit building</button><div><small>{BUSINESS_STATION_NAME.toUpperCase()} · PERIMETER RAILWAY · PLANNED</small><h2>{title}</h2></div></header>
  <nav className="skyline-floor-picker" aria-label={`Choose ${BUSINESS_STATION_NAME} level`}><strong>Level navigation</strong>{[-1,1,0].map(n=><button key={n} aria-pressed={floor===n} onClick={()=>{setFloor(n);setPicked(null);}}>{n===-1?"All levels":n===1?"Concourse (L2)":"Platform (L1)"}</button>)}</nav>
  <aside className="skyline-interior-note">{picked??(all?`Sheltered platform below, concourse above, the enclosed bridge to Business Operations Center · ${lookHint()}`:`${levels[floor].labels.map(b=>b.name).join(" · ")} · Select a space`)}<span>Visual simulation · Figures are visitors · No live transit service is connected</span></aside>
 </section>;
}
