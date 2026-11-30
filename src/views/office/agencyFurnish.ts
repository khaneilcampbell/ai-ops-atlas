import {hallSeats} from './agencyCrowdPlan';
import type {AgencyRoom} from './agencyInteriorPlan';
import {agencySeat} from './agencyWorkplaces';

/**
 * The Agency's furniture and seated figures, room by room (moved from AgencyInterior.tsx on Nov 29 so the map's Inside
 * cutaway draws the very same pieces). Interior units; boxes centred on p with size s.
 */
export type Item={p:[number,number,number];s:[number,number,number];c:string;r?:number};
const COPPER='#a2552f',OAK='#c7a27a',INK='#2b2a28',LINEN='#e9e2d4';
export const GOLD='#d9a441';
/** A seated agent: chair, body, head and, where the room has no table, a desk with a monitor. */
export function seatedFigure(room:AgencyRoom):Item[]{
 const s=agencySeat(room),out:Item[]=[];
 const at=(dx:number,dz:number):[number,number]=>[s.x+Math.cos(s.yaw)*dx+Math.sin(s.yaw)*dz,s.z-Math.sin(s.yaw)*dx+Math.cos(s.yaw)*dz];
 if(s.desk){out.push({p:[s.desk.x,.37,s.desk.z],s:[s.desk.w,.74,s.desk.d],c:LINEN},{p:[s.desk.x,.95,s.desk.z-.2],s:[.7,.42,.05],c:INK});}
 const [bx,bz]=at(0,.08);
 out.push({p:[s.x,.24,s.z],s:[.5,.48,.5],c:'#56636b',r:s.yaw},{p:[bx,.78,bz],s:[.42,.6,.28],c:GOLD,r:s.yaw},{p:[bx,1.22,bz],s:[.24,.26,.24],c:'#e3c39d',r:s.yaw});
 return out;
}

