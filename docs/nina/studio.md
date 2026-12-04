# Website Operations Studio (step 9)

Nina's floor inside the **Projects & Portfolio Studio**, the building she already works in. Nothing on the
map moves or grows: the tower's outside is unchanged. The studio is a fit-out of a shared floor, the first
of Floors 2, 3, 1 that has no desks (Floor 2 today). Code: `src/nina/studio.ts` (stations, floor, state),
drawn by `WebsiteStudio` in `src/views/office/OfficeScene.tsx`.

| Station | Capability | Dashboard rows it shows |
| --- | --- | --- |
| Reliability console | Site checks and the 30-minute reliability monitor (NINA-001) | Website status, Response, Certificate, the monitor |
| Engineering bench | Build, links, accessibility, page quality and workflow checks | Site CI, Site Checks, Site audit, Workflow Lint, Last deploy |
| Security desk | Security policy check and CodeQL | Security Check, CodeQL |
| Search desk | Search Console once connected; no analytics by decision | Search impressions, Visitors |
| Digital Authority board | Objectives and the ranked backlog | Objectives, Top of the backlog |

Each screen shows the worst row behind it, with its source and age: Healthy (something live, nothing
wrong), Needs attention (stale or a warning), Failing, Draft (awaiting Khaneil), or Not measured. The
screens change only when the work behind them does. No station has a control.

Inside and outside together: the building panel names the studio and its stations from the same list
(`WebsiteStudioInside` in `src/components/NinaDashboard.tsx`), and the office's floor line and wall display
name it on its floor. No exterior feature changed, so no exterior counterpart was needed.
