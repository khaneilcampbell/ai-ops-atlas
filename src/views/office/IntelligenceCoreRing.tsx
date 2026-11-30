import {useEffect,useMemo} from 'react';
import * as THREE from 'three';
import {useThree} from '@react-three/fiber';
import {BASE,COLUMN_IN} from './galleriaFitout';
import {openCore,useAtriumTone,useCoreDemand} from '../../intelligenceCore/runtime';
import {TONE_COLOR} from '../../intelligenceCore/atrium';

/**
 * The Intelligence Core in the Command Center's atrium (Phase 1, Khaneil 2026-11-30): a thin light ring and a faint
 * pool at the foot of the existing steel funnel, coloured by the verified operational state (intelligenceCore/atrium.ts).
 * It adds no geometry to the building: the funnel, balustrades, floors and dome are unchanged, inside and out.
 * It redraws only when the tone changes (the canvas renders on demand), and never animates on its own.
 * Tapping it opens the Intelligence Core dashboard.
 */

const RING_R=1.05,TUBE=.03,POOL_R=1.0;

/** Shared across mounts, built once. */
let shared:{ring:THREE.TorusGeometry;pool:THREE.CircleGeometry;hit:THREE.CylinderGeometry}|null=null;
const geometry=()=>shared??={ring:new THREE.TorusGeometry(RING_R,TUBE,8,72),pool:new THREE.CircleGeometry(POOL_R,48),hit:new THREE.CylinderGeometry(RING_R+.25,RING_R+.25,2.2,24)};

export function IntelligenceCoreRing({shift=0}:{shift?:number}){
 useCoreDemand();
 const tone=useAtriumTone();
 const {invalidate}=useThree();
 const color=TONE_COLOR[tone];
 const mats=useMemo(()=>({
  ring:new THREE.MeshBasicMaterial({color,toneMapped:false,transparent:true,opacity:.9}),
  pool:new THREE.MeshBasicMaterial({color,toneMapped:false,transparent:true,opacity:.14,depthWrite:false}),
  hit:new THREE.MeshBasicMaterial({visible:false}),
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }),[]);
 useEffect(()=>{mats.ring.color.set(color);mats.pool.color.set(color);invalidate();},[color,mats,invalidate]);
 useEffect(()=>()=>{mats.ring.dispose();mats.pool.dispose();mats.hit.dispose();},[mats]);
 const g=geometry();
 const [x,z]=COLUMN_IN;
 return <group position={[x,BASE[1]-shift,z]} name="intelligence-core">
  <mesh geometry={g.ring} material={mats.ring} rotation={[-Math.PI/2,0,0]} position={[0,.06,0]}/>
  <mesh geometry={g.pool} material={mats.pool} rotation={[-Math.PI/2,0,0]} position={[0,.04,0]}/>
  <mesh geometry={g.hit} material={mats.hit} position={[0,1.1,0]}
   onClick={e=>{e.stopPropagation();openCore();}}
   onPointerOver={e=>{e.stopPropagation();document.body.style.cursor='pointer';}}
   onPointerOut={()=>{document.body.style.cursor='';}}/>
 </group>;
}
