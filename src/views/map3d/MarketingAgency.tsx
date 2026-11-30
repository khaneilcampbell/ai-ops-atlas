import {useEffect,useMemo} from 'react';
import type {ThreeEvent} from '@react-three/fiber';
import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {Instanced,type Inst,type Pick,type useGeometries,type useMaterials} from './models';
import {TERRACE_H} from './scene';
import {AGENCY,AGENCY_KEY,agencyDetails,type AgencyPlan} from './marketingAgencyPlan';
import {agencyGeometry,SCREEN_LONG,SCREEN_WEST} from './marketingAgencyGeometry';
import {packNormals} from './packGeometry';

/**
 * The perforated screen: a lattice of diamond openings, densest at the west end and low down,
 * thinning to small scattered points and then plain cream toward the copper sweep. One canvas
 * carries the day look (openings read dark) and a second the night glow through the openings.
 */
export function screenDensity(u:number,v:number){return Math.max(0,Math.min(1,1-(u*.95+v*.3)/.95));}
function screenTextures(){
 const W=2048,H=512,make=(night:boolean)=>{
  const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d')!;
  g.fillStyle=night?'#000':'#efe8dc';g.fillRect(0,0,W,H);
  if(!night){
   // Nov 28 (the Studio's refinement): ivory precast panels, a soft shade within each panel and crisp joints between them.
   for(let x=0;x<W;x+=128)for(let y=0;y<H;y+=128){const k=g.createLinearGradient(x,y,x,y+128);k.addColorStop(0,'rgba(255,255,255,.06)');k.addColorStop(1,'rgba(120,100,80,.07)');g.fillStyle=k;g.fillRect(x,y,128,128);}
   g.fillStyle='rgba(110,92,72,.26)';for(let x=0;x<W;x+=128)g.fillRect(x,0,3,H);for(let y=0;y<H;y+=128)g.fillRect(0,y,W,3);
   const sky=g.createLinearGradient(0,0,0,H);sky.addColorStop(0,'rgba(255,255,255,.18)');sky.addColorStop(1,'rgba(160,130,100,.06)');g.fillStyle=sky;g.fillRect(0,0,W,H);
  }
  const s=22;
  for(let row=0;row*s<H+s;row++)for(let col=0;col*s<W+s;col++){
   const x=col*s+(row%2?s/2:0),y=row*s,u=x/W,f=u<SCREEN_WEST[1]?1:u<SCREEN_LONG[1]?screenDensity((u-SCREEN_LONG[0])/(SCREEN_LONG[1]-SCREEN_LONG[0]),1-y/H):0;
   if(f<.05)continue;
   // A plain panel behind the wordmark.
   if(u>=SCREEN_LONG[0]&&u<SCREEN_LONG[1]){const lx=(u-SCREEN_LONG[0])/(SCREEN_LONG[1]-SCREEN_LONG[0])*AGENCY.length,ly=(1-y/H)*4,wd=AGENCY.word;if(Math.abs(lx-wd.x)<wd.w/2+.12&&Math.abs(ly-wd.y)<wd.h/2+.1)continue;}
   // Consistent perforation (Nov 28): every opening the same size, the screen thinning by leaving openings out, not by
   // shrinking them, as a punched precast panel would.
   // An ordered (2 x 2) thinning keeps the pattern regular as it fades.
   const order=[[.15,.65],[.9,.4]][row%2][col%2];if(order>f)continue;
   const r=s*.17;
   g.fillStyle=night?'rgba(255,210,150,.95)':'rgba(48,40,34,.82)';
   g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
  }
  // Roof and plain areas sample the far right edge, kept clear.
  g.fillStyle=night?'#000':'#e6ded1';g.fillRect(Math.round(W*.94),0,W,H);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;t.flipY=false;
  return t;
 };
 return {map:make(false),glow:make(true)};
}

