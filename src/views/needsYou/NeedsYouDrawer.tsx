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
import { needsYouList, needsYouCount, type NeedsItem, type NeedsList, type NeedsVerb } from "../../commandCenter/needsYouList";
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

const NO_ATTENTION: never[] = [];

export interface NeedsYouState {
  list: NeedsList;
  count: string;
  refresh: () => void;
}

/** Reads the Needs you list once for the whole app: the header button, the iPhone tab and the drawer share it. */
export function useNeedsYou(): NeedsYouState {
  const { inputs, refresh } = useTodayInputs(NO_ATTENTION);
  const list = useMemo(() => needsYouList(inputs), [inputs]);
  return { list, count: needsYouCount(list), refresh };
}

/** The gold header button. It counts what waits on Khaneil, nothing else. */
export function NeedsYouButton({ count, onOpen }: { count: string; onOpen: () => void }) {
  const waiting = count !== "0" && count !== "–";
  return (
    <button type="button" className={`needs-open${waiting ? " waiting" : ""}`} onClick={onOpen} title="Approvals, decisions and results that wait for you" aria-label={`Needs you: ${count === "–" ? "can't be read here" : `${count} waiting`}`} aria-haspopup="dialog">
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
  const headline = !list.readable ? "Not reached on this page" : n === 0 && unread.length ? "Nothing found in what Atlas could read" : n === 0 ? "Nothing waits for you" : `${n} ${n === 1 ? "thing waits" : "things wait"} for you`;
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
            {(["All", "Approve", "Decide", "Review"] as Filter[]).map((f) => (
              <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? "on" : undefined} onClick={() => setFilter(f)}>
                {f} <span>{f === "All" ? n : list.counts[f]}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="needs-body">
          <UnreadBanner sources={unread} onRetry={refresh} compact />
          {list.readable && shown.length === 0 && (
            <div className="needs-empty">
              <Icon name="check" size={20} />
              <p>{filter === "All" ? (unread.length ? "Nothing waits in the sources Atlas could read." : "Nothing waits for you. New approvals, decisions and results show up here.") : `Nothing to ${filter.toLowerCase()} right now.`}</p>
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
        </div>

        <footer className="needs-foot">
          <small>{unread.length ? "Some sources not reached, see the note above" : "Read from approvals, decisions, missions and results"}</small>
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
        {item.agentId ? <Avatar agentId={item.agentId} /> : <span className="needs-avatar-blank" aria-hidden><Icon name={item.verb === "Review" ? "check" : item.verb === "Decide" ? "compass" : "lock"} size={16} /></span>}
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
