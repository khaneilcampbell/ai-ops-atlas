import {DEALERSHIP_KEY} from './dealershipPlan';
import {STREET_SHIFT,financialKey} from './financialPlan';
import type {Scene3D} from './scene';

/**
 * Business Operations HQ and its Vendor & Supplier Hub annex in the Financial District's east corner
 * (Khaneil, 2026-11-24). The model is built in Blender from
 * assets/business-operations-hq/build_business_operations_hq.py and shipped as
 * public/models/map/business-operations-hq.glb; the numbers below match that script.
 */
export const BOH_KEY='service:business-operations-hq';
export const BOH_ID='business-operations-hq';
// Nov 24 (Khaneil: "rename business operation hq to Business Operation Center"). The ids (BOH_KEY, BOH_ID, the
// interior's BOH_OFFICE_ID) keep the old wording: saved selections, links and workplaces use them.
export const BOH_NAME='Business Operations Center';
/** Earlier names, still matched in agents' workplace cards and found by search (buildings.yaml former_names). */
export const BOH_FORMER_NAMES:readonly string[]=['Business Operations HQ'];
/** True when a workplace or building name means this building, by its name or an earlier one. */
export const isBohName=(name:string|undefined)=>!!name&&(name===BOH_NAME||BOH_FORMER_NAMES.includes(name));
export const SUPPLIER_HUB_KEY='service:supplier-hub';
export const SUPPLIER_HUB_ID='supplier-hub';
export const SUPPLIER_HUB_NAME='Vendor & Supplier Hub';

/**
 * The map objects that stood on the corner plot. Only their map models are left out of what the map
 * draws: their records, modules, agents, data and ids are unchanged, and the buildings that house their
 * modules (workspace.yaml `merged`) still list them. Budget & Forecasting and Governance & Compliance
 * now sit inside the HQ as floors; Security & Infrastructure stays with the Security & Infrastructure
 * Center.
 */
export const CLEARED_FOR_BOH:readonly string[]=[financialKey('budget'),financialKey('records'),DEALERSHIP_KEY,
 // Nov 24 (Khaneil): the Investment Operations Center's tower too; its module, agents and data move into the HQ's new
 // west wing (BOH_MODEL.westWing), which stands on its ground.
 financialKey('investments'),
 // Nov 24 (Khaneil: "remove data intelligence and financial tower building"): the Data Intelligence Center and the
 // Financial Operations Tower come off the map too. Their modules were already housed in the HQ (workspace.yaml
 // `merged`); their records, agents and ids are unchanged, and the agents' daily self-report walk now goes to the HQ.
 financialKey('residence'),financialKey('banks'),
 // Nov 25 (Khaneil: "remove business operation tower"): Benjaire's own tower (Business Operations Tower, project
 // benjaire-site) too. Only its model leaves the drawn scene (BOH_CLEARED_TOWERS); the city plan, its lot and streets,
 // the project, its repository and automations are unchanged, and links, search and the camera land on the Center,
 // which already shows its connections, telemetry and owning agents.
 'project:benjaire-site'];
/** Catalog projects whose own tower is no longer drawn: it stood beside the Center, which houses its work now. */
export const BOH_CLEARED_TOWERS:readonly string[]=['benjaire-site'];
/** The name the map shows for a project whose tower the Center replaced: the Center's, though the catalog project keeps its own (Khaneil, Nov 25). */
export const projectDisplayName=(p:{id:string;name:string})=>BOH_CLEARED_TOWERS.includes(p.id)?BOH_NAME:p.name;

/** Model dimensions in map units (build_business_operations_hq.py). */
/**
 * The Center's heights in storeys (Khaneil, Nov 25: "have the exterior height design look more like this", the
 * interior's open cutaway): a broad mid-rise whose tower stands only a little above its wings. One set of numbers for
 * the Blender build script (LOWER_TIER, TOWER, PH; a test reads them there), the map and the interior's floor labels.
 */
