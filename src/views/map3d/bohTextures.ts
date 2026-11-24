import * as THREE from 'three';
import { BOH_FINISH } from './bohFinish';

/**
 * Business Operations Center curtain wall. One tile is 4 bays by 4 storeys; the build script's UVs run round each
 * rounded perimeter, so a bay is about 1.0 map unit and a storey 0.7: tall floor-to-ceiling panes. A premium
 * unitized curtain wall (Nov 24): low-E glass with a subtle green-gray tint, sky reflections running across the
 * tile, restrained interior visibility, and slim dark-bronze mullions and stack joints. The champagne-bronze fins
 * are real 3D blades (bohWindowFrames.ts).
 * Painted on a canvas because the site's CSP doesn't allow images embedded in a GLB (blob: URLs).
 * The glow map lights a seeded mix of windows and every ceiling line, faintly by day and fully at night.
 */
export function bohCurtainTextures(seed=23){
 const S=256,C=64;
 const make=(lit:boolean)=>{
  // Drawn at 2x (512 px a tile, 128 px a bay) for crisp panes up close; the drawing below stays in 256-px units.
  const c=document.createElement('canvas');c.width=c.height=S*2;const g=c.getContext('2d')!;g.scale(2,2);
  let s=seed;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
  g.fillStyle=lit?'#000':BOH_FINISH.glass;g.fillRect(0,0,S,S);
  for(let fy=0;fy<4;fy++)for(let bx=0;bx<4;bx++){
   const x=bx*C,y=fy*C;
   if(lit){
    g.fillStyle='rgba(255,230,170,.95)';g.fillRect(x+3,y+3,C-5,4);                     // ceiling light line
    if(rnd()<.7){g.fillStyle=`rgba(255,${196+Math.floor(rnd()*40)},${120+Math.floor(rnd()*50)},.8)`;g.fillRect(x+3,y+7,C-5,52);}
    continue;
   }
   // Nov 24 (Khaneil: "premium unitized curtain-wall system"): floor-to-ceiling low-E glass with a subtle
   // green-gray tint. Restrained interior: a soft ceiling line and a dim room band, mostly reflection. The sky
   // reflection is brighter at the top of each pane and a cloud band and a diagonal sheen run across the tile,
   // so the glass reads continuous round the rounded corners rather than pane by pane.
   const glass=g.createLinearGradient(x,y,x,y+C);glass.addColorStop(0,'#c6d4ce');glass.addColorStop(.5,BOH_FINISH.glass);glass.addColorStop(1,'#82968f');
   g.fillStyle=glass;g.fillRect(x,y,C,C);
   g.fillStyle='rgba(250,240,214,.32)';g.fillRect(x,y+3,C,2);                             // ceiling light, faint through the coating
   g.fillStyle='rgba(70,62,48,.16)';g.fillRect(x,y+30,C,22);                              // the room, dim
   g.fillStyle='rgba(176,150,104,.14)';g.fillRect(x+5,y+42,C-10,3);                       // a desk edge, barely
  }
  if(!lit){
   // Reflections across the whole tile (continuous over the bays): a soft cloud band and a diagonal sheen.
   const band=g.createLinearGradient(0,0,0,S);band.addColorStop(0,'rgba(232,240,240,.28)');band.addColorStop(.3,'rgba(232,240,240,.06)');band.addColorStop(.55,'rgba(232,240,240,.18)');band.addColorStop(.8,'rgba(232,240,240,.03)');band.addColorStop(1,'rgba(232,240,240,.12)');
   g.fillStyle=band;g.fillRect(0,0,S,S);
   g.save();g.globalAlpha=.12;g.fillStyle='#ffffff';g.beginPath();g.moveTo(40,S);g.lineTo(90,S);g.lineTo(200,0);g.lineTo(150,0);g.fill();g.restore();
   g.fillStyle=BOH_FINISH.mullion;
   for(let bx=0;bx<4;bx++){g.fillRect(bx*C,0,2,S);g.fillRect(bx*C+C/2,0,1,S);}             // slim dark-bronze mullions, and the unit joint mid-bay
   for(let fy=0;fy<4;fy++)g.fillRect(0,fy*C+C-2,S,2);                                       // slim stack joint at every floor
  }
  else{g.fillStyle='#000';for(let bx=0;bx<4;bx++){g.fillRect(bx*C,0,2,S);g.fillRect(bx*C+C/2,0,1,S);}for(let fy=0;fy<4;fy++)g.fillRect(0,fy*C+C-2,S,2);}
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;
  // glTF UVs: v grows downward on the canvas, so each cell's top row is the top of its storey.
  t.flipY=false;
  return t;
 };
 return {map:make(false),glow:make(true)};
}
