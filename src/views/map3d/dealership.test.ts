import {financialDimensions} from './financialArchitecture';
import {FINANCIAL} from './financialPlan';
import {it,expect} from 'vitest';
import {catalog} from '../../catalog';
import {layoutMap,type GroupBy} from '../mapLayout';
import {buildScene} from './scene';
import {pathClear} from './roads';
import {DEALERSHIP as d,SHOWROOM_FRONT,dealershipShowroom,planDealership} from './dealershipPlan';
for(const group of ['none','district','status','tag'] as GroupBy[])it(`places and connects the dealership safely in ${group} grouping`,()=>{
 const s=buildScene(layoutMap(catalog,[],group)),a=s.dealership!,f=s.financial!;
 expect(a).toBeDefined();
 // Khaneil, 2026-10-31: BMW sits on the waterfront parcel right of the Financial District.
 expect(a.lot.x).toBeCloseTo(f.x+f.w);expect(a.lot.z).toBeCloseTo(f.z);expect(a.lot.d).toBeCloseTo(Math.max(f.d,FINANCIAL.promenadeZ+.45));
 expect(a.x).toBeGreaterThanOrEqual(a.lot.x);expect(a.x+a.w).toBeLessThanOrEqual(a.lot.x+a.lot.w);expect(a.z).toBeGreaterThanOrEqual(a.lot.z);expect(a.z+a.d).toBeLessThanOrEqual(a.lot.z+a.lot.d);
 for(const r of s.land)if(r!==a.lot)expect(a.lot.x<r.x+r.w-1e-6&&a.lot.x+a.lot.w>r.x+1e-6&&a.lot.z<r.z+r.d-1e-6&&a.lot.z+a.lot.d>r.z+1e-6,`lot overlaps ${JSON.stringify(r)}`).toBe(false);
 // The aisle continues the district street and the promenade continues its sidewalk.
 expect(a.road[0]).toEqual(f.street[0]);expect(a.walk[0]).toEqual(f.sidewalk[f.sidewalk.length-1]);
 expect(a.service[0]).toEqual(f.road[0]);expect(a.service[a.service.length-1]).toEqual(a.drive[0]);
 const roads=s.carBridges.flatMap(b=>b.roads).flat();expect(roads).toContainEqual(a.service[0]);
 const boxes=[...s.towers,...s.kiosks].map(b=>({x:b.x,z:b.z,w:b.size,d:b.size}));
 const towers=f.buildings.map(b=>({x:f.x+b.x,z:f.z+b.z,w:financialDimensions(b.id).w,d:financialDimensions(b.id).d}));
 expect(pathClear(a.road,towers,.3)).toBe(true);expect(pathClear(a.walk,towers,.3)).toBe(true);
 expect(pathClear(a.road,boxes,.3)).toBe(true);expect(pathClear(a.walk,boxes,.3)).toBe(true);
 expect(a.cars.filter(v=>v.kind==='coupe')).toHaveLength(2);expect(a.cars.filter(v=>v.kind==='suv')).toHaveLength(2);
 for(const car of a.cars){expect(Math.abs(car.x-a.x-d.walkX)).toBeGreaterThan(d.walkWidth/2+.35);expect(car.z-.7).toBeGreaterThan(a.z+3.7);expect(car.z+.7).toBeLessThan(a.z+d.aisleZ-.7);}
 for(let i=0;i<a.cars.length;i++)for(const b of a.cars.slice(i+1))expect(Math.abs(a.cars[i].x-b.x)).toBeGreaterThan(1.2);
 expect(a.road[a.road.length-1],'vehicle bridge joins the parking aisle').toEqual(a.drive[0]);
 expect(a.walk[a.walk.length-1],'footbridge joins the promenade').toEqual(a.promenade[0]);
 expect(a.promenade[a.promenade.length-1]).toEqual([a.x+5,a.z+3.7]);
 expect(s.freight,'no freight road runs past the display lot').toBeUndefined();
});
it('does not create disconnected dealership land without the Financial District street',()=>{expect(planDealership({})).toBeUndefined();expect(planDealership({financial:{x:0,z:0,w:10,d:10,road:[],street:[],sidewalk:[]}})).toBeUndefined();});
it('fits evenly spaced upper galleries below the roof',async()=>{
 const {dealershipUpperFloors}=await import('./dealershipPlan');
 const floors=dealershipUpperFloors();expect(d.floorCount).toBe(4);expect(floors).toHaveLength(3);
 for(let i=0;i<floors.length;i++){expect(floors[i]-(floors[i-1]??0)).toBeCloseTo(d.mezzanineY);expect(floors[i]+.9).toBeLessThan(d.height-.1);}
 expect(d.height).toBeCloseTo(3.05+2*d.mezzanineY);
});
for(const group of ['none','district','status','tag'] as GroupBy[])it(`scales BMW with the Financial District towers in ${group} grouping`,()=>{
 // Khaneil, 2026-10-31: the showroom takes the district's tower footprint and stays within its skyline.
 const s=buildScene(layoutMap(catalog,[],group)),a=s.dealership!,r=a.showroom,f=s.financial!,dims=f.buildings.map(b=>financialDimensions(b.id));
 expect(r.w).toBeCloseTo(Math.max(...dims.map(x=>x.width)));expect(r.d).toBeCloseTo(Math.max(...dims.map(x=>x.depth)));
 const lowest=Math.min(...f.buildings.map(b=>b.height));
 expect(r.height).toBeLessThanOrEqual(lowest);expect(r.height).toBeGreaterThan(lowest-d.mezzanineY);
 expect(r.floors).toBe(Math.round(r.height/d.mezzanineY));
 // Same front line and door as before; the showroom stays on its block and clear of the display bays.
 expect(r.cz+r.d/2).toBeCloseTo(SHOWROOM_FRONT);expect(r.cx-r.w/2).toBeGreaterThan(0);expect(r.cx+r.w/2+.5).toBeLessThan(a.w);
 for(const car of a.cars)expect(car.z-.7).toBeGreaterThan(a.z+SHOWROOM_FRONT);
 // The service drive ends at the side garage door.
 expect(a.drive[a.drive.length-1]).toEqual([a.x+r.cx+r.w/2+.06,a.z+r.cz]);
});
it('keeps the original showroom without a district to scale from',()=>{
 const r=dealershipShowroom();expect([r.w,r.d,r.height,r.floors]).toEqual([d.showroomWidth,d.showroomDepth,d.height,d.floorCount]);
});
