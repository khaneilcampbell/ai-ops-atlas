import * as THREE from 'three';

/**
 * Business Operations HQ curtain wall (luxury pass, Khaneil 2026-11-24). One tile is 4 bays by 4 storeys,
 * matching the UVs build_business_operations_hq.py writes on the `boh_curtain_*` meshes (a bay is 0.5 map
 * units, a storey 0.7). Clear aqua glass with a soft sky reflection, slim bronze mullions with a centre
 * mullion in each bay, a champagne spandrel at every floor slab and a pale lit ceiling with downlights.
 * Painted on a canvas because the site's CSP doesn't allow images embedded in a GLB (blob: URLs).
 * The glow map lights a seeded mix of windows and every ceiling line at night.
 */
export function bohCurtainTextures(seed=23){
 const S=256,C=64;
 const make=(lit:boolean)=>{
  const c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d')!;
  let s=seed;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
  g.fillStyle=lit?'#000':'#2f6a62';g.fillRect(0,0,S,S);
  for(let fy=0;fy<4;fy++)for(let bx=0;bx<4;bx++){
   const x=bx*C,y=fy*C;
   if(lit){
    // Ceiling line always on; about two thirds of the offices lit, warm to soft white.
    g.fillStyle='rgba(255,226,168,.9)';g.fillRect(x+4,y+1,C-6,6);
    if(rnd()<.66){g.fillStyle=`rgba(255,${206+Math.floor(rnd()*36)},${140+Math.floor(rnd()*60)},.85)`;g.fillRect(x+4,y+7,C-6,50);}
    continue;
   }
   // Clear glass: light at the top where it reflects the sky, deeper toward the slab.
   const grad=g.createLinearGradient(x,y+7,x+C*.4,y+57);grad.addColorStop(0,'#e3f4f2');grad.addColorStop(.5,'#a9d8d2');grad.addColorStop(1,'#6aa9a1');
   g.fillStyle=grad;g.fillRect(x,y+7,C,50);
   g.fillStyle='rgba(255,255,255,.28)';g.fillRect(x+10+bx*7,y+7,9,50);                 // reflection streak
   g.fillStyle='rgba(255,255,255,.14)';g.fillRect(x+22+bx*7,y+7,4,50);
   g.fillStyle='rgba(60,84,80,.16)';g.fillRect(x+6,y+44,C-12,13);                      // furniture behind the glass
   g.fillStyle='#eef3ee';g.fillRect(x,y,C,7);                                           // lit ceiling
   g.fillStyle='#ffd98f';for(const dx of [18,46])g.fillRect(x+dx-2,y+2,4,3);           // downlights
   g.fillStyle='#4a3a29';g.fillRect(x,y+57,C,1);                                        // bronze sill
   g.fillStyle='#d8cbab';g.fillRect(x,y+58,C,6);                                        // champagne spandrel
   g.fillStyle='rgba(74,58,41,.5)';g.fillRect(x+C/2-1,y+7,2,50);                        // centre mullion
  }
  if(!lit){g.fillStyle='#5a4632';for(let bx=0;bx<4;bx++)g.fillRect(bx*C,0,4,S);}         // bronze mullions
  else{g.fillStyle='#000';for(let bx=0;bx<4;bx++)g.fillRect(bx*C,0,4,S);for(let fy=0;fy<4;fy++)g.fillRect(0,fy*C+57,S,7);}
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;
  // glTF UVs: v grows downward on the canvas, so each cell's top row is the top of its storey.
  t.flipY=false;
  return t;
 };
 return {map:make(false),glow:make(true)};
}
