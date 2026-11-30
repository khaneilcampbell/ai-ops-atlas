import {GALLERIA_FLOORS,GALLERIA_ID,GALLERIA_KEY,GALLERIA_NAME} from "../views/map3d/galleriaPlan";
import {COMMAND_CENTER_PROJECT} from "../views/map3d/commandCenterMove";
import {BOH_FLOORS,BOH_GROUND_FLOOR,BOH_GROUNDS_INFO,BOH_ID,SUPPLIER_HUB_ROOMS,BOH_KEY,BOH_NAME,SUPPLIER_HUB_ID,SUPPLIER_HUB_KEY,SUPPLIER_HUB_NAME} from "../views/map3d/businessHqPlan";
import { AgentMemoryPanel } from "../views/tasks/MemoryPanels";
import { RoutinePanel } from "../views/agents/RoutinePanel";
import { BuildingInside } from "./BuildingInside";
import { BOH_OFFICE_ID } from "../views/office/businessHqInteriorPlan";
import { STATION_OFFICE_ID } from "../views/office/stationInteriorPlan";
import { BUSINESS_STATION_KEY, BUSINESS_STATION_NAME } from "../views/map3d/businessStationPlan";
import { ISC_ID, ISC_KEY, ISC_NAME, ISC_OFFICE_ID } from "../views/map3d/innovationCenterPlan";
import { ISC_LEVEL_NAMES } from "../views/office/innovationInteriorPlan";
import { ISC_WORKFLOW_OBJECTS } from "../views/office/workflowObjectRegistry";
import { AIENG_ID, AIENG_KEY, AIENG_LEVELS, AIENG_NAME, AIENG_OFFICE_ID } from "../views/map3d/aiEngineeringPlan";
import { AutomationPlazaPanel } from "./AutomationPlazaPanel";
import { CommunityCafePanel } from "./CommunityCafePanel";
import { CAFE_KEY, CAFE_NAME } from "../views/map3d/cafePlan";
import { usePlazaSnapshot } from "../plaza/usePlaza";
import { signText } from "../plaza/plazaState";
import {LOOP_STATIONS} from '../views/map3d/perimeterRailPlan';
import {MALL_KEY,MALL_SHOPS} from "../views/map3d/mallPlan";
import {financialBrand,financialInteriorKey} from "../views/map3d/financialBrands";
import {FINANCIAL_BUILDINGS} from "../views/map3d/financialPlan";
import {AGENCY_KEY,AGENCY_NAME} from "../views/map3d/marketingAgencyPlan";
import {CAMPUS_KEY,CAMPUS_NAME} from "../views/map3d/creativeCampusPlan";
import {CAMPUS_OFFICE_ID,CAMPUS_ROOMS} from "../views/office/campusInteriorPlan";
import {DEALERSHIP_KEY} from "../views/map3d/dealershipPlan";
import {buildingDisplayName,buildingOrganization,currentBuildingName,serviceKey} from "../modules/names";
import {STADIUM_KEY,STADIUM_OFFICE_ID} from "../views/map3d/stadiumPlan";
import {YACHT_ID,YACHT_KEY,YACHT_OFFICE_ID} from "../views/map3d/yachtPlan";
import {GOLD_JET_ID,GOLD_JET_KEY,GOLD_JET_NAME,GOLD_JET_OFFICE_ID,GOLD_JET_PASSENGERS} from "../views/map3d/goldJetIds";
import {AGENCY_BUILDING,agencyRoom} from "../views/office/agencyWorkplaces";
import {AIRPORT_BUILDINGS,airportBuilding} from "../views/map3d/airportBuildings";
import {landmarkModuleStatus} from "../modules/lookup";
import {WORKSPACE,hostOf,housedIn} from "../modules/workspace";
import {moduleType} from "../modules/catalog";
import type {Catalog} from "../catalog/types";
import { AgentOutput } from "./AgentOutput";
import { hasIntelligence, IntelligenceTab } from "../views/agents/IntelligenceTab";
import { AgentPresence } from "../views/agents/PresenceEditor";
import { BenjaireFinance } from "./BenjaireFinance";
import { InvestmentOperations } from "./InvestmentOperations";
import { buildingFinance } from "../finance/benjaire";
import { RepositoryNotice } from "./RepositoryNotice";
import {ClaudeReviewHandoff} from "./ClaudeReviewHandoff";
import { orderToolsForWorkflow } from "../views/toolWorkflowLayout";
import { ToolWorkflow } from "./ToolWorkflow";
import { isAiAgent, residentsLabel, servicesOf, SERVICE_PURPOSE } from "../catalog/roles";
import { projectRepositories } from "../catalog/projects";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "./Icon";
import { CopyValue, ExternalLink, HealthBadge, Indicator, LANG_COLORS, StatusPill } from "./bits";
import { verifiedState } from "../lib/derive";
import { buildingRepositories } from "../modules/buildingRepos";
import { activityFeed, attentionItems, ciSuccess, effectiveLastRun, latestPerWorkflow, observedRun, overallHealth, repoData, repoHealth, type Health } from "../lib/derive";
import { frameworkColor } from "../views/mapLayout";
import { formatDate, relative } from "../lib/time";
import { useAtlas } from "../state";
import type { Agent, Project } from "../catalog/types";
import { IntelPanel } from "./IntelPanel";
import { RerunButton } from "./RerunButton";
import { PullRequests } from "./PullRequests";
import { useReducedMotion } from "../lib/motion";
import { webglAvailable } from "../views/map3d/webgl";
import { enterBuilding } from "../views/office/store";
import { AgentOrganizationRows, GroupedAgents, ProjectOrganization } from "./Organization";
import { ModuleSection } from "./ModuleSection";
import { BusinessLink } from "./BusinessLink";
import { BuildingTasks } from "./BuildingTasks";
import { formatDateTime } from "../lib/timezone";

