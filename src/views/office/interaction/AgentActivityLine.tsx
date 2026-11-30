import { ACTIONS } from "../../../interaction/actions";
import { useInteraction } from "../../../interaction/store";
import { STATE_LABEL } from "../../../interaction/types";

/**
 * The agent's profile line for the interaction engine: what it is doing in an Atlas room right now and what is
 * queued, read from the same engine as the room's activity queue (no second copy). Nothing when it isn't in a room.
 */
export function AgentActivityLine({ agentId }: { agentId: string }) {
  const e = useInteraction();
  const me = e.agents.get(agentId);
  if (!me) return null;
  const cur = e.current(agentId);
  const o = cur ? e.objects.get(cur.objectId) : me.objectId ? e.objects.get(me.objectId) : undefined;
  const next = e.queueOf(agentId).length;
  return (
    <>
      <div className="section-title">In Atlas now</div>
      <p className="small">
        {STATE_LABEL[me.state]}{cur ? `: ${ACTIONS[cur.action].label}` : ""}{o ? ` at ${o.label}, ${o.roomName} (${o.buildingName}, ${o.floorName})` : ""}.
        {next ? ` ${next} more queued.` : ""}
        {cur?.taskId ? " Its work is a Task Center task; the agent shows Working only while that task runs." : ""}
      </p>
    </>
  );
}
