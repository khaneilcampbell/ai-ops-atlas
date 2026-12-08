import {useEffect,useLayoutEffect,useMemo,useReducer,useRef} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import {Html} from '@react-three/drei';
import * as THREE from 'three';
import {CARRIAGE as CAR,TRAIN_COLORS as TC} from '../map3d/trainShape';
import {trainLive,trainRide} from '../map3d/trainRide';
import {trainAboard} from '../map3d/outingPresence';
import {useRoutines} from '../../routine/useRoutineOps';
import {cityFigureFor} from '../../registry/cityFigures';
import {identityFor} from '../../registry/identity';
import {catalog} from '../../catalog';
import {AgentAvatar} from '../../components/AgentIdentity';
import {AgentFigure} from './AgentFigure';
import {SeatedPerson} from './InteriorPrimitives';
import {PERSON_H,SEAT_H,TRAIN_CARRIAGES,TRAIN_SEATS,TRAIN_TABLES,UNNAMED_PER_CARRIAGE,VESTIBULE,innerHalfWidth} from './trainInteriorPlan';

/**
 * Riding the Atlas Loop train inside the map (Khaneil, 2026-12-04: "add interior design for train and make it able to
 * see inside like the gold private jet"). Each carriage's inside is drawn in the map's own scene at that carriage's live
 * pose (trainLive, published by HillsCommunity), inside the same shell the map draws outside (trainShape.ts), and the
 * map camera rides with the middle carriage: the real city, shore and stations go by outside. The map's own carriages
 * are hidden meanwhile, since these stand in for them.
 */
type Item={p:[number,number,number];s:[number,number,number];c:string};
const SEAT='#2f4f5c',SEAT_TOP='#3d6574',TABLE='#c9b08a',FLOOR='#d9d2c3',AISLE='#8d8576',RACK='#b9c3c4',CLOTHES=['#2f3b45','#b8893b','#e8e2d4','#6b3f4a','#30594c','#8c96a3'];

function Boxes({items,glass=false,night=false}:{items:Item[];glass?:boolean;night?:boolean}){
 const ref=useRef<THREE.InstancedMesh>(null),invalidate=useThree(s=>s.invalidate);
 useLayoutEffect(()=>{
  const mesh=ref.current;if(!mesh)return;invalidate();const o=new THREE.Object3D(),c=new THREE.Color();
  items.forEach((it,i)=>{o.position.set(...it.p);o.scale.set(...it.s);o.updateMatrix();mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,c.set(it.c));});
  mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
 },[items,invalidate]);
 if(!items.length)return null;
 return <instancedMesh key={items.length} ref={ref} args={[undefined,undefined,items.length]}><boxGeometry/>{glass?<meshStandardMaterial transparent opacity={.4} depthWrite={false} roughness={.3}/>:<meshStandardMaterial roughness={.6} emissive={night?'#3a2a16':'#000000'} emissiveIntensity={night?.6:0}/>}</instancedMesh>;
}

/**
 * One carriage's inside and the outside of its shell where the cutaway leaves it showing: the floor, the far wall with
 * its window band and the blue line, a low sill on the camera side (+x), the roof over the far half, the seats, tables,
 * racks and the door vestibule. `end` puts the nose on the first and last carriages, as outside.
 */