/** Bronze glass with copper mullions; the night map lights the interior behind it. */
function glassTextures(){
 const make=(night:boolean)=>{
  const c=document.createElement('canvas');c.width=128;c.height=128;const g=c.getContext('2d')!;
  if(night){g.fillStyle='#ffcf96';g.fillRect(0,0,128,128);g.fillStyle='rgba(0,0,0,.55)';for(let y=0;y<128;y+=64)g.fillRect(0,y+54,128,10);g.fillStyle='#000';for(let x=0;x<128;x+=32)g.fillRect(x,0,3,128);}
  else{
   // Deep green-gray glass (Atlas's), a warm-lit lobby showing low behind it, slim bronze mullions and transoms.
   const grad=g.createLinearGradient(0,0,0,128);grad.addColorStop(0,'#7d968c');grad.addColorStop(.55,'#3a504a');grad.addColorStop(1,'#5c4c36');g.fillStyle=grad;g.fillRect(0,0,128,128);
   g.fillStyle='rgba(255,246,230,.2)';g.beginPath();g.moveTo(6,128);g.lineTo(30,0);g.lineTo(46,0);g.lineTo(22,128);g.closePath();g.fill();
   g.fillStyle='#6b4f2e';for(let x=0;x<128;x+=32)g.fillRect(x,0,3,128);for(let y=0;y<128;y+=64)g.fillRect(0,y,128,3);
  }
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(.7,.7);t.anisotropy=4;t.flipY=false;
  return t;
 };
 return {map:make(false),glow:make(true)};
}

/**
 * The Benjaire sign, drawn in the building's own language: a recessed cream panel edged in the
 * same copper as the sweep, the name in spaced serif capitals, a fine rule with the screen's
 * diamond at its centre, and the agency line beneath. The night map lights only the copper.
 */
function letterSpaced(g:CanvasRenderingContext2D,text:string,cx:number,y:number,track:number){
 const widths=[...text].map(ch=>g.measureText(ch).width),total=widths.reduce((a,b)=>a+b,0)+track*(text.length-1);
 let x=cx-total/2;g.textAlign='left';
 [...text].forEach((ch,i)=>{g.fillText(ch,x,y);x+=widths[i]+track;});
}
function wordmark(){
 const make=(night:boolean)=>{
  const W=1024,H=Math.round(1024*AGENCY.word.h/AGENCY.word.w),c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d')!;
  const copper=night?'#ffb980':(()=>{const k=g.createLinearGradient(0,0,0,H);k.addColorStop(0,'#c27a4e');k.addColorStop(.5,'#9a5232');k.addColorStop(1,'#7a3d24');return k;})();
  g.fillStyle=night?'#000':'#ebe3d6';g.fillRect(0,0,W,H);
  if(!night){g.fillStyle='rgba(90,60,40,.10)';g.fillRect(0,0,W,10);g.fillRect(0,0,10,H);}
  g.strokeStyle=copper;g.lineWidth=9;g.strokeRect(14,14,W-28,H-28);g.lineWidth=2;g.strokeRect(32,32,W-64,H-64);
  g.fillStyle=copper;g.textBaseline='middle';
  g.font='400 150px Georgia, "Times New Roman", serif';letterSpaced(g,'BENJAIRE',W/2,H*.43,26);
  const ry=H*.66,d=11;g.fillRect(W*.2,ry-1.5,W*.6,3);
  g.beginPath();g.moveTo(W/2,ry-d*1.4);g.lineTo(W/2+d,ry);g.lineTo(W/2,ry+d*1.4);g.lineTo(W/2-d,ry);g.closePath();g.fillStyle=night?'#000':'#ebe3d6';g.fill();g.strokeStyle=copper;g.lineWidth=3;g.stroke();
  g.fillStyle=copper;g.font='500 40px -apple-system, "Helvetica Neue", Arial, sans-serif';letterSpaced(g,'DIGITAL STUDIO',W/2,H*.81,14);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return t;
 };
 return {map:make(false),glow:make(true)};
}

const noRaycast=()=>null;

/**
 * Benjaire Marketing Agency (exterior, phase 1). Six static meshes, no lights of its own: the
 * screen, copper, glass, pools, wordmark and slot. Night only raises emissive maps.
 */