/** Details for the current selection: an overlay on list views, or docked beside the map. */
export function DetailPanel({ docked = false }: { docked?: boolean }) {
  const { selection: picked, select } = useAtlas();

  useEffect(() => {
    // Escape closes the panel, unless it is meant for a text field (clearing the search box).
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !typing(e.target) && select(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [select]);

  if (!picked) return null;
  // Nov 29 (Khaneil): the Library building is Atlas Command Center, so a selection of it (search, an old link) opens the Command Center.
  const selection = picked && picked.kind === "service" && picked.id === GALLERIA_ID ? { kind: "project" as const, id: COMMAND_CENTER_PROJECT } : picked;
  const detail = selection.kind === "agent" ? <AgentDetail key={selection.id} id={selection.id} /> : selection.kind === "service" ? <ServiceDetail key={selection.id} id={selection.id} /> : selection.kind === "project" ? <ProjectDetail key={selection.id} id={selection.id} /> : <RepoDetail key={selection.id} name={selection.id} />;
  const body = selection.kind === "project" || selection.kind === "service" ? <>{detail}{selection.id!==SUPPLIER_HUB_ID&&<PartOf building={`${selection.kind}:${selection.id}`}/>}</> : detail;
  if (docked)
    return (
      <aside className="panel docked" aria-label="Inspector">
        {body}
      </aside>
    );
  return (
    <>
      <div className="scrim" onClick={() => select(null)} />
      <aside className="panel" role="dialog" aria-label="Details">
        {body}
      </aside>
    </>
  );
}

/** The marketplace's current display name, for text that mentions it. */
const marketplaceName=()=>buildingDisplayName(MALL_KEY,"Atlas Marketplace");

/**
 * Panel header. `building` is the stable id of the building the panel shows: its configured
 * display name replaces the map's own name (`title`), and its organization shows under it.
 */
function Head({ eyebrow, title, children, onClose, building, organization }: { eyebrow: string; title: string; children?: React.ReactNode; onClose?:()=>void; building?: string; organization?: string }) {
  const { select } = useAtlas();
  const org = organization ?? (building ? buildingOrganization(building) : undefined);
  return (
    <div className="panel-head">
      <div className="grow">
        <div className="eyebrow">{eyebrow}</div>
        <h2>{building ? buildingDisplayName(building, title) : title}</h2>
        {org && <div className="muted small building-org">Organization · {org}</div>}
        {children}
      </div>
      <button className="icon-btn" onClick={onClose??(() => select(null))} aria-label="Close details" style={{ color: "var(--ink-2)" }}>
        <Icon name="close" />
      </button>
    </div>
  );
}

function EnterBuildingButton({id,label="Enter building"}:{id:string;label?:string}) {
  const {view}=useAtlas();
  const reduced=useReducedMotion();
  return view==="map"&&webglAvailable()?<button className="ghost-btn enter-building" onClick={()=>enterBuilding(id,reduced||id.startsWith("skyline-business:"))}><Icon name="agents" size={15}/> {label}</button>:null;
}

function LinkedRepositories({project}:{project:Project}) {
  const {catalog,repos,select}=useAtlas();
  return <section aria-label="Linked repositories">
    <div className="section-title">Linked repositories</div>
    <ul className="runs">{projectRepositories(project,catalog.agents).map(name=>{
      const snapshot=repoData(repos[name]);
      return <li key={name} style={{flexWrap:"wrap",gap:8}}>
        <span className="grow" style={{minWidth:0,overflowWrap:"anywhere"}}><ExternalLink href={`https://github.com/${name}`}><Icon name="repos" size={14}/> {name}</ExternalLink><span className="muted small" style={{display:"block"}}>{name===project.repository?"Default repository":"Linked resource"}</span></span>
        <HealthBadge health={snapshot?overallHealth(repoHealth(snapshot,catalog.agents.filter(a=>a.projectId===project.id&&a.repository===name).length)):"unknown"}/>
        <button className="text-btn" aria-label={`Inspect repository ${name}`} onClick={()=>select({kind:"repo",id:name})}>Inspect →</button>
      </li>;
    })}</ul>
  </section>;
}

/** Agents the catalog seats in the Benjaire Marketing Agency, with their room names. */
function AgencyAgents(){
  const {catalog,select}=useAtlas();
  const assigned=catalog.agents.filter(a=>a.workplace?.building===AGENCY_BUILDING);
  if(!assigned.length)return null;
  return <section><div className="section-title">Agents & automations</div><ul className="link-list">{assigned.map(a=><li key={a.id}><button className="text-btn" onClick={()=>select({kind:"agent",id:a.id})}>{a.registry?.title??a.name} →</button><span className="muted small">Floor {a.workplace!.floor} · {agencyRoom(a.workplace!.room)?.name??a.workplace!.room} · Configured in n8n, not verified</span></li>)}</ul></section>;
}

/** The airport building's module when it already shows real data; undefined while everything in it is planned. */
/** A landmark's module when it already shows real data; undefined while everything in it is planned. */
function liveLandmarkModule(landmarkId:string){const m=landmarkModuleStatus(landmarkId);return m&&m.availability!=="planned"?m:undefined;}
function airportLiveModule(id:string){return liveLandmarkModule(`airport-building:${id}`);}
function AirportBuildingDetail({id}:{id:string}) {
 const b=airportBuilding(id);
 if(!b)return <Head eyebrow="Airport building" title="Not found"/>;
 const live=airportLiveModule(b.id);
 return <><Head eyebrow={`Atlas Airport · ${live?"Operational workspace":"Prepared workspace"}`} title={b.name} building={serviceKey(`airport-building:${b.id}`)}><span className="chip">{live?`${live.name} · ${live.availability==="available"?"Available":"Partly available"}`:"Planned · No live operations"}</span><EnterBuildingButton id={`skyline-business:${b.name}`}/></Head><div className="panel-body selectable"><ModuleSection/><p>{b.rooms.join(" · ")}</p><dl className="kv"><dt>Owning agent role</dt><dd>{b.agent} · Prepared, not running</dd><dt>Model usage</dt><dd>None. No scheduled tasks or model calls.</dd><dt>Repository / workflow</dt><dd>{live?`Reads ${live.connectors.join(", ")}`:"Not connected"}</dd></dl><div className="section-title">Workspace</div><p>Enter the building to explore its lobby, floor navigation and furnished desks. People and furnishings are visualization only.</p></div></>;
}
function AirportCampusDirectory(){const {select}=useAtlas();return <section><div className="section-title">Airport buildings</div><ul className="link-list">{AIRPORT_BUILDINGS.map(b=><li key={b.id}><button className="text-btn" onClick={()=>select({kind:"service",id:`airport-building:${b.id}`})}>{buildingDisplayName(serviceKey(`airport-building:${b.id}`),b.name)} →</button><span className="muted small">{b.agent} · {airportLiveModule(b.id)?"Live module":"Planned"}</span></li>)}</ul></section>}
function FinancialDirectory(){const {select}=useAtlas();return <section><div className="section-title">Benjaire buildings</div><ul className="link-list">{FINANCIAL_BUILDINGS.map(b=><li key={b.id}><button className="text-btn" onClick={()=>select({kind:"service",id:`financial:${b.id}`})}>{buildingDisplayName(serviceKey(`financial:${b.id}`),b.name)} →</button><span className="muted small">{buildingFinance(serviceKey(`financial:${b.id}`))?.focus??b.role} · Not connected</span></li>)}</ul><button className="text-btn" onClick={()=>select({kind:"service",id:"financial-park"})}>Financial Park →</button><button className="text-btn" onClick={()=>select({kind:"service",id:"financial-station"})}>Financial District Station →</button></section>}
/** The plaza's live status in the panel header, the same words as its sign. */
function PlazaChip(){const s=usePlazaSnapshot();const t=signText(s);return <span className={`chip${t.tone==="attention"?" chip-warn":t.tone==="live"&&s.running.length?" chip-good":""}`}>{t.status}</span>;}
/**
 * Business District Rail Station (Khaneil, 2026-11-25): the Financial District stop, upgraded in place into a two-level
 * station joined to Business Operations Center by an enclosed bridge (businessStationPlan.ts).
 */
function BusinessStationAbout(){
 const {select}=useAtlas();
 return <section><div className="section-title">The station</div>
  <p>Two levels under a sweeping ivory canopy. Below, the sheltered platform beside the loop track, reached from Financial Park by the step-free ramp or through the glass entrance hall. Above, the concourse in green-gray glass with bronze framing: ticketing, an information point, waiting seats and planters. Glass lifts run from the street to the concourse and from the concourse to the platform, beside open stairs. Nothing crosses the tracks at grade.</p>
  <ul><li><strong>Enclosed bridge</strong> · From the concourse to Business Operations Center's west wing at its Floor 2, accessible and weather-protected, over the Center's west service lane.</li><li><strong>Wayfinding</strong> · Lit totems at the entrance and an information point in the concourse.</li></ul>
  <button className="text-btn" onClick={()=>select(selectionOf(BOH_KEY))}>Open {BOH_NAME} →</button></section>;
}
function ServiceDetail({id}:{id:string}) {
 const {select}=useAtlas();
 if(id===CAFE_KEY.slice("service:".length))return <><Head eyebrow="Public space · Free time for Atlas agents" title={CAFE_NAME} organization="Atlas" building={CAFE_KEY}><span className="chip">Simulated visits</span></Head><div className="panel-body selectable"><CommunityCafePanel/></div></>;
 if(id==="automation-plaza")return <><Head eyebrow="Public space · Live automation status" title="Atlas Automation Plaza" organization="Atlas"><PlazaChip/></Head><div className="panel-body selectable"><AutomationPlazaPanel/></div></>;
 if(id==="atlas-commons")return <><Head eyebrow={`Public space · Beside ${marketplaceName()}`} title="Atlas Commons"><span className="chip">Planned · Static public park</span></Head><div className="panel-body selectable"><ModuleSection/><HousedBuildings host="service:atlas-commons"/><p>A landscaped neighborhood park between a vacant lot and {marketplaceName()}, with a planted pond, a continuous walking loop, two pedestrian bridges, an open-courtyard glass pavilion and amphitheater seating.</p><dl className="kv"><dt>Access</dt><dd>Existing approach from the vacant lot and Marketplace promenade</dd><dt>Amenities</dt><dd>Pond loop · Two footbridges · Garden pavilion · Amphitheater · Lawn and seating</dd><dt>Activity</dt><dd>Visual public space. No agents, bookings or services activated.</dd></dl><p>Sports courts are deferred to preserve open lawn and clear paths. The pavilion is an exterior landscape feature; no interior is connected.</p></div></>;
 if(id==="financial-park")return <><Head eyebrow="Financial District · Public space" title="Financial Park"><span className="chip">Planned · Static public park</span></Head><div className="panel-body selectable"><ModuleSection/><p>A landscaped center between the original skyline and its airport-side expansion, with a lawn, connected paths, shade trees, seating and a protected reflecting pool.</p><dl className="kv"><dt>Access</dt><dd>Connected to the tower sidewalk, marked crossings and waterfront promenade</dd><dt>Activity</dt><dd>Visual public space · No agents or services activated</dd></dl></div></>;

 if(id==="financial-district"||id.startsWith("financial:")){
 const b=FINANCIAL_BUILDINGS.find(b=>b.id===id.slice(10));const brand=b&&financialBrand(b.id);
 return <><Head eyebrow="Financial District · Planned waterfront" title={b?.name??"Financial District"} building={b?serviceKey(`financial:${b.id}`):undefined}><span className="chip">{b?"Benjaire · Planned":"Planned"} · Not connected</span>{b&&<EnterBuildingButton id={`skyline-business:${financialInteriorKey(b.id)}`}/>}</Head><div className="panel-body selectable"><ModuleSection/><p>{b?.purpose??"Benjaire's finance and operations buildings: waterfront high-rises arranged around Financial Park, connected by a local street and waterfront promenade. Each one has a defined place for a part of Benjaire's business finances. None is connected to real accounts yet."}</p><dl className="kv"><dt>Prepared role</dt><dd>{b?`${b.role} · Not active`:"No agents activated"}</dd><dt>Repositories / workflows</dt><dd>None linked</dd>{!b&&<><dt>Financial data</dt><dd>No accounts connected or statements imported</dd></>}<dt>Activity</dt><dd>Visual visitors · Not live agent activity · No model calls</dd></dl>{b&&<BenjaireFinance building={serviceKey(`financial:${b.id}`)}/>}{b?.id==='investments'&&<InvestmentOperations/>}<section><div className="section-title">Privacy and scope</div><p>Planned local CSV or statement imports, or approved read-only aggregated data. No bank logins, card numbers or access tokens are stored. No trading, payments or messaging.</p></section>{brand?.website&&<section><div className="section-title">Brand references</div><ul className="link-list"><li><a href={brand.website} target="_blank" rel="noreferrer">Benjaire website ↗</a></li>{brand.designSource&&<li><a href={brand.designSource} target="_blank" rel="noreferrer">Website repository design source ↗</a></li>}</ul><p>Design references only. This planned workspace has no financial data connection.</p></section>}{!b&&<FinancialDirectory/>}{b&&<p>The furnished lobby and four-floor interior are schematic, not a floor-by-floor model of the high-rise.</p>}</div></>;
 }
 if(LOOP_STATIONS.some(s=>s.id===`service:${id}`)){const station=LOOP_STATIONS.find(s=>s.id===`service:${id}`)!;return <><Head eyebrow={station.id===BUSINESS_STATION_KEY?"Business District · Perimeter railway":"Planned perimeter railway"} title={station.name} building={station.id}><span className="chip">Planned · Visual simulation · Not connected</span>{station.id===BUSINESS_STATION_KEY&&<EnterBuildingButton id={STATION_OFFICE_ID} label="Enter station"/>}</Head><div className="panel-body selectable"><ModuleSection/>{station.id===BUSINESS_STATION_KEY&&<BusinessStationAbout/>}<p>One simulated train circles the landmass on a ground-level shore track and stops for 15 seconds at each platform. Doors open only while stopped. A short step-free ramp and public paths connect this stop to {currentBuildingName(station.district)}; walks that cross the track use a marked level crossing.{station.id==='service:stadium-station'&&' A second platform on the harbour side, where the train opens its doors on both sides, runs on as a boardwalk to a stair down to the yacht dock. From the station plaza, the Transit Gateway takes people over the track: a glass entrance lobby with a stair and a lift, an enclosed footbridge above the train, and a covered stair down to the boardwalk. No walk crosses the rails here.'}</p><section><div className="section-title">Connected stops</div><ul className="link-list">{LOOP_STATIONS.filter(s=>s.id!==station.id).map(s=><li key={s.id}><button className="text-btn" onClick={()=>select({kind:"service",id:s.id.slice(8)})}>{buildingDisplayName(s.id,s.name)} →</button></li>)}</ul></section><button className="text-btn" onClick={()=>select({kind:"service",id:"atlas-marketplace"})}>Back to {marketplaceName()}</button><p>Unnamed passengers are visual simulation, not live agent execution. Movement follows Traffic, reduced motion, Battery saver and map visibility controls. No external transit service is connected.</p></div></>;}

 if(id==="creative-campus"){const desks=CAMPUS_ROOMS.reduce((n,r)=>n+r.desks,0);return <><Head eyebrow="Creative studios · Own island west of the airport" title={buildingDisplayName(CAMPUS_KEY,CAMPUS_NAME)} building={CAMPUS_KEY}><span className="chip">Planned · Visual building</span><EnterBuildingButton id={CAMPUS_OFFICE_ID}/></Head><div className="panel-body selectable"><ModuleSection/><p>Three white five-storey wings radiating from a round glass atrium, wrapped in sawtooth fins, each ending in a leaning red-glass block. Red ramps and stair bands sweep round the wings and a tree, a stepped plaza falls from the atrium, and sports fields, courts and a car park fill the island. A road bridge joins it to the city.</p><dl className="kv"><dt>Owning agent</dt><dd>Creative Director · Planned, not running</dd><dt>Agents working here</dt><dd>None yet. {desks} open desks are ready.</dd><dt>Repository / workflows</dt><dd>None linked</dd><dt>Model usage</dt><dd>None</dd></dl><section><div className="section-title">Inside</div><ul><li>Lobby: reception in the atrium, café, galleries, lecture hall, library and workshops</li><li>Floors 1 to 4: design, media and making studios with open desks, critique rooms and lounges</li><li>Each wing's red end block is a lab: concept, motion and prototype</li></ul><p>Red stair flights cross the atrium between floors under a triangulated skylight.</p></section></div></>;}
 if(id==="benjaire-marketing")return <><Head eyebrow="Marketing · On the bay below the Financial District" title={AGENCY_NAME} building={AGENCY_KEY}><span className="chip">Planned · Visual building</span><EnterBuildingButton id={`skyline-business:${AGENCY_NAME}`}/></Head><div className="panel-body selectable"><ModuleSection/><HousedBuildings host={AGENCY_KEY}/><p>A four-storey cream monolith cut by a diagonal glazed slot, wrapped in a diamond screen that fades from dense to open, with a copper-framed sweep of glass over the entrance and a reflecting-pool plaza on the water.</p><dl className="kv"><dt>Owning agent</dt><dd>Brand & Campaign Director · Planned, not running</dd><dt>Repository / workflows</dt><dd>khaneilcampbell/benjaire.com (site traffic and research briefs) · Benjaire Product Lab, an n8n agent</dd><dt>Campaigns</dt><dd>None. No ads, email or social accounts are connected.</dd><dt>Model usage</dt><dd>None in Atlas. Product Lab runs once a month in n8n on Claude Sonnet</dd></dl><AgencyAgents/><section><div className="section-title">Inside</div><ul><li>Lobby: reception in the round atrium, café and brand shop on the plaza</li><li>Floor 1: content studio, social desk, strategy and client review rooms</li><li>Floor 2: exhibition gallery, brand archive, insights lab, workshop</li><li>Floor 3: presentation hall for about 120 people, foyer and green room</li></ul><p>A curved stair climbs the atrium to every floor. Rooms with a Product Lab agent show it at a desk; every other room shows the role planned for it.</p></section></div></>;
 if(id.startsWith("airport-building:"))return <AirportBuildingDetail id={id.slice(17)}/>;
  if(id === "atlas-marketplace") return <>
    <Head eyebrow="Products · Benjaire and Atlas" title="Atlas Marketplace" building={MALL_KEY}><span className="chip">Planned · Preview</span><EnterBuildingButton id="atlas-marketplace"/></Head>
    <div className="panel-body selectable"><ModuleSection/><p>Where Benjaire's products are sold and Atlas itself is shipped. The Commerce Operations Center pipeline on n8n turns each approved idea into a Canva template that Stripe sells on the shop page. A four-floor wave-style building: curving floors wrapped in white fins, planted terraces, a canopy over the atrium and a fountain plaza.</p>
      <section><div className="section-title">Shops</div><ul className="link-list">{MALL_SHOPS.map(shop=><li key={shop.id}><div>{shop.name}</div><span className="muted small">{shop.status==="planned"?"Planned · not selling yet":"Vacant"} · {shop.offer}</span></li>)}</ul></section>
      <dl className="kv"><dt>Commerce workers</dt><dd>Design Run · n8n Commerce workflow, desk on floor 1</dd><dt>Orders</dt><dd>Not read by Atlas yet. The catalog and orders stay planned.</dd><dt>Model usage</dt><dd>None in Atlas</dd></dl>
    </div>
  </>;
  if(id === BOH_ID) return <BusinessHqDetail/>;
  if(id === SUPPLIER_HUB_ID) return <SupplierHubDetail/>;
  if(id === AIENG_ID) return <AiEngineeringDetail/>;
  if(id === ISC_ID) return <><Head eyebrow="Agent innovation · Beside AI Engineering Center" title={ISC_NAME} building={ISC_KEY}><span className="chip">Planned · Visual building</span><EnterBuildingButton id={ISC_OFFICE_ID}/></Head>
    <div className="panel-body selectable"><p>A three-level courtyard pavilion on the waterfront parcel the Team Residence Towers left: West, North and East wings and a south front round a landscaped Central Courtyard, in pale stone with sage and forest-green glass, planted terraces and green roofs, and an enclosed skybridge on Level 2 to AI Engineering Center.</p>
      <section><div className="section-title">Floors</div><ul>{ISC_LEVEL_NAMES.map(n=><li key={n}>{n}</li>)}</ul></section>
      <dl className="kv"><dt>Selectable workflow objects</dt><dd>{ISC_WORKFLOW_OBJECTS.length}, all unconfigured: no n8n workflow is linked or allow-listed for them yet</dd><dt>Assigned agents</dt><dd>None yet</dd><dt>Repository / workflow</dt><dd>Not documented</dd></dl></div></>;
  if(id === GALLERIA_ID) return <>
    <Head eyebrow={`Shopping mall · Behind ${marketplaceName()}`} title={GALLERIA_NAME} building={GALLERIA_KEY}><span className="chip">Planned · Visual building</span><EnterBuildingButton id={GALLERIA_ID}/></Head>
    <div className="panel-body selectable"><ModuleSection/><p>A three-storey shopping mall over a basement car park. Two curved wings meet at a V-shaped entrance with a fountain forecourt, and a rounded supermarket fills the far side. The floors step in and out under wavy white fins, with rope lights and planted terraces, round a central atrium with a steel funnel column under a polycarbonate canopy.</p>
      <section><div className="section-title">Floors</div><ul>{GALLERIA_FLOORS.map(f=><li key={f.floor}><strong>{f.label}</strong> · {f.summary}</li>)}</ul></section>
      <dl className="kv"><dt>Shops</dt><dd>Labelled by what they sell. None are open, selling or connected to payments.</dd><dt>Assigned workers</dt><dd>None</dd><dt>Model usage</dt><dd>None</dd><dt>Repository / workflow</dt><dd>Not connected</dd></dl>
    </div>
  </>;
  if(id === "bmw-dealership") return <>
    <Head eyebrow="Automotive district · Visual infrastructure" title="Vantor Motors" building={DEALERSHIP_KEY}><span className="chip">Planned</span></Head>
    <div className="panel-body selectable"><ModuleSection/><p>A four-story glass car showroom with a ground-floor reception lounge, three upper display galleries, connected stair flights, front display bays, and separate customer and service access.</p><div className="section-title">Current scope</div><p>Visual visitors enter and leave the showroom through opening glass doors. This is not live agent or customer activity. A service car departs every 60 seconds and arrives every 90 seconds while traffic is enabled. Display vehicles are not live inventory. Sales, servicing, agents, and business integrations are not connected. The furnished showroom can be viewed through its windows; an interactive interior is not available in this first pass.</p><dl className="kv"><dt>Repositories</dt><dd>None linked</dd><dt>Assigned workers</dt><dd>None assigned</dd><dt>Workflows</dt><dd>Not connected</dd><dt>Access</dt><dd>Connected district street, raised sidewalk, and marked pedestrian crossing</dd></dl></div>
  </>;
  if(id === YACHT_ID) return <>
    <Head eyebrow="Marina · Below the south shore promenade" title="Atlas" building={YACHT_KEY}><span className="chip">Decorative cruise · No agents assigned</span><EnterBuildingButton id={YACHT_OFFICE_ID} label="Enter yacht"/></Head>
    <div className="panel-body selectable"><ModuleSection/><p>A tri-deck motor yacht about 70 metres long, berthed side-to on the open-water side of the marina pontoon. Once her guests are aboard she casts off, cruises out into the open sea south of the city and is back at the pontoon inside three minutes, then waits for the next group. Select her wherever she is: her nameplate and outline sail with her. A grey hull with a dark boot top, white superstructure overhangs and black glazing bands, a beach club opening onto the swim platform, and a sun deck with a jacuzzi under the hard top. A pontoon carries on from the marina's cross dock along her port side, and the passerelle runs from the pontoon up to the aft deck gate. People come down the marina stair, cross the passerelle and go aboard.</p><section><div className="section-title">Inside</div><ul><li>Lower deck: beach club, sauna, engine room, VIP cabin, two double and two twin guest cabins, crew quarters</li><li>Main deck: aft deck, main saloon with dining for twelve, lobby with the spiral stair, galley, owner's suite</li><li>Bridge deck: aft dining deck, bridge saloon, captain's cabin, wheelhouse, foredeck lounge</li><li>Sun deck: sun lounge, bar, jacuzzi under the hard top</li></ul><p>Enter the yacht to ride on board: her four decks open on the starboard side, with the real Atlas city, marina and sea going by around her wherever she is on her cruise, a live cruise map, and a sun deck view looking out over the bow. A schematic from the deck plan. The people shown are visitors and crew figures.</p></section><div className="section-title">Current scope</div><p>Visual only. The cruise is a simulation on the travel loop clock, not a real voyage. Her guests are unnamed figures, not agents, and nothing on board shows live activity.</p><dl className="kv"><dt>Repositories</dt><dd>None linked</dd><dt>Assigned agents</dt><dd>None assigned yet</dd><dt>Workflows</dt><dd>Not connected</dd></dl></div>
  </>;
  if(id === GOLD_JET_ID) return <>
    <Head eyebrow="Atlas Airport · On the flight loop" title={GOLD_JET_NAME} building={GOLD_JET_KEY}><span className="chip">Decorative flight · Not live</span><EnterBuildingButton id={GOLD_JET_OFFICE_ID} label="Enter aircraft"/></Head>
    <div className="panel-body selectable"><ModuleSection/><p>A wide-body private jet, larger than the airliners, with a polished gold nose and forward fuselage that fades to white toward the tail, and gold engines. It flies the airport's closed loop: it takes off from runway 1, circles the city, lands on the landing runway and parks nose-in at the terminal's third jet bridge. There its passengers walk off through the jet bridge, the next {GOLD_JET_PASSENGERS} walk on from the terminal, and it pushes back and flies again.</p><section><div className="section-title">Inside</div><ul><li>Flight deck and a private office with a desk and world map</li><li>Lounge with recliners under a starry ceiling</li><li>Cinema, then a bar and lounge</li><li>Dining room with a long table, and the master suite at the rear</li></ul><p>Enter the aircraft to see the passengers who boarded at the gate and the moving map of the flight route, live.</p></section><div className="section-title">Current scope</div><p>Visual only. The flight, its route and the passengers are a simulation on the airport clock. They are unnamed figures, not agents, and nothing here shows live activity.</p><dl className="kv"><dt>Repositories</dt><dd>None linked</dd><dt>Assigned agents</dt><dd>None</dd><dt>Workflows</dt><dd>Not connected</dd></dl></div>
  </>;
  if(id === "skyline-stadium") return <>
    <Head eyebrow="Recreation district · Beside Development Hub" title="Atlas Stadium" building={STADIUM_KEY}><span className="chip">Planned · No live events</span><EnterBuildingButton id={STADIUM_OFFICE_ID}/></Head>
    <div className="panel-body selectable"><ModuleSection/><p>A sports and events venue: a steel-truss hall with a glass curtain wall over a white podium, under a thin sloping roof with curled eaves, white zig-zag bracing and tree columns, beside a lower practice hall. A wide straight stair climbs from the gate to the entrance deck, and the lawn round it is ringed by pools and palms. The gate meets the city roads, walks and Stadium Station.</p><section><div className="section-title">Inside</div><ul><li>Concourse: three gates, stair cores, escalators, food kiosks, the stadium shop, first aid and restrooms</li><li>Seating bowl: an octagonal bowl round one show court, two tiers with aisles, hospitality boxes and the exposed roof trusses</li></ul><p>A schematic of a planned venue. Nobody is shown inside, and no events, tickets or scores exist.</p></section><div className="section-title">Current scope</div><p>Visual infrastructure only. Events, ticketing, and venue operations are planned; this building does not indicate live business activity.</p><dl className="kv"><dt>Repositories</dt><dd>None linked</dd><dt>Assigned workers</dt><dd>None assigned</dd><dt>Workflows</dt><dd>Not connected</dd></dl></div>
  </>;
  if(id === "logistics-airport") return <>
    <Head eyebrow="Business logistics" title="Atlas Airport"><span className="chip">Planned</span></Head>
    <div className="panel-body selectable"><ModuleSection/><p>A JFK-inspired airport campus representing future business logistics, passenger connections, inbound supplies, and outbound fulfillment.</p><div className="section-title">Current scope</div><p>Visual infrastructure only. The terminal, tower, both runways and decorative aircraft do not represent live flights, deliveries or agent execution. One decorative aircraft holds short at a time, with departures spaced 45 simulation seconds apart; after circling the city each one lands on the second runway, parks at the north stand, pushes back and taxis out again. The shared flight simulation pauses in Battery saver, when traffic is off, or while the map is hidden. Other aircraft remain parked. Prepared owning-agent roles have no live workflows or model calls. A decorative freight truck travels between the Canva parking lot and airport, with loading pauses; no real products are shipped.</p><dl className="kv"><dt>Repositories</dt><dd>None linked</dd><dt>Assigned workers</dt><dd>None assigned</dd><dt>Workflows</dt><dd>Not connected</dd><dt>Next step</dt><dd>Assign a real logistics project and verified workflow before showing operational status.</dd></dl><button className="text-btn" onClick={()=>select({kind:"service",id:GOLD_JET_ID})}>{GOLD_JET_NAME}: the gold jet on the loop, enter it →</button><AirportCampusDirectory/></div>
  </>;

  return <ToolDetail id={id}/>;
}

function ToolDetail({ id }: { id: string }) {
  const { catalog, select } = useAtlas();
  const split = id.indexOf(":");
  const project = catalog.projects.find(p => p.id === id.slice(0, split));
  const service = project && servicesOf(catalog.agents.filter(a => a.projectId === project.id)).find(s => s.id === id.slice(split + 1));
  if (!project || !service) return <Head eyebrow="Infrastructure tool" title="Not found" />;
  const route = orderToolsForWorkflow(servicesOf(catalog.agents.filter(a => a.projectId === project.id)));
  return <>
    <Head eyebrow={`Infrastructure tool · ${project.name}`} title={service.name}>
      <div className="chips" style={{ marginTop: 10 }}><span className="chip">Supporting infrastructure</span><span className="chip">{service.users.length} linked {service.users.length === 1 ? "worker" : "workers"}</span></div>
      <EnterBuildingButton id={`skyline-business:${service.name}`}/>
    </Head>
    <div className="panel-body selectable"><ModuleSection/>
      <section><div className="section-title">Purpose</div><p style={{ margin: 0, fontSize: 14 }}>{SERVICE_PURPOSE[service.id]}</p><p className="muted small" style={{ margin: "6px 0 0" }}>Uses: {service.vendor}</p></section>
      <section><div className="section-title">Supports this project</div><button className="ghost-btn" onClick={() => select({ kind: "project", id: project.id })}><Icon name="map" size={15} />{project.name}</button></section>
      {route.length > 1 && <section><div className="section-title">Tool workflow · left to right around headquarters</div><div className="link-list">{route.map((tool, index) => <button key={tool.id} className="text-btn" aria-current={tool.id === service.id ? "step" : undefined} onClick={() => select({ kind: "service", id: `${project.id}:${tool.id}` })}>{index + 1}. {tool.name}{tool.id === service.id ? " · selected" : " →"}</button>)}</div><p className="muted small">Placement follows declared dependencies and documented workflow phases.</p></section>}
      <ToolWorkflow service={service} projectAgents={catalog.agents.filter(a => a.projectId === project.id)} />
      <LinkedRepositories project={project}/>
    </div>
  </>;
}

/** A building's name from its map key: a catalog project's name, else its configured display name. */
function buildingName(key: string, catalog: Catalog) {
  if (key.startsWith("project:")) return catalog.projects.find(p => p.id === key.slice(8))?.name ?? key.slice(8);
  const id = key.slice(8), lm = WORKSPACE.landmarks.find(l => l.id === id), fin = FINANCIAL_BUILDINGS.find(b => `financial:${b.id}` === id);
  const fallback = id === "financial-district" ? "Financial District" : id === "automation-plaza" ? "Atlas Automation Plaza" : id === "skyline-stadium" ? "Team Events Arena" : fin?.name ?? lm?.name ?? id;
  return buildingDisplayName(key, fallback);
}
/** The module a building houses, by name, if any. */
function buildingModule(key: string, catalog: Catalog) {
  const type = key.startsWith("project:") ? catalog.projects.find(p => p.id === key.slice(8))?.module : WORKSPACE.landmarks.find(l => l.id === key.slice(8))?.moduleType;
  return moduleType(type)?.name;
}
const selectionOf = (key: string) => ({ kind: key.startsWith("project:") ? "project" as const : "service" as const, id: key.slice(8) });

/**
 * The modules of the buildings grouped with this core building (workspace.yaml `merged`, Khaneil
 * 2026-11-24). Those buildings stay on the map but house no module for now, so this one holds them.
 */
export function HousedBuildings({ host }: { host: string }) {
  const { catalog, select } = useAtlas();
  // The HQ's own annex has its own line in the HQ panel, so it is not listed as a filler building.
  const grouped = housedIn(host).filter(key => key !== SUPPLIER_HUB_KEY);
  // Nov 29: Atlas Command Center stands in the Library building (the Galleria), so the Galleria is this building
  // itself, not a filler: its Knowledge Repository and Output Library show here as the building's own floors.
  const housed = grouped.filter(key => key !== GALLERIA_KEY);
  if (!grouped.length) return null;
  // A grouped building whose module is the one this building already houses adds nothing new.
  const own = buildingModule(host, catalog);
  // Several grouped buildings can share one module (three finance towers); show that module once.
  const seen = new Set<string>();
  const withModule = grouped.filter(key => { const mod = buildingModule(key, catalog); if (!mod || mod === own || seen.has(mod)) return false; seen.add(mod); return true; });
  return <>
    {withModule.map(key => <ModuleSection key={key} of={selectionOf(key)} from={key === GALLERIA_KEY ? "the Library floors" : buildingName(key, catalog)}/>)}
    {housed.length > 0 && <section><div className="section-title">Filler buildings grouped here</div><ul className="link-list">{housed.map(key => { const mod = buildingModule(key, catalog); return <li key={key}><button className="text-btn" onClick={() => select(selectionOf(key))}>{buildingName(key, catalog)} →</button><span className="muted small">{!mod ? "Filler building · No module" : mod === own ? `Filler building · Its ${mod} module is this building's` : `Filler building · Its ${mod} module is shown here`}</span></li>; })}</ul></section>}
  </>;
}

/**
 * Business Operations HQ in the Financial District's east corner (Khaneil, 2026-11-24). Budget &
 * Forecasting and Governance & Compliance moved in as floors; their towers are no longer drawn.
 */
/** The catalog project the Center operates with (workspace.yaml `project`): the old Business Operations Tower's. */
const centerProjectId = () => WORKSPACE.landmarks.find(l => l.id === BOH_ID)?.project;

/**
 * Nov 24 (Khaneil: "move all Business Operations Tower connection, telemetry etc. to Business Operations Center"):
 * the tower's repositories and their CI health, its agents and automations with their live runs, its tasks and
 * its links, shown on the Center.
 */
function CenterConnections() {
  const { catalog } = useAtlas();
  const project = catalog.projects.find(p => p.id === centerProjectId());
  if (!project) return null;
  return <section aria-label="Connections and telemetry"><div className="section-title">Connections and telemetry</div>
    <p className="muted small">Moved here from {project.name}: its repositories, agents, automations, tasks and links.</p>
    <BuildingTasks buildingId={project.id}/>
    <LinkedRepositories project={project}/>
    <ProjectOrganization project={project} agents={catalog.agents.filter(a => a.projectId === project.id)} />
    {project.links.length > 0 && <div className="link-list">{project.links.map(link => <ExternalLink key={link.url} href={link.url}><Icon name="external" size={14} /> {link.label}</ExternalLink>)}</div>}
  </section>;
}

function BusinessHqDetail() {
  const { select } = useAtlas();
  const live = liveLandmarkModule(BOH_ID);
  return <><Head eyebrow="Business operations · Financial District corner" title={BOH_NAME} building={BOH_KEY}><span className="chip">{live?`${live.name} · ${live.availability==="available"?"Available":"Partly available"}`:"Planned · Visual building"}</span><EnterBuildingButton id={BOH_OFFICE_ID}/></Head>
    <div className="panel-body selectable"><ModuleSection/><BusinessLink/>
      <p>A green-glass and warm-stone mid-rise with rounded corners: through the glass you see the lit offices inside, and they glow at night. An open, full-height glass atrium framed by two stone pylons rises to a gold spire, with a lit lobby, planted balconies and hanging gold rings inside. The building steps up like a terraced pyramid: two-storey front wings with café terraces either side of the atrium, a three-storey block behind with planted terraces, a seven-storey lower tower tier, a planted step, a five-storey upper tier and a deep white cornice under the set-back top floor, with gold fins along the flanks. A lit double-height lobby sits under a gold canopy on stone columns; the roof has a planted terrace, a gold pergola and a dark green rooftop block; the plaza has a wide reflecting pool with the gold ring sculpture, lavender beds, purple flowering trees, benches and lit bollards. The smaller Vendor &amp; Supplier Hub annex stands beside it, joined by a covered walkway.</p>
      <section><div className="section-title">Floors</div><ul>{BOH_FLOORS.map(f=><li key={f.floor}><strong>{f.label}</strong> · {f.summary}</li>)}</ul></section>
      <section><div className="section-title">Investment Operations wing</div><p>The Investment Operations Center's module, agents and data now sit in the HQ's west wing, which stands where its tower was.</p><InvestmentOperations/></section>
      <section><div className="section-title">Ground floor plan</div><ul>{BOH_GROUND_FLOOR.map(z=><li key={z.zone}><strong>{z.zone}</strong> · {z.where}</li>)}</ul></section>
      <section><div className="section-title">Grounds</div><ul>{BOH_GROUNDS_INFO.map(g=><li key={g.label}><strong>{g.label}</strong> · {g.summary}</li>)}</ul></section>
      <section><div className="section-title">Annex</div><button className="text-btn" onClick={()=>select(selectionOf(SUPPLIER_HUB_KEY))}>{SUPPLIER_HUB_NAME} →</button></section>
      <CenterConnections/>
      <HousedBuildings host={BOH_KEY}/>
      <dl className="kv"><dt>Repository / workflow</dt><dd>{live?`Reads ${live.connectors.join(", ")}`:"Not connected"}</dd><dt>Model</dt><dd>Built in Blender (assets/business-operations-hq)</dd></dl>
    </div></>;
}

/**
 * Nov 25 (Khaneil: "move AI Engineering & Research Center all files data repos modules agents to the new building"):
 * the project it operates with (workspace.yaml `project`), its repository and CI, its agents and links, shown here.
 */
function AiEngConnections() {
  const { catalog, repos, select } = useAtlas();
  const id = WORKSPACE.landmarks.find(l => `service:${l.id}` === AIENG_KEY)?.project, project = catalog.projects.find(p => p.id === id);
  // Nov 25 (Khaneil: "repo connection and listing"): every repository the whole building answers for, its own project's
  // and those of the buildings grouped into it, each with its CI status; the full list.
  const list = buildingRepositories(AIENG_KEY, catalog), states = list.map(r => verifiedState(repos[r.name]));
  const failing = states.filter(v => v.kind === "failing").length, passing = states.filter(v => v.kind === "passing").length;
  return <section aria-label="Repositories and CI"><div className="section-title">Repositories and CI</div>
    <p className="muted small">{list.length} connected {list.length === 1 ? "repository" : "repositories"} · {failing ? `${failing} failing CI` : passing === list.length && list.length ? "all CI passing" : passing ? `${passing} of ${list.length} passing CI` : "CI not verified yet"}. Includes the repositories of the buildings grouped here.</p>
    <ul className="link-list" aria-label={`${AIENG_NAME} repositories`}>{list.map((r, i) => <li key={r.name} style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:8,marginBottom:8}}>
      <span style={{flex:"1 1 100%",minWidth:0,overflowWrap:"anywhere",whiteSpace:"normal"}}><ExternalLink href={`https://github.com/${r.name}`}><Icon name="repos" size={14}/> {r.name}</ExternalLink></span>
      <span className="muted small" style={{flex:"1 1 auto"}}>{states[i].label} · {r.project.name}</span>
      <HealthBadge health={repoData(repos[r.name])?overallHealth(repoHealth(repoData(repos[r.name]),catalog.agents.filter(a=>a.repository===r.name).length)):"unknown"}/>
      <button className="text-btn" aria-label={`Inspect repository ${r.name}`} onClick={()=>select({kind:"repo",id:r.name})}>Inspect →</button></li>)}</ul>
    {project && <ProjectOrganization project={project} agents={catalog.agents.filter(a => a.projectId === project.id)} />}
  </section>;
}

/** AI Engineering Center (Nov 25): a planned visual building west of the station, with its own interior. */
function AiEngineeringDetail() {
  const { select, catalog } = useAtlas();
  return <><Head eyebrow="AI engineering · Beside Business District Rail Station" title={AIENG_NAME} building={AIENG_KEY}><span className="chip">Planned · Visual building</span><EnterBuildingButton id={AIENG_OFFICE_ID}/></Head>
    <div className="panel-body selectable"><ModuleSection/><HousedBuildings host={AIENG_KEY}/><AiEngConnections/><p>A stepped podium of planted glass terraces with ivory slab edges and bronze fins round a tall central glass tower in an ivory frame. A double-height public atrium with a swirl light sculpture faces the entrance plaza on the district's walk, a rooftop garden with a pergola crowns the tower, and an enclosed skybridge joins it to the rail station's concourse.</p>
      <section><div className="section-title">Floors</div><ul>{AIENG_LEVELS.map(l=><li key={l.name}><strong>{l.name}</strong> · {l.floors}</li>)}</ul></section>
      <section><div className="section-title">Connections</div><button className="text-btn" onClick={()=>select(selectionOf(BUSINESS_STATION_KEY))}>Skybridge to {BUSINESS_STATION_NAME} →</button></section>
      <section><div className="section-title">On this block before</div><p className="muted small">It stands where four Financial District towers stood. Only their map models are gone: their records, modules and agents are unchanged.</p></section>
      <dl className="kv"><dt>Repository / workflow</dt><dd>{buildingRepositories(AIENG_KEY, catalog).length} connected (Repositories and CI above)</dd></dl></div></>;
}

/** The HQ's Vendor & Supplier Hub annex: its own click target, grouped with the HQ. */
function SupplierHubDetail() {
  const { select } = useAtlas();
  return <><Head eyebrow={`Annex · Part of ${BOH_NAME}`} title={SUPPLIER_HUB_NAME} building={SUPPLIER_HUB_KEY}><span className="chip">Planned · Visual building</span><EnterBuildingButton id={BOH_OFFICE_ID} label="Enter with the HQ"/></Head>
    <div className="panel-body selectable"><p>A two-storey stone and glass annex with receiving, storage and a work area, with a gold fin screen and a green roof, joined to the HQ podium by a covered walkway. Behind it is the loading yard, with box trucks at its two dock doors, and a service lane runs up its east side. Vendors and suppliers belong to Business Operations HQ, which shows its module and data.</p>
      <section><div className="section-title">Rooms</div><ul>{SUPPLIER_HUB_ROOMS.map(r=><li key={r}>{r}</li>)}</ul></section>
      <button className="text-btn" onClick={()=>select(selectionOf(BOH_KEY))}>Open {BOH_NAME} →</button>
      <dl className="kv"><dt>Assigned workers</dt><dd>None</dd><dt>Repository / workflow</dt><dd>Not connected</dd></dl></div></>;
}

/** On a grouped building's own panel: which core building now holds its module. */
function PartOf({ building }: { building: string }) {
  const { catalog, select } = useAtlas();
  const host = hostOf(building);
  if (!host) return null;
  // Nov 25: the AI Engineering & Research Center's work moved to AI Engineering Center; its old building says so.
  if (building === "project:github-profile" && host === AIENG_KEY) return <div className="panel-body"><section><div className="section-title">Filler building</div><p className="muted small">The AI Engineering &amp; Research Center moved to {AIENG_NAME} on Nov 25: the Development &amp; Repository Hub module, its repository work and its agents. This building stays on the map with no module.</p><button className="text-btn" onClick={() => select(selectionOf(AIENG_KEY))}>Open {AIENG_NAME} →</button></section></div>;
  return <div className="panel-body"><section><div className="section-title">Filler building</div><p className="muted small">No module for now. It is grouped with {buildingName(host, catalog)}, which shows this building's module. Its agents and records are unchanged.</p><button className="text-btn" onClick={() => select(selectionOf(host))}>Open {buildingName(host, catalog)} →</button></section></div>;
}

/** A project owns its building and agents; repositories are linked resources. */
function ProjectDetail({ id }: { id: string }) {
  const { catalog, select } = useAtlas();
  const project = catalog.projects.find(p => p.id === id);
  if (!project) return <Head eyebrow="Project" title="Not found" />;
  const repositories = projectRepositories(project, catalog.agents);
  return <>
    <Head eyebrow="Project building" title={project.name} organization={project.organization}>
      <div className="chips" style={{ marginTop: 10 }}><StatusPill status={project.status} /><span className="chip">{repositories.length} {repositories.length === 1 ? "repository" : "repositories"}</span></div>
      {/* Nov 29: Atlas Command Center stands in the Library building, so Enter building opens that building's floors. */}
      <EnterBuildingButton id={project.id === COMMAND_CENTER_PROJECT ? GALLERIA_ID : project.id}/>
    </Head>
    {project.id === centerProjectId() ? <div className="panel-body selectable">
      <p style={{ margin: 0, fontSize: 14 }}>{project.summary}</p>
      <section><div className="section-title">Moved to {BOH_NAME}</div><p className="muted small">This building's connections and telemetry (repositories and CI, agents, automations, tasks and links) and its agents' desks are in {BOH_NAME} now.</p><button className="text-btn" onClick={() => select(selectionOf(BOH_KEY))}>Open {BOH_NAME} →</button></section>
    </div> :
    <div className="panel-body selectable"><ModuleSection/>
      <p style={{ margin: 0, fontSize: 14 }}>{project.summary}</p>
      <BuildingInside projectId={project.id}/>
      <BuildingTasks buildingId={project.id}/>
      {project.module === "business-operations-hq" && <BusinessLink/>}
      <HousedBuildings host={`project:${project.id}`}/>
      <LinkedRepositories project={project}/>
      <ProjectOrganization project={project} agents={catalog.agents.filter(a => a.projectId === project.id)} />
      {project.links.length > 0 && <section><div className="section-title">Project links</div><div className="link-list">{project.links.map(link => <ExternalLink key={link.url} href={link.url}><Icon name="external" size={14} /> {link.label}</ExternalLink>)}</div></section>}
    </div>}
  </>;
}

function githubFileUrl(agent: Agent, branch = "HEAD") {
  return agent.source ? `https://github.com/${agent.repository}/blob/${branch}/${agent.source}` : undefined;
}

export function AgentDetail({ id, onClose }: { id: string; onClose?:()=>void }) {
  const [tab, setTab] = useState<"overview" | "output" | "intelligence" | "workday">("overview");
  const { catalog, repos, select } = useAtlas();
  const agent = catalog.agents.find((a) => a.id === id);
  const tabs = (["overview", "output", ...(hasIntelligence(id) ? ["intelligence"] : []), ...(agent && isAiAgent(agent) ? ["workday"] : [])] as const) as readonly ("overview" | "output" | "intelligence" | "workday")[];
  const history = useMemo(() => activityFeed(catalog, repos, { agent: id }), [catalog, repos, id]);
  if (!agent) return <Head eyebrow="Agent" title="Not found" />;
  const itemLabel = isAiAgent(agent) ? "Agent" : "Automation";
  const project = catalog.projects.find((p) => p.id === agent.projectId);
  const snap = repoData(repos[agent.repository]);
  const last = effectiveLastRun(agent, snap);
  const run = observedRun(agent, snap);
  const source = githubFileUrl(agent, snap?.defaultBranch);

  return (
    <>
      <Head eyebrow={`${itemLabel} · ${project?.name ?? agent.projectId}`} title={agent.name} onClose={onClose}>
        <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
          <StatusPill status={agent.status} />
          <span className="chip">{agent.framework}</span>
        </div>
      </Head>
      <div className="panel-tabs" role="tablist" aria-label={`${itemLabel} sections`}>
        {tabs.map((name, i) => <button key={name} id={`agent-${id}-${name}-tab`} role="tab" aria-selected={tab === name} aria-controls={`agent-${id}-panel`} tabIndex={tab === name ? 0 : -1} className={tab === name ? "on" : ""} onClick={() => setTab(name)} onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[tabs.length - 1] : tabs[(i + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
          setTab(next);
          document.getElementById(`agent-${id}-${next}-tab`)?.focus();
        }}>{name === "overview" ? "Overview" : name === "output" ? "Output" : name === "workday" ? "Workday" : "Intelligence"}</button>)}
      </div>
      <div className="panel-body selectable" id={`agent-${id}-panel`} role="tabpanel" aria-labelledby={`agent-${id}-${tab}-tab`}>
        {tab === "workday" ? <><RoutinePanel agentId={agent.id}/><AgentPresence agentId={agent.id}/></> : tab === "intelligence" ? <IntelligenceTab agentId={agent.id}/> : tab === "output" ? <AgentOutput agent={agent}/> : <>
        <p style={{ margin: 0, fontSize: 14 }}>{agent.purpose}</p>
        <ClaudeReviewHandoff agent={agent}/>
        <BuildingTasks agentId={agent.id}/>
        <dl className="kv">
          <dt>Project</dt>
          <dd>{project?.name}</dd>
          <AgentOrganizationRows id={agent.id} />
          <dt>Repository</dt>
          <dd>
            <button className="text-btn" style={{ padding: 0 }} onClick={() => select({ kind: "repo", id: agent.repository })}>
              {agent.repository}
            </button>
          </dd>
          {agent.model && (
            <>
              <dt>Model</dt>
              <dd>{agent.model}</dd>
            </>
          )}
          {agent.runtime && (
            <>
              <dt>Runtime</dt>
              <dd>{agent.runtime}</dd>
            </>
          )}
          {agent.trigger && (
            <>
              <dt>Trigger</dt>
              <dd>{agent.trigger}</dd>
            </>
          )}
          {agent.source && (
            <>
              <dt>Source</dt>
              <dd className="mono">
                <CopyValue value={agent.source} title="Copy source path" />
              </dd>
            </>
          )}
          <dt>Last run</dt>
          <dd>
            {last ? `${formatDate(last)} (${relative(last)})` : <span className="muted">Not recorded in the manifest</span>}
            {run && <div className="muted small">From GitHub Actions: {run.conclusion ?? run.status}</div>}
          </dd>
        </dl>
        <div>
          <div className="section-title">Links</div>
          <div className="links">
            {source && (
              <ExternalLink href={source}>
                <Icon name="external" size={14} /> Source on GitHub
              </ExternalLink>
            )}
            <ExternalLink href={`https://github.com/${agent.repository}`}>
              <Icon name="external" size={14} /> Repository
            </ExternalLink>
            {agent.links.map((l) => (
              <ExternalLink key={l.url} href={l.url}>
                <Icon name="external" size={14} /> {l.label}
              </ExternalLink>
            ))}
          </div>
        </div>
        <div>
          <div className="section-title">Activity history</div>
          {history.length === 0 ? (
            <div className="muted small">No history recorded yet. Live run history arrives with the n8n and local adapters in the next phase.</div>
          ) : (
            <ul className="timeline">
              {history.map((h) => (
                <li key={h.id} className={`k-${h.kind}`}>
                  <div className="small">{h.url ? <ExternalLink href={h.url}>{h.title}</ExternalLink> : h.title}</div>
                  <div className="muted small">
                    {formatDate(h.at)} · {h.subtitle}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <AgentMemoryPanel agentId={agent.id} />
        </>}
      </div>
    </>
  );
}

const CONCLUSION_HEALTH: Record<string, Health> = { success: "good", failure: "bad", timed_out: "bad", cancelled: "warn", action_required: "warn" };

type RepoTab = "overview" | "pulls" | "agents" | "activity" | "insights";
const REPO_TABS: { id: RepoTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "pulls", label: "PRs" },
  { id: "agents", label: "Agents & automations" },
  { id: "activity", label: "Activity" },
  { id: "insights", label: "Insights" },
];

function RepoDetail({ name }: { name: string }) {
  const { catalog, repos, refreshing, select, setView, setFilters, clearFilters } = useAtlas();
  const [more, setMore] = useState(false);
  const [tab, setTab] = useState<RepoTab>("overview");
  const state = repos[name];
  const snap = repoData(state);
  const project = catalog.projects.find((p) => projectRepositories(p, catalog.agents).includes(name));
  const agents = catalog.agents.filter((a) => a.repository === name);
  const history = useMemo(() => activityFeed(catalog, repos, { repo: name }), [catalog, repos, name]);
  const indicators = repoHealth(snap, agents.length);
  const workflows = snap ? latestPerWorkflow(snap.runs) : [];
  const languages = snap ? Object.entries(snap.languages).sort((a, b) => b[1] - a[1]) : [];
  const total = languages.reduce((s, [, v]) => s + v, 0);
  const frameworks = [...new Set(agents.map((a) => a.framework))];
  const models = [...new Set(agents.flatMap((a) => (a.model ? [a.model] : [])))];

  return (
    <>
      <Head eyebrow={project ? "Repository · Project resource" : "Repository · Not in the catalog yet"} title={name.split("/")[1]}>
        <div className="mono muted" style={{ marginTop: 4 }}>
          <CopyValue value={name} title="Copy repository name" />
        </div>
        <div className="chips" style={{ marginTop: 10 }}>
          {project && <StatusPill status={project.status} />}
          <HealthBadge health={snap ? overallHealth(indicators) : "unknown"} />
          {snap && <span className="chip">{snap.visibility}</span>}
          {snap?.archived && <span className="chip">Archived</span>}
        </div>
        {project && <button className="ghost-btn" style={{ marginTop: 12 }} onClick={() => select({ kind: "project", id: project.id })}><Icon name="map" size={15} /> Back to {project.name}</button>}
      </Head>
      <div className="panel-tabs" role="tablist" aria-label="Inspector sections">
        {REPO_TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === "agents" && agents.length > 0 && <span className="count">{agents.length}</span>}
          </button>
        ))}
      </div>
      <div className="panel-body selectable" role="tabpanel">
        {tab === "overview" && (
          <>
          {state?.kind === "error" && (
            <RepositoryNotice message={state.message}/>
          )}
          {!snap && state?.kind !== "error" && (refreshing ? <p className="muted small">Checking GitHub…</p> : <RepositoryNotice message="No repository snapshot"/>)}
          {(snap?.description ?? project?.summary) && <p style={{ margin: 0, fontSize: 14 }}>{snap?.description ?? project?.summary}</p>}

          {project && <ProjectOrganization project={project} agents={agents} latest={history[0]} />}

          <section>
            <div className="section-head">
              <div className="section-title">Verified health</div>
              <span className="source">{snap ? `GitHub · synced ${relative(snap.fetchedAt)}` : "Not synced yet"}</span>
            </div>
            <div className="health-grid">
              {indicators.map((i) => (
                <Indicator key={i.key} ind={i} />
              ))}
            </div>
            {workflows.length > 0 && (
              <ul className="runs">
                {workflows.map((r) => (
                  <li key={r.name}>
                    <i className={`h-${r.status !== "completed" ? "unknown" : (CONCLUSION_HEALTH[r.conclusion ?? ""] ?? "unknown")}`} />
                    <span className="grow">
                      <ExternalLink href={r.url}>{r.name}</ExternalLink>
                      <span className="muted"> · {r.status !== "completed" ? r.status.replace("_", " ") : r.conclusion}</span>
                    </span>
                    <span className="muted small" title={formatDateTime(r.createdAt)}>
                      {relative(r.createdAt)}
                    </span>
                    <RerunButton repo={name} run={r} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <div className="section-title">Tech stack</div>
            {total > 0 ? (
              <>
                <div className="lang-bar" role="img" aria-label={languages.map(([l, v]) => `${l} ${Math.round((v / total) * 100)}%`).join(", ")}>
                  {languages.map(([l, v]) => (
                    <i key={l} style={{ flexGrow: v, background: LANG_COLORS[l] ?? "var(--sage-400)" }} />
                  ))}
                </div>
                <div className="lang-legend">
                  {languages.slice(0, 5).map(([l, v]) => (
                    <span key={l} className="health">
                      <i className="lang-dot" style={{ background: LANG_COLORS[l] ?? "var(--sage-400)" }} />
                      {l} <span className="muted">{Math.round((v / total) * 100)}%</span>
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <div className="muted small">{snap ? "GitHub reports no languages for this repository." : "Languages appear after the first sync."}</div>
            )}
            {(frameworks.length > 0 || models.length > 0 || (project?.tags.length ?? 0) > 0) && (
              <div className="chips" style={{ marginTop: 10 }}>
                {frameworks.map((f) => (
                  <span key={f} className="chip">
                    <i className="swatch" style={{ background: frameworkColor(f) }} />
                    {f}
                  </span>
                ))}
                {models.map((m) => (
                  <span key={m} className="chip">
                    {m}
                  </span>
                ))}
                {project?.tags.map((t) => (
                  <span key={t} className="chip muted-chip">
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </section>

          <dl className="kv">
            <dt>Default branch</dt>
            <dd className="mono">{snap?.defaultBranch ?? "–"}</dd>
            <dt>Last push</dt>
            <dd>{snap?.pushedAt ? `${formatDate(snap.pushedAt)} (${relative(snap.pushedAt)})` : "–"}</dd>
            <dt>Stars</dt>
            <dd>{snap ? snap.stars : "–"}</dd>
            <dt>License</dt>
            <dd>{snap ? (snap.license ?? "None") : "–"}</dd>
          </dl>
          <div>
            <div className="section-title">Links</div>
            <div className="links">
              <ExternalLink href={`https://github.com/${name}`}>
                <Icon name="external" size={14} /> Open on GitHub
              </ExternalLink>
              {snap?.homepage && (
                <ExternalLink href={snap.homepage}>
                  <Icon name="external" size={14} /> {snap.homepage.replace(/^https?:\/\//, "")}
                </ExternalLink>
              )}
              {project?.links.map((l) => (
                <ExternalLink key={l.url} href={l.url}>
                  <Icon name="external" size={14} /> {l.label}
                </ExternalLink>
              ))}
              {project && agents.length > 0 && (
                <button
                  className="text-btn link-row"
                  onClick={() => {
                    clearFilters();
                    setFilters({ project: project.id });
                    setView("agents");
                  }}
                >
                  <Icon name="agents" size={14} /> List these agents
                </button>
              )}
              <button className="text-btn link-row" onClick={() => setView("repos")}>
                <Icon name="repos" size={14} /> All repositories
              </button>
            </div>
          </div>
          </>
        )}
        {tab === "agents" && (
          <>
            {agents.length === 0 ? (
              <section>
                <div className="section-title">Agents (0)</div>
                <div className="muted small">{project ? "No agents are registered for this project." : "Add a manifest in catalog/ to register this repository's agents."}</div>
              </section>
            ) : (
              <GroupedAgents agents={agents} onPick={(id) => select({ kind: "agent", id })} />
            )}
          </>
        )}
        {tab === "activity" && (
          <>
          <div>
            <div className="section-title">Recent activity</div>
            {history.length === 0 ? (
              <div className="muted small">{snap ? "No commits or workflow runs in the synced window." : "Activity appears after the first sync."}</div>
            ) : (
              <>
                <ul className="timeline">
                  {history.slice(0, more ? 20 : 6).map((h) => (
                    <li key={h.id} className={`k-${h.kind}`}>
                      <div className="small">{h.url ? <ExternalLink href={h.url}>{h.title}</ExternalLink> : h.title}</div>
                      <div className="muted small" title={formatDateTime(h.at)}>
                        {relative(h.at)} · {h.subtitle}
                      </div>
                    </li>
                  ))}
                </ul>
                {history.length > 6 && (
                  <button className="text-btn small" onClick={() => setMore((m) => !m)}>
                    {more ? "Show less" : `Show ${Math.min(20, history.length) - 6} more`}
                  </button>
                )}
              </>
            )}
          </div>
          </>
        )}
        {tab === "pulls" && <PullRequests repo={name} />}
        {tab === "insights" && <RepoInsights name={name} />}
      </div>
      <div className="panel-foot">
        <ExternalLink href={`https://github.com/${name}`} className="btn primary">
          <Icon name="external" size={14} /> Open repository
        </ExternalLink>
        {project && agents.length > 0 ? (
          <button className="btn" onClick={() => {
    if (!project) return;
    clearFilters();
    setFilters({ project: project.id });
    setView("agents");
  }}>
            <Icon name="agents" size={14} /> View agents & automations
          </button>
        ) : (
          <button className="btn" onClick={() => setView("repos")}>
            <Icon name="repos" size={14} /> All repositories
          </button>
        )}
      </div>
    </>
  );
}

/** Facts computed from what Atlas has synced for one repository; nothing here is estimated. */
function RepoInsights({ name }: { name: string }) {
  const { catalog, repos, uncataloged, select } = useAtlas();
  const snap = repoData(repos[name]);
  const agents = catalog.agents.filter((a) => a.repository === name);
  const flags = useMemo(
    () => attentionItems(catalog, repos, [], Date.now(), uncataloged).filter((i) => i.target && (i.target.id === name || agents.some((a) => a.id === i.target!.id))),
    [catalog, repos, uncataloged, name, agents],
  );
  if (!snap)
    return (
      <>
        <div className="muted small">Insights appear after the first sync with GitHub.</div>
        <IntelPanel repo={name} />
      </>
    );
  const ci = ciSuccess(snap.runs);
  const branch = snap.defaultBranch ?? "the default branch";
  const ciNote = ci.counted
    ? `${ci.ok} of ${ci.counted} finished runs on ${branch}${ci.ignored ? ` · ${ci.ignored} skipped or cancelled, not counted` : ""}`
    : ci.ignored
      ? `Only skipped or cancelled runs on ${branch}`
      : `No finished runs on ${branch} synced`;
  const since = Date.now() - 14 * 86_400_000;
  const recentCommits = snap.commits.filter((c) => Date.parse(c.date) >= since).length;
  const authors = new Set(snap.commits.map((c) => c.author)).size;
  const tiles = [
    { label: "CI success", value: ci.counted ? `${Math.round((ci.ok / ci.counted) * 100)}%` : "Unknown", note: ciNote },
    { label: "Commits, 14 days", value: snap.commits.length ? String(recentCommits) : "Unknown", note: snap.commits.length ? `of the latest ${snap.commits.length} synced` : "No commits synced" },
    { label: "Last push", value: snap.pushedAt ? relative(snap.pushedAt) : "Unknown", note: snap.pushedAt ? formatDate(snap.pushedAt) : "GitHub didn't report it" },
    { label: "Contributors", value: snap.commits.length ? String(authors) : "Unknown", note: snap.commits.length ? "in the synced commits" : "No commits synced" },
    { label: "Open issues + PRs", value: String(snap.openIssues), note: "Reported by GitHub" },
    { label: "Agents & automations", value: String(agents.length), note: residentsLabel(agents.filter(isAiAgent).length, agents.filter(a => !isAiAgent(a)).length) },
  ];
  return (
    <>
      <section>
        <div className="section-head">
          <div className="section-title">At a glance</div>
          <span className="source">GitHub · synced {relative(snap.fetchedAt)}</span>
        </div>
        <div className="insight-grid">
          {tiles.map((t) => (
            <div key={t.label} className="insight">
              <div className="label">{t.label}</div>
              <div className="value">{t.value}</div>
              <div className="note">{t.note}</div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <div className="section-title">Worth a look</div>
        {flags.length === 0 ? (
          <div className="muted small">Nothing flagged for this repository or its agents.</div>
        ) : (
          <ul className="list" style={{ padding: 0 }}>
            {flags.map((f) => (
              <li key={f.id}>
                <button className="list-row" onClick={() => f.target && select(f.target)}>
                  <i className={`sev ${f.severity}`} />
                  <span className="grow">
                    <div className="title">{f.title}</div>
                    <div className="meta">{f.detail}</div>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <IntelPanel repo={name} />
    </>
  );
}
