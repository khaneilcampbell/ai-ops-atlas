import {mkdirSync} from "node:fs";
import {expect,test,type Page} from "@playwright/test";
import {openAtlas,selectBuilding,settle,waitForScene} from "./atlas";
/**
 * Atlas Command Center interior. Since Khaneil moved the Command Center into the Library building
 * (2026-11-29), Enter building opens that building's floors: the Command Center lobby and operations floor
 * on the ground floor, the Knowledge Repository and Output Library above. Writes floor views, day and night.
 */
const out=process.env.SHOT_DIR??"artifacts/atlas-hq-interior";
async function enter(page:Page){
 await waitForScene(page);await settle(page,2);
 await selectBuilding(page,"Atlas Command Center");await settle(page,3);
 await page.getByRole("button",{name:"Enter building",exact:true}).click();await page.clock.runFor(1200);await settle(page,4);await waitForScene(page);
 const nav=page.getByRole("navigation",{name:"Choose Atlas Command Center floor"});await expect(nav).toBeVisible();
 return nav;
}
for(const light of ["day","night"] as const)test(`Atlas HQ interior, ${light}`,async({page})=>{
 test.setTimeout(600_000);mkdirSync(out,{recursive:true});
 await openAtlas(page,{light});const nav=await enter(page);
 for(const [label,name] of [["All floors","all"],["Ground","lobby"],["Floor 1","floor1"],["Floor 2","floor2"]] as const){
  await nav.getByRole("button",{name:label,exact:true}).click();await settle(page,4);await waitForScene(page);
  await page.screenshot({path:`${out}/${name}-${light}.png`});
 }
});
test("Atlas HQ interior on a phone",async({page})=>{
 test.setTimeout(600_000);mkdirSync(out,{recursive:true});await page.setViewportSize({width:390,height:844});
 await openAtlas(page,{light:"day"});const nav=await enter(page);
 await page.screenshot({path:`${out}/phone-all.png`});
 await nav.getByRole("button",{name:"Ground",exact:true}).click();await settle(page,4);await waitForScene(page);
 await page.screenshot({path:`${out}/phone-agents.png`});
});
