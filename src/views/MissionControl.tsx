import type { ReactNode } from "react";
import { Icon } from "../components/Icon";
import { ApprovalQueue } from "../components/ApprovalQueue";
import { useActions } from "../actions/state";
import { useProposals } from "../approvals/state";
import type { AttentionItem } from "../lib/derive";
import { useAtlas } from "../state";
import { AgentAlerts } from "./AgentAlerts";
import type { Watch } from "../alerts/alerts";
import { MissionFocus } from "./MissionFocus";
import { ExecutiveGoals } from "./executive/ExecutiveGoals";
import { ExecutiveControl } from "./executive/ExecutiveControl";
import { DecisionCenter } from "./decisions/DecisionCenter";
import { OrganizationalMissions } from "./missions/OrganizationalMissions";
import { TodayJourney } from "./missions/TodayJourney";
import { AskBox } from "./missions/AskBox";
import { StartHereStrip } from "./missions/StartHere";
import { greeting } from "../commandCenter/greeting";
import { useMissions } from "../missions/client";
import { missionsSummary } from "../commandCenter/productionLine";
import { setFoldOpen, useFoldOpen, type OverviewFold } from "./missions/overviewFolds";

/** The analytics layout: one click from the map, counted only from manifests and GitHub. */
export function MissionControl({ attention, alerts }: { attention: AttentionItem[]; alerts?: Watch[] }) {
  const { setView } = useAtlas();
  const actionsAvailable = useActions().available;
  const pendingCount = useProposals().length;
  const { data: missionsData } = useMissions();

  return (
    <div className="page mission">
      <div className="page-head">
        <div className="grow">
          <div className="eyebrow">Mission Control · Overview</div>
          <h1>{greeting()}, Khaneil.</h1>
          <p className="lede">Say what you want done, then follow it from plan to result.</p>
        </div>
        <button className="ghost-btn dark" onClick={() => setView("workflows")}>
          <Icon name="flow" size={16} /> Workflow Intelligence
        </button>
        <button className="ghost-btn dark" onClick={() => setView("map")}>
          <Icon name="map" size={16} /> Back to the map
        </button>
      </div>

      <AskBox />

      <TodayJourney attention={attention} alerts={alerts} />

      <div className="mc-else-head">
        <h2>Everything else, by stage</h2>
        <span className="muted small">Grouped by the stage they belong to, each with a one-line summary. Nothing removed.</span>
      </div>

      <Fold id="goals" title="Goals and decisions" summary="Stages 1 to 3 · executive goals and decisions">
        <div id="mc-goals" tabIndex={-1}>
          <ExecutiveGoals />
        </div>
        <div id="mc-decisions" tabIndex={-1}>
          <DecisionCenter />
        </div>
      </Fold>

      <Fold id="work" title="Missions and approvals" summary={missionsData.state === "ready" ? missionsSummary(missionsData.value.missions) : "Organizational missions, executive control, approval queue"}>
        <div id="mc-missions" tabIndex={-1}>
          <OrganizationalMissions />
        </div>
        <ExecutiveControl />
        {actionsAvailable && (
          <section id="mission-approvals" className="card mc-approvals" tabIndex={-1}>
            <div className="card-head">
              <h2 className="grow">Awaiting your approval</h2>
              <span className="muted small" title="Actions agents propose from verified GitHub data. Each one asks again in a native dialog and is logged.">
                {pendingCount} proposed
              </span>
            </div>
            <ApprovalQueue />
          </section>
        )}
      </Fold>

      <Fold id="agents" title="Agents and alerts" summary={`${attention.length} attention ${attention.length === 1 ? "item" : "items"} · agent alerts`}>
        <MissionFocus attention={attention} />
        <AgentAlerts />
      </Fold>

      {/* Production (health, failing workflows, operations, websites) moved to Intel → Production, numbers to
          Intel → Activity, client inquiries to Business → Leads & customers (Khaneil, 2026-12-22). */}

      <StartHereStrip />
    </div>
  );
}

/** One "Everything else" group: a summary line until opened; its sections mount only when open. */
function Fold({ id, title, summary, children }: { id: OverviewFold; title: string; summary: string; children: ReactNode }) {
  const open = useFoldOpen(id);
  return (
    <section className="mc-fold" data-fold={id}>
      <button className="mc-fold-head" aria-expanded={open} onClick={() => setFoldOpen(id, !open)}>
        <span className="chev" aria-hidden>{open ? "▾" : "▸"}</span>
        <b>{title}</b>
        <span className="r">{summary}</span>
      </button>
      {open && <div className="mc-fold-body">{children}</div>}
    </section>
  );
}