export const BOH_HEIGHTS={storey:.7,podium:3,lowerTier:3,tower:6,westLower:4,westUpper:4,roundTower:2} as const;
/** The tower's floors per interior level: the lower tier and the set-in upper tier (floor numbers, inclusive). */
export const BOH_TIERS={lower:[BOH_HEIGHTS.podium,BOH_HEIGHTS.podium+BOH_HEIGHTS.lowerTier-1],upper:[BOH_HEIGHTS.podium+BOH_HEIGHTS.lowerTier,BOH_HEIGHTS.podium+BOH_HEIGHTS.tower-1]} as const;
/**
 * Nov 25 (Khaneil: "enlarge it"): how far the Center grew toward its front street, into the ground the street's move
 * (STREET_SHIFT) freed. Its front faces, atrium, plaza, garden court, operations wing front and lanes came forward this
 * far; the back, Vendor & Supplier Hub, garage, yard, skybridge and bridge link stayed. Build script GROW; the grown
 * front numbers below and in the script and interior are written out, and a test checks each moved by exactly this.
 */
export const BOH_GROW=STREET_SHIFT;
export const BOH_MODEL={
 /** Front 4.45 ahead of the HQ's centre (3, grown BOH_GROW on Nov 25), back 5.6 behind it (deepened 2026-11-24). */
 podium:{w:9.6,front:4.45,back:5.6,d:10.05,h:BOH_HEIGHTS.storey*BOH_HEIGHTS.podium},
 tower:{w:7.2,d:8.95,back:.125,top:BOH_HEIGHTS.storey*(BOH_HEIGHTS.podium+BOH_HEIGHTS.tower)},
 crown:BOH_HEIGHTS.storey*(BOH_HEIGHTS.podium+BOH_HEIGHTS.tower)+1.3,
 forecourt:3.1,
 annex:{dx:9.7,dz:1.2,w:3.4,d:3.2,h:1.72},
 walkway:{y:.7,h:.72},
 /** The Investment Operations wing on the HQ's west side, model space [x0, x1, y0, y1] and height (build script WX, WH).
  * Nov 25: its west face reaches x0 = -11.0 and back to y1 = 5.4, so the station bridge lands on its flat glass (the separate link block there is gone). */
 westWing:{x0:-11.0,x1:-4.6,y0:-3.85,y1:5.4,h:2.8},
 /** The wing's set-back upper block (Khaneil 2026-11-24: "make this side of the building taller"): four more storeys. */
 westWingUpper:{x0:-10.0,x1:-4.6,y0:-3.25,y1:4.2,h:2.8+.12+2.8},
 /**
  * The operations wing (Khaneil 2026-11-24, "connected Business Operations campus"), build script OW: an L of a
  * four-storey leg along the front street and a five-storey leg up the east lane, whose upper floors (from the
  * skybridge's floor up) run on to `landing` over the annex's front edge; a one-storey podium joining it to the HQ; one glass skybridge from the
  * tower's east face to that landing ([x0, x1, y0, y1] and deck/roof heights). The courtyard lies between.
  */
 opsWing:{front:[5.8,11.4,-7.75,-6.55],east:[9.9,11.4,-7.75,-2.95],landing:-2.3,podium:[4.4,5.8,-7.75,-1.6],bridge:[3.3,9.9,-2.85,-2.4],bridgeZ:[2.2,2.75],storeys:{front:4,east:5,podium:1}},
} as const;

/**
 * The HQ's grounds (Khaneil, 2026-11-24), in the build script's model space: x east, y toward the back of the
 * plot (map -z), origin at the HQ centre. Each is [x0, x1, y0, y1]; they match BOH_GROUNDS in
 * build_business_operations_hq.py. All of it stays on the plot the HQ already had: no building moves.
 */
export const BOH_GROUNDS={
 garage:[5.2,8.7,1.3,5.2],
 yard:[8.8,12.45,.45,6.1],
 laneEast:[2.8,12.45,-9.025,-8.275],
 laneNorth:[11.7,12.45,-8.275,.45],
 /** Service road up the west side and along the back to the garage (concept diagram, site plan). */
 laneWest:[-11.9,-11.05,-8.3,6.95],
 /** The wing's garden court, between the wing and the district street. */
 westCourt:[-11.0,-4.6,-8.15,-3.85],
 /** Along the strip behind the plot, between the deeper podium and the perimeter rail, into the loading yard. */
 laneBack:[-11.05,12.45,6.1,6.95],
 /** Vehicles in the model: cars in the garage, box trucks and a semi at the loading yard and on the lane. */
 vehicles:{garageCars:14,boxTrucks:2,semis:0},
} as const;

