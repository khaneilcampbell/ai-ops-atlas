import { useEffect, useMemo, useState } from "react";
import { rosterAgents } from "./map3d/cityRoster";
import { useCitySocial } from "./map3d/citySocial";
import { useAtlas } from "../state";
import { dayKey, DEFAULT_TIME_ZONE, formatTime } from "../lib/timezone";
import { answersOf, BASIS_LABEL, feedRow, stepsOf, type FeedRow } from "../socialIntelligence/center";
import { encountersFromCity, LOCATION_PURPOSE } from "../socialIntelligence/city";
import { decideOpportunity, emptyState, processEvent, type EngineState } from "../socialIntelligence/engine";
import { FIXTURE_GOAL, FIXTURE_KNOWLEDGE, FIXTURE_MEETUP, FIXTURE_NOW, FIXTURE_PEOPLE } from "../socialIntelligence/fixtures";
import { learningOf } from "../socialIntelligence/metrics";
import { participantOf } from "../socialIntelligence/participants";
import { effectivePolicy } from "../socialIntelligence/policy";
import { introductions, professionalGraph } from "../socialIntelligence/relationships";
import { useCityIntelligence } from "../socialIntelligence/settings";
import { LOCATION_LABEL, OPPORTUNITY_STATUS_LABEL, type CityLocation, type IntelligenceParticipant } from "../socialIntelligence/types";
import "../styles/social-intelligence.css";

/**
 * Intel → Intelligence → Social Intelligence (Phase 1). Lives inside the existing Intelligence page: no new tab.
 *
 * - Today: the Living City's meetups and events run through the engine on this device, against the knowledge the
 *   engine can see. Until organization memory is wired in (Phase 3) that is none, so every encounter is honestly
 *   "Socialized only".
 * - Example: the acceptance scenario on labelled demonstration data, so the steps can be seen end to end.
 * Nothing here is a production statistic; the server ledger arrives with migration 0011.
 */