export /** Furniture for one room, by kind. Pieces are boxes centred on p with size s. */
function furnish(room:AgencyRoom):{items:Item[]}{
 const items:Item[]=[];const {x,z,w,d}=room,cx=x+w/2,cz=z+d/2;
 const box=(px:number,py:number,pz:number,sx:number,sy:number,sz:number,c:string,r=0)=>items.push({p:[px,py+sy/2,pz],s:[sx,sy,sz],c,r});
 const grid=(nx:number,nz:number,pad:number,fn:(px:number,pz:number,i:number)=>void)=>{let i=0;for(let a=0;a<nx;a++)for(let b=0;b<nz;b++)fn(x+pad+(w-2*pad)*(nx===1?.5:a/(nx-1)),z+pad+(d-2*pad)*(nz===1?.5:b/(nz-1)),i++);};
 // Room floor finish, a hair above the slab.
 const floorTone:{[k in AgencyRoom['kind']]:string}={reception:'#d9c3a5',lounge:'#e2d6c3',cafe:'#c9ab86',shop:'#ded4c4',studio:'#d1d1cc',desk:'#ddd3c2',meeting:'#d6c7b0',gallery:'#ece6db',archive:'#cdb593',lab:'#d9d4c9',hall:'#7d4b36','green-room':'#d7c8b1',services:'#d2cdc3'};
 box(cx,0,cz,w-.1,.03,d-.1,floorTone[room.kind]);
 switch(room.kind){
  case 'reception':break;
  case 'lounge':grid(3,2,1.6,(px,pz,i)=>{box(px,0,pz,1.9,.42,.8,i%2?'#b9a88d':'#8c6a52');box(px,0,pz+.9,.8,.32,.5,OAK);});break;
  case 'cafe':box(x+.6,0,cz,1,1.05,d-1.6,COPPER);box(x+.6,1.05,cz,1.15,.06,d-1.4,LINEN);grid(3,3,1.7,(px,pz)=>{if(px<x+2.4)return;box(px,0,pz,.9,.72,.9,OAK);box(px-.65,0,pz,.4,.45,.4,INK);box(px+.65,0,pz,.4,.45,.4,INK);});break;
  case 'shop':for(const px of [x+.5,x+w-.5])box(px,0,cz,.6,2.1,d-1,OAK);grid(2,2,2.2,(px,pz)=>{box(px,0,pz,1.6,.85,1,LINEN);box(px,.85,pz,.5,.25,.35,COPPER);});break;
  case 'studio':box(x+.5,0,cz,.2,2.8,d-1.6,'#f4f2ee');box(x+1.3,0,cz,1.6,.04,d-1.6,'#f4f2ee');for(const dz of [-1.6,1.6]){box(x+4.2,0,cz+dz,.08,1.9,.08,INK);box(x+4.2,1.9,cz+dz,.5,.4,.35,'#e9e4da');}box(x+w-1.4,0,cz,1.2,.75,2.4,OAK);box(x+w-1.4,.75,cz,.06,.5,.9,INK);break;
  case 'desk':grid(2,3,1.4,(px,pz)=>{box(px,0,pz,2,.74,.9,LINEN);box(px,.74,pz-.25,.7,.42,.05,INK);box(px,0,pz+.75,.5,.48,.5,'#56636b');});break;
  case 'meeting':box(cx,0,cz,Math.min(w-2,4.2),.76,1.4,OAK);for(let k=-2;k<=2;k++)for(const s of [-1,1])box(cx+k*.8,0,cz+s*1.05,.45,.5,.45,INK);box(cx,.9,z+.25,2.6,1.5,.08,'#26303a');break;
  case 'gallery':{const art=['#b8552e','#2f4a3a','#d9a441','#3f5f86','#8c3b52','#e7d9c3'];for(let k=0;k<5;k++){const px=x+1+(w-2)*k/4;box(px,0,z+.25,1.6,2.6,.12,'#f6f2ea');box(px,.9,z+.33,1.2,1.2,.04,art[k%art.length]);}grid(3,1,2,(px,pz,i)=>{box(px,0,pz+.6,.8,1,.8,'#f6f2ea');box(px,1,pz+.6,.45,.55,.45,art[(i+2)%art.length]);});break;}
  case 'archive':for(let k=0;k<4;k++)box(x+1+k*((w-2)/3),0,z+d*.35,.5,2.2,d*.45,OAK);box(cx,0,z+d-1.4,3,.75,1.1,LINEN);break;
  case 'lab':box(cx,.9,z+.25,w-2,1.8,.08,'#1f2a36');box(cx,1.1,z+.3,w-2.6,1.3,.02,'#3f8a87');grid(2,2,1.8,(px,pz)=>{box(px,0,pz,2,.74,.9,LINEN);box(px,.74,pz-.25,.7,.42,.05,INK);});break;
  case 'hall':{
   // Stage and screen on the north wall; seats face it, split by a centre aisle and a cross aisle
   // in line with the slot doorway, so the atrium stair and the door both lead straight in.
   box(cx,0,z+1.7,w-1.2,.5,2.8,'#5a3426');box(cx,.5,z+.3,w-2,3.1,.12,'#1f2a36');box(cx,1,z+.37,w-3,2.3,.04,'#d9a441');
   for(const [px,pz] of hallSeats(room)){box(px,0,pz,.52,.48,.52,Math.round(pz)%2?'#8c3b2e':'#a2452f');box(px,.48,pz+.22,.52,.45,.1,'#7a3326');}
   break;}
  case 'green-room':box(cx,0,z+1,w-1.6,.95,.7,OAK);grid(2,3,1.6,(px,pz)=>{if(pz<z+2.5)return;box(px,0,pz,1.8,.42,.8,'#b9a88d');});break;
  case 'services':for(let k=0;k<6;k++)box(x+.6+k*.75,0,z+.3,.7,2,.5,'#9aa0a3');break;
 }
 return {items};
}

