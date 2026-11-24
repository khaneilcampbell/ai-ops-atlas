import * as THREE from 'three';

/**
 * Business Operations HQ curtain wall (Khaneil 2026-11-24, after the reference image). One tile is 4 bays by
 * 4 storeys, matching the UVs build_business_operations_hq.py writes on the `boh_curtain_*` meshes (a bay is
 * 0.5 map units, a storey 0.7). Clear glass you see the interior through (Khaneil asked for clear glass
 * with the interior showing): warm back walls, lit ceilings with downlights, golden desks, plants and people,
 * under a faint aqua tint with a sky reflection and streaks across it; slim bronze mullions with a centre
 * mullion in each bay and a crisp white slab line at every floor.
 * Painted on a canvas because the site's CSP doesn't allow images embedded in a GLB (blob: URLs).
 * The glow map lights a seeded mix of windows and every ceiling line at night.
 */
export function bohCurtainTextures(seed=23){
 const S=256,C=64;
 const make=(lit:boolean)=>{
  const c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d')!;
  let s=seed;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
  g.fillStyle=lit?'#000':'#cfe4df';g.fillRect(0,0,S,S);
  for(let fy=0;fy<4;fy++)for(let bx=0;bx<4;bx++){
   const x=bx*C,y=fy*C;
   if(lit){
    // Ceiling line always on; about two thirds of the offices lit, warm to soft white.
    g.fillStyle='rgba(255,226,168,.9)';g.fillRect(x+3,y,C-5,4);
    if(rnd()<.66){g.fillStyle=`rgba(255,${206+Math.floor(rnd()*36)},${140+Math.floor(rnd()*60)},.85)`;g.fillRect(x+3,y+4,C-5,56);}
    continue;
   }
   // Clear glass: light at the top where it reflects the sky, deeper toward the slab.
   // Interior seen through clear glass: back wall, lit ceiling, desks, chairs, a plant, a person or two.
   const room=g.createLinearGradient(x,y+4,x,y+60);room.addColorStop(0,'#fff0c8');room.addColorStop(.5,'#dcb470');room.addColorStop(1,'#7a5c32');
   g.fillStyle=room;g.fillRect(x,y+4,C,56);
   g.fillStyle='#d9c08e';g.fillRect(x+3,y+20,C-6,2);                                    // back-wall shelf line
   g.fillStyle='#fffaf0';g.fillRect(x,y,C,4);                                           // lit ceiling
   g.fillStyle='#fff3cf';for(const dx of [18,46])g.fillRect(x+dx-4,y+4,8,2);           // light fittings
   g.fillStyle='#c79a4e';g.fillRect(x+7,y+42,21,4);g.fillRect(x+36,y+42,21,4);         // desks
   g.fillStyle='#6d5434';g.fillRect(x+9,y+46,2,10);g.fillRect(x+25,y+46,2,10);g.fillRect(x+38,y+46,2,10);g.fillRect(x+54,y+46,2,10);
   g.fillStyle='#38463f';g.fillRect(x+14,y+36,6,6);g.fillRect(x+44,y+36,6,6);          // monitors
   if((fy+bx)%3===0){g.fillStyle='#5f9a48';g.beginPath();g.arc(x+31,y+42,6,0,Math.PI*2);g.fill();g.fillStyle='#8a6a3c';g.fillRect(x+28,y+47,6,9);}  // plant
   if((fy*5+bx)%4===1){g.fillStyle='#3a3f4a';g.fillRect(x+24,y+30,4,26);g.beginPath();g.arc(x+26,y+27,3,0,Math.PI*2);g.fill();}  // person
   g.fillStyle='rgba(118,188,204,.28)';g.fillRect(x,y,C,60);                            // cool tint of clear glass
   const sky=g.createLinearGradient(x,y,x+C*.6,y+60);sky.addColorStop(0,'rgba(214,238,248,.6)');sky.addColorStop(.35,'rgba(214,238,248,.06)');sky.addColorStop(1,'rgba(232,247,250,0)');
   g.fillStyle=sky;g.fillRect(x,y,C,60);                                                // sky reflection
   g.save();g.beginPath();g.rect(x,y,C,60);g.clip();g.fillStyle='rgba(255,255,255,.22)';
   g.beginPath();g.moveTo(x+8+bx*6,y+60);g.lineTo(x+20+bx*6,y+60);g.lineTo(x+40+bx*6,y);g.lineTo(x+28+bx*6,y);g.fill();g.restore();  // diagonal reflection streak
   g.fillStyle='#8a6a3c';g.fillRect(x,y+60,C,1);                                        // bronze sill
   g.fillStyle='#f4f0e6';g.fillRect(x,y+61,C,3);                                        // white slab line
   g.fillStyle='rgba(92,72,51,.75)';g.fillRect(x+C/2-1,y,2,60);                         // centre mullion
  }
  if(!lit){g.fillStyle='#5c4833';for(let bx=0;bx<4;bx++)g.fillRect(bx*C,0,3,S);}         // bronze mullions
  else{g.fillStyle='#000';for(let bx=0;bx<4;bx++)g.fillRect(bx*C,0,4,S);for(let fy=0;fy<4;fy++)g.fillRect(0,fy*C+60,S,4);}
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;
  // glTF UVs: v grows downward on the canvas, so each cell's top row is the top of its storey.
  t.flipY=false;
  return t;
 };
 return {map:make(false),glow:make(true)};
}