/**
 * The walk-in entrance (Khaneil, 2026-11-24: agents need to be able to enter the building). The doorway in the
 * atrium's front glass is DOOR_W x DOOR_H in the build script, sized past an agent's pass width and standing
 * clear height (agentBody.ts). `approach` is the walk from the district street to just inside the lobby, in
 * model space [x, y] (y toward the back of the plot): down the forecourt's west edge, clear of the planters and
 * the reflecting pool, along the front under the canopy, and in through the door.
 */
export const BOH_ENTRANCE={
 door:{w:.6,h:.62},
 // (Along y = -4.95: between the atrium's stone frame, 0.3 proud of the glass since Nov 24, and the plaza bollards.)
 // From the front street (moved STREET_SHIFT on Nov 25); the door came forward BOH_GROW with the grown front.
 approach:[[-4.65,-8.65],[-4.65,-4.95],[0,-4.95],[0,-4.55],[0,-4.2]],
 /** The Investment Operations wing's own door (Nov 24), under its canopy onto the garden court: from the same street
  * point, along the court's south edge (clear of the fountain and the lawn), and up to the door. */
 wing:{x:-7.6,approach:[[-4.65,-8.65],[-4.65,-7.65],[-7.6,-7.65],[-7.6,-4.2],[-7.6,-3.95]]},
} as const;

/**
 * Getting agents to every part (Khaneil, Nov 28: "add elevators and entrances for agents to be able to access all parts of
 * the buildings to work"), model space [x, y] like BOH_ENTRANCE: the lifts besides the tower's own (the interior's shared
 * lift and stair cores), with the floors (interior levels) each serves, and every way in. Drawn inside
 * (businessHqInteriorPlan.ts: a glass shaft and car on each floor it serves) and outside (bohWaterfront.ts: the glazed
 * overrun on the roof); a test walks every desk from these entrances.
 */
export const BOH_CIRCULATION={
 lifts:[
  // Up the Investment Operations wing to its top deck, where it is the east round tower's lift core.
  {name:'Investment Operations wing',x:-5.6,y:2.6,levels:[0,1,2,3,4,5],roof:0},
  // Up the operations wing's east leg to its roof (overrun on the east leg's green roof).
  {name:'Operations wing',x:10.65,y:-3.4,levels:[0,1,2,3,4,5],roof:5*BOH_HEIGHTS.storey+.12},
  // The Vendor & Supplier Hub's two floors (overrun on its roof, beside the skylight).
  {name:'Vendor & Supplier Hub',x:8.45,y:.05,levels:[0,1],roof:1.72+.3},
 ],
 entrances:[
  {name:'Main entrance',x:0,y:-3.05-BOH_GROW,level:0},
  {name:'Investment Operations wing entrance',x:-7.6,y:-3.85,level:0},
  {name:'Operations wing entrance',x:8.9,y:-7.75,level:0},
  {name:'Vendor & Supplier Hub entrance',x:8.9,y:-2.8,level:0},
  {name:'Station bridge',x:-11.0,y:4.31,level:2},
 ],
} as const;

/** The approach as map points [x, y, z] at ground level, street first. */
export function businessHqApproach(p:BusinessHqPlan,door:'main'|'wing'='main'):[number,number,number][]{
 return (door==='wing'?BOH_ENTRANCE.wing.approach:BOH_ENTRANCE.approach).map(([x,y])=>[p.x+x,0,p.z-y]);
}
/** Rooms of the Investment Operations wing (the interior's wing floors): agents placed in one walk in at the wing door. */
export const BOH_WING_ROOMS=['Investment Operations','Portfolio and holdings','Trade journal and reporting','Risk limits','Investment research'] as const;

