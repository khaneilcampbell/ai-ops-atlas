import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useFrame} from '@react-three/fiber';
import {Html,useGLTF} from '@react-three/drei';
import * as THREE from 'three';
import {type CrowdPerson} from './agencyCrowdPlan';
import {createWalkers,type WalkState} from './npcWalk';
import {assetUrl,primitivesOf,PEOPLE_ASSETS} from '../../realism/assets';
import {GALLERIA_IN} from './galleriaFitout';
import PEOPLE from '../../../assets/cc-people/plan.json';

/**
 * The Command Center's roaming people as realistic NPCs (Khaneil, 2026-11-30: "label all people roaming inside Atlas
 * command center as npcs - create a more realistic human like design, low credit for each"). Six generic base people
 * (assets/cc-people: Higgsfield photo and mesh at about 1.15 credits each, decimated and colour-baked in Blender) are
 * shared by every figure: each floor draws a few of them as instanced meshes, one draw each, and every figure gets its
 * own outfit tint, so no NPC costs a generation of its own. Hover or tap a figure to see "NPC" and what it is doing.
 * They walk (npcWalk.ts): the models' two baked stride poses play on each figure's own phase through the instanced
 * mesh's morph texture, so walking adds no draw.
 */
/** Interior units per metre: the cutaway's own scale, a fifth larger so a person still reads from the floor camera. */
export const NPC_SCALE=GALLERIA_IN.k*1.2;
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
 const tmp=useMemo(()=>{const dummy=new THREE.Mesh(prim.geometry);dummy.morphTargetInfluences=[0,0];return {o:new THREE.Object3D(),m:new THREE.Matrix4(),c:new THREE.Color(),dummy};},[prim]);
 const morphs=(prim.geometry.morphAttributes.position?.length??0)>=2;
 const place=(t:number)=>{
  const mesh=ref.current;if(!mesh)return;const {o,m,dummy}=tmp,all=walk.at(t);
  index.forEach((g,i)=>{
   const w=all[g];
   // The model faces -z; a walking yaw points a figure's +z where it goes, so turn it round.
   o.position.set(w.x,w.y+w.bob,w.z);o.rotation.set(0,w.yaw+Math.PI,0);o.scale.setScalar(NPC_SCALE);o.updateMatrix();
   m.multiplyMatrices(o.matrix,prim.matrix);mesh.setMatrixAt(i,m);
   if(morphs){dummy.morphTargetInfluences![0]=w.strideL;dummy.morphTargetInfluences![1]=w.strideR;mesh.setMorphAt(i,dummy);}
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
