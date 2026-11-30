/**
 * Can an agent get to every desk? (Khaneil, Nov 28: "add elevators and entrances for agents to be able to access all
 * parts of the buildings to work".) A plain check over an interior's own drawn plan, in interior units: each level's
 * floor plates (its slabs, the boxes from 0.3 below the floor up to it), joined where two plates meet along an edge with a
 * doorway-wide stretch free of full-height walls (glass or solid); levels joined by lifts and stairs (points on every
 * level they serve); entered at ground-level entrances (a point on a plate's outer edge, with a doorway-wide gap in the
 * wall there). Every seat must stand on a plate reachable from an entrance.
 */
export type CItem={p:readonly [number,number,number];s:readonly [number,number,number];c?:string};
export interface CLevel{level:number;solid:readonly CItem[];glass:readonly CItem[];seats:readonly {x:number;z:number;room:string}[]}
export interface Vertical{name:string;x:number;z:number;levels:readonly number[]}
export interface Entrance{name:string;x:number;z:number;level?:number}
type Plate={l:number;x0:number;x1:number;z0:number;z1:number;c?:string};
const EPS=.06;
const plates=(L:CLevel):Plate[]=>L.solid.filter(q=>Math.abs(q.s[1]-.3)<1e-6&&Math.abs(q.p[1]+.15)<1e-6)
 .map(q=>({l:L.level,x0:q.p[0]-q.s[0]/2,x1:q.p[0]+q.s[0]/2,z0:q.p[2]-q.s[2]/2,z1:q.p[2]+q.s[2]/2,c:q.c}));
const on=(p:Plate,x:number,z:number,m=EPS)=>x>=p.x0-m&&x<=p.x1+m&&z>=p.z0-m&&z<=p.z1+m;
/** Full-height walls (glass panes or solid boxes) standing across a line: their covered intervals along it. */
function covered(L:CLevel,axis:'x'|'z',at:number,a0:number,a1:number):[number,number][]{
 const out:[number,number][]=[];
 for(const q of [...L.glass,...L.solid]){if(q.s[1]<1.8||q.p[1]-q.s[1]/2>.5)continue;           // only what stands floor to above head height
  const [c,t,u,w]=axis==='x'?[q.p[0],q.s[0],q.p[2],q.s[2]]:[q.p[2],q.s[2],q.p[0],q.s[0]];
  if(t>.45||Math.abs(c-at)>t/2+.08)continue;                                                     // a thin wall on this line
  const lo=Math.max(a0,u-w/2),hi=Math.min(a1,u+w/2);if(hi>lo)out.push([lo,hi]);}
 return out;
}
/** The longest stretch of [a0, a1] free of walls on the line. */
export function freeRun(L:CLevel,axis:'x'|'z',at:number,a0:number,a1:number):number{
 const c=covered(L,axis,at,a0,a1).sort((p,q)=>p[0]-q[0]);let best=0,cur=a0;
 for(const [lo,hi] of c){best=Math.max(best,lo-cur);cur=Math.max(cur,hi);}
 return Math.max(best,a1-cur);
}
export function reachability(levels:readonly CLevel[],verticals:readonly Vertical[],entrances:readonly Entrance[],door=.9){
 const all=levels.flatMap(plates),id=new Map(all.map((p,i)=>[p,i])),adj=all.map(()=>new Set<number>());
 const link=(a:Plate,b:Plate)=>{adj[id.get(a)!].add(id.get(b)!);adj[id.get(b)!].add(id.get(a)!);};
 for(const L of levels){const ps=all.filter(p=>p.l===L.level);
  for(let i=0;i<ps.length;i++)for(let j=i+1;j<ps.length;j++){const a=ps[i],b=ps[j];
   const ox0=Math.max(a.x0,b.x0),ox1=Math.min(a.x1,b.x1),oz0=Math.max(a.z0,b.z0),oz1=Math.min(a.z1,b.z1);
   if(ox1-ox0>EPS&&oz1-oz0>EPS){link(a,b);continue;}                                          // overlapping plates are one floor
   // Touching along a vertical (x) edge or a horizontal (z) edge, with a door's width free of walls on the seam.
   if(Math.abs(ox1-ox0)<=EPS&&oz1-oz0>=door&&freeRun(L,'x',(ox0+ox1)/2,oz0,oz1)>=door)link(a,b);
   else if(Math.abs(oz1-oz0)<=EPS&&ox1-ox0>=door&&freeRun(L,'z',(oz0+oz1)/2,ox0,ox1)>=door)link(a,b);}}
 for(const v of verticals){const at=v.levels.map(l=>all.find(p=>p.l===l&&on(p,v.x,v.z))).filter((p):p is Plate=>!!p);
  for(let i=1;i<at.length;i++)link(at[i-1],at[i]);}
 const seen=new Set<number>(),queue:number[]=[];
 for(const e of entrances){const p=all.find(q=>q.l===(e.level??levels[0].level)&&on(q,e.x,e.z,.3));if(p){seen.add(id.get(p)!);queue.push(id.get(p)!);}}
 while(queue.length){const i=queue.pop()!;for(const j of adj[i])if(!seen.has(j)){seen.add(j);queue.push(j);}}
 const unreachable=levels.flatMap(L=>L.seats.filter(s=>!all.some(p=>p.l===L.level&&on(p,s.x,s.z,.4)&&seen.has(id.get(p)!))).map(s=>({level:L.level,...s})));
 const orphanVerticals=verticals.flatMap(v=>v.levels.filter(l=>!all.some(p=>p.l===l&&on(p,v.x,v.z))).map(l=>`${v.name} @ ${l}`));
 const badEntrances=entrances.filter(e=>!all.some(p=>p.l===(e.level??levels[0].level)&&on(p,e.x,e.z,.3))).map(e=>e.name);
 /** Floor plates no one can get to (the caller decides which may be: open roof terraces, say). */
 const sealed=all.filter((_,i)=>!seen.has(i));
 return {unreachable,orphanVerticals,badEntrances,plates:all.length,reached:seen.size,sealed};
}

/**
 * Cut a doorway `w` wide, centred on (x, z), through every thin full-height wall item standing on that line (a wall
 * along z at this x when `line` is 'x', along x at this z when 'z'): each is split into what lies either side.
 */
export function cutDoor<T extends {p:[number,number,number];s:[number,number,number];r?:number}>(items:T[],line:'x'|'z',x:number,z:number,w:number):T[]{
 const out:T[]=[];
 for(const q of items){
  const [c,t,u,len]=line==='x'?[q.p[0],q.s[0],q.p[2],q.s[2]]:[q.p[2],q.s[2],q.p[0],q.s[0]],at=line==='x'?x:z,mid=line==='x'?z:x;
  if(q.r||q.s[1]<1.8||t>.45||Math.abs(c-at)>t/2+.08||mid<u-len/2||mid>u+len/2){out.push(q);continue;}
  for(const [a,b] of [[u-len/2,mid-w/2],[mid+w/2,u+len/2]] as const)if(b-a>.02){const n=(a+b)/2,l=b-a;
   out.push({...q,p:(line==='x'?[q.p[0],q.p[1],n]:[n,q.p[1],q.p[2]]) as [number,number,number],s:(line==='x'?[q.s[0],q.s[1],l]:[l,q.s[1],q.s[2]]) as [number,number,number]});}
 }
 return out;
}
