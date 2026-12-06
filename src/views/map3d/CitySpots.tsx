import { useId, useState } from "react";
import { ACTIONS } from "../../interaction/actions";
import type { ActionId } from "../../interaction/types";
import { requestFreeTime, type FreeTimeChoice } from "../../routine/freeTime";
import type { Routine } from "../../routine/routine";
import { doingText, objectOccupants, useCityObjects, type CityObject } from "./cityObjects";
import type { RosterRow } from "./cityRoster";
import { useCitySocial } from "./citySocial";
import { listNames } from "../../lifestyle/social";

/**
 * City spots (Living City step 4): pick a spot from the city object registry, pick an agent in its free time, choose
 * what it does there. Sending is a free-time request for that spot (freeTime.ts), so it only changes the map picture.
 */
export function CitySpots({ idle, rows, routines, now, onSent }: { idle: RosterRow[]; rows: RosterRow[]; routines: ReadonlyMap<string, Routine>; now: number; onSent(text: string): void }) {
  const objects = useCityObjects();
  const [spot, setSpot] = useState("");
  const [agent, setAgent] = useState("");
  const [invited, setInvited] = useState<string[]>([]);
  const social = useCitySocial();
  const ids = { spot: useId(), agent: useId() };
  const here = objectOccupants(routines, now);
  const name = (id: string) => rows.find((r) => r.personaId === id)?.identity.name.split(" ")[0] ?? id;
  if (!objects.length) return <p className="ca-note">City spots appear once the 3D map has laid out the city.</p>;
  const obj: CityObject | undefined = objects.find((o) => o.option === spot);
  const who = obj ? (here.get(obj.option) ?? []) : [];
  const full = !!obj && who.length >= obj.capacity;
  const pickedAgent = idle.find((r) => r.personaId === agent) ?? null;
  // Friends of the picked agent who are free now, while the spot has room for them too (step 5 invitations).
  const room = obj ? obj.capacity - who.length - 1 : 0;
  const friends = pickedAgent ? (social.graph.get(pickedAgent.personaId) ?? []).filter((f) => idle.some((r) => r.personaId === f.id) && !who.includes(f.id)) : [];
  const guests = invited.filter((id) => friends.some((f) => f.id === id)).slice(0, Math.max(0, room));
  const send = (action: ActionId) => {
    if (!obj || !pickedAgent) return;
    const doing = doingText(obj, action);
    const group = [pickedAgent.personaId, ...guests];
    const now = Date.now();
    // One request each, all for the same spot, so the group meets there; each note names the others.
    for (const id of group) {
      const others = group.filter((x) => x !== id).map(name);
      const note = others.length ? `${doing} with ${listNames(others)}` : doing;
      requestFreeTime([id], obj.kind as FreeTimeChoice, now, "auto", { option: obj.option, doing: note.length > 120 ? `${note.slice(0, 117)}...` : note });
    }
    const whoGoes = guests.length ? `${pickedAgent.identity.name} and ${listNames(guests.map(name))} are` : `${pickedAgent.identity.name} is`;
    onSent(`${whoGoes} off to ${obj.label}: ${doing.charAt(0).toLowerCase()}${doing.slice(1)}. Only the map changes: no invite or message leaves Atlas, and runs, schedules and permissions stay as they are.`);
    setAgent("");
    setInvited([]);
  };
  return (
    <div className="ca-spots" role="group" aria-label="City spots">
      <label htmlFor={ids.spot} className="sub">1. Pick a spot</label>
      <select id={ids.spot} value={spot} onChange={(e) => setSpot(e.target.value)}>
        <option value="">Choose a bench, seat or display…</option>
        {[...new Set(objects.map((o) => o.place))].map((place) => (
          <optgroup key={place} label={place}>
            {objects.filter((o) => o.place === place).map((o) => (
              <option key={o.option} value={o.option}>
                {o.label.charAt(0).toUpperCase() + o.label.slice(1)} · {here.get(o.option)?.length ?? 0} of {o.capacity}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {obj && (
        <>
          <p className="sub hint">
            {obj.note} {who.length ? `Here now: ${who.map(name).join(", ")}.` : "Nobody here now."}
          </p>
          <label htmlFor={ids.agent} className="sub">2. Pick an agent</label>
          <select id={ids.agent} value={agent} onChange={(e) => {
              setAgent(e.target.value);
              setInvited([]);
            }} disabled={full || !idle.length}>
            <option value="">{idle.length ? "Choose an agent in its free time…" : "No agent is in its free time now"}</option>
            {idle.map((r) => (
              <option key={r.personaId} value={r.personaId}>
                {r.identity.name}
              </option>
            ))}
          </select>
          {full && <p className="sub hint">Full: {obj.capacity} of {obj.capacity} taken. Pick another spot.</p>}
          {pickedAgent && !full && (
            <fieldset className="ca-invite">
              <legend className="sub">Invite friends (optional)</legend>
              {friends.length === 0 ? (
                <p className="sub hint">None of its friends is in its free time now.</p>
              ) : (
                friends.map((f) => {
                  const on = guests.includes(f.id);
                  return (
                    <label key={f.id} title={f.reasons.join(" · ")}>
                      <input type="checkbox" checked={on} disabled={!on && guests.length >= room} onChange={(e) => setInvited((list) => (e.target.checked ? [...list, f.id] : list.filter((x) => x !== f.id)))} />
                      {name(f.id)} <span className="hint">{f.reasons[0] ?? "Friends"}</span>
                    </label>
                  );
                })
              )}
              {friends.length > 0 && room <= 0 && <p className="sub hint">No room for more at this spot.</p>}
            </fieldset>
          )}
          <p className="sub">3. Choose what to do</p>
          <div className="ca-freechoices">
            {obj.actions.map((a) => (
              <button key={a} type="button" disabled={!pickedAgent || full} title={ACTIONS[a].hint} onClick={() => send(a)}>
                {ACTIONS[a].label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
