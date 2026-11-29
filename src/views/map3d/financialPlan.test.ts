import {financialDimensions} from './financialArchitecture';
import {CITY_SCALE} from './cityScale';
import {describe,expect,it} from 'vitest';
import {catalog} from '../../catalog';
import {layoutMap,type GroupBy} from '../mapLayout';
import {buildScene,TERRACE_H} from './scene';
import {towerTop} from './models';
import {FINANCIAL as F,FINANCIAL_BUILDINGS,STREET_SHIFT,financialPark} from './financialPlan';
import {distanceToRoad} from './highway';
import {airportFootprint} from './airport';
import {pathClear} from './roads';
for(const grouping of ['none','district','status','tag'] as GroupBy[])it(`plans ten clear connected high-rises in ${grouping} grouping`,()=>{
 const scene=buildScene(layoutMap(catalog,[],grouping)),f=scene.financial!;expect(f).toBeDefined();expect(f.buildings).toHaveLength(10);
 expect(f.buildings.find(b=>b.id==='budget')!.height).toBeCloseTo(f.referenceHeight*1.08*CITY_SCALE.financial.height);
 for(const r of scene.land.filter(r=>(r.x!==f.x||r.z!==f.z)&&r!==scene.land.find(l=>l.x===f.circa?.x&&l.z===f.circa?.z)))expect(f.x<r.x+r.w&&f.x+f.w>r.x&&f.z<r.z+r.d&&f.z+f.d>r.z).toBe(false);
 // At the map's scale (2026-11-09) every tower still clears the plain headquarters, and the district's
 // tallest towers clear every headquarters, landmarks included.
 const tallest=Math.max(...scene.towers.filter(t=>t.customHeight===undefined).map(t=>towerTop(t)-TERRACE_H));
 expect(Math.max(...f.buildings.filter(b=>b.id!=='circa').map(b=>b.height))).toBeGreaterThan(Math.max(...scene.towers.map(t=>towerTop(t)-TERRACE_H)));
 const boxes=f.buildings.map(b=>({x:f.x+b.x,z:f.z+b.z,w:financialDimensions(b.id).w,d:financialDimensions(b.id).d}));
 for(let i=0;i<f.buildings.length;i++){const b=f.buildings[i];expect(b.height).toBeGreaterThan(tallest);expect(b.approach.at(-1)).toEqual([f.x+b.x,f.z+F.northWalkZ]);expect(pathClear(b.approach,boxes.filter((_,j)=>i!==j),.3)).toBe(true);if(b.id==='circa')continue;expect(b.x-F.towerWidth/2).toBeGreaterThan(0);expect(b.x+F.towerWidth/2).toBeLessThan(f.w);}
 // Original tower offsets stay fixed within the translated district; the expansion stays airport-ward.
 for(const b of f.buildings.slice(0,5)){const original=FINANCIAL_BUILDINGS.find(v=>v.id===b.id)!;expect(f.x+b.x).toBeCloseTo(f.originalX+original.x);}
 expect(f.x).toBeLessThan(f.originalX);
 const airportEdge=airportFootprint(scene.airport!).x;
 expect(Math.abs(f.x+12-airportEdge)).toBeLessThan(Math.abs(f.originalX+10-airportEdge));
 const park={x:f.x+f.park.x+f.park.w/2,z:f.z+f.park.z+f.park.d/2,w:f.park.w,d:f.park.d};
 for(const b of boxes)expect(Math.abs(b.x-park.x)<(b.w+park.w)/2&&Math.abs(b.z-park.z)<(b.d+park.d)/2).toBe(false);
 for(const path of f.park.paths){expect(pathClear(path,f.park.pools.map(q=>({x:q.x+q.w/2,z:q.z+q.d/2,w:q.w+.3,d:q.d+.3})),.25)).toBe(true);}
 expect(f.park.paths[0][0][1]).toBe(F.northWalkZ);
 for(const p of [...f.park.trees,...f.park.benches,...f.park.lights]){for(const path of f.park.paths)expect(distanceToRoad([p[0],p[1]],path)).toBeGreaterThan((f.park.trees as readonly unknown[]).includes(p)?F.parkTreeRadius+.3:.35);}
 for(const p of f.perimeterTrees){const world:[number,number]=[f.x+p[0],f.z+p[1]];for(const b of f.buildings)expect(distanceToRoad(world,b.approach)).toBeGreaterThanOrEqual(F.perimeterTreeRadius+.35);expect(pathClear([world,[world[0]+.001,world[1]]],boxes,F.perimeterTreeRadius+.09)).toBe(true);}
 const apron=airportFootprint(scene.airport!);expect(f.x<apron.x+apron.w&&f.x+f.w>apron.x&&f.z<apron.z+apron.d&&f.z+f.d>apron.z).toBe(false);
 expect(scene.freight).toBeUndefined();
 expect(pathClear(f.road,boxes,.3)).toBe(true);expect(pathClear(f.walk,boxes,.3)).toBe(true);
 expect(distanceToRoad(f.road.at(-1)!,f.street)).toBeLessThan(.001);expect(distanceToRoad(f.walk.at(-1)!,f.sidewalk)).toBeLessThan(.001);
 expect(scene.transportConnections.some(a=>a.id==='financial-district'&&a.road.length>1)).toBe(true);
});

