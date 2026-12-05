import {useLayoutEffect,useMemo,useRef} from "react";
import * as THREE from "three";
import {figureParts,partMatrix,poseBones,RIG} from "../map3d/agentFigures";
import {seatedOrigin} from "../map3d/agentBody";
import type {CityFigure} from "../../registry/cityFigures";

/** Only if an agent somehow has no city look. */
export const FALLBACK_FIGURE:CityFigure={skin:"#c79875",hair:{style:"short",color:"#2b211b"},top:"#5a8067",trousers:"#294237",shoes:"#2a2522",build:{height:1,shoulders:1}};
const SHARED={box:new THREE.BoxGeometry(1,1,1),ball:new THREE.SphereGeometry(1,12,8),mat:new THREE.MeshStandardMaterial({roughness:.78,metalness:0})};

/**
 * One agent in its own city look, built from the very same parts as its character on the city map (agentFigures.ts:
 * hair, glasses, beard, jacket), so it looks the same inside a building, the yacht or the jet as outside (Khaneil,
 * 2026-11-19 and 2026-12-04). Standing with its feet at y 0, or seated with its hips on a seat `seatY` high. Faces +z.
 * Two draw calls per agent.
 */
export function AgentFigure({figure,height=1.5,seatY=null}:{figure:CityFigure|null;height?:number;seatY?:number|null}){
  const f=figure??FALLBACK_FIGURE;
  const parts=useMemo(()=>figureParts(f),[f]);
  const boxes=useMemo(()=>parts.filter(p=>p.shape==="box"),[parts]),balls=useMemo(()=>parts.filter(p=>p.shape==="ball"),[parts]);
  const boxRef=useRef<THREE.InstancedMesh>(null),ballRef=useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(()=>{
    const scale=height/RIG.top*f.build.height;
    const y=seatY===null?0:seatedOrigin(seatY,scale);
    const bones=poseBones({x:0,y,z:0,yaw:0,swing:0,look:0,sway:0,scale,sit:seatY===null?0:1},f.build.shoulders,[]);
    const m=new THREE.Matrix4(),c=new THREE.Color();
    for(const [ref,list] of [[boxRef,boxes],[ballRef,balls]] as const){
      const mesh=ref.current;if(!mesh)continue;
      list.forEach((p,k)=>{mesh.setMatrixAt(k,partMatrix(bones,p,m));mesh.setColorAt(k,c.set(p.c));});
      mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
      mesh.computeBoundingSphere();
    }
  },[f,boxes,balls,height,seatY]);
  return <group>
    <instancedMesh ref={boxRef} args={[SHARED.box,SHARED.mat,boxes.length]} castShadow/>
    <instancedMesh ref={ballRef} args={[SHARED.ball,SHARED.mat,balls.length]} castShadow/>
  </group>;
}
