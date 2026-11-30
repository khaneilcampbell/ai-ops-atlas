import {test,expect} from '@playwright/test';import {mkdirSync} from 'node:fs';import {openAtlas,settle,waitForScene,selectBuilding} from './atlas';
/** Phase 2 building module panels (Khaneil, 2026-11-10): the inspector names the module a building houses. */
const out=process.env.SHOT_DIR??'artifacts/module-panel';
const BUILDINGS:[string,string][]=[['atlas-hq','Atlas Command Center'],['benjaire-hq','Business Operations Center'],['agency','Product & Growth Studio'],['marketplace','Product Marketplace']];
for(const [file,name] of BUILDINGS)test(`Module panel: ${name}`,async({page})=>{
 test.setTimeout(300_000);mkdirSync(out,{recursive:true});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await openAtlas(page,{light:'day'});await waitForScene(page);await settle(page,2);
 await selectBuilding(page,name);await settle(page,2);
 const panel=page.getByRole('complementary',{name:'Inspector'});await expect(panel).toBeVisible();
 await page.screenshot({path:`${out}/${file}-desktop.png`});
 expect(errors).toEqual([]);
});
test('Module panel on a phone: Benjaire HQ',async({page})=>{
 test.setTimeout(300_000);mkdirSync(out,{recursive:true});await page.setViewportSize({width:390,height:844});
 await openAtlas(page,{light:'day'});await waitForScene(page);await settle(page,2);
 await selectBuilding(page,'Business Operations Center');await settle(page,2);
 await page.screenshot({path:`${out}/benjaire-hq-phone.png`});
});
// Buildings reached from another panel (Nov 29 names): the airport's control tower and cargo hangar (its
// Model Intelligence Lab is shown by AI Engineering Center, which it is grouped with), and the Data
// Intelligence Center, which has no nameplate of its own and opens from Atlas Command Center.
for(const [file,host,name,module] of [['operations','Atlas Airport','Atlas Airport Control Tower','Observability'],['cargo','Atlas Airport','Atlas Airport Cargo Hangar','grouped with AI Engineering Center'],['aldren','Atlas Command Center','Data Intelligence Center','Data Intelligence']])test(`Module panel: ${name} (from ${host})`,async({page})=>{
 test.setTimeout(300_000);mkdirSync(out,{recursive:true});
 await openAtlas(page,{light:'day'});await waitForScene(page);await settle(page,2);
 await selectBuilding(page,host);await page.getByRole('button',{name:`${name} →`}).click();await settle(page,2);
 await expect(page.getByRole('complementary',{name:'Inspector'})).toContainText(module);
 await page.screenshot({path:`${out}/${file}-desktop.png`});
});