export function carriageItems(end:-1|0|1,gold:string):{solid:Item[];glass:Item[]}{
 const solid:Item[]=[],glass:Item[]=[],half=CAR.width/2,L=CAR.length,inner=innerHalfWidth(),f=CAR.floorY;
 const b=(x:number,y0:number,z:number,sx:number,h:number,sz:number,c:string)=>solid.push({p:[x,y0+h/2,z],s:[sx,h,sz],c});
 // Underframe, floor and the aisle runner.
 solid.push({p:[0,-.07,0],s:[.42,.08,.8],c:TC.frame});
 b(0,f-.02,0,CAR.width-.02,.02,L-.02,FLOOR);b(0,f,0,.07,.004,L-.06,AISLE);
 // Far wall (-x): shell below and above the window band, the gold and blue lines, the glass between.
 const wall=-half+.01,bandLo=CAR.windowY-CAR.windowH/2,bandHi=CAR.windowY+CAR.windowH/2;
 b(wall,f,0,.02,bandLo-f,L,TC.shell);b(wall,bandHi,0,.02,CAR.ceilingY-bandHi,L,TC.shell);
 b(wall-.004,.105,0,.012,.03,L,gold);b(wall-.004,.043,0,.012,.015,L,TC.line);
 glass.push({p:[wall,CAR.windowY,0],s:[.012,CAR.windowH,CAR.windowLen],c:TC.glassDay});
 // Camera side (+x): only a low sill, white outside with the same lines, so you look in over it.
 b(half-.01,f,0,.02,bandLo-f-.01,L,TC.shell);b(half-.006,.043,0,.012,.015,L,TC.line);
 // Roof over the far half only, so the open side shows the whole carriage from above.
 b(-half/2,CAR.ceilingY,0,half,.025,L,TC.shell);
 // End walls with the gangway door (dark), unless this end is the train's nose.
 for(const s of [-1,1] as const){
  if(end===s){
   // The nose, as outside: a white cap and the dark windscreen.
   b(0,f,s*(L/2+.16),CAR.width*.7,.3,.32,TC.shell);b(0,.25,s*(L/2+.2),CAR.width*.5,.08,.2,'#1d2a33');
   continue;
  }
  b(-half/2-.02,f,s*(L/2-.01),half-.06,CAR.ceilingY-f,.02,TC.shell);b(0,f,s*(L/2-.01),.12,.24,.025,TC.gangway);
 }
 // Door vestibule where the outside's doors are: a lighter floor and the two door leaves, closed.
 b(0,f+.002,VESTIBULE.z,CAR.width-.06,.004,VESTIBULE.half*2,'#ece6d8');
 // Only the far door: the cutaway side is open, so its leaf would stand in front of the view.
 b(-(half-.012),f,VESTIBULE.z,.014,CAR.ceilingY-f-.02,CAR.doorW,TC.door);
 // Seats: cushion and a back on the side away from the way it faces; tables between the facing pairs.
 for(const seat of TRAIN_SEATS){b(seat.x,f,seat.z,.075,SEAT_H,.06,SEAT);b(seat.x,f+SEAT_H,seat.z-seat.face*.035,.075,.11,.014,SEAT_TOP);}
 for(const t of TRAIN_TABLES){b(t.x,f,t.z,.012,.11,.012,'#5a5148');b(t.x,f+.11,t.z,.16,.008,.07,TABLE);}
 // Luggage racks over the far windows and lights along the ceiling.
 b(-inner+.03,bandHi+.01,0,.05,.008,L-.12,RACK);
 for(let z=-L/2+.12;z<L/2-.05;z+=.16)b(-.06,CAR.ceilingY-.012,z,.08,.006,.04,'#fff3cf');
 return {solid,glass};
}

/** drei Html scale for the name tags, sized for the cutaway's usual distance (map units). */
const DISTANCE=2.4;
/** A figure's scale for PERSON_H, and its seat height in the figure's own units. */
const FIG_H=1.5,FIG_S=PERSON_H/FIG_H,SEAT_FIG=SEAT_H/FIG_S;

/** One carriage, carried at its live pose each frame. */
function Carriage({index,night,gold,named}:{index:number;night:boolean;gold:string;named:{id:string;seat:number}[]}){
 const group=useRef<THREE.Group>(null);
 const end:-1|0|1=index===0?-1:index===TRAIN_CARRIAGES-1?1:0;
 const parts=useMemo(()=>carriageItems(end,gold),[end,gold]);
 const glass=useMemo(()=>parts.glass.map(g=>({...g,c:night?TC.glassNight:TC.glassDay})),[parts,night]);
 useFrame(()=>{const g=group.current,p=trainLive.carriages[index];if(!g||!p)return;g.position.set(p.x,p.y,p.z);g.rotation.set(0,p.yaw,0);});
 const unnamed=trainLive.riders?TRAIN_SEATS.slice(named.length,named.length+UNNAMED_PER_CARRIAGE):[];
 return <group ref={group}>
  <Boxes items={parts.solid} night={night}/><Boxes items={glass} glass/>
  {named.map(({id,seat})=>{const s=TRAIN_SEATS[seat],who=identityFor(id,catalog.agents);return <group key={id} position={[s.x,CAR.floorY,s.z]} rotation={[0,s.face===1?0:Math.PI,0]} scale={FIG_S}>
   <AgentFigure figure={cityFigureFor(id)} height={FIG_H} seatY={SEAT_FIG}/>
   <Html position={[0,1.9,0]} center distanceFactor={DISTANCE} zIndexRange={[7,0]} style={{pointerEvents:'none'}}><span className="circa-resident-chip" aria-label={`${who.name}, AI agent, on the ${'Atlas Loop train'}`}><AgentAvatar identity={who} size={22}/><b>{who.name.split(' ')[0]}</b></span></Html>
  </group>;})}
  {unnamed.map((s,i)=><group key={i} position={[s.x,CAR.floorY,s.z]} rotation={[0,s.face===1?Math.PI:0,0]} scale={FIG_S*1.1}><SeatedPerson x={0} z={0} color={CLOTHES[(index*2+i)%CLOTHES.length]}/></group>)}
  <Html position={[-CAR.width/2,CAR.ceilingY+.06,0]} center distanceFactor={DISTANCE} zIndexRange={[6,0]} style={{pointerEvents:'none'}}><span className="ride-room-tag train">{`Carriage ${index+1}`}</span></Html>
 </group>;
}

