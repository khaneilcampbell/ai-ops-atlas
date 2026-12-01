import {test,expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {openAtlas,settle,waitForScene,selectBuilding} from './atlas';
/**
 * Original building names (docs/building-names.md, Khaneil 2026-11-07): no real company name on a nameplate.
 * NAMES_SHOT_DIR saves before/after screenshots; the name checks always run.
 */
const dir=process.env.NAMES_SHOT_DIR;
// Since Nov 24 the finance towers have no nameplates of their own: the Business Operations Center groups
// them and its panel names each one. The dealership is Ironwood Hall, opened from the Security &
// Infrastructure Center.
const RENAMED=['Financial Operations Tower','Investment Operations Center','Risk & Insurance Center','Client Success Center','Governance & Compliance Center','Team Residence Towers'];
const OLD=['Chase','Robinhood','Navy Federal','Experian','Ritz-Carlton','Wells Fargo','Vanguard','Circa','BMW','OpenAI','Anthropic','GitHub Profile'];
const shot=async(page:import('@playwright/test').Page,name:string)=>{if(dir){mkdirSync(dir,{recursive:true});await page.screenshot({path:`${dir}/${name}.png`});}};
for(const light of ['day','night'] as const)test(`renamed buildings, ${light}`,async({page})=>{
 test.setTimeout(600_000);await page.setViewportSize({width:1512,height:900});
 await openAtlas(page,{light});await waitForScene(page);
 await selectBuilding(page,'Business Operations Center');await settle(page,3);
 const names=[...await page.locator('.m3-plaque').allTextContents(),await page.getByRole('complementary',{name:'Inspector'}).innerText()];
 if(!process.env.NAMES_BEFORE){for(const old of OLD)expect(names.join('|')).not.toContain(old);for(const name of RENAMED)expect(names.join('|')).toContain(name);}
 await shot(page,`financial-${light}`);
 if(process.env.NAMES_BEFORE)await selectBuilding(page,'BMW');
 else{await selectBuilding(page,'Security & Infrastructure Center');await page.getByRole('button',{name:'Ironwood Hall →',exact:true}).click();await settle(page,2);await expect(page.getByRole('complementary',{name:'Inspector'})).toContainText('Ironwood Hall');}
 await shot(page,`dealership-${light}`);
});
test('renamed buildings on a phone',async({page})=>{
 test.setTimeout(600_000);await page.setViewportSize({width:390,height:844});
 await openAtlas(page,{light:'day'});await waitForScene(page);
 await selectBuilding(page,'Business Operations Center');await settle(page,3);await shot(page,'phone-financial');
});
