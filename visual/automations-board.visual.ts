import {test, expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {openAtlas,goTo,settle} from './atlas';
// Automations opens on the Board (2026-11-24): every automation under the agent who runs it, with
// what needs Khaneil first. BEFORE=1 shoots the old Directory on main for the pull request.
test.use({deviceScaleFactor:1});
const out=process.env.SHOTS_DIR??'artifacts/automations-board';
for(const width of [1512,390]) test(`Automations board ${width}`,async({page})=>{
 test.setTimeout(120_000);
 await page.setViewportSize({width,height:width<600?844:982});
 await openAtlas(page);
 mkdirSync(out,{recursive:true});
 await goTo(page,'Automations');await settle(page,1);
 if(process.env.BEFORE){await page.screenshot({path:`${out}/before-${width}.png`,fullPage:true});return;}
 await expect(page.getByRole('tab',{name:'Board'})).toHaveAttribute('aria-selected','true');
 // Lane order follows what needs Khaneil, so it shifts as agents change: check the open lanes, not one name.
 await expect(page.locator('.board-lane').first().locator('.board-card').first()).toBeVisible();
 await expect(page.getByRole('region',{name:/^Automations run by /})).not.toHaveCount(0);
 // What needs Khaneil changes as drafts are published (the Task Writer, then Price Watch on 2026-12-04),
 // so check the panel shows the failing run from the test data and no longer asks to publish Price Watch.
 const needs=page.getByRole('complementary',{name:'Needs you'});
 await expect(needs).toContainText('Build and Test failed');
 await expect(needs).not.toContainText('Publish Tech Accessories Price Watch');
 await page.screenshot({path:`${out}/after-${width}.png`,fullPage:true});
 await page.locator('.board-lane').first().evaluate(e=>e.scrollIntoView({block:'start'}));await settle(page,1);
 await page.screenshot({path:`${out}/lanes-${width}.png`});
 const drafts=page.getByRole('button',{name:/^Drafts ·/});
 if(await drafts.count()){await drafts.click();await settle(page,1);await page.screenshot({path:`${out}/drafts-${width}.png`});}
 expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
