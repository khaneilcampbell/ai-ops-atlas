import {describe,expect,it} from 'vitest';
import {catalog} from '../../catalog';
import {layoutMap} from '../mapLayout';
import {buildScene,HQ_STOREY} from './scene';
import {headquartersEnvelope} from './financialPlan';
import {PORTFOLIO_SITE,planPortfolioSite,portfolioSiteReach,portfolioSiteTop} from './portfolioSitePlan';
import {towerRing} from './roads';
import {TRANSPORT} from './transportScale';

const scene=buildScene(layoutMap(catalog));
const tower=scene.towers.find(t=>t.projectId===PORTFOLIO_SITE.projectId)!;
const plan=planPortfolioSite();

describe('Portfolio Site',()=>{
 it('is a ground floor plus eight floors of a believable height, a third under the Operations Center',()=>{
  // Nov 29: six storeys of about 3 m against the agent figure (HQ_STOREY) in the height eight 2.4 m ones made.
  expect(PORTFOLIO_SITE.floors).toBe(6);
  expect(plan.lines).toHaveLength(PORTFOLIO_SITE.floors+1);
  expect(PORTFOLIO_SITE.storey).toBeGreaterThan(HQ_STOREY*.95);
  expect(PORTFOLIO_SITE.storey).toBeLessThan(HQ_STOREY*1.15);
  const hub=scene.towers.find(t=>t.projectId==='intelligence-hub')!.customHeight!,top=planPortfolioSite(tower.customHeight).top;
  expect(top).toBeLessThan(hub*.8);
  expect(top).toBeGreaterThan(hub*.55);
  expect(plan.top).toBeCloseTo(portfolioSiteTop());
  expect(plan.top).toBeGreaterThan(plan.roof);
 });

 it('keeps the matched-height façade valid without adding floors',()=>{
  const matched=planPortfolioSite(tower.customHeight);
  expect(matched.lines).toHaveLength(PORTFOLIO_SITE.floors+1);
  expect(matched.roof).toBeGreaterThan(plan.roof);
  for(const box of matched.boxes)expect(box.y1).toBeGreaterThan(box.y0);
 });

 it('aligns both brown wall tops with the lower roof edge',()=>{
  for(const roof of [plan.roof,tower.customHeight!]){
   const walls=planPortfolioSite(roof).boxes.filter(box=>box.kind==='slats'&&box.y0===PORTFOLIO_SITE.ground-PORTFOLIO_SITE.slab);
   expect(walls).toHaveLength(2);
   for(const wall of walls)expect(wall.y1).toBeCloseTo(roof);
  }
 });

 it('does not move the Financial District reference height',()=>{
  expect(headquartersEnvelope(scene.towers)).toBeCloseTo(scene.financial!.referenceHeight);
 });

 it('keeps its footprint inside the ring road',()=>{
  const reach=portfolioSiteReach(plan);
  expect(reach).toBeLessThanOrEqual(.53);
  const ring=towerRing({x:0,z:0,size:tower.size},(tower.size/.92)*1.25+1)!;
  expect(reach*tower.size).toBeLessThan(ring.x1-TRANSPORT.cityWidth/2);
 });

 it('has a balcony and a framed window on every floor, and lit glass all round',()=>{
  const glass=plan.panels.filter(p=>p.kind==='glass');
  // Front left, front middle, two side bays and the back, every floor.
  expect(glass).toHaveLength(PORTFOLIO_SITE.floors*5);
  const rails=plan.boxes.filter(b=>b.kind==='rail');
  expect(rails).toHaveLength(PORTFOLIO_SITE.floors*3);
  for(const b of plan.boxes){expect(b.x1).toBeGreaterThan(b.x0);expect(b.y1).toBeGreaterThan(b.y0);expect(b.z1).toBeGreaterThan(b.z0);}
 });

 it('zigzags the middle frames every two floors',()=>{
  const centres=plan.panels.filter(p=>p.kind==='glass'&&p.face==='front'&&Math.abs(p.x-PORTFOLIO_SITE.middle.x)<.05).map(p=>p.x);
  expect(centres).toHaveLength(PORTFOLIO_SITE.floors);
  expect(centres[0]).toBeCloseTo(centres[1]);
  expect(centres[2]).not.toBeCloseTo(centres[1]);
 });

 it('stays a light building: a few hundred instanced parts, a handful of round shapes',()=>{
  expect(plan.boxes.length).toBeLessThan(220);
  expect(plan.plants.filter(p=>p.kind==='tree').length).toBeLessThanOrEqual(2);
  expect(plan.plants.filter(p=>p.kind==='shrub').length).toBeLessThan(60);
 });
});

describe('Portfolio Site brown cladding',()=>{
 it('tops both full-height cladding faces (left side and back) at one height, the roof',()=>{
  const p=planPortfolioSite(),faces=p.boxes.filter(b=>b.kind==='slats'&&b.y1-b.y0>p.roof*.5);
  expect(faces.length).toBeGreaterThanOrEqual(2);
  expect(new Set(faces.map(b=>b.y1.toFixed(4))).size).toBe(1);
  expect(faces[0].y1).toBeCloseTo(p.roof,6);
 });
});
