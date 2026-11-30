import {transportPlan} from './compact-city-plan';
import {test,expect} from '@playwright/test';import {openAtlas,settle,selectBuilding,waitForScene} from './atlas';
test.use({deviceScaleFactor:1});
// The Business District Rail Station opens from the Workflow Automation Hub's connected stops (the
// Financial District is no longer one selectable building, Nov 24).
for(const light of ['day','night'] as const)test(`Compact connected city: ${light}`,async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await openAtlas(page,{light,storage:{powerMode:'saver'}});await waitForScene(page);await settle(page,2);
 await page.screenshot({path:`artifacts/compact-city/after-${light}.png`});
 await selectBuilding(page,'Workflow Automation Hub');await settle(page,2);await page.screenshot({path:`artifacts/compact-city/financial-${light}.png`});
 await page.getByRole('button',{name:'Business District Rail Station →',exact:true}).click();await settle(page,3);await expect(page.getByRole('heading',{name:'Business District Rail Station',exact:true})).toBeVisible();
 await page.screenshot({path:`artifacts/compact-city/financial-station-${light}.png`});
 await page.getByRole('button',{name:'Workflow Automation Hub →',exact:true}).click();await settle(page,2);await expect(page.getByRole('heading',{name:'Workflow Automation Hub',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Back to Product Marketplace',exact:true}).click();await settle(page,2);await page.getByRole('button',{name:'Enter building',exact:true}).click();await settle(page,3);
 const nav=page.getByRole('navigation',{name:'Choose Product Marketplace floor',exact:true});await expect(nav).toBeVisible();await nav.getByRole('button',{name:'Floor 1',exact:true}).click();await settle(page,2);await expect(nav.getByRole('button',{name:'Floor 1',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('button',{name:'Exit Product Marketplace and return to city',exact:true}).click();await settle(page,2);expect(errors).toEqual([]);

});
for(const light of ['day','night'] as const)test(`Final perimeter and local connections: ${light}`,async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await openAtlas(page,{light,storage:{powerMode:'saver'}});await waitForScene(page);await settle(page,2);await page.screenshot({path:`artifacts/compact-city/after-${light}.png`});
 await selectBuilding(page,'Workflow Automation Hub');await settle(page,2);await page.screenshot({path:`artifacts/compact-city/financial-${light}.png`});
 await page.getByRole('button',{name:'Business District Rail Station →',exact:true}).click();await settle(page,2);await page.screenshot({path:`artifacts/compact-city/financial-station-${light}.png`});
 await page.getByRole('button',{name:'Workflow Automation Hub →',exact:true}).click();await settle(page,2);await page.screenshot({path:`artifacts/compact-city/marketplace-connections-${light}.png`});expect(errors).toEqual([]);
});
for(const light of ['day','night'] as const)test(`Overview fit includes the railway: ${light}`,async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await openAtlas(page,{light,storage:{powerMode:'saver'}});await waitForScene(page);await settle(page,2);
 const perimeter=(await transportPlan(page)).rail.loop!.route;
 const projected=await page.evaluate(async(points)=>{const source=await(await fetch('/src/views/map3d/HillsCommunity.tsx')).text(),url=source.match(/from\s*["']([^"']*react-three_fiber[^"']*)["']/)?.[1];if(!url)throw new Error('Renderer import missing');const fiber:typeof import('@react-three/fiber')=await import(url),state=fiber._roots.get(document.querySelector('canvas')!)!.store.getState();return (points as [number,number][]).map(([x,z])=>{const v=state.camera.position.clone().set(x,.7,z).project(state.camera);return [v.x,v.y];});},perimeter);
 expect(Math.max(...projected.map(p=>Math.abs(p[0])))).toBeLessThan(.98);expect(Math.min(...projected.map(p=>p[1]))).toBeGreaterThan(-.92);expect(Math.max(...projected.map(p=>p[1]))).toBeLessThan(.9);
 await page.screenshot({path:`artifacts/compact-city/after-${light}.png`});expect(errors).toEqual([]);
});