export function MarketingAgency({plan:a,g,m,pick,night=false,building=true}:{plan?:AgencyPlan;g:ReturnType<typeof useGeometries>;m:ReturnType<typeof useMaterials>;pick:Pick;night?:boolean;
 /** False draws only the raised ground and the pools, for the interior's view out. */
 building?:boolean}){
 // The raised ground: the lot and its causeways, at terrace height in the terrace material.
 const plinth=useMemo(()=>(a?.plinth??[]).map((r):Inst=>({p:[r.x+r.w/2,0,r.z+r.d/2],s:[r.w,TERRACE_H,r.d]})),[a]);
 const details=useMemo(()=>a?agencyDetails(a,TERRACE_H):{solid:[],plants:[],beds:[],flowers:[],lights:[]},[a]);
 // The bollards' lamps: warm, brighter after dark (emissive only; no lights).
 const lamp=useMemo(()=>new THREE.MeshStandardMaterial({color:'#fff1d6',roughness:.5,emissive:'#ffd79a',emissiveIntensity:night?1.2:.25}),[night]);
 useEffect(()=>()=>lamp.dispose(),[lamp]);
 const geo=useMemo(()=>{
  if(!a)return;
  const shell=agencyGeometry(),pools=mergeGeometries(a.pools.map(p=>{const b=new THREE.BoxGeometry(p.w,.04,p.d);b.translate(p.x+p.w/2,TERRACE_H+.005,p.z+p.d/2);return b;}))!;
  for(const k of ['shell','copper','glass'] as const)shell[k].translate(a.x,TERRACE_H,a.z);
  return packNormals({...shell,pools});
 },[a]);
 useEffect(()=>()=>{if(geo){geo.shell.dispose();geo.copper.dispose();geo.glass.dispose();geo.pools.dispose();}},[geo]);
 const mats=useMemo(()=>{
  const screen=screenTextures(),glass=glassTextures(),word=wordmark();
  return {
   textures:[screen.map,screen.glow,glass.map,glass.glow,word.map,word.glow],
   shell:new THREE.MeshStandardMaterial({map:screen.map,emissiveMap:screen.glow,emissive:'#ffc48a',emissiveIntensity:0,roughness:.78,metalness:.02}),
   // Restrained bronze (Atlas's palette) where the copper was: frames, the sweep, the canopy fascia and trims.
   copper:new THREE.MeshStandardMaterial({color:'#8f6a3e',roughness:.34,metalness:.6,emissive:'#ffb870',emissiveIntensity:0,side:THREE.DoubleSide}),
   glass:new THREE.MeshStandardMaterial({map:glass.map,emissiveMap:glass.glow,emissive:'#ffbe7a',emissiveIntensity:.12,roughness:.16,metalness:.35,side:THREE.DoubleSide}),
   pool:new THREE.MeshStandardMaterial({color:'#7cc0d3',roughness:.08,metalness:.12,emissive:'#2f6b80',emissiveIntensity:0}),
   word:new THREE.MeshStandardMaterial({map:word.map,emissiveMap:word.glow,emissive:'#ffb27a',emissiveIntensity:0,roughness:.55,metalness:.15}),
  };
 },[]);
 useEffect(()=>{
  mats.shell.emissiveIntensity=night?.95:0;mats.glass.emissiveIntensity=night?.85:.12;
  mats.copper.emissiveIntensity=night?.12:0;mats.pool.emissiveIntensity=night?.55:0;mats.word.emissiveIntensity=night?.9:0;
 },[mats,night]);
 useEffect(()=>()=>{for(const m of [mats.shell,mats.copper,mats.glass,mats.pool,mats.word])m.dispose();for(const t of mats.textures)t.dispose();},[mats]);
 if(!a||!geo)return null;
 const click={onClick:(e:ThreeEvent<MouseEvent>)=>{e.stopPropagation();pick.click(AGENCY_KEY,e);},onPointerOver:(e:ThreeEvent<PointerEvent>)=>{e.stopPropagation();pick.over(AGENCY_KEY,e);},onPointerOut:()=>pick.out()};
 // Wordmark on the west block's south face, left of the slot.
 const wx=a.x+AGENCY.word.x,wy=TERRACE_H+AGENCY.word.y;
 return <group name="benjaire-marketing-agency">
  <Instanced items={plinth} geometry={g.box} material={m.terrace}/>
  {building&&<>
   <mesh geometry={geo.shell} material={mats.shell} castShadow receiveShadow {...click}/>
   <mesh geometry={geo.copper} material={mats.copper} castShadow {...click}/>
   <mesh geometry={geo.glass} material={mats.glass} {...click}/>
  </>}
  <mesh geometry={geo.pools} material={mats.pool} receiveShadow raycast={noRaycast}/>
  {/* Nov 28: the roof terrace, the forecourt's planting and its bollard lights (agencyDetails). */}
  {building&&<><Instanced items={details.solid} geometry={g.box} material={m.plain} pick={{...pick,keys:details.solid.map(()=>AGENCY_KEY)}}/>
   <Instanced items={details.plants} geometry={g.ball} material={m.plain}/></>}
  <Instanced items={details.beds} geometry={g.box} material={m.plain}/>
  <Instanced items={details.flowers} geometry={g.ball} material={m.plain}/>
  <Instanced items={details.lights} geometry={g.cyl} material={lamp}/>
  {building&&<mesh position={[wx,wy,a.z+AGENCY.depth+.008]} material={mats.word} raycast={noRaycast}><planeGeometry args={[AGENCY.word.w,AGENCY.word.h]}/></mesh>}
 </group>;
}
