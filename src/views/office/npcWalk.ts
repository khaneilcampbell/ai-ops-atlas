import {poseAt,type CrowdPerson} from './agencyCrowdPlan';

/**
 * How the Command Center's NPCs walk (Khaneil, 2026-11-30: "improve npc walking abilities"). Plain numbers, no three.js.
 * The routes stay the crowd's scripted paths (agencyCrowdPlan poseAt); this turns them into a walk:
 *  - legs: the models carry two stride poses (assets/cc-people walk_keys); the stride phase advances by the distance
 *    actually covered, one full cycle per stride length, so the feet keep pace with the ground and don't slide;
 *  - turns: the heading eases round to the new direction instead of snapping at each corner;
 *  - pace: each NPC walks its route a little faster or slower than the next, so no two move in lockstep;
 *  - stops: the legs settle back to standing over a fraction of a second, with a slight weight shift while waiting;
 *  - spacing: figures that come too close step apart sideways, so nobody walks through anybody;
 *  - escalators: a rider whose height is changing stands still and rides.
 */
export interface WalkState {x:number;y:number;z:number;yaw:number;
 /** Morph target weights: stride_l and stride_r (0..1). */
 strideL:number;strideR:number;
 /** Vertical bob (interior units), two per stride. */
 bob:number}

/** A stable 0..1 number from an id, for per-NPC variety. */
export const hash01=(id:string)=>{let h=2166136261;for(let i=0;i<id.length;i++){h^=id.charCodeAt(i);h=Math.imul(h,16777619);}return ((h>>>0)%1000)/1000;};
/** Each NPC's pace on its route: between 0.9 and 1.1 of the scripted speed. */
export const paceOf=(p:CrowdPerson)=>.9+.2*hash01(p.id);
const wrap=(a:number)=>{while(a>Math.PI)a-=2*Math.PI;while(a<-Math.PI)a+=2*Math.PI;return a;};

/**
 * One floor's walkers. `stride` is a full stride (two steps) in interior units; `gap` the closest two NPCs come.
 * step(t) returns every NPC's state at time t (seconds); call it with increasing times.
 */
export function createWalkers(people:readonly CrowdPerson[],stride:number,gap:number){
 const n=people.length,phase=people.map(p=>hash01(p.id)*Math.PI*2),yaw=new Array<number>(n).fill(NaN),walk=new Array<number>(n).fill(0);
 const last=people.map(()=>[NaN,NaN,NaN]);let lastT=NaN;
 const out:WalkState[]=people.map(()=>({x:0,y:0,z:0,yaw:0,strideL:0,strideR:0,bob:0}));
 return {
  step(t:number):WalkState[]{
   const dt=Number.isFinite(lastT)?Math.max(0,Math.min(.25,t-lastT)):0;lastT=t;
   for(let i=0;i<n;i++){
    const p=people[i],q=poseAt(p,t*paceOf(p)+p.phase*.37),[lx,ly,lz]=last[i];
    const dx=Number.isFinite(lx)?q.x-lx:0,dy=Number.isFinite(ly)?q.y-ly:0,dz=Number.isFinite(lz)?q.z-lz:0;last[i]=[q.x,q.y,q.z];
    const ground=Math.hypot(dx,dz),riding=Math.abs(dy)>1e-4,walking=q.moving&&!riding&&p.pose!=='stand';
    // Legs: phase by distance covered; blend toward standing when stopped or riding.
    if(walking)phase[i]+=ground/stride*Math.PI*2;
    walk[i]+=((walking?1:0)-walk[i])*Math.min(1,dt*6);
    const s=Math.sin(phase[i])*walk[i];
    // Heading: ease toward the path's direction (or the movement's, when it differs), never snap.
    const target=ground>1e-5?Math.atan2(dx,dz):q.yaw;
    // Ease round, but never faster than a person turns (about 260 degrees a second), even at a hairpin.
    const turn=Number.isFinite(yaw[i])?wrap(target-yaw[i]):0,ease=turn*Math.min(1,dt*7),cap=dt*4.5;
    yaw[i]=Number.isFinite(yaw[i])?yaw[i]+Math.max(-cap,Math.min(cap,ease)):target;
    const idle=walking?0:Math.sin(t*.9+p.phase)*.04;
    out[i]={x:q.x,y:q.y,z:q.z,yaw:yaw[i]+idle,strideL:Math.max(0,s),strideR:Math.max(0,-s),bob:walking?Math.abs(Math.sin(phase[i]))*.012*walk[i]:0};
   }
   // Spacing: push pairs that are too close apart, half each, on the same floor level.
   for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
    const a=out[i],b=out[j];if(Math.abs(a.y-b.y)>.5)continue;
    const dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz);
    if(d<gap&&d>1e-6){const k=(gap-d)/2/d;a.x-=dx*k;a.z-=dz*k;b.x+=dx*k;b.z+=dz*k;}
    else if(d<=1e-6){a.x-=gap/2;b.x+=gap/2;}
   }
   return out;
  },
 };
}
