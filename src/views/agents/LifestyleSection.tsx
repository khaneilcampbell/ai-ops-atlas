import { useState } from "react";
import { lifestyleAt, lifestyleProfile, SOCIAL_STYLE_LABEL, STATE_LABEL, TRANSPORT_LABEL, type LifestyleSnapshot } from "../../lifestyle";
import { lifestyleContext, listNames } from "../../lifestyle/social";
import { clock, segmentAt, type LeisureKind } from "../../routine/routine";
import { clearFreeTime, freeTimeAvailability, requestFreeTime, useFreeTimeRequests, type FreeTimeChoice } from "../../routine/freeTime";
import { useRoutineHeld, useRoutines } from "../../routine/useRoutineOps";
import { DEFAULT_TIME_ZONE } from "../../routine/cron";
import { useCitySocial } from "../map3d/citySocial";
import { useAtlas } from "../../state";
import type { AgentReadinessResult } from "../../missions/agentReadiness";

/**
 * Lifestyle inside the Workday tab (Living City step 6; Khaneil chose this over a new tab on 2026-12-04): what the agent
 * is doing in the city now, who with, its simulated needs, a few quick outings, and folded below, today's plan, its likes,
 * friends, meetups and city events. Read from the day plan the map draws (useRoutines) and the team's friendships
 * (citySocial.ts). All of it is simulation: it never starts a workflow, sends a message or buys anything.
 */
const QUICK: { kind: FreeTimeChoice; label: string }[] = [
  { kind: "any", label: "Explore the city" },
  { kind: "cafe", label: "Visit the café" },
  { kind: "waterfront", label: "Waterfront walk" },
  { kind: "arena", label: "Go to the arena" },
];

const LIKE_WORD: Partial<Record<LeisureKind, string>> = { park: "Parks", district: "Other districts", train: "Train rides", flight: "Gold Jet trips", yacht: "Yacht rides", wheel: "Ferris wheel", arena: "The arena", cafe: "The café", marketplace: "The marketplace", waterfront: "The waterfront" };

const AVAIL_LABEL: Record<LifestyleSnapshot["availability"]["status"], string> = { busy: "Busy: a verified run is in progress", available: "Available for work", paused: "City routine paused", not_ready: "Not taking work" };

