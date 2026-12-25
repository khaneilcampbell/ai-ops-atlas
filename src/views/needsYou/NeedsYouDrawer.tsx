// The Needs you drawer (Khaneil approved design v2, 2026-12-21): every approval, decision and result
// review waiting on Khaneil, in one list. It opens from the header button on Mac and web and from the
// Needs you tab on iPhone. The rows come from the same records as Mission Control's Today block
// (useTodayInputs), so the two never disagree.
//
// Only two kinds of line can be approved here: an atlas.approvals row of kind "other" and a mission
// plan waiting for its OK. Both call exactly what their own screen calls (decide, and for a plan
// then advance), and the server checks the decision again. Anything that would leave Atlas, and every
// decision and review, opens its record instead.

import { useEffect, useMemo, useState } from "react";
import { needsYouList, needsYouCount, needsYouLabel, type NeedsItem, type NeedsList, type NeedsVerb } from "../../commandCenter/needsYouList";
import type { AttentionItem } from "../../lib/derive";
import type { Watch } from "../../alerts/alerts";
import { withStoredGoals } from "../../strategy/stored";
import { LIFE_STRATEGY_SEEDS, type StrategySeed } from "../../strategy/seeds";
import type { MissionView } from "../../missions/types";
import { decide } from "../../data/client";
import { missionAction } from "../../missions/client";
import { relative } from "../../lib/time";
import { useAtlas } from "../../state";
import { AgentAvatar, useAgentIdentity } from "../../components/AgentIdentity";
import { Icon } from "../../components/Icon";
import { useOpenTodayTarget, useTodayInputs } from "../missions/todayInputs";
import { scrollWhenMounted } from "../missions/overviewFolds";
import { UnreadBanner } from "../../components/UnreadBanner";
import { unreadSources } from "../../commandCenter/unread";
import "../../styles/needs-you.css";

export interface NeedsYouState {
  list: NeedsList;
  /** The one count every global indicator shows ("3", "0", or "–" when it can't be known). */
  count: string;
  /** The same count in words. */
  label: string;
  refresh: () => void;
  /** For header search (ATLAS-UX-004B): Compass goals as Compass shows them, and the missions these lines were built from. */
  records: { goals: readonly StrategySeed[]; missions: readonly MissionView[] };
}

/**
 * Reads the Needs you list once for the whole app: the header button, the Mission Control badge,
 * the iPhone tabs and the drawer all show this one list. App passes the attention items and open
 * alerts it reads, the same ones Mission Control's Today block gets.
 */
export function useNeedsYou(attention: readonly AttentionItem[], alerts: readonly Watch[]): NeedsYouState {
  const { inputs, refresh } = useTodayInputs(attention, alerts);
  const list = useMemo(() => needsYouList(inputs), [inputs]);
  const records = useMemo(() => ({ goals: inputs.goals.ok ? withStoredGoals(LIFE_STRATEGY_SEEDS, inputs.goals.rows) : LIFE_STRATEGY_SEEDS, missions: inputs.missions.ok ? inputs.missions.rows : [] }), [inputs.goals, inputs.missions]);
  return { list, count: needsYouCount(list), label: needsYouLabel(list), refresh, records };
}

/** The gold header button. It counts what waits on Khaneil, nothing else. */
export function NeedsYouButton({ count, label, onOpen }: { count: string; label: string; onOpen: () => void }) {
  const waiting = count !== "0" && count !== "–";
  return (
    <button type="button" className={`needs-open${waiting ? " waiting" : ""}`} onClick={onOpen} title={`Approvals, decisions, results and problems that wait for you: ${label}`} aria-label={`Needs you: ${label}`} aria-haspopup="dialog">
      <Icon name="check" size={13} className="needs-open-icon" /><span className="needs-open-label">Needs<span className="needs-open-long"> you</span></span>
      <span className="needs-count">{count}</span>
    </button>
  );
}

type Filter = "All" | NeedsVerb;
const GROUPS: { verb: NeedsVerb; title: string }[] = [
  { verb: "Approve", title: "Approve" },
  { verb: "Decide", title: "Decide" },
  { verb: "Review", title: "Review" },
  { verb: "Fix", title: "Fix" },
];

