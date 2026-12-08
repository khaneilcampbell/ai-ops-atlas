import {useEffect,useRef,useState} from 'react';
import {wake} from '../../lib/power';
import {useReducedMotion} from '../../lib/motion';
import type {LightMode} from '../map3d/living';
import {TRAIN_NAME,trainLive,trainRide,type TrainView} from '../map3d/trainRide';
import {trainAboard} from '../map3d/outingPresence';
import {useRoutines} from '../../routine/useRoutineOps';
import {identityFor} from '../../registry/identity';
import {catalog} from '../../catalog';
import {useRideGestures} from './useRideGestures';
import {lookHint} from './useInteriorTrackpad';
import {leaveBuilding} from './store';
import {TRAIN_CARRIAGES,TRAIN_SEATS} from './trainInteriorPlan';
import '../../styles/skyline.css';
import '../../styles/trainRide.css';

/**
 * Inside the Atlas Loop train. The map keeps drawing underneath and its camera rides with the open carriages (TrainRide
 * in the map's scene), so the city and the stations go by outside. This layer holds the controls and the note: who is
 * aboard, by carriage, as the city map shows them (outingPresence.ts), and where the train is.
 */
export default function TrainInterior({light}:{light:LightMode}){
 const [view,setView]=useState<TrainView>('cutaway');
 const reduced=useReducedMotion(),layer=useRef<HTMLElement>(null);
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();leaveBuilding(true);}};window.addEventListener('keydown',close,true);return()=>window.removeEventListener('keydown',close,true);},[]);
 useEffect(()=>{Object.assign(trainRide,{view,yaw:0,pitch:0,zoom:1});wake(400);},[view]);
 useRideGestures(layer,reduced,trainRide);
 // The map's own titles, plaques and view menus would sit over the ride: tuck them away while you are aboard.
 useEffect(()=>{document.body.classList.add('train-riding');return()=>document.body.classList.remove('train-riding');},[]);
 const routines=useRoutines(),[now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const id=window.setInterval(()=>setNow(Date.now()),2000);return()=>window.clearInterval(id);},[]);
 const aboard=trainAboard(routines,now,TRAIN_SEATS.length,TRAIN_CARRIAGES);
 const byCar=Array.from({length:TRAIN_CARRIAGES},(_,i)=>aboard.filter(a=>a.carriage===i).map(a=>identityFor(a.id,catalog.agents).name.split(' ')[0]));
 const where=trainLive.station>=0&&trainLive.stationName?`Stopped at ${trainLive.stationName}`:trainLive.moving?'On the shore track':'Standing on the track';
 const who=aboard.length?byCar.map((names,i)=>names.length?`Carriage ${i+1}: ${names.join(', ')}`:'').filter(Boolean).join(' · '):'No agents aboard now';
 return <section ref={layer} className={`skyline-interior train-interior riding ${light==='night'?'night':''}`} aria-label={`${TRAIN_NAME} interior`}>
  <header className="skyline-interior-head"><button onClick={()=>leaveBuilding(true)} aria-label="Exit the train and return to the station">← Exit train</button><div><small>ATLAS LOOP · TRAIN</small><h2>{view==='window'?'Window seat · Carriage 2':'Three carriages · Open side'}</h2></div><button className="train-view" onClick={()=>setView(v=>v==='window'?'cutaway':'window')} aria-pressed={view==='window'}>{view==='window'?'Open side view':'Window seat view'}</button></header>
  <aside className="skyline-interior-note">{`${who} · ${where} · ${lookHint()}`}<span>{`Visual simulation · Named agents are the ones the city map shows on the train (free time or the way to somewhere, simulated); the rest are unnamed riders · No tickets, bookings or live transit`}</span></aside>
 </section>;
}