export function LifestyleSection({ personaId, readiness }: { personaId: string; readiness?: AgentReadinessResult | null }) {
  const routines = useRoutines();
  const heldAll = useRoutineHeld();
  const held = heldAll.has(personaId);
  const requests = useFreeTimeRequests();
  const social = useCitySocial();
  const { setView } = useAtlas();
  const [more, setMore] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const routine = routines.get(personaId);
  const tz = DEFAULT_TIME_ZONE;
  if (!routine) return (
    <>
      <div className="section-title">Lifestyle · simulated</div>
      <p className="muted small">Its day in the city starts when the map is open: the Lifestyle picture comes from the same plan the map draws, and stays live here once the map has been opened.</p>
      <div className="lifestyle"><div className="ls-quick"><button type="button" onClick={() => setView("map")}>Open the map</button></div></div>
    </>
  );
  const now = Date.now();
  const ctx = lifestyleContext(personaId, routines, now, social.names, social.graph);
  const snap = lifestyleAt(routine, now, ctx, undefined, readiness);
  const profile = lifestyleProfile(personaId);
  const seg = segmentAt(routine, now);
  const can = freeTimeAvailability(seg, held);
  const name = (id: string) => (social.names.get(id) ?? id).split(" ")[0];
  const friends = social.graph.get(personaId) ?? [];
  const mine = [
    ...social.events.filter((e) => e.attendees.includes(personaId)).map((e) => ({ key: e.key, at: e.at, title: e.title, place: e.spot.label })),
    ...social.meetups.filter((m) => m.host === personaId || m.guests.includes(personaId)).map((m) => ({ key: m.key, at: m.at, title: m.title, place: listNames([m.host, ...m.guests].filter((x) => x !== personaId).map(name)) })),
  ].sort((a, b) => a.at - b.at);
  // Today in time order: what it has done, then meetups and events still to come.
  const today = [
    ...snap.recent.map((e) => ({ key: `r${e.t0}`, at: e.t0, label: e.label, planned: false })),
    ...mine.filter((m) => m.at > now).map((m) => ({ key: m.key, at: m.at, label: m.place ? `${m.title} (${m.place})` : m.title, planned: true })),
  ].sort((a, b) => a.at - b.at);
  // Meet a friend: its closest friend who is in its free time now, both off to the café (the same spot, so they meet).
  const cafe = social.spots.filter((o) => o.kind === "cafe").sort((a, b) => b.capacity - a.capacity)[0];
  const buddy = friends.find((f) => {
    const r = routines.get(f.id);
    return r && freeTimeAvailability(segmentAt(r, now), heldAll.has(f.id)).ok;
  });
  const meet = () => {
    if (!cafe || !buddy) return;
    const t = Date.now();
    requestFreeTime([personaId], "cafe", t, "auto", { option: cafe.option, doing: `Meeting ${name(buddy.id)} at the café` });
    requestFreeTime([buddy.id], "cafe", t, "auto", { option: cafe.option, doing: `Meeting ${name(personaId)} at the café` });
    setSent(`Off to the café to meet ${name(buddy.id)}. Work still comes first, and only the picture changes.`);
  };
  const asked = requests.has(personaId);
  const go = (q: (typeof QUICK)[number]) => {
    requestFreeTime([personaId], q.kind, Date.now());
    setSent(`${q.label}: on its way on the map. Work still comes first, and only the picture changes.`);
  };
  return (
    <section className="lifestyle" aria-label="Lifestyle">
      <div className="section-title">Lifestyle · simulated</div>
      <dl className="kv">
        <dt>Now</dt>
        <dd>
          <strong>{snap.label}</strong> <span className="muted small">{STATE_LABEL[snap.state]}</span>
          <div className="muted small">
            {[snap.place, seg && seg.t1 > now && seg.kind !== "inside" ? `until ${clock(seg.t1, tz)}` : null, snap.next ? `next: ${snap.next.label.charAt(0).toLowerCase()}${snap.next.label.slice(1)} at ${clock(snap.next.at, tz)}` : null].filter(Boolean).join(" · ")}
          </div>
        </dd>
        <dt>Work</dt>
        <dd>
          {AVAIL_LABEL[snap.availability.status]}
          <div className="muted small">{snap.availability.reason}</div>
        </dd>
      </dl>
      <div className="ls-needs" role="list" aria-label="Simulated needs">
        {(["energy", "recreation", "social"] as const).map((k) => (
          <div key={k} role="listitem" className="ls-need">
            <span>{k === "energy" ? "Energy" : k === "recreation" ? "Recreation" : "Social"}</span>
            <meter min={0} max={100} low={30} high={70} optimum={100} value={snap.needs[k]} aria-label={`${k} ${snap.needs[k]} of 100`} />
            <b>{snap.needs[k]}</b>
          </div>
        ))}
      </div>
      <div className="ls-quick">
        {QUICK.map((q) => (
          <button key={q.kind} type="button" disabled={!can.ok} title={can.ok ? `Send it to ${q.label.toLowerCase()} now (map picture only)` : can.reason} onClick={() => go(q)}>
            {q.label}
          </button>
        ))}
        <button type="button" disabled={!can.ok || !cafe || !buddy} title={!can.ok ? can.reason : !buddy ? "None of its friends is in its free time now" : `Meet ${name(buddy.id)} at the café (map picture only)`} onClick={meet}>
          {buddy ? `Meet ${name(buddy.id)}` : "Meet a friend"}
        </button>
        {asked && (
          <button
            type="button"
            title="Cancel what it was sent to do and go back to the day it had planned"
            onClick={() => {
              clearFreeTime([personaId]);
              setSent("Back to its planned day.");
            }}
          >
            Back to its day
          </button>
        )}
        <button type="button" className="ls-more" aria-expanded={more} onClick={() => setMore((m) => !m)}>
          {more ? "Less" : "Today, likes and friends"}
        </button>
      </div>
      {!can.ok && <p className="muted small">{can.reason}</p>}
      {sent && <p className="muted small" role="status">{sent}</p>}
      {more && (
        <div className="ls-more-body">
          <div className="sub-title">Today</div>
          {today.length === 0 ? (
            <p className="muted small">No outings yet today.</p>
          ) : (
            <ul className="small ls-today">
              {today.map((e) => (
                <li key={e.key} className={e.planned ? "planned" : undefined}>
                  <span className="t">{clock(e.at, tz)}</span> {e.label}
                  {e.planned ? " · planned" : ""}
                </li>
              ))}
            </ul>
          )}
          <div className="sub-title">Likes</div>
          <p className="small">
            {profile.favourites.map((k) => LIKE_WORD[k] ?? k).join(" · ")}
            <span className="muted"> · {SOCIAL_STYLE_LABEL[profile.socialStyle]} · gets around by {TRANSPORT_LABEL[profile.transport].toLowerCase()} · traits: {profile.traits.join(", ")}</span>
          </p>
          <div className="sub-title">Friends</div>
          {friends.length === 0 ? (
            <p className="muted small">No close friends in the city yet.</p>
          ) : (
            <ul className="small ls-friends">
              {friends.map((f) => (
                <li key={f.id}>
                  {social.names.get(f.id) ?? f.id} <span className="muted">· {f.reasons.join(", ") || "Gets on well"}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <p className="muted small">Lifestyle is a simulation. It never starts workflows, sends messages or buys anything, and Working shows only while a verified run is running.</p>
    </section>
  );
}
