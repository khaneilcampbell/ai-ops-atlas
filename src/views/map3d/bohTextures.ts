import * as THREE from 'three';

/**
 * Business Operations Center curtain wall. One tile is 4 bays by 4 storeys; the build script's UVs run round each
 * rounded perimeter, so a bay is about 1.0 map unit and a storey 0.7: tall floor-to-ceiling panes. Since Nov 24 it
 * matches the atrium front: clear pale-green glass with the rooms only faintly behind it, a soft sky sheen, and a
 * bronze grid (a mullion on every bay line, a slimmer one mid-bay, a transom at every floor).
 * Painted on a canvas because the site's CSP doesn't allow images embedded in a GLB (blob: URLs).
 * The glow map lights a seeded mix of windows and every ceiling line, faintly by day and fully at night.
 */
export function bohCurtainTextures(seed=23){
 const S=256,C=64;
 const make=(lit:boolean)=>{
  // Drawn at 2x (512 px a tile, 128 px a bay) for crisp panes up close; the drawing below stays in 256-px units.
  const c=document.createElement('canvas');c.width=c.height=S*2;const g=c.getContext('2d')!;g.scale(2,2);
  let s=seed;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
  g.fillStyle=lit?'#000':'#c3dfcb';g.fillRect(0,0,S,S);
  for(let fy=0;fy<4;fy++)for(let bx=0;bx<4;bx++){
   const x=bx*C,y=fy*C;
   if(lit){
    g.fillStyle='rgba(255,230,170,.95)';g.fillRect(x+3,y+3,C-5,4);                     // ceiling light line
    if(rnd()<.7){g.fillStyle=`rgba(255,${196+Math.floor(rnd()*40)},${120+Math.floor(rnd()*50)},.8)`;g.fillRect(x+3,y+7,C-5,52);}
    continue;
   }
   // Nov 24 (Khaneil: "change the entire building window design to look like the front windows in the centre"):
   // the atrium front's clear pale-green glass and bronze grid, everywhere. Light mint glass, the room behind it
   // only faintly seen (a ceiling line, a desk row), a soft sky sheen, two panes a bay like the atrium's fins.
   const glass=g.createLinearGradient(x,y,x,y+C);glass.addColorStop(0,'#d9ecdf');glass.addColorStop(.55,'#c3dfcb');glass.addColorStop(1,'#a9cdb4');
   g.fillStyle=glass;g.fillRect(x,y,C,C);
   g.fillStyle='rgba(255,246,214,.55)';g.fillRect(x,y+4,C,2);                            // ceiling light line, through the glass
   g.fillStyle='rgba(120,98,64,.18)';g.fillRect(x+6,y+44,C-12,4);                         // a desk row, faint
   g.fillStyle='rgba(60,90,70,.12)';g.fillRect(x,y+48,C,C-48);                            // the floor's shadow
   const sky=g.createLinearGradient(x,y,x+C*.7,y+C);sky.addColorStop(0,'rgba(255,255,255,.35)');sky.addColorStop(.45,'rgba(255,255,255,.05)');sky.addColorStop(1,'rgba(255,255,255,0)');
   g.fillStyle=sky;g.fillRect(x,y,C,C);
   g.fillStyle='rgba(255,255,255,.18)';g.fillRect(x+C/2+3,y,1,C);                         // glint beside the mid mullion
  }
  if(!lit){
   g.fillStyle='#5b3f26';
   for(let bx=0;bx<4;bx++){g.fillRect(bx*C,0,4,S);g.fillRect(bx*C+C/2-1,0,2,S);}           // bronze mullions: bay lines and a slimmer one mid-bay
   for(let fy=0;fy<4;fy++)g.fillRect(0,fy*C+C-4,S,4);                                       // bronze transom at every floor
  }
  else{g.fillStyle='#000';for(let bx=0;bx<4;bx++){g.fillRect(bx*C,0,4,S);g.fillRect(bx*C+C/2-1,0,2,S);}for(let fy=0;fy<4;fy++)g.fillRect(0,fy*C+C-4,S,4);}
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;
  // glTF UVs: v grows downward on the canvas, so each cell's top row is the top of its storey.
  t.flipY=false;
  return t;
 };
 return {map:make(false),glow:make(true)};
}