export function SocialIntelligenceSection() {
  const { catalog } = useAtlas();
  const device = useCityIntelligence();
  const policy = useMemo(() => effectivePolicy(device), [device]);
  const social = useCitySocial();
  const now = Date.now();
  const hour = Number(formatTime(now, { hour: "numeric", hourCycle: "h23" }, DEFAULT_TIME_ZONE));
  const day = dayKey(now, DEFAULT_TIME_ZONE);

  const people = useMemo(() => {
    const m = new Map<string, IntelligenceParticipant>();
    for (const { agent, identity } of rosterAgents(catalog.agents)) m.set(identity.personaId, participantOf({ id: identity.personaId, name: identity.name, projectId: agent.projectId }));
    return m;
  }, [catalog.agents]);
  const encounters = useMemo(() => encountersFromCity(social.meetups, social.events), [social.meetups, social.events]);
  const [live, setLive] = useState<EngineState>(() => emptyState(day));
  useEffect(() => {
    let stop = false;
    (async () => {
      let s = emptyState(day);
      for (const e of encounters) s = (await processEvent(s, e, { participants: people, knowledge: [], goals: [], policy, now: e.at, day, localHour: hour })).state;
      if (!stop) setLive(s);
    })();
    return () => {
      stop = true;
    };
  }, [encounters, people, policy, day, hour]);

  // The example always runs under passive rules, so it shows exactly what Phase 1 does.
  const examplePeople = useMemo(() => new Map(FIXTURE_PEOPLE.map((p) => [p.id, p])), []);
  const [example, setExample] = useState<EngineState | null>(null);
  useEffect(() => {
    processEvent(emptyState("2026-12-05"), FIXTURE_MEETUP, { participants: examplePeople, knowledge: FIXTURE_KNOWLEDGE, goals: [FIXTURE_GOAL], policy: effectivePolicy({ ...device, mode: "passive", paused: false, enabled: true, quietHours: null }), now: FIXTURE_NOW, day: "2026-12-05", localHour: 10 }).then((r) => setExample(r.state));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once; the example does not follow settings
  }, [examplePeople]);

  const answers = answersOf({ policy, localHour: hour, live, timetableLoaded: social.names.size > 0, people });
  const exampleSession = example?.sessions[0] ?? null;
  const goalTitle = (id: string) => (id === FIXTURE_GOAL.id ? FIXTURE_GOAL.title : id);
  const liveRows = live.sessions.map((s) => feedRow(s, people, goalTitle)).reverse();
  const exampleRow = exampleSession ? feedRow(exampleSession, examplePeople, goalTitle) : null;

  return (
    <section className="card si" aria-labelledby="si-title">
      <div className="si-stripe" aria-hidden="true" />
      <div className="card-head">
        <h2 className="grow" id="si-title">Social intelligence</h2>
        <span className="si-chip">Phase 1 · levels 0 and 1</span>
      </div>
      <div className="si-body">
        <p className="lede small">When agents meet in the Living City, Atlas checks whether they have verified knowledge worth sharing. Most of the time they just socialize: no model is called and nothing moves.</p>
        <div className="si-answers">
          {answers.map((a) => (
            <div key={a.label} className={`si-tile${a.urgent ? " todo" : ""}`}>
              <small>{a.label}</small>
              <b>{a.title}</b>
              <span>{a.sub}</span>
            </div>
          ))}
        </div>

        {exampleSession && example && (
          <div className="si-plan">
            <b>
              How a session works <span className="si-example">Example data</span>
            </b>
            <ol className="si-steps">
              {stepsOf(exampleSession, example, examplePeople).map((s) => (
                <li key={s.n}>
                  <span className="si-num" aria-hidden="true">{s.n}</span>
                  <b>{s.title}</b>
                  <span>{s.detail}</span>
                  <small className={`tone-${s.tone}`}>{s.note}</small>
                </li>
              ))}
            </ol>
          </div>
        )}

        <details className="si-details">
          <summary>Conversation feed ({liveRows.length} today{exampleRow ? " + 1 example" : ""})</summary>
          {exampleRow && <Feed row={exampleRow} />}
          {liveRows.length ? liveRows.slice(0, 12).map((r) => <Feed key={r.id} row={r} />) : <p className="sub">No encounters recorded on this device today.</p>}
          {liveRows.length > 12 && <p className="sub">and {liveRows.length - 12} more</p>}
        </details>

        {example && (
          <details className="si-details">
            <summary>Knowledge network</summary>
            <Network state={example} people={FIXTURE_PEOPLE} />
            <p className="sub">Lines are recorded knowledge exchanges between agents (example data). Friendship in the Living City is simulated and never counts here.</p>
            {introductions(example, FIXTURE_PEOPLE, [FIXTURE_GOAL]).length > 0 && (
              <ul className="si-list">
                {introductions(example, FIXTURE_PEOPLE, [FIXTURE_GOAL]).map((i) => (
                  <li key={`${i.a}|${i.b}`}>
                    Suggested introduction: <b>{examplePeople.get(i.a)?.name}</b> and <b>{examplePeople.get(i.b)?.name}</b>. {i.why}.
                  </li>
                ))}
              </ul>
            )}
          </details>
        )}

        {example && (
          <details className="si-details">
            <summary>Opportunities ({example.opportunities.length} example)</summary>
            {example.opportunities.map((o) => (
              <div key={o.id} className="si-opp">
                <div className="si-opp-head">
                  <b className="grow">{o.title}</b>
                  <span className={`si-pill ${o.status}`}>{OPPORTUNITY_STATUS_LABEL[o.status]}</span>
                </div>
                <p className="small">{o.summary}</p>
                <p className="sub">
                  Evidence: {o.evidence.map((id) => FIXTURE_KNOWLEDGE.find((k) => k.id === id)?.title ?? id).join("; ")} · Contributors: {o.contributors.map((id) => examplePeople.get(id)?.name ?? id).join(", ")} · Rank {Math.round(o.score.total * 100)} (alignment {Math.round(o.score.alignment * 100)}, evidence {Math.round(o.score.evidence * 100)}, risk {Math.round(o.score.risk * 100)})
                </p>
                <p className="sub">Next: {o.nextActions.join(". ")}.</p>
                <div className="si-actions">
                  <button className="btn small" disabled={o.status === "accepted"} onClick={() => setExample(decideOpportunity(example, o.id, "accepted"))}>Accept</button>
                  <button className="btn small ghost" onClick={() => setExample(decideOpportunity(example, o.id, "dismissed"))}>Dismiss</button>
                  <button className="btn small ghost" onClick={() => setExample(decideOpportunity(example, o.id, "archived"))}>Archive</button>
                  <span className="sub">Example only: decisions are not saved.</span>
                </div>
              </div>
            ))}
            {example.proposals.map((p) => (
              <p key={p.id} className="sub">
                Proposed task: <b>{p.objective}</b>. Owner {examplePeople.get(p.responsible)?.name}, with {p.collaborators.map((c) => examplePeople.get(c)?.name ?? c).join(" and ")}. Priority {p.priority}, effort {p.effort}, risk {p.risk}. {p.approvalReasons[0]}.
              </p>
            ))}
          </details>
        )}

        {example && (
          <details className="si-details">
            <summary>What Atlas learned</summary>
            <ul className="si-list">
              {learningOf(example).map((l) => (
                <li key={l.agentId}>
                  <b>{examplePeople.get(l.agentId)?.name ?? l.agentId}</b>: learned {l.learned}, shared {l.contributed}
                </li>
              ))}
            </ul>
            <p className="sub">Example data. Lessons from real runs and how learned knowledge was later applied appear once sessions are recorded on the server (Phase 3 and 5).</p>
          </details>
        )}

        <details className="si-details">
          <summary>Places and what they are good for</summary>
          <ul className="si-list">
            {(Object.keys(LOCATION_PURPOSE) as CityLocation[]).filter((l) => l !== "anywhere").map((l) => (
              <li key={l}>
                <b>{LOCATION_LABEL[l]}</b>: {LOCATION_PURPOSE[l].purpose}
              </li>
            ))}
          </ul>
          <p className="sub">A guide, not a rule: urgent knowledge never waits for a meetup.</p>
        </details>
      </div>
    </section>
  );
}

