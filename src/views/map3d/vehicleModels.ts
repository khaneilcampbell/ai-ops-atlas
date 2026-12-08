import type {VehicleKind} from "./vehicles";
import {TRANSPORT} from "./transportScale";
import {ATLAS_POD} from "./atlasPod";
export {ATLAS_POD};
/** One box of a vehicle, in its own frame: forward is +x, up is +y, bottom-anchored. */
export type Part = { at: [number, number, number]; size: [number, number, number]; color: string | null };

/** Models are drawn at this size; the path lanes leave room for it. */
export const SCALE = TRANSPORT.vehicleScale;
const TIRE = "#262b2e";
const GLASS = "#3d4d55";
const TRIM = "#ece3cc";
const wheels = (dx: number): Part[] =>
  [-1, 1].flatMap((f) => [-1, 1].map((sd) => ({ at: [f * dx, 0, sd * 0.045], size: [0.044, 0.04, 0.022], color: TIRE }) as Part));

/** Low-poly models; null color means the vehicle's own paint. */
const BASE_MODELS: Record<Exclude<VehicleKind,"atlas"|"taxi"|"pickup"|"semi"|"gwagon"|"bmw"|"convertible">, { parts: Part[]; nose: number; lightY: number }> = {
  sports: {
    parts:[...wheels(0.074),
      {at:[0,0.012,0],size:[0.235,0.028,0.105],color:null},
      {at:[0.064,0.04,0],size:[0.105,0.012,0.1],color:null},
      {at:[-0.025,0.042,0],size:[0.098,0.025,0.083],color:GLASS},
      {at:[-0.03,0.067,0],size:[0.065,0.008,0.078],color:null},
      {at:[-0.096,0.062,0],size:[0.022,0.008,0.119],color:TIRE},
      {at:[-0.096,0.04,-0.035],size:[0.01,0.022,0.008],color:TIRE},
      {at:[-0.096,0.04,0.035],size:[0.01,0.022,0.008],color:TIRE},
      {at:[0.118,0.019,-0.018],size:[0.006,0.018,0.022],color:TIRE},
      {at:[0.118,0.019,0.018],size:[0.006,0.018,0.022],color:TIRE},
      {at:[0,0.012,-0.055],size:[0.2,0.008,0.008],color:TIRE},
      {at:[0,0.012,0.055],size:[0.2,0.008,0.008],color:TIRE}],
    nose:0.118,lightY:0.03
  },
  delivery: {parts:[...wheels(0.08),{at:[0,0.014,0],size:[0.25,0.11,0.106],color:null},{at:[0.097,0.07,0],size:[0.055,0.043,0.11],color:GLASS},{at:[-0.035,0.054,0],size:[0.13,0.012,0.11],color:"#55bde7"}],nose:0.125,lightY:0.04},
  parcel: {parts:[...wheels(0.08),{at:[0,0.014,0],size:[0.25,0.12,0.106],color:null},{at:[0.1,0.075,0],size:[0.052,0.045,0.11],color:GLASS},{at:[-0.03,0.068,0],size:[0.14,0.014,0.11],color:"#dcaf4d"}],nose:0.125,lightY:0.04},
  bus: {parts:[...wheels(0.13),{at:[0,0.014,0],size:[0.35,0.12,0.108],color:null},{at:[0,0.07,0],size:[0.32,0.045,0.112],color:GLASS},{at:[0,0.052,0],size:[0.35,0.014,0.113],color:"#2473b9"},...[-0.1,-0.04,0.02,0.08,0.14].map(x=>({at:[x,0.07,0] as [number,number,number],size:[0.009,0.045,0.114] as [number,number,number],color:TRIM}))],nose:0.175,lightY:0.04},
  sedan: {
    parts: [
      ...wheels(0.06),
      { at: [0, 0.014, 0], size: [0.2, 0.044, 0.1], color: null },
      { at: [-0.012, 0.058, 0], size: [0.11, 0.038, 0.088], color: GLASS },
      { at: [-0.012, 0.096, 0], size: [0.096, 0.008, 0.078], color: null },
    ],
    nose: 0.1,
    lightY: 0.036,
  },
  van: {
    parts: [
      ...wheels(0.075),
      { at: [0, 0.014, 0], size: [0.24, 0.098, 0.106], color: null },
      { at: [0.106, 0.064, 0], size: [0.03, 0.036, 0.098], color: GLASS },
      { at: [0.065, 0.068, 0], size: [0.05, 0.03, 0.109], color: GLASS },
      { at: [-0.04, 0.05, 0], size: [0.12, 0.012, 0.109], color: TRIM },
    ],
    nose: 0.12,
    lightY: 0.04,
  },
  service: {
    parts: [
      ...wheels(0.08),
      { at: [0.07, 0.014, 0], size: [0.1, 0.088, 0.106], color: null },
      { at: [0.098, 0.064, 0], size: [0.046, 0.03, 0.109], color: GLASS },
      { at: [-0.056, 0.014, 0], size: [0.15, 0.05, 0.106], color: TRIM },
      { at: [-0.056, 0.064, 0], size: [0.11, 0.03, 0.08], color: "#7f8a83" },
      { at: [0.07, 0.102, 0], size: [0.026, 0.014, 0.05], color: "#c9a35a" },
    ],
    nose: 0.12,
    lightY: 0.04,
  },
};

