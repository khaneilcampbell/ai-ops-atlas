import {test, expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {openAtlas,goTo,settle} from './atlas';
test.use({deviceScaleFactor:1});
for(const width of [1512,390]) test(`Separated agents and automations ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});
 await openAtlas(page,{storage:{'registry-prefs-agents':{classification:'B',view:'all'},'registry-prefs-automations':{sub:'directory',board:true}}});
 await goTo(page,'Agents');
 await expect(page.getByRole('heading',{name:'Agents',exact:true})).toBeVisible();
 await expect(page.locator('.reg-row')).toHaveCount(23); // 23: Hana and Tomás folded into Daniel (2026-12-06); 25: Career Studio Lead joined (#546); 24: Trade Desk and Market Research joined as AI agents (#518)
 await expect(page.locator('.reg-row[data-id="repo-intelligence"]')).toHaveCount(1);
 await expect(page.locator('.reg-row[data-id="github-merge-flow"]')).toHaveCount(0);
 // Tomás (atlas-production-coordinator) and Hana (atlas-release-coordinator) folded into Daniel on 2026-12-06:
 // their handoff and release chat are Daniel's automations now, not agents.
 await expect(page.locator('.reg-row[data-id="atlas-production-coordinator"]')).toHaveCount(0);
 await expect(page.locator('.reg-row[data-id="atlas-release-coordinator"]')).toHaveCount(0);
 await expect(page.locator('.reg-row[data-id="skyline-inquiry-assistant"]')).toHaveCount(0);
 await expect(page.locator('.reg-row[data-id="niche-scout"]')).toHaveCount(0);
 mkdirSync('docs/agent-organization',{recursive:true});
 await page.screenshot({path:`docs/agent-organization/agents-${width}.png`});
 await goTo(page,'Automations');
 await expect(page.getByRole('heading',{name:'Automations',exact:true})).toBeVisible();
 await expect(page.locator('.reg-row')).toHaveCount(70); // 70: Shop Starter Delivery retired, Order Delivery is the one entry for its workflow (AGDC, #679); 71: Business data counts joined (2026-12-07); 70: the Compass evidence chain and Leila's problem validation joined (2026-12-07); 68: the Compass AI Solutions Engineering mission joined (2026-12-07); 67: Priya's weekly outcome check joined (2026-12-07); 66: Grace's daily AI job feed and Priya's budget and credit watch joined (2026-12-06); 64: Hana's release chat and Tomás's readiness handoff became Daniel's automations (2026-12-06), on top of 62 already on main (Nina's workflows, Compass reports and others); 51: Tech Accessories Price Watch joined (#625); 50: Investment Profile Study joined (#594); 49: Atlas System Health Check (#544) and Career Opportunity Studio (#546) joined; 47: Investment Operations and the trading team's three paused automations (#518); 43: Agent Self-Reports (published 2026-11-24, #517) joined; 42: Atlas Engineering and Atlas Quality Assurance (paused, #516) and the Atlas Security Sheet (#510) joined the 39 after #506 and #508
 for(const id of ['github-merge-flow','atlas-ci','benjaire-flow-intake'])await expect(page.locator(`.reg-row[data-id="${id}"]`)).toHaveCount(1);
 await expect(page.locator('.reg-row[data-id="repo-intelligence"]')).toHaveCount(0);
 await page.locator('.reg-row[data-id="github-merge-flow"]').click();await settle(page,1);
 await page.getByRole('tab',{name:'Output',exact:true}).click();
 await expect(page.getByRole('tabpanel')).toBeVisible();
 await page.screenshot({path:`docs/agent-organization/automations-${width}.png`});
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 expect(overflow).toBe(false);
});