describe('Financial Park central green',()=>{
 it('is the station arrival garden: forecourt, promenade, twin reflecting pools, pergolas, groves, planting off the paths',()=>{
  const p=financialPark();
  expect(p.pools.length).toBe(2);
  // The promenade runs straight from the station frontage to the district walk, between the pools, and carries the ramp walk.
  const prom=p.plazas.find(q=>q.d>5)!;
  expect(prom.z+prom.d).toBeGreaterThanOrEqual(p.z+p.d);expect(prom.x).toBeLessThan(21.8-.25);expect(prom.x+prom.w).toBeGreaterThan(21.8+.25);
  const [west,east]=[...p.pools].sort((a,b)=>a.x-b.x);
  expect(west.x+west.w).toBeLessThanOrEqual(prom.x);expect(east.x).toBeGreaterThanOrEqual(prom.x+prom.w);
  expect(p.pergolas.length).toBe(2);expect(p.trees.length).toBeGreaterThanOrEqual(4);
  // Nothing of the garden reaches under the station's frontage.
  for(const [,z]of [...p.trees,...p.lights,...p.benches])expect(z).toBeGreaterThan(4.5);
  for(const g of p.pergolas)for(const t of [g.a0,g.a1]){const x=g.x+Math.cos(t)*(g.r+g.depth/2),z=g.z+Math.sin(t)*g.r;expect(x).toBeLessThan(p.x+p.w+.1);expect(x).toBeGreaterThan(p.x);expect(z).toBeGreaterThan(5.5);}
  for(const [x,z,r]of p.shrubs)for(const path of p.paths)expect(distanceToRoad([x,z],path)).toBeGreaterThan(r+.2);
  for(const b of p.beds)for(const path of p.paths)expect(distanceToRoad([b.x+b.w/2,b.z+b.d/2],path)).toBeGreaterThan(b.w/2+.2);
  for(const [x,z]of p.benches)for(const path of p.paths)expect(distanceToRoad([x,z],path)).toBeGreaterThan(.35);
 });
});

describe('front street moved toward Product & Growth Studio (Nov 25)',()=>{
 it('keeps the ground continuous at street level from the sidewalk to the Studio, with no sunken strip',()=>{
  const s=buildScene(layoutMap(catalog,[],'district')),f=s.financial!,lot=s.agency!.plinth[0],raised=s.raisedLand??[];
  // The street, north walk and south sidewalk all moved STREET_SHIFT south; the sidewalk stays clear of the Studio's lot.
  expect(F.streetZ-12.7).toBeCloseTo(STREET_SHIFT,9);expect(F.promenadeZ-F.streetZ).toBeCloseTo(1.4,9);
  expect(lot.z-(f.z+F.promenadeZ+.33)).toBeGreaterThan(.25);
  // Every point between the district's edge and the Studio's plinth is raised ground (or the district itself).
  for(let x=lot.x+.1;x<Math.min(lot.x+lot.w,f.x+f.w)-.1;x+=.5)for(let z=f.z+f.d-.05;z<lot.z-.02;z+=.1){
   const onDistrict=z<f.z+f.d,onRaised=raised.some(r=>x>=r.x-1e-6&&x<=r.x+r.w+1e-6&&z>=r.z-1e-6&&z<=r.z+r.d+1e-6);
   expect(onDistrict||onRaised,`gap at ${x.toFixed(2)},${z.toFixed(2)}`).toBe(true);
  }
 });
});