/** The ground floor, after the architectural concept diagram (Khaneil, 2026-11-24). */
export const BOH_GROUND_FLOOR=[
 {zone:'Main lobby and security reception',where:'Front, under the gold canopy'},
 {zone:'Double-height atrium',where:'Centre, open to the rooflight, planted balconies above'},
 {zone:'Business operations area',where:'West wing'},
 {zone:'Meeting rooms',where:'East wing'},
 {zone:'Finance and forecasting suite',where:'Rear west'},
 {zone:'Governance and compliance suite',where:'Rear east'},
 {zone:'Lift and stair cores',where:'Either side of the atrium'},
 {zone:'Investment Operations wing',where:'West, eight storeys (four, then four set back over a planted terrace), with its own garden court'},
 {zone:'Operations wing',where:'East, an L round the street corner: four storeys on the front street, five up the east lane, its own entrance on the street'},
 {zone:'Podium link',where:'East, one storey joining the HQ to the operations wing at ground level'},
] as const;
/** The Vendor & Supplier Hub's floor, reached by the covered bridge. */
export const SUPPLIER_HUB_ROOMS=['Receiving','Storage','Work area'] as const;

/** What is around the HQ, for its panel. */
export const BOH_GROUNDS_INFO=[
 {label:'Parking garage',summary:'Three open decks and a roof deck north of the walkway, with planted screens, a stair and lift core and a gold P sign over the entrance.'},
 {label:'Loading yard',summary:'Behind the Vendor & Supplier Hub: two dock doors under a roofed loading shed, with two box trucks backed in.'},
 {label:'Investment Operations wing',summary:'Eight storeys on the west side, where the Investment Operations Center stood: a four-storey block of rounded green glass with bronze fins and a gold canopy, then four more storeys set back over a planted terrace, a green roof with trees, and a garden court with a fountain.'},
 {label:'Service roads',summary:'The east lane continues the street past the plaza and up the annex\'s east side to the loading yard; the west road runs up the HQ\'s west side and along the strip by the rail into the loading yard, closing the loop.'},
 {label:'Rear roof garden',summary:'On the deeper podium behind the tower: trees, planters and a gold pergola over a bench.'},
 {label:'Operations wing',summary:'An L-shaped wing wrapping the front street corner: four storeys along the street and five up the east lane, in the same ivory stone and green-gray glass with champagne fins, rounded corners, a planted terrace and green roof, and its own entrance under a champagne canopy. A one-storey podium joins it to the HQ, and an enclosed glass skybridge crosses the courtyard from the tower to its fourth floor.'},
 {label:'Courtyard',summary:'Landscaped, between the HQ and the operations wing: a lawn, two trees and flowering shrubs, under the skybridge.'},
 {label:'Gardens',summary:'A grove, flowering shrubs and a hedge by the annex, street trees along the front, and pines and a hedge behind the tower.'},
] as const;

/** The HQ's floors, ground up: what each one holds. */
export const BOH_FLOORS=[
 {floor:'Lobby',label:'Lobby and atrium',summary:'Double-height lobby under the gold canopy with a walk-in doorway agents use, opening into the full-height glass atrium.'},
 {floor:'1',label:'Business operations',summary:'The Business Operations Center module: clients, operations and the business tab.'},
 {floor:'2',label:'Budget & Forecasting',summary:'Budget vs actual and cash forecast datasets (finance.yaml), moved in from the Budget & Forecasting Center.'},
 {floor:'3',label:'Governance & Compliance',summary:`Floors ${BOH_TIERS.lower[0]} to ${BOH_TIERS.lower[1]}, the tower's lower tier: the Identity & Governance module and its records, moved in from the Governance & Compliance Center.`},
 {floor:'4',label:'Executive floor',summary:`Floors ${BOH_TIERS.upper[0]} to ${BOH_TIERS.upper[1]}, the set-in upper tier and the top floor: boardroom, executive offices and lounge, with the planted step terrace round it.`},
 {floor:'Roof',label:'Roof terrace',summary:'Planted terrace with a gold pergola beside a dark green rooftop block, over a set-back top floor.'},
] as const;

export interface BusinessHqPlan {
 /** Centre of the HQ footprint (podium), map units. */
 x:number;z:number;
 annex:{x:number;z:number};
}

/** Where the HQ stands: the corner plot east of the Investment Operations Center, on the Financial District street. */
export function planBusinessHq(scene:Pick<Scene3D,'dealership'>):BusinessHqPlan|undefined{
 const lot=scene.dealership?.lot;if(!lot)return undefined;
 const x=lot.x-1.75,z=lot.z+5.5;
 return {x,z,annex:{x:x+BOH_MODEL.annex.dx,z:z+BOH_MODEL.annex.dz}};
}

