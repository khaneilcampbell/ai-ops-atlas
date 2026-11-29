import {test,expect} from '@playwright/test';import {mkdirSync} from 'node:fs';import {openAtlas,settle,waitForScene,selectBuilding} from './atlas';
/** Module lists inside building panels (Khaneil, 2026-11-10). Each list opens the whole map, about two
 * minutes on the CI runner, so the lists run from two spec files (module-lists-1/-2) that CI can put in
 * different shards. */
const out=process.env.SHOT_DIR??'artifacts/module-panel';
// Buildings by their current map names (Nov 29). The Financial District is no longer one selectable
// building; its towers are grouped into the Business Operations Center, which shows their modules.
// Model Intelligence Lab is grouped into AI Engineering Center and the Observability Center is the
// airport control tower, reached from the airport panel.
export const LISTS:[string,string,string,string[]?][]=[['inventory','Atlas Command Center','Module inventory'],['dependencies','Projects & Portfolio Studio','Project dependencies'],['workflow-map','Workflow Automation Hub','Workflow map'],['n8n-runs','Workflow Automation Hub','Live n8n runs'],['datasets','Atlas Command Center','Dataset inventory'],['security-incidents','Security & Infrastructure Center','Security incidents'],['security-alerts','Security & Infrastructure Center','Security alerts'],['hosting','Security & Infrastructure Center','Hosting inventory'],['deploys','Security & Infrastructure Center','Deployment overview'],['spend-caps','Business Operations Center','Spend against caps'],['infra-incidents','Security & Infrastructure Center','Infrastructure incidents'],['site-traffic','Product & Growth Studio','Site traffic'],['research-briefs','Product & Growth Studio','Product research briefs'],['publishing-pipeline','Product Marketplace','Publishing pipeline'],['model-inventory','AI Engineering Center','Model inventory'],['model-cost','AI Engineering Center','Cost per model'],['signals','Atlas Airport','Connected signals',['Atlas Airport Control Tower']],['docs','Atlas Command Center','Document inventory'],['assignments','Business Operations Center','Automation assignments'],['kpis','Business Operations Center','Operational KPIs']];
export function moduleListTests(lists:typeof LISTS){
for(const [file,name,list,via=[]] of lists)test(`Module list: ${list}`,async({page})=>{
 test.setTimeout(300_000);mkdirSync(out,{recursive:true});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await openAtlas(page,{light:'day'});await waitForScene(page);await settle(page,2);
 await selectBuilding(page,name);await settle(page,2);
 for(const stop of via){await page.getByRole('button',{name:`${stop} →`,exact:true}).click();await settle(page,2);}
 const details=page.getByRole('group',{name:list});await details.locator('summary').click();await details.scrollIntoViewIfNeeded();await settle(page,1);
 await page.screenshot({path:`${out}/list-${file}.png`});
 expect(errors).toEqual([]);
});
}
