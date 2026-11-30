import {useSyncExternalStore} from 'react';
import {useInteraction} from '../../interaction/store';
import {STATE_LABEL, type ActionId} from '../../interaction/types';
import {ACTIONS} from '../../interaction/actions';
import {CC_ROOM_PREFIX} from '../../interaction/commandCenterObjects';
import {STRATEGY_UNIT_ID} from '../../realism/strategyCenterPlan';

/**
 * A Command Center agent's card in the building view (Interaction Engine, phase 2 of Khaneil's prompt). Its three
 * errands walk the agent there on the engine: to a free chair in the Strategy Center for a meeting, down to a coffee
 * machine (the stair and lift core, a Traveling step, then the walk), and back to its own desk. All three are simulated:
 * no AI call, no workflow, nothing leaves the device. Work at the desk stays the Task Center's, as everywhere.
 */
export function CcAgentCard({agentId,name,onClose}:{agentId:string;name:string;onClose:()=>void}){
 const engine=useInteraction();
 useSyncExternalStore(engine.subscribe,engine.getVersion);
 const sim=engine.agents.get(agentId),cur=engine.current(agentId);
 const objects=[...engine.objects.values()].filter(o=>o.roomId.startsWith(CC_ROOM_PREFIX));
 const firstFree=(ok:(id:string)=>boolean,action:ActionId)=>objects.find(o=>ok(o.id)&&engine.availability(agentId,o.id,action)===null);
 const desk=objects.find(o=>o.type==='computer'&&o.note===`${name}'s desk.`);
 const errands:{label:string;action:ActionId;target?:string}[]=[
  {label:'Attend meeting',action:'meeting',target:firstFree(id=>id.includes(`${STRATEGY_UNIT_ID}-chair`),'meeting')?.id},
  {label:'Get coffee',action:'make_coffee',target:firstFree(id=>id.includes('-coffee-'),'make_coffee')?.id},
  {label:'Back to desk',action:'sit',target:desk&&sim?.objectId!==desk.id?desk.id:undefined},
 ];
 const where=sim?(engine.objects.get(sim.objectId??sim.targetId??'')?.roomName??'Corridor'):'At the desk';
 return <div className="cc-agent-card" role="dialog" aria-label={`${name}: activity`} style={{position:'absolute',right:20,bottom:96,zIndex:31,background:'#f8f4e9f2',border:'1px solid #b99c62',borderRadius:14,padding:'12px 14px',maxWidth:300,font:'13px system-ui',color:'#233c30'}}>
  <strong style={{display:'block',font:'600 14px system-ui'}}>{name}</strong>
  <span style={{display:'block',fontSize:11,color:'#52634f',margin:'2px 0 8px'}}>{sim?STATE_LABEL[sim.state]:'Sitting'} · {where}{cur?` · ${ACTIONS[cur.action].label}`:''}</span>
  <div style={{display:'flex',flexWrap:'wrap',gap:6}}>
   {errands.map(e=><button key={e.label} disabled={!e.target} onClick={()=>{if(e.target)engine.request(agentId,e.target,e.action);}} style={{border:'1px solid #a78d54',background:e.target?'#203d30':'#c9c3b2',color:'#f6edda',borderRadius:16,padding:'7px 11px',cursor:e.target?'pointer':'default'}}>{e.label}</button>)}
   <button onClick={onClose} style={{border:'1px solid #a78d54',background:'transparent',color:'#233c30',borderRadius:16,padding:'7px 11px',cursor:'pointer'}}>Close</button>
  </div>
  <span style={{display:'block',fontSize:10,color:'#6c766b',marginTop:8}}>Simulated errands: no AI call, no workflow. Work is filed in the Task Center.</span>
 </div>;
}
