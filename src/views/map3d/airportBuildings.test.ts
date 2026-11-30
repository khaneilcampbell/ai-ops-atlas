import {expect,it} from 'vitest';
import {AIRPORT_BUILDINGS as buildings,airportAnimationEnabled} from './airportBuildings';
import {AIRPORT_LAYOUT as l} from './airport';
import {BUILDING_INTERIORS} from '../../catalog/buildings';
it('keeps all four airport buildings on their parcel, clear of each other and the runway',()=>{
 expect(buildings).toHaveLength(4);
 for(const a of buildings)expect(BUILDING_INTERIORS[a.name].rooms).toEqual([...a.rooms]);
 for(const gone of ['maintenance','passenger','logistics','administration'])expect(buildings.some(b=>b.id===gone),gone).toBe(false);
 // Nov 25: the Security & Infrastructure Office (operations) left the airport for the Security & Infrastructure Center's parcel (test below).
 for(const a of buildings.filter(b=>b.id!=='operations')){expect(a.x-a.w/2).toBeGreaterThanOrEqual(l.landX);expect(a.x+a.w/2).toBeLessThan(l.landX+l.landWidth);expect(a.z-a.d/2).toBeGreaterThan(l.landZ);expect(a.z+a.d/2).toBeLessThan(l.landZ+l.landDepth);
 const runwayClear=a.x+a.w/2<l.runwayX-l.runwayWidth/2||a.x-a.w/2>l.runwayX+l.runwayWidth/2||a.z+a.d/2<l.runwayZ-l.runwayLength/2||a.z-a.d/2>l.runwayZ+l.runwayLength/2;expect(runwayClear,a.id).toBe(true);
 for(const b of buildings.filter(b=>b.id!==a.id))expect(Math.abs(a.x-b.x)>(a.w+b.w)/2||Math.abs(a.z-b.z)>(a.d+b.d)/2,`${a.id}/${b.id}`).toBe(true);
 expect(BUILDING_INTERIORS[a.name].rooms).toEqual([...a.rooms]);expect(a.agent.length).toBeGreaterThan(0);
 }
});
it('pauses airport motion for saver, hidden maps, traffic off and reduced motion',()=>{expect(airportAnimationEnabled(true,false,true)).toBe(true);expect(airportAnimationEnabled(false,false,true)).toBe(false);expect(airportAnimationEnabled(true,true,true)).toBe(false);expect(airportAnimationEnabled(true,false,false)).toBe(false)});
it('keeps every front entrance approach outside neighboring buildings',()=>{
 for(const a of buildings){const z=a.z+a.d/2+.8;for(const b of buildings.filter(b=>b.id!==a.id))expect(Math.abs(a.x-b.x)>(.48+b.w)/2||Math.abs(z-b.z)>(1.6+b.d)/2,`${a.id} entrance/${b.id}`).toBe(true)}
});
it('keeps every building clear of the landing runway and the arrivals taxi lane, wing tips included',async()=>{
 const {AIRPORT_LANDING_RUNWAY:r,AIRCRAFT_LAYOUT:p}=await import('./airport');
 expect(r.x+r.width/2+.4).toBeLessThan(l.landX+l.landWidth);
 expect(r.x-p.halfSpan).toBeGreaterThan(l.runwayX+l.runwayWidth/2+p.halfSpan);
 // Both runways run the same length, end to end (Khaneil, 2026-11-13).
 expect([l.runwayZ,l.runwayLength]).toEqual([r.z,r.length]);
 for(const b of buildings){
  expect(b.x+b.w/2<r.x-p.halfSpan,`${b.id} vs landing runway`).toBe(true);
  const laneClear=b.z-b.d/2>r.laneZ+p.halfSpan||b.z+b.d/2<r.laneZ-p.halfSpan||b.x+b.w/2<11.5-p.halfSpan;
  expect(laneClear,`${b.id} vs taxi lane`).toBe(true);
 }
});

it('puts the Security & Infrastructure Office beside the Security & Infrastructure Center on its south parcel (Nov 25)',async()=>{
 const {catalog}=await import('../../catalog');const {layoutMap}=await import('../mapLayout');const {buildScene}=await import('./scene');const {airportPoint}=await import('./airport');
 const s=buildScene(layoutMap(catalog,[],'district')),ops=buildings.find(b=>b.id==='operations')!,[x,z]=airportPoint(s.airport!,ops.x,ops.z);
 const soc=s.towers.find(t=>t.projectId==='soc-lab')!,parcel=s.terraces.find(t=>t.id==='soc-lab')!;
 // On the Center's parcel, beside its tower and clear of it.
 expect(x-ops.w/2).toBeGreaterThan(parcel.x);expect(x+ops.w/2).toBeLessThan(parcel.x+parcel.w);expect(z-ops.d/2).toBeGreaterThan(parcel.z);expect(z+ops.d/2).toBeLessThan(parcel.z+parcel.d);
 expect(Math.abs(x-soc.x)>(ops.w+soc.size)/2+.2||Math.abs(z-soc.z)>(ops.d+soc.size)/2+.2).toBe(true);
 expect(Math.hypot(x-soc.x,z-soc.z)).toBeLessThan(5);
});
