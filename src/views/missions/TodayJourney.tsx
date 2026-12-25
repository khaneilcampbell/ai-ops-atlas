import { useMemo, type ReactNode } from "react";
import { buildBriefing, TRUTH_LABEL, type BriefLine, type BriefSection } from "../../commandCenter/briefing";
import { buildToday, type TodayLine } from "../../commandCenter/today";
import { useLastReview, useOpenTodayTarget, useSiteBrief, useTodayInputs } from "./todayInputs";
import type { AttentionItem } from "../../lib/derive";
import type { Watch } from "../../alerts/alerts";
import { formatDay } from "../../lib/timezone";
import { useAtlas } from "../../state";
import { openLibrary } from "../../library/client";
import { focusMission, reveal } from "./overviewFolds";
import type { StageId } from "../../commandCenter/productionLine";
import { RunningCard, StageStrip, WatchoutList, useProductionLine } from "./ProductionLine";
import { CommandBrief } from "../CommandBrief";
import { UnreadBanner } from "../../components/UnreadBanner";
import { unreadSources } from "../../commandCenter/unread";
import "../../styles/today.css";

/**
 * "Today's briefing" on Mission Control Overview (design A, Dec 14; one briefing in design v2, Dec 21;
 * executive briefing design B, ATLAS-UX-005A, Dec 25): a headline, then two columns. Act: what needs
 * your decision, what failed or is blocked, the suggested next step. Read: what changed since your last
 * review, what was accomplished (Verified only with proof), what is being worked on. The production
 * line, goals and the Command brief's quick answers sit below, folded.
 */
