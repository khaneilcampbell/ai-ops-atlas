import {test,expect} from '@playwright/test';
/** The production readiness handoff runs for Daniel (Atlas Release Manager) since 2026-12-06, so it is listed under Automations. */
import {openAtlas,goTo,settle} from './atlas';
for(const phone of [false,true])test(`Coordinator Output remains evidence-based ${phone?'phone':'desktop'}`,async({page})=>{
 await page.setViewportSize(phone?{width:390,height:844}:{width:1200,height:800});
 await openAtlas(page,{storage:{mapMode:'2d','registry-prefs-automations':{sub:'directory'}}});
 await page.route('**/actions/workflows/benjaire-production.yml/runs*',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({total_count:0,workflow_runs:[]})}));
 await page.evaluate(()=>localStorage.removeItem('atlas:repoCache'));await page.reload();await settle(page,3);
 await goTo(page,'Automations'); // one of Daniel's automations since Tomás folded into him (2026-12-06)
 // Only the four busiest owners' lanes start open (Board.tsx OPEN_LANES); open Daniel's if it is folded.
 await expect(page.getByRole('region',{name:/^Automations run by/}).first()).toBeVisible();
 const daniel=page.getByRole('button',{name:/^Daniel Okafor\b/});if(await daniel.count())await daniel.first().click();
 await page.getByRole('button',{name:/^Production Readiness Handoff/}).first().click();await settle(page,2);
 await page.getByRole('tab',{name:'Output',exact:true}).click();
 await expect(page.getByLabel('Latest recorded work')).toContainText('No execution recorded');
 await expect(page.getByLabel('Latest recorded work')).toContainText('GitHub Actions');
 await page.screenshot({path:`artifacts/benjaire-team-output-${phone?'phone':'desktop'}.png`,fullPage:true});
});