export const MODELS:Record<VehicleKind,{parts:Part[];nose:number;lightY:number}>={
 ...BASE_MODELS,
 taxi:{...BASE_MODELS.sedan,parts:[...BASE_MODELS.sedan.parts,{at:[0,.108,0],size:[.05,.022,.055],color:'#edbd35'},...[-1,1].map(side=>({at:[0,.045,side*.051] as [number,number,number],size:[.11,.013,.004] as [number,number,number],color:'#252d30'}))]},
 pickup:{nose:.14,lightY:.04,parts:[...wheels(.09),{at:[0,.014,0],size:[.28,.055,.11],color:null},{at:[.055,.069,0],size:[.12,.065,.1],color:GLASS},{at:[.055,.134,0],size:[.12,.01,.105],color:null},{at:[-.09,.07,0],size:[.095,.01,.085],color:TIRE}]},
 gwagon:{nose:.125,lightY:.04,parts:[...wheels(.083),{at:[0,.014,0],size:[.25,.075,.112],color:null},{at:[-.025,.089,0],size:[.18,.06,.106],color:GLASS},{at:[-.025,.149,0],size:[.19,.012,.112],color:null},{at:[.127,.04,0],size:[.008,.045,.08],color:'#85939b'},{at:[-.132,.05,0],size:[.018,.065,.065],color:TIRE}]},
 bmw:BASE_MODELS.sports,
 convertible:{nose:.125,lightY:.03,parts:[...wheels(.08),{at:[0,.014,0],size:[.25,.04,.105],color:null},{at:[.052,.054,0],size:[.016,.045,.09],color:GLASS},{at:[-.034,.045,-.025],size:[.035,.034,.032],color:'#d3bb8a'},{at:[-.034,.045,.025],size:[.035,.034,.032],color:'#d3bb8a'},{at:[-.1,.054,0],size:[.05,.015,.1],color:null},...[-1,1].map(side=>({at:[.08,.055,side*.018] as [number,number,number],size:[.08,.004,.012] as [number,number,number],color:'#ece3cc'}))]},
 atlas:{nose:.115,lightY:.034,parts:atlasPodParts()},
 semi:{nose:.28,lightY:.045,parts:[{at:[.19,.015,0],size:[.18,.085,.11],color:null},{at:[.18,.1,0],size:[.08,.05,.105],color:GLASS},{at:[-.09,.05,0],size:[.34,.13,.11],color:'#d5d8d5'},...[-1,1].flatMap(side=>[{at:[.22,0,side*.046] as [number,number,number],size:[.04,.04,.02] as [number,number,number],color:TIRE},...[.09,.04,-.18,-.23].flatMap(x=>[.035,.057].map(z=>({at:[x,0,side*z] as [number,number,number],size:[.04,.04,.018] as [number,number,number],color:TIRE})))])]},
};


function atlasPodParts(): Part[] {
  const P = ATLAS_POD, H = P.roof - P.belt, seat = "#3e3430";
  return [
    ...wheels(0.066),
    { at: [-0.01, P.sill, 0], size: [0.22, P.belt - P.sill, 0.104], color: null },
    // It drives itself: one bench at the back, facing forward, with a low back, so nothing hides the rider.
    { at: [P.seatX, P.belt, 0], size: [0.03, P.seatTop - P.belt, 0.084], color: seat },
    { at: [P.seatX - 0.018, P.belt, 0], size: [0.006, 0.03, 0.084], color: seat },
    // A low dash under the windscreen.
    { at: [P.front - 0.008, P.belt, 0], size: [0.012, 0.012, 0.09], color: seat },
    // Corner pillars and the roof; the windows between them are glass (living.tsx ATLAS_GLASS), so you see in.
    ...[P.front, P.back].flatMap((x) => [-1, 1].map((sd): Part => ({ at: [x, P.belt, sd * P.halfWidth], size: [0.008, H, 0.008], color: null }))),
    // The roof is a frame round a glass panel, so from the map's view from above you still see the rider.
    ...[P.front, P.back].map((x): Part => ({ at: [x, P.roof, 0], size: [0.012, 0.01, 2 * P.halfWidth + 0.006], color: null })),
    ...[-1, 1].map((sd): Part => ({ at: [(P.front + P.back) / 2, P.roof, sd * P.halfWidth], size: [P.front - P.back + 0.012, 0.01, 0.008], color: null })),
  ];
}

/** The Atlas car's window panes, in its own frame (roof, front, back, both sides), between the pillars. */
export function atlasPodGlass(): Part[] {
  const P = ATLAS_POD, H = P.roof - P.belt, mid = (P.front + P.back) / 2, len = P.front - P.back - 0.008, wide = 2 * P.halfWidth - 0.008;
  return [
    { at: [mid, P.roof + 0.004, 0], size: [len, 0.002, wide], color: P.glass },
    { at: [P.front, P.belt, 0], size: [0.002, H, wide], color: P.glass },
    { at: [P.back, P.belt, 0], size: [0.002, H, wide], color: P.glass },
    { at: [mid, P.belt, -P.halfWidth], size: [len, H, 0.002], color: P.glass },
    { at: [mid, P.belt, P.halfWidth], size: [len, H, 0.002], color: P.glass },
  ];
}

/** Exact body extents, also used by clearance checks instead of an unrelated truck size. */
export function vehicleBounds(kind:VehicleKind){
 const parts=MODELS[kind].parts;
 return {front:Math.max(...parts.map(p=>(p.at[0]+p.size[0]/2)*SCALE)),rear:Math.min(...parts.map(p=>(p.at[0]-p.size[0]/2)*SCALE)),halfWidth:Math.max(...parts.map(p=>(Math.abs(p.at[2])+p.size[2]/2)*SCALE))};
}
