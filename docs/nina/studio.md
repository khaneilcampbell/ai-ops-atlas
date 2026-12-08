# Website Operations Studio (step 9)

Nina's floor inside the **Projects & Portfolio Studio**, the building she already works in. Nothing on the
map moves or grows: the tower's outside is unchanged. The studio is a fit-out of a shared floor, the first
of Floors 2, 3, 1 that has no desks (Floor 2 today). Code: `src/nina/studio.ts` (stations, floor, state),
drawn by `WebsiteStudio` in `src/views/office/OfficeScene.tsx`.

**Nina's private office (Dec 4, Khaneil: "make it like a corporate office just for her").** The floor is
one corporate office modelled in Blender through Higgsfield 3D Jutsu (free hosted scene, project "Atlas:
Nina Petrova private office"): a fluted walnut media wall with five screens over a stone-topped credenza,
her executive desk with twin monitors facing it, a meeting nook, bookshelves, a lounge along a glass partition,
a glass front wall on the lobby side with a pair of framed glass doors facing the lift, and plants. Source `assets/nina-office/build_nina_office.py`, model `public/models/nina-office/office.glb`
(226 KB, one mesh per material: 19 draws, fewer than the five separate desks it replaces). Atlas draws each
station live on one media-wall screen; `src/nina/officeLayout.ts` mirrors the script's screen positions and
`officeLayout.test.ts` fails if the script, the model and Atlas drift. The stations are Nina's own systems,
not teammates: her colleagues keep their desks on Floor 4.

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
