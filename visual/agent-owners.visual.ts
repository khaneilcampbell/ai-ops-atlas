import {test, expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {openAtlas,goTo,settle} from './atlas';
// Agents with the automations they own nested underneath. Since 2026-11-13 every automation has an
// owning agent, so Automations shows no orphan note.
test.use({deviceScaleFactor:1});
for(const width of [1512,390]) test(`Agents own their automations ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});
 await openAtlas(page,{storage:{'registry-prefs-agents':{view:'all'},'registry-prefs-automations':{sub:'directory',board:true}}}); // flat list; Essential roles is the default since 2026-11-17
 mkdirSync('docs/agent-owners',{recursive:true});
 await goTo(page,'Agents');
 // Agent Organization 2.0 (#594, 2026-12-01) gave agents new titles and moved Merge Flow from the
 // Production Operations Specialist to the Repository Intelligence Specialist.
 const nested=page.getByRole('list',{name:'Automations run by Repository Intelligence Specialist'});
 await expect(nested.getByRole('button')).toHaveCount(1);
 await expect(page.getByRole('list',{name:'Automations run by Production Operations Specialist'})).toHaveCount(0);
 await expect(page.getByRole('list',{name:'Automations run by Engineering Quality Reviewer'}).getByRole('button')).toHaveCount(2);
 await expect(page.getByRole('list',{name:'Automations run by Client Relations Specialist'}).getByRole('button')).toHaveCount(6);
 await expect(page.getByRole('list',{name:'Automations run by Business Operations Director'}).getByRole('button')).toHaveCount(6); // 6 since the Stripe sales feed was published (2026-11-16)
 await expect(page.getByRole('list',{name:'Automations run by Personal Website Engineer'}).getByRole('button')).toHaveCount(13); // 13 with Nina's workflows already on main; 3 since the Career Execution Agent moved under the Career Studio Lead (#546)
 // Daniel runs Hana's release chat and Tomás's readiness handoff since 2026-12-06.
 await expect(page.getByRole('list',{name:'Automations run by Engineering Director'}).getByRole('button',{name:/(Production Readiness Handoff|Atlas Release Chat)/})).toHaveCount(2);
 await page.locator('.reg-row[data-id="atlas-release-manager"]').scrollIntoViewIfNeeded();await settle(page,1);
 await page.locator('.reg-row[data-id="atlas-release-manager"]').evaluate(e=>e.scrollIntoView({block:'start'}));
 await page.screenshot({path:`docs/agent-owners/agents-${width}.png`});
 await page.locator('.reg-row[data-id="benjaire-inquiry-manager"]').evaluate(e=>e.scrollIntoView({block:'start'}));await settle(page,1);
 await page.screenshot({path:`docs/agent-owners/new-owner-${width}.png`});
 await goTo(page,'Automations');
 await expect(page.locator('.orphan-note')).toHaveCount(0);
 await page.locator('.reg-row[data-id="site-ci"]').evaluate(e=>e.scrollIntoView({block:'start'}));await settle(page,1);
 await page.screenshot({path:`docs/agent-owners/automations-${width}.png`});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
