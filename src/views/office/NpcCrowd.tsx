import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useFrame} from '@react-three/fiber';
import {Html,useGLTF} from '@react-three/drei';
import * as THREE from 'three';
import {type CrowdPerson} from './agencyCrowdPlan';
import {createWalkers,type WalkState} from './npcWalk';
import {assetUrl,primitivesOf,PEOPLE_ASSETS} from '../../realism/assets';
import {GALLERIA_IN} from './galleriaFitout';
import PEOPLE from '../../../assets/cc-people/plan.json';
import {useInteraction} from '../../interaction/store';
import {CC_ROOM_PREFIX,ccRoomId} from '../../interaction/commandCenterObjects';
import {RUG_Y} from '../../realism/roomLayouts';

/**
 * The Command Center's roaming people as realistic NPCs (Khaneil, 2026-11-30: "label all people roaming inside Atlas
 * command center as npcs - create a more realistic human like design, low credit for each"). Six generic base people
 * (assets/cc-people: Higgsfield photo and mesh at about 1.15 credits each, decimated and colour-baked in Blender) are
 * shared by every figure: each floor draws a few of them as instanced meshes, one draw each, and every figure gets its
 * own outfit tint, so no NPC costs a generation of its own. Hover or tap a figure to see "NPC" and what it is doing.
 * They walk (npcWalk.ts): the models' two baked stride poses play on each figure's own phase through the instanced
 * mesh's morph texture, so walking adds no draw.
 */
/**
 * Interior units per metre for people: the cutaway's own scale, the same as the furniture, the doors (2.14 m cut) and the
 * seated agents (the Nov 30 audit found walkers drawn a fifth larger, taller than the doors).
 */
export const NPC_SCALE=GALLERIA_IN.k;
export const SEATED_SCALE=NPC_SCALE;
/** Which base people walk each floor: one in the basement (it has the least draw budget), three elsewhere, all six seen. */
export const NPC_BASES:Record<number,readonly number[]>={0:[0],1:[0,1,2],2:[3,4,5],3:[4,2,0]};
/** The base person (index into PEOPLE_ASSETS) a figure uses. */
export const npcBase=(floor:number,i:number)=>{const b=NPC_BASES[floor]??NPC_BASES[1];return b[i%b.length];};
/** Where a tag goes: over the head of the figure the pointer touched (the hit point, raised to the top of the person). */
const above=(hit:THREE.Vector3,base:number)=>new THREE.Vector3(hit.x,hit.y+PEOPLE.people[base].height*NPC_SCALE*.6,hit.z);
/** Outfit tint: the figure's shirt colour, mostly washed out to white so the baked clothing still shows through. */
const tint=(c:string,out:THREE.Color)=>out.set(c).lerp(new THREE.Color('#ffffff'),.72);

export function NpcTag({person,at}:{person:CrowdPerson;at:THREE.Vector3}){
 return <Html position={at} center zIndexRange={[9,0]} style={{pointerEvents:'none'}}>
  <span className="skyline-room-label" data-npc={person.id} style={{display:'inline-block',cursor:'default'}}>NPC<span>{person.label??'Roaming'}</span></span>
 </Html>;
}

/** The floor's walk, shared by its base groups: computed once per frame time, whichever group asks first. */
type Walk={at:(t:number)=>WalkState[]};
function useWalk(people:readonly CrowdPerson[]):Walk{
 return useMemo(()=>{const w=createWalkers(people,PEOPLE.walk.strideCycle*NPC_SCALE,.3);let t0=NaN,s:WalkState[]=[];return {at:(t:number)=>{if(t!==t0){s=w.step(t);t0=t;}return s;}};},[people]);
}