export function TodayJourney({ attention, alerts }: { attention: AttentionItem[]; alerts?: Watch[] }) {
  const { setView } = useAtlas();
  const { inputs, stored, missions, decisions, reruns, refresh } = useTodayInputs(attention, alerts);
  const today = useMemo(() => buildToday(inputs), [inputs]);
  const { brief: site, refresh: refreshBrief } = useSiteBrief();
  const [lastReview, markReviewed] = useLastReview();
  const briefing = useMemo(
    () =>
      buildBriefing(inputs, {
        lastReview,
        site: site.state === "ready" ? site.value : null,
        siteWhy: site.state === "error" ? site.message : site.state === "loading" ? "loading" : undefined,
      }),
    [inputs, lastReview, site],
  );
  const missing = site.state === "error" ? [...today.missing, `Daily brief: ${site.message}`] : today.missing;
  const retry = () => {
    refresh();
    refreshBrief();
  };
  const when = (at: string) =>
    formatDay(at, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });

  // Atlas's production line (design A, Dec 17): the same records, read stage by stage.
  const line = useProductionLine(missions, stored, decisions, reruns.length);
  // Goal opens the goals; Approve opens what waits on you (decisions first when one does); Deliver opens the Library.
  const openStage = (s: StageId) =>
    s === "goal"
      ? reveal("mc-goals")
      : s === "approve"
        ? reveal(line.waitingDecisions ? "mc-decisions" : "mc-missions")
        : s === "deliver"
          ? (setView("map"), openLibrary())
          : reveal("mc-missions");

  const open = useOpenTodayTarget();

  const row = (l: TodayLine) => (
    <li key={l.id} className="today-line">
      <span className={`today-verb${l.urgent ? " urgent" : ""}`}>{l.verb}</span>
      <div className="grow">
        <div className="t">{l.title}</div>
        <div className="d">{l.detail}</div>
      </div>
      <button className="btn small" onClick={() => open(l.open)} title={`Opens ${l.source}`}>
        Open
      </button>
    </li>
  );

  const brief = (l: BriefLine) => (
    <li key={l.id} className="today-line">
      {l.verb ? <span className={`today-verb${l.urgent ? " urgent" : ""}`}>{l.verb}</span> : <span className={`brief-truth ${l.truth}`}>{TRUTH_LABEL[l.truth]}</span>}
      <div className="grow">
        <div className="t">{l.title}</div>
        <div className="d">
          {l.detail}
          {l.at ? ` · ${when(l.at)}` : ""}
        </div>
      </div>
      {l.open && (
        <button className="btn small" onClick={() => open(l.open!)} title={`Opens ${l.source}`}>
          Open
        </button>
      )}
    </li>
  );

  const section = (id: BriefSection["id"], extra?: ReactNode) => {
    const s = briefing.sections.find((x) => x.id === id)!;
    // A running mission already has its card under "Being worked on", so its plain line isn't repeated.
    const lines = id === "working" ? s.lines.filter((l) => !line.running.some((m) => l.id === `working:${m.id}`)) : s.lines;
    const count = id === "decide" && lines.length ? ` · ${lines.length}` : "";
    return (
      <div className={`brief-sec brief-${id}`}>
        <h3>
          {s.title}
          {id === "since" && !briefing.firstReview ? ` · ${when(briefing.since)}` : ""}
          {count}
        </h3>
        {lines.length ? <ul className="today-list brief-list">{lines.map(brief)}</ul> : !extra && <p className="muted small">{s.empty}</p>}
        {extra}
      </div>
    );
  };

  const missionsUnread = line.missing.some((x) => x.startsWith("Missions"));
  const read = briefing.sources.filter((x) => x.ok && x.name !== "Daily brief").map((x) => x.name);
  const siteNote = briefing.sources.find((x) => x.name === "Daily brief");
  return (
    <section className="card today" aria-labelledby="today-title">
      <div className="card-head">
        <h2 id="today-title" className="grow">
          Today's briefing
        </h2>
        <button className="btn small" onClick={markReviewed} title="Next time, the briefing starts from now">
          Mark reviewed
        </button>
      </div>
      <div className="brief-top">
        <div className="brief-headline">{briefing.headline}</div>
        <div className="muted small">
          {briefing.firstReview ? "Last 24 hours" : `Since ${when(briefing.since)}`}
          {read.length ? ` · ${read.join(", ")} read ${when(inputs.now.toISOString())}` : ""}
          {siteNote?.ok ? ` · Daily brief covers the ${siteNote.note}` : ""}
          {" · every line opens its record"}
        </div>
      </div>
      {/* One calm banner (Dec 21): which sources this page couldn't read, said once; sections say Unknown. */}
      <UnreadBanner sources={unreadSources(missing)} onRetry={retry} />
      {/* Design B (Khaneil, Dec 25): what to act on, then what to read. One column on iPhone, decisions first. */}
      <div className="brief-cols">
        <div className="brief-col">
          <div className="brief-eyebrow">Act</div>
          {section("decide")}
          {section("failed", !missionsUnread && line.watchouts.length > 0 ? <WatchoutList items={line.watchouts} onOpen={(w) => focusMission(w.missionId)} /> : undefined)}
          {section("next")}
        </div>
        <div className="brief-col">
          <div className="brief-eyebrow">Read</div>
          {section("since")}
          {section("done")}
          {section(
            "working",
            line.running.length ? (
              <div className="pl-runs">
                {line.running.map((m) => (
                  <RunningCard key={m.id} m={m} onOpen={() => focusMission(m.id)} />
                ))}
              </div>
            ) : undefined,
          )}
        </div>
      </div>

      <StageStrip line={line} onOpen={openStage} />

      <div className="brief-more">
        <details className="today-fold" id="mc-goals-today">
          <summary>
            {today.goals === null
              ? "Goals and their work"
              : `Goals and their work · ${today.goals.length} active, ${today.goals.filter((g) => g.work.length).length} with a mission or decision`}
          </summary>
          {today.goals === null ? (
            <p className="muted small">Goals not reached, see the note at the top.</p>
          ) : today.goals.length === 0 ? (
            <p className="muted small">No active goal yet. Confirm one in Compass.</p>
          ) : (
            <ul className="today-list">
              {today.goals.map((g) => (
                <li key={g.id} className="today-goal">
                  <div className="grow">
                    <div className="t">{g.title}</div>
                    <div className="d">
                      {g.code} · {g.work.length ? g.work.map((w) => `${w.code} ${w.state.toLowerCase()}`).join(" · ") : "no mission or decision yet"}
                    </div>
                  </div>
                  <div className="today-result">
                    {g.latest ? (
                      <>
                        <b>{g.latest.value}</b>
                        <span className="d">
                          {g.latest.verified ? "Verified" : "Not verified"} · {g.latest.source} ·{" "}
                          {formatDay(g.latest.at, {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </>
                    ) : (
                      <span className="d">Never measured</span>
                    )}
                  </div>
                  <button className="btn small" onClick={() => setView("life-strategy")}>
                    Open
                  </button>
                </li>
              ))}
            </ul>
          )}
          {today.noGoal.length > 0 && (
            <details className="today-fold">
              <summary>
                {today.noGoal.length === 1
                  ? "1 open item has no goal, so its result counts toward nothing"
                  : `${today.noGoal.length} open items have no goal, so their results count toward nothing`}
              </summary>
              <ul className="today-list">{today.noGoal.map(row)}</ul>
            </details>
          )}
        </details>
        <details className="today-fold today-brief" id="mc-brief">
          <summary>Quick answers · tasks, workflow runs, alerts, AI cost and business goals on this device</summary>
          <CommandBrief attention={attention.length} inBriefing />
        </details>
      </div>
    </section>
  );
}
