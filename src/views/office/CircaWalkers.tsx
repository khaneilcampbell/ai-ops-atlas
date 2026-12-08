import {useEffect,useMemo,useState} from "react";
import {Html} from "@react-three/drei";
import {AgentFigure} from "./AgentFigure";
import type {CircaTower} from "./circaFloors";
import {bedroomOf,circaResidents,homeStateAt,livingOf,type CircaResident,type HomeState} from "./circaHomes";
import {useRoutines} from "../../routine/useRoutineOps";
import {useTimeZone} from "../../lib/timezone";
import type {AgentJob} from "../../catalog/agentJobs";
import {catalog} from "../../catalog";
import {cityFigureFor,type CityFigure} from "../../registry/cityFigures";
import {identityFor,type ResolvedIdentity} from "../../registry/identity";
import {AgentAvatar} from "../../components/AgentIdentity";

/** A resident as drawn: who, in its own city look, portrait and persona name, and whether its day has it home now. */
export type CircaResidentNow=CircaResident&{figure:CityFigure|null;identity:ResolvedIdentity;state:HomeState};

/**
 * The agents who live in Team Residence Towers, each in the apartment its home card names, home or out by the same
 * day the city map draws (circaHomes.ts homeStateAt), so each one is in one place at a time. Re-checked every 20 s,
 * so one who comes home appears without leaving the building.
 */
export function useCircaResidents(jobs:readonly AgentJob[]):CircaResidentNow[]{
  const routines=useRoutines(),tz=useTimeZone();
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const id=window.setInterval(()=>setNow(Date.now()),20_000);return()=>window.clearInterval(id);},[]);
  const residents=useMemo(()=>circaResidents(jobs,id=>!!cityFigureFor(id)).map(r=>({...r,figure:cityFigureFor(r.id),identity:identityFor(r.id,catalog.agents,r.name)})),[jobs]);
  return useMemo(()=>residents.map(r=>({...r,state:homeStateAt(r.id,routines.get(r.id),now,tz)})),[residents,routines,now,tz]);
}

/** The residence draws the city rig at furniture scale: the same height the residents stood at before, about 1.5. */
const RESIDENT_HEIGHT=1.5;

/** Residents who live on this level, in this tower. The podium (lobby, pool deck) has none: nobody lives there. */
export function residentsOn(residents:readonly CircaResidentNow[],level:number,tower?:CircaTower){
  return residents.filter(r=>r.home.level===level&&r.home.tower===tower);
}

/** Residents drawn inside on this level: only those home now. The rest are out on the city map. */
export function residentsHomeOn(residents:readonly CircaResidentNow[],level:number,tower?:CircaTower){
  return residentsOn(residents,level,tower).filter(r=>r.state.home);
}

/**
 * The residents home now on one tower floor, each standing in its own living room (its bedroom at night), with its portrait and
 * persona name overhead in the all-floors view (the same portraits as the Agents tab); on a single floor the
 * apartment label carries the portrait instead, so the two don't overlap. Selecting one says who it is and where.
 */
/** A flatmate stands beside the first resident, not inside them (shared apartments, 2026-12-06). */
const ROOMMATE_GAP=0.7;

export function CircaWalkers({level,tower,residents,chips=true,onPick,onSuite}:{level:number;tower?:CircaTower;residents:CircaResidentNow[];chips?:boolean;onPick?:(text:string)=>void;onSuite?:(unit:string)=>void}) {
  const here=residentsHomeOn(residents,level,tower);
  return <group>{here.map(r=>{
    const spot=r.state.home&&r.state.night?bedroomOf(r.home):livingOf(r.home),who=`${r.identity.name} · ${r.identity.role} · Apartment ${r.home.unit} · ${r.state.note}`;
    return <group key={r.id} position={[spot.x+(r.roommate??0)*ROOMMATE_GAP,0.03,spot.z]} onClick={e=>{e.stopPropagation();onPick?.(who);onSuite?.(r.home.unit);}}>
      <AgentFigure figure={r.figure} height={RESIDENT_HEIGHT}/>
      {chips&&<Html position={[0,2.05,0]} center zIndexRange={[40,30]}>
        <button className="circa-resident-chip" onClick={()=>{onPick?.(who);onSuite?.(r.home.unit);}} aria-label={`${r.identity.name}, ${r.identity.role}, AI agent, apartment ${r.home.unit}`}>
          <AgentAvatar identity={r.identity} size={26}/><b>{r.identity.name.split(" ")[0]}</b>
        </button>
      </Html>}
    </group>;
  })}</group>;
}