function BaseGroup({base,people,index,walk,animate,onPick}:{base:number;people:CrowdPerson[];index:number[];walk:Walk;animate:boolean;onPick:(p:CrowdPerson|null,at?:THREE.Vector3)=>void}){
 const {scene}=useGLTF(assetUrl(PEOPLE_ASSETS[base],'cc-people'));
 const prim=useMemo(()=>primitivesOf(scene)[0],[scene]);
 const mat=useMemo(()=>new THREE.MeshStandardMaterial({vertexColors:true,roughness:.75}),[]);
 const ref=useRef<THREE.InstancedMesh>(null);
 // setMorphAt reads a mesh's morphTargetInfluences: one scratch mesh carries each figure's two stride weights in turn.
 const keys=useMemo(()=>{const d=(scene.getObjectByProperty('isMesh',true) as THREE.Mesh|undefined)?.morphTargetDictionary??{};return {l:d.stride_l??-1,r:d.stride_r??-1};},[scene]);
 const tmp=useMemo(()=>{const dummy=new THREE.Mesh(prim.geometry);dummy.morphTargetInfluences=(prim.geometry.morphAttributes.position??[]).map(()=>0);return {o:new THREE.Object3D(),m:new THREE.Matrix4(),c:new THREE.Color(),dummy};},[prim]);
 const morphs=keys.l>=0&&keys.r>=0;
 const place=(t:number)=>{
  const mesh=ref.current;if(!mesh)return;const {o,m,dummy}=tmp,all=walk.at(t);
  index.forEach((g,i)=>{
   const w=all[g];
   // The model faces -z; a walking yaw points a figure's +z where it goes, so turn it round.
   o.position.set(w.x,w.y+w.bob,w.z);o.rotation.set(0,w.yaw+Math.PI,0);o.scale.setScalar(NPC_SCALE);o.updateMatrix();
   m.multiplyMatrices(o.matrix,prim.matrix);mesh.setMatrixAt(i,m);
   if(morphs){dummy.morphTargetInfluences![keys.l]=w.strideL;dummy.morphTargetInfluences![keys.r]=w.strideR;mesh.setMorphAt(i,dummy);}
  });
  mesh.instanceMatrix.needsUpdate=true;if(mesh.morphTexture)mesh.morphTexture.needsUpdate=true;
 };
 useLayoutEffect(()=>{
  const mesh=ref.current;if(!mesh)return;
  people.forEach((p,i)=>mesh.setColorAt(i,tint(p.color,tmp.c)));
  if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
  place(0);mesh.computeBoundingSphere();
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[people,prim]);
 useFrame(state=>{if(animate)place(state.clock.elapsedTime);});
 useLayoutEffect(()=>()=>mat.dispose(),[mat]);
 return <instancedMesh key={people.length} ref={ref} args={[prim.geometry,mat,people.length]} castShadow frustumCulled={false} name={`npc-${PEOPLE_ASSETS[base]}`}
  onPointerOver={e=>{e.stopPropagation();if(e.instanceId!==undefined)onPick(people[e.instanceId],above(e.point,base));}}
  onPointerOut={()=>onPick(null)}
  onClick={e=>{e.stopPropagation();if(e.instanceId!==undefined)onPick(people[e.instanceId],above(e.point,base));}}/>;
}

export default function NpcCrowd({people,floor,animate}:{people:CrowdPerson[];floor:number;animate:boolean}){
 const groups=useMemo(()=>{const by=new Map<number,{people:CrowdPerson[];index:number[]}>();people.forEach((p,i)=>{const b=npcBase(floor,i);if(!by.has(b))by.set(b,{people:[],index:[]});by.get(b)!.people.push(p);by.get(b)!.index.push(i);});return [...by.entries()];},[people,floor]);
 const walk=useWalk(people);
 const [tag,setTag]=useState<{person:CrowdPerson;at:THREE.Vector3}|null>(null);
 const onPick=(p:CrowdPerson|null,at?:THREE.Vector3)=>setTag(p&&at?{person:p,at}:null);
 if(!people.length)return null;
 return <group name="npc-crowd">
  {groups.map(([b,g])=><BaseGroup key={b} base={b} people={g.people} index={g.index} walk={walk} animate={animate} onPick={onPick}/>)}
  {tag&&<NpcTag person={tag.person} at={tag.at}/>}
 </group>;
}

/** A named agent at its desk: where it sits (interior units), which way the desk faces, its colour and its tag. */
export interface SeatedFigure {id:string;x:number;y:number;z:number;yaw:number;color:string;name:string;detail:string|(()=>string);
 /** Drawn only where the engine has it (the NPCs, phase 3); otherwise it sits at its desk (the agents). */
 engineOnly?:boolean}
/** Where a seated figure's floor is (interior y of its base, before the room-floor lift). */
export interface SeatedFloor {floor:number;base:number}

/**
 * The Command Center's desk agents as the same realistic people, seated (the models' "sit" pose) on their chairs'
 * anchors, in their own colours, at true scale so they sit on the chairs. Each keeps its own name: hover shows it, a
 * click opens it as before. One instanced draw per base person in use, where every figure used to be six meshes.
 */
export function SeatedAgents({seats,floor,base,animate,onPick}:{seats:SeatedFigure[];floor:number;base:number;animate:boolean;onPick:(s:SeatedFigure)=>void}){
 const groups=useMemo(()=>{const by=new Map<number,SeatedFigure[]>();seats.forEach((s,i)=>{const b=npcBase(floor,i);if(!by.has(b))by.set(b,[]);by.get(b)!.push(s);});return [...by.entries()];},[seats,floor]);
 const [tag,setTag]=useState<{s:SeatedFigure;at:THREE.Vector3}|null>(null);
 if(!seats.length)return null;
 return <group name={seats[0]?.engineOnly?'engine-npcs':'seated-agents'}>
  {groups.map(([b,ss])=><SeatedGroup key={b} base={b} seats={ss} floor={floor} floorY={base} animate={animate} onHover={(s,at)=>setTag(s&&at?{s,at}:null)} onPick={onPick}/>)}
  {tag&&<Html position={tag.at} center zIndexRange={[9,0]} style={{pointerEvents:'none'}}><span className="skyline-room-label" data-agent={tag.s.id} style={{display:'inline-block',cursor:'default'}}>{tag.s.name}<span>{typeof tag.s.detail==='function'?tag.s.detail():tag.s.detail}</span></span></Html>}
 </group>;
}

function SeatedGroup({base,seats,floor,floorY,animate,onHover,onPick}:{base:number;seats:SeatedFigure[];floor:number;floorY:number;animate:boolean;onHover:(s:SeatedFigure|null,at?:THREE.Vector3)=>void;onPick:(s:SeatedFigure)=>void}){
 const engine=useInteraction();
 const {scene}=useGLTF(assetUrl(PEOPLE_ASSETS[base],'cc-people'));
 const prim=useMemo(()=>primitivesOf(scene)[0],[scene]);
 const mat=useMemo(()=>new THREE.MeshStandardMaterial({vertexColors:true,roughness:.75}),[]);
 const ref=useRef<THREE.InstancedMesh>(null);
 const sit=useMemo(()=>{const keys=Object.keys((scene.getObjectByProperty('isMesh',true) as THREE.Mesh|undefined)?.morphTargetDictionary??{});return keys.indexOf('sit');},[scene]);
 const keys=useMemo(()=>{const d=(scene.getObjectByProperty('isMesh',true) as THREE.Mesh|undefined)?.morphTargetDictionary??{};return {l:d.stride_l??-1,r:d.stride_r??-1,relax:d.relax??-1,browse:d.browse??-1,coffee:d.coffee??-1};},[scene]);
 const tmp=useMemo(()=>{const dummy=new THREE.Mesh(prim.geometry);dummy.morphTargetInfluences=(prim.geometry.morphAttributes.position??[]).map(()=>0);return {o:new THREE.Object3D(),m:new THREE.Matrix4(),c:new THREE.Color(),dummy,phase:seats.map(()=>0),last:seats.map(()=>[NaN,NaN] as [number,number])};},[prim,seats]);
 const room=ccRoomId(floor),lift=floor>0?RUG_Y*GALLERIA_IN.k:0,stride=PEOPLE.walk.strideCycle;
 const place=(t:number)=>{
  const mesh=ref.current;if(!mesh)return;const {o,m,dummy}=tmp;
  seats.forEach((s,i)=>{
   // On the Interaction Engine (phase 2): an agent the engine has on this floor stands, walks and sits where the engine
   // says; one on another floor isn't drawn here; one the engine doesn't have yet (or has in another building view)
   // sits at its desk.
   const sim=engine.agents.get(s.id),here=sim?.roomId===room,away=!!sim&&!here&&sim.roomId.startsWith(CC_ROOM_PREFIX);
   const infl=dummy.morphTargetInfluences!;infl.fill(0);
   if(away||(s.engineOnly&&!here)){o.position.set(0,-999,0);o.scale.setScalar(1e-4);}
   else if(here&&sim){
    const x=sim.x*GALLERIA_IN.k,z=sim.z*GALLERIA_IN.k,[lx,lz]=tmp.last[i];
    if(Number.isFinite(lx)&&sim.speed>0)tmp.phase[i]+=Math.hypot(sim.x-lx,sim.z-lz)/stride*Math.PI*2;
    tmp.last[i]=[sim.x,sim.z];
    const walking=sim.speed>0&&sim.sit<.05,st=Math.sin(tmp.phase[i]);
    // The action's own pose once settled (phase 4): leaning back to relax, reaching to a shelf, holding a coffee.
    const cur=engine.current(s.id),settled=!!cur&&cur.status==='active'&&!sim.plan.length;
    if(settled&&cur!.action==='relax'&&keys.relax>=0&&sim.sit>.5)infl[keys.relax]=sim.sit;
    else if(sit>=0)infl[sit]=sim.sit;
    if(settled&&cur!.action==='browse'&&keys.browse>=0)infl[keys.browse]=1;
    if(settled&&cur!.action==='make_coffee'&&keys.coffee>=0)infl[keys.coffee]=1;
    if(walking&&keys.l>=0){infl[keys.l]=Math.max(0,st);infl[keys.r]=Math.max(0,-st);}
    // The engine's heading is where the agent looks (atan2(dx, dz)); the model faces -z, so turn it round.
    o.position.set(x,floorY+lift*sim.sit+(walking?Math.abs(st)*.01:0),z);o.rotation.set(0,sim.heading+Math.PI,0);o.scale.setScalar(SEATED_SCALE);
   }else{
    // A small idle at the desk: a lean toward the screen and back, and a turn of the head and shoulders now and then.
    const lean=Math.sin(t*.7+i*1.7)*.012,turn=Math.sin(t*.31+i*2.3)*.06;
    if(sit>=0)infl[sit]=1;
    o.position.set(s.x,s.y+lean*.2,s.z);o.rotation.set(lean,s.yaw+turn,0);o.scale.setScalar(SEATED_SCALE);
   }
   o.updateMatrix();m.multiplyMatrices(o.matrix,prim.matrix);mesh.setMatrixAt(i,m);
   mesh.setMorphAt(i,dummy);
  });
  mesh.instanceMatrix.needsUpdate=true;if(mesh.morphTexture)mesh.morphTexture.needsUpdate=true;
  // For the visual checks (as __ccInteraction): where this group's first figure is drawn.
  const w=window as unknown as {__ccFigures?:Record<string,object>};(w.__ccFigures??={})[mesh.name+'@'+floor]={count:mesh.count,first:[o.position.x,o.position.y,o.position.z].map(v=>+v.toFixed(2)),scale:+o.scale.x.toFixed(3)};
 };
 useLayoutEffect(()=>{
  const mesh=ref.current;if(!mesh)return;
  seats.forEach((s,i)=>mesh.setColorAt(i,tint(s.color,tmp.c)));
  if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
  place(0);mesh.computeBoundingSphere();
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[seats,prim]);
 // Always placed each frame: the engine may be walking an agent even when idle motion is off.
 useFrame(state=>{place(animate?state.clock.elapsedTime:0);});
 useLayoutEffect(()=>()=>mat.dispose(),[mat]);
 return <instancedMesh key={seats.length} ref={ref} args={[prim.geometry,mat,seats.length]} castShadow frustumCulled={false} name={`seated-${PEOPLE_ASSETS[base]}`}
  onPointerOver={e=>{e.stopPropagation();if(e.instanceId!==undefined)onHover(seats[e.instanceId],above(e.point,base));}}
  onPointerOut={()=>onHover(null)}
  onClick={e=>{e.stopPropagation();if(e.instanceId!==undefined){onHover(seats[e.instanceId],above(e.point,base));onPick(seats[e.instanceId]);}}}/>;
}