/** Where the camera sits and looks in the middle carriage's frame (map units), for each view. */
const VIEWS={
 cutaway:{eye:new THREE.Vector3(2.3,1.75,.45),target:new THREE.Vector3(0,.02,0)},
 /** A portrait phone looks down the train's length from above the open side. */
 phone:{eye:new THREE.Vector3(1.7,2.5,3.1),target:new THREE.Vector3(0,0,-.3)},
 /** A seat in the middle carriage, looking down the aisle past the seats to the far windows and the city going by. */
 window:{eye:new THREE.Vector3(.13,.2,-.46),target:new THREE.Vector3(-1.1,.05,1.4)},
};
const UP=new THREE.Vector3(0,1,0);
/** The camera's eye and target in the middle carriage's frame: the view, turned by yaw and pitch and zoomed. */
export function trainView(view:'cutaway'|'window',portrait:boolean,yaw:number,pitch:number,zoom:number){
 const base=view==='window'?VIEWS.window:portrait?VIEWS.phone:VIEWS.cutaway;
 const pivot=view==='window'?base.eye:base.target,other=view==='window'?base.target:base.eye;
 const v=other.clone().sub(pivot).applyAxisAngle(UP,yaw),side=v.clone().cross(UP).normalize();
 const elev=Math.asin(Math.max(-1,Math.min(1,v.y/v.length())));
 v.applyAxisAngle(side,Math.max(-.35-elev,Math.min(1.35-elev,pitch))).multiplyScalar(view==='window'?1:zoom);
 return view==='window'?{eye:base.eye.clone(),target:base.eye.clone().add(v)}:{eye:base.target.clone().add(v),target:base.target.clone()};
}

interface RideControls {target:THREE.Vector3;enabled:boolean}
/**
 * Mounted in the map's scene while you are inside the train: the carriages' insides at the live train, and the map
 * camera riding with the middle one. The map skips its own camera controls meanwhile and gets them back on the way out.
 */
export default function TrainRide({night,controls}:{night:boolean;controls:RideControls}){
 const {camera,size,invalidate}=useThree();
 // The gold line the map's carriages wear (HillsCommunity reads the same token).
 const gold=useMemo(()=>getComputedStyle(document.documentElement).getPropertyValue('--gold').trim()||'#c9a35a',[]);
 const portrait=size.width<size.height;
 useLayoutEffect(()=>{
  const cam=camera as THREE.PerspectiveCamera,near=cam.near;
  trainRide.active=true;controls.enabled=false;cam.near=.01;cam.updateProjectionMatrix();invalidate();
  return ()=>{trainRide.active=false;controls.enabled=true;cam.near=near;cam.updateProjectionMatrix();};
 },[camera,controls,invalidate]);
 const m=useMemo(()=>new THREE.Matrix4(),[]),q=useMemo(()=>new THREE.Quaternion(),[]),eye=useMemo(()=>new THREE.Vector3(),[]),target=useMemo(()=>new THREE.Vector3(),[]);
 // Riders get on and off at the stations: seat them again now and then, not every frame.
 const [,tick]=useReducer((n:number)=>n+1,0);
 useEffect(()=>{const id=window.setInterval(tick,2000);return()=>window.clearInterval(id);},[tick]);
 const routines=useRoutines();
 const aboard=trainAboard(routines,Date.now(),TRAIN_SEATS.length,TRAIN_CARRIAGES);
 useFrame(()=>{
  const p=trainLive.carriages[1];if(!p)return;
  m.compose(new THREE.Vector3(p.x,p.y,p.z),q.setFromAxisAngle(UP,p.yaw),new THREE.Vector3(1,1,1));
  const v=trainView(trainRide.view,portrait,trainRide.yaw,trainRide.pitch,trainRide.zoom);
  eye.copy(v.eye).applyMatrix4(m);target.copy(v.target).applyMatrix4(m);
  camera.position.copy(eye);controls.target.copy(target);camera.lookAt(target);
 });
 return <>{Array.from({length:TRAIN_CARRIAGES},(_,i)=><Carriage key={i} index={i} night={night} gold={gold} named={aboard.filter(a=>a.carriage===i)}/>)}</>;
}
