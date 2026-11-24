import * as THREE from 'three';

/**
 * Business Operations HQ curtain wall (Khaneil 2026-11-24, after the reference image). One tile is 4 bays by
 * 4 storeys, matching the UVs build_business_operations_hq.py writes on the `boh_curtain_*` meshes (a bay is
 * 0.5 map units, a storey 0.7). Emerald glass you can see into: warm lit ceilings with downlights, golden
 * desks and plants behind the glass, a sky reflection at the top, slim dark green mullions with a centre
 * mullion in each bay and a crisp white slab line at every floor.
 * Painted on a canvas because the site's CSP doesn't allow images embedded in a GLB (blob: URLs).
 * The glow map lights a seeded mix of windows and every ceiling line at night.
 */
export function bohCurtainTextures(seed=23){
 const S=256,C=64;
 const make=(lit:boolean)=>{
  const c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d')!;
  let s=seed;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
  g.fillStyle=lit?'#000':'#1f5c4c';g.fillRect(0,0,S,S);
  for(let fy=0;fy<4;fy++)for(let bx=0;bx<4;bx++){
   const x=bx*C,y=fy*C;
   if(lit){
    // Ceiling line always on; about two thirds of the offices lit, warm to soft white.
    g.fillStyle='rgba(255,226,168,.9)';g.fillRect(x+3,y,C-5,4);
    if(rnd()<.66){g.fillStyle=`rgba(255,${206+Math.floor(rnd()*36)},${140+Math.floor(rnd()*60)},.85)`;g.fillRect(x+3,y+4,C-5,56);}
    continue;
   }
   // Clear glass: light at the top where it reflects the sky, deeper toward the slab.
   // Room seen through the glass: warm back wall, lit ceiling, golden desks, a plant, emerald tint over all.
   const room=g.createLinearGradient(x,y+7,x,y+57);room.addColorStop(0,'#f0cf86');room.addColorStop(.5,'#a88748');room.addColorStop(1,'#5a4a2a');
   g.fillStyle=room;g.fillRect(x,y+4,C,56);
   g.fillStyle='#f6e2b0';g.fillRect(x,y,C,4);                                           // lit ceiling
   g.fillStyle='#fff3cf';for(const dx of [18,46])g.fillRect(x+dx-3,y+1,6,2);           // downlights
   g.fillStyle='#f2c66e';g.fillRect(x+8,y+42,20,5);g.fillRect(x+36,y+42,20,5);         // desks
   g.fillStyle='#5b4526';g.fillRect(x+10,y+47,3,9);g.fillRect(x+25,y+47,3,9);g.fillRect(x+38,y+47,3,9);g.fillRect(x+53,y+47,3,9);
   if((fy+bx)%3===0){g.fillStyle='#4f8a3c';g.beginPath();g.arc(x+32,y+40,6,0,Math.PI*2);g.fill();}  // plant
   g.fillStyle='rgba(20,118,88,.72)';g.fillRect(x,y,C,60);                              // emerald glass tint
   const sky=g.createLinearGradient(x,y,x+C*.5,y+57);sky.addColorStop(0,'rgba(210,240,232,.45)');sky.addColorStop(.5,'rgba(210,240,232,.05)');sky.addColorStop(1,'rgba(210,240,232,0)');
   g.fillStyle=sky;g.fillRect(x,y,C,60);                                                // sky reflection
   g.fillStyle='rgba(255,255,255,.16)';g.fillRect(x+10+bx*7,y,7,60);                   // reflection streak
   g.fillStyle='#c9a45a';g.fillRect(x,y+60,C,1);                                        // gold sill
   g.fillStyle='#f1ece2';g.fillRect(x,y+61,C,3);                                        // white slab line
   g.fillStyle='rgba(22,59,49,.7)';g.fillRect(x+C/2-1,y,2,60);                          // centre mullion
  }
  if(!lit){g.fillStyle='#163b31';for(let bx=0;bx<4;bx++)g.fillRect(bx*C,0,3,S);}         // dark green mullions
  else{g.fillStyle='#000';for(let bx=0;bx<4;bx++)g.fillRect(bx*C,0,4,S);for(let fy=0;fy<4;fy++)g.fillRect(0,fy*C+60,S,4);}
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;
  // glTF UVs: v grows downward on the canvas, so each cell's top row is the top of its storey.
  t.flipY=false;
  return t;
 };
 return {map:make(false),glow:make(true)};
}
