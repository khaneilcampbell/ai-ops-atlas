import * as THREE from 'three';

/**
 * Real 3D window frames for Business Operations HQ's curtain wall (Khaneil, 2026-11-24: "real high quality
 * windows"). Derived from the model itself, not a second copy of its dimensions: the build script lays the
 * window UVs out round each perimeter (4 bays and 4 storeys per texture tile), so every bay line is where
 * u crosses a multiple of 1/4 and every floor line where v does. Each line found on a wall face becomes one
 * instance: slim bronze mullions standing off the glass and white slab fins at each floor. Two instanced
 * meshes per curtain mesh, no bytes in the GLB, and they catch the light and cast depth the painted tile
 * can't.
 */
export const FRAME = {
 /** Mullion width, depth off the glass, and how far it stands proud of the surface: slim, unitized (Nov 24). */
 mullion:{w:.022,d:.03},
 /** Floor transom height and depth: a slim dark-bronze stack joint, the glass runs floor to ceiling. */
 fin:{h:.018,d:.03},
 /** Champagne-bronze vertical fins (blades) on every other bay line: width and depth, standing well proud. */
 blade:{w:.03,d:.11,every:2},
 offset:.012,
} as const;

/** A frame line; bays carry their bay index along the wall (u * 4), so fins can fall on every other one. */
type Seg={a:THREE.Vector3;b:THREE.Vector3;n:THREE.Vector3;k?:number};

/** Where a line of constant `value` in attribute channel `ch` (0 = u, 1 = v) cuts a triangle. */
function cut(p:THREE.Vector3[],t:number[],value:number):[THREE.Vector3,THREE.Vector3]|null{
 const out:THREE.Vector3[]=[];
 for(let i=0;i<3;i++){
  const j=(i+1)%3,ti=t[i],tj=t[j];
  if((ti<value&&tj>value)||(ti>value&&tj<value))out.push(p[i].clone().lerp(p[j],(value-ti)/(tj-ti)));
 }
 return out.length===2?[out[0],out[1]]:null;
}

/** Bay lines (vertical) and floor lines (horizontal) on the wall faces of a curtain-wall geometry. */
export function frameLines(geo:THREE.BufferGeometry):{bays:Seg[];floors:Seg[]}{
 const pos=geo.getAttribute('position'),uv=geo.getAttribute('uv');
 const bays:Seg[]=[],floors:Seg[]=[];
 if(!pos||!uv)return {bays,floors};
 const index=geo.getIndex(),tri=index?index.count/3:pos.count/3;
 const at=(k:number)=>index?index.getX(k):k;
 const p=[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()];
 // Vertical bay lines: one per wall position; triangles that share a line merge into its full height.
 const merged=new Map<string,Seg>();
 for(let f=0;f<tri;f++){
  const ids=[at(3*f),at(3*f+1),at(3*f+2)];
  ids.forEach((id,i)=>p[i].fromBufferAttribute(pos,id));
  const n=new THREE.Vector3().subVectors(p[1],p[0]).cross(new THREE.Vector3().subVectors(p[2],p[0])).normalize();
  if(Math.abs(n.y)>.5)continue;                       // roofs and floors: no frames
  n.y=0;n.normalize();
  const u=ids.map((id)=>uv.getX(id)),v=ids.map((id)=>uv.getY(id));
  for(let k=Math.ceil(Math.min(...u)*4);k<=Math.floor(Math.max(...u)*4);k++){
   const s=cut(p,u,k/4);if(!s)continue;
   const key=`${Math.round(s[0].x*200)},${Math.round(s[0].z*200)}`,lo=s[0].y<s[1].y?s[0]:s[1],hi=s[0].y<s[1].y?s[1]:s[0];
   const m=merged.get(key);
   if(!m)merged.set(key,{a:lo.clone(),b:hi.clone(),n:n.clone(),k});
   else{if(lo.y<m.a.y)m.a.copy(lo);if(hi.y>m.b.y)m.b.copy(hi);}
  }
  // Floor lines inside the face (a face's own top and bottom edges sit under stone bands).
  for(let k=Math.ceil(Math.min(...v)*4);k<=Math.floor(Math.max(...v)*4);k++){
   const s=cut(p,v,k/4);if(s&&s[0].distanceTo(s[1])>1e-3)floors.push({a:s[0],b:s[1],n:n.clone()});
  }
 }
 bays.push(...merged.values());
 return {bays,floors};
}

const box=new THREE.BoxGeometry(1,1,1);
const m4=new THREE.Matrix4(),q=new THREE.Quaternion(),sc=new THREE.Vector3(),c=new THREE.Vector3(),up=new THREE.Vector3(0,1,0);

/**
 * Instanced frames for one curtain-wall mesh, in that mesh's own space: slim dark-bronze mullions and floor
 * transoms, and, given a `blade` material, champagne-bronze fins on every other bay line in place of the mullion.
 */
export function windowFrames(geo:THREE.BufferGeometry,mats:{mullion:THREE.Material;fin:THREE.Material;blade?:THREE.Material}):THREE.InstancedMesh[]{
 const {bays,floors}=frameLines(geo);
 const isBlade=(s:Seg)=>!!mats.blade&&s.k!==undefined&&s.k%FRAME.blade.every===0;
 const make=(segs:Seg[],mat:THREE.Material,vertical:boolean,dim:{w:number;d:number}=FRAME.mullion)=>{
  const im=new THREE.InstancedMesh(box,mat,Math.max(1,segs.length));
  im.count=segs.length;
  segs.forEach((s,i)=>{
   c.addVectors(s.a,s.b).multiplyScalar(.5).addScaledVector(s.n,FRAME.offset+(vertical?dim.d:FRAME.fin.d)/2);
   const along=new THREE.Vector3().subVectors(s.b,s.a),len=along.length();
   if(vertical){
    // Box x across the wall, y up, z out along the normal.
    q.setFromRotationMatrix(m4.makeBasis(new THREE.Vector3().crossVectors(up,s.n).normalize(),up,s.n));
    sc.set(dim.w,len,dim.d);
   }else{
    const x=along.normalize();
    // Box x along the floor line, y up, z = x × y (the box is symmetric, so which way z faces doesn't matter).
    q.setFromRotationMatrix(m4.makeBasis(x,up,new THREE.Vector3().crossVectors(x,up).normalize()));
    sc.set(len+.002,FRAME.fin.h,FRAME.fin.d);
   }
   im.setMatrixAt(i,m4.compose(c,q,sc));
  });
  im.instanceMatrix.needsUpdate=true;
  im.castShadow=false;im.receiveShadow=true;
  // Clicks fall through to the glass behind, which carries the HQ or annex pick key.
  im.raycast=()=>{};
  return im;
 };
 const out=[make(bays.filter(s=>!isBlade(s)),mats.mullion,true),make(floors,mats.fin,false)];
 if(mats.blade)out.push(make(bays.filter(isBlade),mats.blade,true,FRAME.blade));
 return out;
}
