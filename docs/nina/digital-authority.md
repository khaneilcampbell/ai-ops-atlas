# Project Digital Authority (step 5)

The permanent initiative behind **LS-007** (Khaneil's professional-brand goal; its wording is private to him), which
Nina (`site-builder`) already owns in the Life Strategy Center. Code: `src/nina/digitalAuthority.ts`.

Nothing new is stored. These are draft rows for the shared goal table (`atlas.goals`, `src/strategy`):
every row is `proposed`, `approvalRequired`, with no baseline, until Khaneil confirms it and sets its target.
Progress comes only from verified measurements, never from a model.

| Code | Objective | Measure | Target |
| --- | --- | --- | --- |
| PDA-001 | Project Digital Authority (quarterly, under LS-007) | milestones | reviewed each quarter |
| PDA-002 | Website reliability | % of 30-minute NINA-001 checks healthy | 99.9% proposed |
| PDA-003 | Engineering quality | % of the site's required checks green on main | 100% proposed |
| PDA-004 | Portfolio completeness | approved case studies | Khaneil sets |
| PDA-005 | Search discoverability | indexed pages, impressions (Search Console) | Khaneil sets; needs Search Console |
| PDA-006 | Professional credibility | open consistency findings (NINA-009) | Khaneil sets |
| PDA-007 | Recruiter engagement | recruiter contacts Khaneil records (no analytics, by decision) | Khaneil sets |
| PDA-008 | Qualified professional inquiries | contact-page inquiries Khaneil marks qualified | Khaneil sets |
| PDA-009 | Career opportunity alignment | % of target-role requirements the site evidences (NINA-005 with Grace) | Khaneil sets |

## Loop

Observe (NINA-001 to 009 measure) → Analyze (compare with the confirmed targets) → Strategize (rank the
backlog) → Execute (draft pull requests on the website repo, never merged by Nina) → Validate (the site's
required checks and the next NINA-001 run) → Learn (a `fix-worked` or `fix-failed` memory, `knowledge.ts`).

## Ranking

`rankScore` is plain arithmetic on seven 1-to-5 scores from the brief: relevance ×3, impact ×3, evidence ×2
add; effort ×1, risk ×2, dependencies ×1, cost ×1 subtract; scaled to 0 to 100. Same inputs, same order.

First backlog, from the Phase 0 audit (`PHASE0_BACKLOG`, best first):

1. Publish the Website Reliability Monitor (merge #628, publish n8n `TabixgdIOwQocr2R`)
2. Add the SEO audit to the site's checks (merge website PR #52)
3. Connect Google Search Console
4. Write a case study for AI Ops Atlas (the projects page does not list it; Khaneil approves the draft)
5. Close or refresh website PR #7
6. Shorten the SOC automation lab description (161 characters)

Run `rankedBacklog()` for the scores. To turn the goals on, Khaneil confirms them in the Life Strategy Center;
loading them into `atlas.goals` is a later step that needs his OK.
