import {openLot} from "../map3d/openLot";
import {financialInteriorBrand} from "../map3d/financialBrands";
import {HILLS} from "../map3d/hillsPlan";
import {AIRPORT_BUILDINGS} from "../map3d/airportBuildings";
import {airportPoint} from "../map3d/airport";
import {clearInteriorFootprint,interiorGroundY} from "./exteriorClearance";
import {useMemo,useState} from "react";
import {useFrame} from "@react-three/fiber";
import {quarterOf} from "../map3d/trackpad";
import {useAtlas} from "../../state";
import {useReducedMotion} from "../../lib/motion";
import {load} from "../../lib/storage";
import {layoutMap,keepRemovedLots,type GroupBy} from "../mapLayout";
import {catalog as fullCatalog} from "../../catalog";
import {buildScene} from "../map3d/scene";
import {Traffic,Vehicles} from "../map3d/living";
import {presentTeamResidence} from "../map3d/teamResidence";
import {presentCommunityCafe} from "../map3d/cafeSite";
import {presentCommandCenterWalk} from "../map3d/commandCenterWalk";
import {Terrain,Landscape,Towers,Bridges,Kiosks,useGeometries,useMaterials,type PickHandlerSet} from "../map3d/models";
export default function CityOutside({building="",projectId,span=16,clearSpan=span,elevation=0,allFloors=false,anchorAt,scaleOverride,extras}:{building?:string;projectId?:string;span?:number;
  /** Width of the interior to keep trees, rocks and paths out of, when it is wider than `span` (Circa's podium). */
  clearSpan?:number;elevation?:number;allFloors?:boolean;
  /** A map position to centre on, for buildings that are not towers or shops. */
  anchorAt?:(scene:ReturnType<typeof buildScene>)=>{x:number;z:number}|undefined;
  /** Interior units per map unit, for buildings drawn to their map footprint (Atlas Galleria). */
  scaleOverride?:(scene:ReturnType<typeof buildScene>)=>number|undefined;
  /** Extra map pieces drawn in the same frame as the city, such as a building's own plaza. */
  extras?:(c:{scene:ReturnType<typeof buildScene>;g:ReturnType<typeof useGeometries>;m:ReturnType<typeof useMaterials>})=>import("react").ReactNode}) {
  const reduced=useReducedMotion();
  const traffic=load<boolean>("mapTraffic",true);
  const {catalog,uncataloged}=useAtlas();
  const grouping=load<GroupBy>("mapProjectGrouping","district");
  // Nov 29: the Team Residence Towers stand where the map draws them (teamResidence.ts), so their interior's city follows.
  const source=useMemo(()=>presentCommandCenterWalk(presentCommunityCafe(presentTeamResidence(buildScene(layoutMap(keepRemovedLots(catalog,fullCatalog),uncataloged,grouping))))),[catalog,uncataloged,grouping]);
  const g=useGeometries(),m=useMaterials();
  const park=openLot(source.parks);
  const pick=useMemo<PickHandlerSet>(()=>({of:keys=>({keys,over:()=>{},out:()=>{},click:()=>{}})}),[]);
  const airportBuilding=AIRPORT_BUILDINGS.find(b=>b.name===building);
  const airportAnchor=airportBuilding&&source.airport?{x:airportPoint(source.airport,airportBuilding.x,airportBuilding.z)[0],z:source.airport.z+airportBuilding.z}:undefined;
  const hillsAnchor=building==="Atlas Hills"&&source.hills?{x:source.hills.x+HILLS.mansion.x,z:source.hills.z+HILLS.mansion.z}:undefined;
  const financialBuilding=source.financial?.buildings.find(b=>b.id===financialInteriorBrand(building)?.id);
  const financialAnchor=financialBuilding&&source.financial?{x:source.financial.x+financialBuilding.x,z:source.financial.z+financialBuilding.z}:undefined;
  const mallAnchor=building==="Atlas Marketplace"&&source.mall?{x:source.mall.cx,z:source.mall.cz}:undefined;
  const anchor=mallAnchor??anchorAt?.(source)??financialAnchor??hillsAnchor??airportAnchor??(projectId?source.towers.find(t=>t.projectId===projectId):source.kiosks.find(k=>k.name===building));
  // The mall interior is drawn to its map footprint, so the city around it lines up with the lot.
  const scale=scaleOverride?.(source)??(mallAnchor&&source.mall?span/(source.mall.rx*2):Math.max(4,span/4)),cx=anchor?.x??(park?park.x+park.w/2:0),cz=anchor?.z??(park?park.z+park.d/2:0);
  const scene=useMemo(()=>clearInteriorFootprint(source,cx,cz,(clearSpan/2+2)/scale),[source,cx,cz,clearSpan,scale]);
  // In the all-floors view, neighbours in the quarter the camera looks from would hide the
  // building. The camera can turn all the way round, so follow it, re-rendering only when it
  // crosses into another quarter.
  const [q,setQ]=useState<{x:1|-1;z:1|-1}>({x:1,z:1});
  useFrame(({camera})=>{if(!allFloors)return;const n=quarterOf(camera.position);if(n.x!==q.x||n.z!==q.z)setQ(n);});
  const visible=(p:{x:number;z:number})=>!allFloors||(p.x-cx)*q.x<0||(p.z-cz)*q.z<0||Math.hypot(p.x-cx,p.z-cz)>span/scale+5;
  if(!park&&!anchor)return null;
  // The city drops by the ground height plus the lobby slab's depth, which puts every lobby on the ground.
  return <group scale={scale} position={[-cx*scale,-interiorGroundY()*scale-0.35-elevation,-cz*scale]}>
    <Traffic scene={scene} g={g} m={m} moving={!reduced}/>{traffic&&<Vehicles scene={scene} g={g} m={m} moving={!reduced}/>}
    <Terrain scene={scene} g={g} m={m} onTerrace={pick.of([])}/><Bridges scene={scene} g={g} m={m}/><Landscape scene={scene} g={g} m={m}/><Towers towers={scene.towers.filter(t=>t.projectId!==projectId&&visible(t))} strays={scene.strays.filter(visible)} health={new Map()} g={g} m={m} pick={pick}/><Kiosks kiosks={scene.kiosks.filter(k=>k.name!==building&&visible(k))} g={g} m={m} pick={pick}/>{extras?.({scene,g,m})}
  </group>;
}