/** Footprints a click or the camera frames: the HQ with its forecourt, and the annex with its walkway. */
export function businessHqFootprints(p:BusinessHqPlan){
 const {podium,annex,forecourt,crown}=BOH_MODEL;
 return {
  // The HQ with its forecourt and its Investment Operations wing (west), as one frame.
  hq:{x:p.x+(BOH_MODEL.westWing.x0+podium.w/2)/2,z:p.z+(forecourt+podium.front-podium.back)/2,w:podium.w/2-BOH_MODEL.westWing.x0,d:podium.front+podium.back+forecourt,y1:crown},
  annex:{x:p.annex.x,z:p.annex.z,w:annex.w,d:annex.d,y1:annex.h},
  // Nov 28 (consistent hover): the whole Center as one box for its highlight and pick, the main building, its forecourt,
  // the Investment Operations wing and the operations wing with its podium link (the hub keeps its own).
  whole:wholeBox(p),
 };
}

/** The Center's whole footprint (model space bounds of every building part), as a map box with its top. */
function wholeBox(p:BusinessHqPlan){
 const {podium,westWing,opsWing,forecourt,crown}=BOH_MODEL,xs=[westWing.x0,podium.w/2,opsWing.front[1],opsWing.east[1]],ys=[-podium.front-forecourt,podium.back,westWing.y1,opsWing.front[2]];
 const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
 return {x:p.x+(x0+x1)/2,z:p.z-(y0+y1)/2,w:x1-x0,d:y1-y0,y1:crown};
}
/** The grounds as map rects (x/z centre, w/d), for clearing city trees and for tests. */
export function businessHqGrounds(p:BusinessHqPlan){
 const r=([x0,x1,y0,y1]:readonly number[])=>({x:p.x+(x0+x1)/2,z:p.z-(y0+y1)/2,w:x1-x0,d:y1-y0});
 const {garage,yard,laneEast,laneNorth,laneWest,laneBack,westCourt}=BOH_GROUNDS,w=BOH_MODEL.westWing,o=BOH_MODEL.opsWing;
 return {garage:r(garage),yard:r(yard),laneEast:r(laneEast),laneNorth:r(laneNorth),laneWest:r(laneWest),laneBack:r(laneBack),westCourt:r(westCourt),westWing:r([w.x0,w.x1,w.y0,w.y1]),
  opsFront:r(o.front),opsEast:r(o.east),opsPodium:r(o.podium),courtyard:r([o.podium[1],o.east[0],o.front[3],o.east[3]])};
}

/** The covered walkway between the HQ podium and the annex. */
function walkway(p:BusinessHqPlan){const x0=p.x+BOH_MODEL.podium.w/2,x1=p.annex.x-BOH_MODEL.annex.w/2;return {x:(x0+x1)/2,z:p.annex.z,w:x1-x0,d:.9};}

/**
 * The scene as drawn: the cleared corner objects left out and the HQ added. The planned scene is not
 * changed, so streets, rail, traffic and every planner keep the same ground.
 */
export function presentBusinessHq<S extends Scene3D>(scene:S):S{
 const hq=planBusinessHq(scene);if(!hq)return scene;
 const gone=new Set(CLEARED_FOR_BOH);
 // Trees and shrubs planted on the cleared plot would stand inside the HQ, its forecourt or its grounds.
 const f=businessHqFootprints(hq),inside=(p:{x:number;z:number})=>[f.hq,f.annex,walkway(hq),...Object.values(businessHqGrounds(hq))].some(r=>Math.abs(p.x-r.x)<r.w/2+.35&&Math.abs(p.z-r.z)<r.d/2+.35);
 const fd=scene.financial,financial=fd&&{...fd,buildings:fd.buildings.filter(b=>!gone.has(financialKey(b.id))),perimeterTrees:fd.perimeterTrees.filter(([x,z])=>!inside({x:fd.x+x,z:fd.z+z}))};
 const towers=scene.towers.filter(t=>!BOH_CLEARED_TOWERS.includes(t.projectId));
 return {...scene,...(financial?{financial}:{}),towers,dealership:gone.has(DEALERSHIP_KEY)?undefined:scene.dealership,businessHq:hq,
  trees:scene.trees.filter(t=>!inside(t)),bushes:scene.bushes.filter(b=>!inside(b))};
}
