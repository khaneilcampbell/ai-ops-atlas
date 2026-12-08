import { formatTime } from "../../lib/timezone";
import { listNames } from "../../lifestyle/social";
import { useCitySocial } from "./citySocial";

/**
 * Today in the city (Living City step 7): the City Events Manager's timetable and the friends' meetups, as a quiet
 * list you open when you want it. Nothing pops up, and nothing here is booked, announced or sent anywhere.
 */
export function CityFeed({ now }: { now: number }) {
  const { events, meetups, names } = useCitySocial();
  const first = (id: string) => (names.get(id) ?? id).split(" ")[0];
  const items = [
    ...events.map((e) => ({ key: e.key, at: e.at, until: e.until, title: e.title, place: e.spot.label, who: e.attendees, note: `${e.attendees.length} of ${e.capacity} going · ${e.template.blurb}` })),
    ...meetups.map((m) => ({ key: m.key, at: m.at, until: m.until, title: m.title, place: m.spot.label, who: [m.host, ...m.guests], note: `${first(m.host)} invited ${listNames(m.guests.map(first))}` })),
  ].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
  if (!items.length) return <p className="ca-note">Nothing on in the city today yet. Events and meetups appear once the 3D map has laid out the city.</p>;
  const time = (t: number) => formatTime(t, { hour: "numeric", minute: "2-digit" });
  return (
    <div className="ca-feed" role="group" aria-label="Today in the city">
      <ol>
        {items.map((i) => {
          const state = now >= i.until ? "done" : now >= i.at ? "now" : "later";
          return (
            <li key={i.key} className={state}>
              <span className="t">{time(i.at)}</span>
              <div>
                <strong>{i.title}</strong> <span className="tag">{state === "now" ? "On now" : state === "done" ? "Over" : `Until ${time(i.until)}`}</span>
                <span className="sub">{i.note}</span>
                {i.who.length > 0 && <span className="sub hint">{listNames(i.who.map(first))}</span>}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="sub hint">A picture of city life: work still comes first, and nothing is booked, sold or sent.</p>
    </div>
  );
}