function Feed({ row }: { row: FeedRow }) {
  return (
    <div className={`si-feed ${row.basis}`}>
      <div className="si-opp-head">
        <b className="grow">{row.title}</b>
        {row.fixture && <span className="si-example">Example data</span>}
        <span className={`si-pill ${row.basis}`}>{BASIS_LABEL[row.basis]}</span>
      </div>
      <p className="sub">
        {row.people.join(", ")} · {row.location} · {row.type} · {row.level} · {row.status}
      </p>
      {row.knowledge.length > 0 && (
        <ul className="si-list">
          {row.knowledge.slice(0, 6).map((k, i) => (
            <li key={i}>
              {k.from} → {k.to}: "{k.title}" ({k.claim})
            </li>
          ))}
        </ul>
      )}
      {row.goals.length > 0 && <p className="sub">Goals: {row.goals.join("; ")}</p>}
      {row.outcomes.length > 0 && <p className="sub">Outcome: {row.outcomes.join(". ")}</p>}
      <p className="sub">Why: {row.reasons.join(". ") || row.basisText}</p>
      {row.sources.length > 0 && <p className="sub">Sources: {row.sources.slice(0, 4).join(" · ")}</p>}
    </div>
  );
}

const DEPT_COLOR: Record<string, string> = { personal_career: "var(--gold)", ai_engineering: "var(--good)", financial_intelligence: "var(--warn)" };

function Network({ state, people }: { state: EngineState; people: readonly IntelligenceParticipant[] }) {
  const edges = professionalGraph(state, people);
  const W = 360, H = 200, R = 70;
  const pos = new Map(people.map((p, i) => [p.id, [W / 2 + R * 1.6 * Math.cos((i / people.length) * 2 * Math.PI - Math.PI / 2), H / 2 + R * Math.sin((i / people.length) * 2 * Math.PI - Math.PI / 2)] as const]));
  return (
    <svg className="si-net" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Knowledge exchanges between agents">
      {edges.map((e) => {
        const a = pos.get(e.a), b = pos.get(e.b);
        if (!a || !b || (!e.exchanges && !e.sessions)) return null;
        return <line key={`${e.a}|${e.b}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={1 + e.exchanges} />;
      })}
      {people.map((p) => {
        const [x, y] = pos.get(p.id)!;
        return (
          <g key={p.id}>
            <circle cx={x} cy={y} r={9} fill={DEPT_COLOR[p.department ?? ""] ?? "var(--sage-300)"} />
            <text x={x} y={y + 22} textAnchor="middle">{p.name.split(" ")[0]}</text>
          </g>
        );
      })}
    </svg>
  );
}
