import * as THREE from 'three';

/**
 * Atlas Stadium's roof sheeting: dark grey-blue standing seams running across the short span, eave to eave, with a
 * faint lighter ridge on each seam and a slight variation between sheets. Drawn on a canvas: no
 * images, no downloads, no animation.
 */
export function stadiumRoofTexture(seed=7){
 let s=seed;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
 const c=document.createElement('canvas');c.width=128;c.height=128;const g=c.getContext('2d')!;
 // Nov 29 (shared Atlas style): warm stone-gray standing-seam sheets with champagne seams (was dark blue-gray).
 g.fillStyle='#a39d90';g.fillRect(0,0,128,128);
 const sheets=8,step=128/sheets;
 for(let k=0;k<sheets;k++){
  g.fillStyle=`rgba(${rnd()<.5?'185,178,163':'150,143,128'},${.25+rnd()*.3})`;g.fillRect(k*step,0,step,128);
  g.fillStyle='rgba(184,151,95,.7)';g.fillRect(k*step,0,1.5,128);
  g.fillStyle='rgba(61,44,30,.35)';g.fillRect(k*step+1.5,0,1,128);
 }
 const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t;
}