export function NeedsYouDrawer({ state, phone, onClose }: { state: NeedsYouState; phone: boolean; onClose: () => void }) {
  const { list, refresh } = state;
  const [filter, setFilter] = useState<Filter>("All");
  const { setView } = useAtlas();
  const open = useOpenTodayTarget();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // Read the records again whenever the drawer opens, so the list is current.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => refresh(), []);

  const n = list.items.length;
  const shown = filter === "All" ? list.items : list.items.filter((i) => i.verb === filter);
  const unread = unreadSources(list.missing);
  const headline = !list.readable && n === 0 ? "Not reached on this page" : n === 0 && !list.complete ? "Nothing found in what Atlas could read" : n === 0 ? "Nothing waits for you" : `${list.complete ? "" : "At least "}${n} ${n === 1 ? "thing waits" : "things wait"} for you`;
  const info = list.kinds.information;
  const retrying = list.kinds.recoverable;
  const goTo = (item: NeedsItem) => {
    open(item.open);
    onClose();
  };
  const emergencyStop = () => {
    setView("production");
    scrollWhenMounted("autonomous-operations");
    onClose();
  };

  return (
    <>
      <div className="scrim needs-scrim" onClick={onClose} />
      <aside className={`needs-panel${phone ? " phone" : ""}`} role="dialog" aria-modal="true" aria-labelledby="needs-title">
        <div className="needs-head">
          <div className="needs-head-row">
            <div>
              <div className="needs-eyebrow">Needs you</div>
              <h2 id="needs-title" className="needs-title">{headline}</h2>
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close Needs you"><Icon name="close" size={16} /></button>
          </div>
          <p className="needs-sub">Most urgent first. Approving here uses the same check as the record's own screen.</p>
          <div className="needs-filters" role="tablist" aria-label="Show">
            {(["All", "Approve", "Decide", "Review", "Fix"] as Filter[]).filter((f) => f !== "Fix" || list.counts.Fix > 0 || filter === "Fix").map((f) => (
              <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? "on" : undefined} onClick={() => setFilter(f)}>
                {f} <span>{f === "All" ? n : list.counts[f] || (list.complete ? 0 : "–")}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="needs-body">
          <UnreadBanner sources={unread} onRetry={refresh} compact />
          {(list.readable || n > 0) && shown.length === 0 && (
            <div className="needs-empty">
              <Icon name="check" size={20} />
              <p>{filter === "All" ? (!list.complete ? "Nothing waits in the sources Atlas could read." : "Nothing waits for you. New approvals, decisions, results and problems show up here.") : `Nothing to ${filter.toLowerCase()} right now.`}</p>
            </div>
          )}
          {GROUPS.filter((g) => filter === "All" || filter === g.verb).map((g) => {
            const items = shown.filter((i) => i.verb === g.verb);
            if (!items.length) return null;
            return (
              <section key={g.verb} className="needs-group" aria-label={g.title}>
                <h3>{g.title}</h3>
                {items.map((item) => <NeedsCard key={item.id} item={item} onOpen={() => goTo(item)} onDone={refresh} />)}
              </section>
            );
          })}
          {filter === "All" && info + retrying > 0 && (
            <p className="needs-notes muted small">
              Not counted: {[info ? `${info} for your information` : "", retrying ? `${retrying} Atlas reads again on its own` : ""].filter(Boolean).join(" · ")}.{" "}
              <button type="button" className="text-btn" onClick={() => { setView("overview"); onClose(); }}>See them on Mission Control</button>
            </p>
          )}
        </div>

        <footer className="needs-foot">
          <small>{unread.length ? "Some sources not reached, see the note above" : "Read from approvals, decisions, missions, results and alerts"}</small>
          <button type="button" className="needs-stop" onClick={emergencyStop} title="Open the emergency stop in Intel → Production">
            <span className="needs-stop-dot" aria-hidden />Emergency stop
          </button>
        </footer>
      </aside>
    </>
  );
}

function NeedsCard({ item, onOpen, onDone }: { item: NeedsItem; onOpen: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const act = async (d: "approve" | "reject") => {
    if (!item.inline || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await decide(item.inline.approvalId, d);
      if (r.ok && d === "approve" && item.inline.kind === "mission-plan") {
        const a = await missionAction(item.inline.missionId, "advance");
        setMessage({ ok: a.ok, text: a.ok ? "Approved. The mission starts its first step." : `Approved, but the mission didn't start: ${a.message}` });
      } else {
        setMessage({ ok: r.ok, text: r.ok ? (d === "approve" ? "Approved." : "Rejected.") : r.message });
      }
      if (r.ok) onDone();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={`needs-card${item.leavesAtlas ? " leaves" : ""}${item.urgent ? " urgent" : ""}`}>
      <div className="needs-card-top">
        {item.agentId ? <Avatar agentId={item.agentId} /> : <span className="needs-avatar-blank" aria-hidden><Icon name={item.verb === "Review" ? "check" : item.verb === "Decide" ? "compass" : item.verb === "Fix" ? "alert" : "lock"} size={16} /></span>}
        <div className="needs-card-text">
          <div className="needs-card-title">
            <b>{item.title}</b>
            {item.since && <time dateTime={item.since}>{relative(item.since)}</time>}
          </div>
          <p>{item.leavesAtlas ? `Leaves Atlas. Open it to read exactly what goes out before you approve. ${item.detail}` : item.detail}</p>
        </div>
      </div>
      <div className="needs-card-foot">
        <div className="needs-tags">
          {item.verb === "Approve" && (item.leavesAtlas ? <span className="needs-tag out"><Icon name="lock" size={11} />Leaves Atlas</span> : <span className="needs-tag">Stays in Atlas</span>)}
          <span className="needs-tag">{item.source}</span>
        </div>
        <div className="needs-actions">
          {item.inline ? (
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => void act("reject")}>Reject</button>
              <button type="button" className="btn primary" disabled={busy} onClick={() => void act("approve")}>
                <Icon name="check" size={13} />{busy ? "Working…" : "Approve"}
              </button>
            </>
          ) : item.leavesAtlas ? (
            <button type="button" className="btn gold" onClick={onOpen}>Open to approve →</button>
          ) : (
            <button type="button" className="btn primary" onClick={onOpen}>{item.verb === "Decide" ? "Choose" : item.verb === "Review" ? "Open to check" : "Open"}</button>
          )}
        </div>
      </div>
      {message && <p className={`needs-msg${message.ok ? "" : " bad"}`} role="status">{message.text}</p>}
    </article>
  );
}

function Avatar({ agentId }: { agentId: string }) {
  const identity = useAgentIdentity(agentId);
  return <AgentAvatar identity={identity} size={38} />;
}
