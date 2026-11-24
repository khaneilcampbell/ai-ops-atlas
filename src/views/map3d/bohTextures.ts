import * as THREE from 'three';
import { OFFICE_COLORS as O } from '../office/palette';

/**
 * Business Operations HQ curtain wall, after Khaneil's reference sheet. One tile is 4 bays by 4 storeys; the
 * build script's UVs run round each rounded perimeter, so a bay is about 1.0 map unit and a storey 0.7: tall
 * floor-to-ceiling panes. Deep green glass with warm, golden-lit offices behind it (a bright ceiling light line,
 * an amber back wall, and the Atlas office furniture in its shared palette: oak desks, dark screens and chairs,
 * a green rug, an agent at a desk now and then), a soft sky reflection, thin bronze mullions with a gold edge,
 * and a crisp white slab line at every floor.
 * Painted on a canvas because the site's CSP doesn't allow images embedded in a GLB (blob: URLs).
 * The glow map lights a seeded mix of windows and every ceiling line, faintly by day and fully at night.
 */
export function bohCurtainTextures(seed=23){
 const S=256,C=64;
 const make=(lit:boolean)=>{
  // Drawn at 2x (512 px a tile, 128 px a bay) for crisp panes up close; the drawing below stays in 256-px units.
  const c=document.createElement('canvas');c.width=c.height=S*2;const g=c.getContext('2d')!;g.scale(2,2);
  let s=seed;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
  g.fillStyle=lit?'#000':'#0f4a3b';g.fillRect(0,0,S,S);
  for(let fy=0;fy<4;fy++)for(let bx=0;bx<4;bx++){
   const x=bx*C,y=fy*C;
   if(lit){
    g.fillStyle='rgba(255,230,170,.95)';g.fillRect(x+3,y+3,C-5,4);                     // ceiling light line
    if(rnd()<.7){g.fillStyle=`rgba(255,${196+Math.floor(rnd()*40)},${120+Math.floor(rnd()*50)},.8)`;g.fillRect(x+3,y+7,C-5,52);}
    continue;
   }
   // Warm lit office behind the glass.
   const room=g.createLinearGradient(x,y+3,x,y+60);room.addColorStop(0,'#f4d79a');room.addColorStop(.45,'#c79a5a');room.addColorStop(1,'#6e5232');
   g.fillStyle=room;g.fillRect(x,y+3,C,57);
   g.fillStyle='#fff3cf';g.fillRect(x,y+3,C,3);                                         // ceiling light line
   g.fillStyle=O.rug;g.fillRect(x+4,y+55,C-8,5);
   g.fillStyle=O.oak;g.fillRect(x+7,y+43,21,4);g.fillRect(x+36,y+43,21,4);             // oak desks
   g.fillStyle=O.dark;g.fillRect(x+13,y+36,8,7);g.fillRect(x+43,y+36,8,7);             // screens
   g.fillStyle=O.chair;g.fillRect(x+12,y+48,9,8);g.fillRect(x+42,y+48,9,8);            // chairs
   if((fy+bx)%3===0){g.fillStyle='#4f8a3c';g.beginPath();g.arc(x+31,y+42,6,0,Math.PI*2);g.fill();}  // plant
   if((fy*5+bx)%4===1){g.fillStyle=O.skin[(fy+bx)%4];g.beginPath();g.arc(x+17,y+42,3,0,Math.PI*2);g.fill();g.fillStyle=O.trim;g.fillRect(x+14,y+45,6,4);}  // agent at a desk
   // Deep green glass over it, a sky reflection from the top-left and a faint diagonal streak.
   g.fillStyle='rgba(26,116,90,.5)';g.fillRect(x,y,C,61);                             // emerald tint, lighter so the lit rooms read (concept pass)
   const sky=g.createLinearGradient(x,y,x+C*.7,y+61);sky.addColorStop(0,'rgba(190,232,222,.34)');sky.addColorStop(.4,'rgba(190,232,222,.04)');sky.addColorStop(1,'rgba(190,232,222,0)');
   g.fillStyle=sky;g.fillRect(x,y,C,61);
   g.save();g.beginPath();g.rect(x,y,C,61);g.clip();g.fillStyle='rgba(255,255,255,.1)';
   g.beginPath();g.moveTo(x+10+bx*6,y+61);g.lineTo(x+18+bx*6,y+61);g.lineTo(x+36+bx*6,y);g.lineTo(x+28+bx*6,y);g.fill();g.restore();
   g.fillStyle='#f4f0e6';g.fillRect(x,y+61,C,3);                                        // white slab line
  }
  if(!lit){g.fillStyle='#4a3a28';for(let bx=0;bx<4;bx++)g.fillRect(bx*C,0,3,S);g.fillStyle='#c9a45a';for(let bx=0;bx<4;bx++)g.fillRect(bx*C+3,0,1,S);}  // bronze mullions, gold edge
  else{g.fillStyle='#000';for(let bx=0;bx<4;bx++)g.fillRect(bx*C,0,4,S);for(let fy=0;fy<4;fy++)g.fillRect(0,fy*C+61,S,3);}
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;
  // glTF UVs: v grows downward on the canvas, so each cell's top row is the top of its storey.
  t.flipY=false;
  return t;
 };
 return {map:make(false),glow:make(true)};
}
