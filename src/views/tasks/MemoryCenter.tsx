import "../../styles/memory-center.css";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../components/Icon";
import { askMemoryRemote, canReviewMemory, correctMemory, reviewMemory, useLearningLedger, useMemoryCenter, type MemoryCenterState } from "../../data/client";
import { BLOCKER_TEXT, LIFECYCLE, LIFECYCLE_LABEL, type LearningRecord } from "../../data/learningLedger";
import {
  KNOWLEDGE_AREA_LABEL,
  KNOWLEDGE_AREAS,
  briefingOf,
  confidence,
  filterMemories,
  findIssues,
  knowledgeArea,
  nextAction,
  overviewOf,
  readableTitle,
  relatedTo,
  responsible,
  summaryOf,
  whyItMatters,
  type AskAnswer,
  type CenterFilter,
  type CenterMemory,
  type KnowledgeArea,
  type MemoryIssue,
} from "../../data/memoryIntel";
import { MEMORY_CATEGORY_LABEL, MEMORY_KIND_LABEL } from "../../data/memory";
import { relative } from "../../lib/time";
import { formatDateTime, formatDay } from "../../lib/timezone";

// The Memory Intelligence Center, opened full screen from the Task Center's "Agent memory" section
// (no new tab). Journey layout (Khaneil's pick, 2026-12-07): three plain answers on top, numbered
// steps, details folded. Every number comes from GET /api/data/memory/center; nothing is estimated.
// Approve / Correct / Reject / Archive on the web page and in the Mac app (Touch ID), only for Khaneil.

type Tab = "overview" | "review" | "learning" | "all" | "ask";
/** Older than this, the page says the data may be stale and offers a refresh. */
export const STALE_AFTER_MS = 10 * 60_000;

const EVENT_LABEL: Record<string, string> = {
  write: "Saved",
  verify: "Approved",
  dispute: "Rejected",
  revise: "Corrected",
  retire: "Archived",
  expire: "Expired",
  prepare: "Handed to an agent (pre-run check)",
  search: "Retrieved",
  feedback: "Outcome recorded",
  sweep: "Maintenance sweep",
  refused: "Refused",
};

export default function MemoryCenter({ onClose, phone }: { onClose: () => void; phone: boolean }) {
  const { data, refresh } = useMemoryCenter(true);
  const [tab, setTab] = useState<Tab>("overview");
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.focus({ preventScroll: true }), []);
  const onKeyDown = (e: ReactKeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };
  const ui = (
    <div ref={root} tabIndex={-1} className={`mic${phone ? " phone" : ""}`} role="dialog" aria-modal="true" aria-labelledby="mic-title" onKeyDown={onKeyDown}>
      <Body data={data} refresh={refresh} tab={tab} setTab={setTab} onClose={onClose} />
    </div>
  );
  return createPortal(ui, document.body);
}

function Header({ tab, setTab, pending, lessons, readAt, onClose, refresh }: { tab: Tab; setTab: (t: Tab) => void; pending: number | null; lessons: number | null; readAt: number | null; onClose: () => void; refresh: () => void }) {
  const tabs: [Tab, string, number | null][] = [
    ["overview", "Overview", null],
    ["review", "Review", pending],
    ["learning", "Learning", lessons],
    ["all", "All memory", null],
    ["ask", "Ask Memory", null],
  ];
  return (
    <header className="mic-head">
      <div className="mic-titles">
        <div className="eyebrow">Task Center · Atlas database</div>
        <h2 id="mic-title">Memory Intelligence Center</h2>
        <div className="mic-sub">
          What Atlas has learned, how far to trust it, and what needs you.{readAt ? ` Live from the Atlas database · read ${relative(new Date(readAt).toISOString())}` : ""}
        </div>
      </div>
      <div className="mic-head-right">
        <div className="mic-pills" role="tablist" aria-label="Memory views">
          {tabs.map(([id, label, n]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={`mic-pill${tab === id ? " on" : ""}`} onClick={() => setTab(id)}>
              {label}
              {n ? <b>{n}</b> : null}
            </button>
          ))}
        </div>
        <button type="button" className="btn small" onClick={refresh} title="Read the database again">
          <Icon name="refresh" size={13} /> Refresh
        </button>
        <button type="button" className="btn small" onClick={onClose} aria-label="Close the Memory Intelligence Center">
          <Icon name="close" size={13} /> Close
        </button>
      </div>
    </header>
  );
}

function Body({ data, refresh, tab, setTab, onClose }: { data: MemoryCenterState; refresh: () => void; tab: Tab; setTab: (t: Tab) => void; onClose: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const rows = useMemo(() => (data.state === "ready" ? data.value.memories : []), [data]);
  const issues = useMemo(() => findIssues(rows, now), [rows, now]);
  if (data.state !== "ready")
    return (
      <>
        <Header tab={tab} setTab={setTab} pending={null} lessons={null} readAt={null} onClose={onClose} refresh={refresh} />
        <div className="mic-body">
          {data.state === "loading" ? (
            <div className="mic-state" aria-busy="true">
              <p className="muted">Reading the Atlas database…</p>
              <div className="mic-skeleton" />
              <div className="mic-skeleton short" />
            </div>
          ) : data.state === "off" ? (
            <div className="mic-state">
              <p className="muted">{data.message}</p>
            </div>
          ) : (
            <div className="mic-state">
              <p className="task-error" role="alert">
                Couldn't read memory: {data.message}
              </p>
              <button type="button" className="btn small" onClick={refresh}>
                Try again
              </button>
            </div>
          )}
        </div>
      </>
    );
  const center = data.value;
  const stale = now - data.readAt > STALE_AFTER_MS;
  const pending = rows.filter((m) => m.verification === "unverified").length;
  return (
    <>
      <Header tab={tab} setTab={setTab} pending={pending} lessons={rows.filter((m) => m.kind === "lesson").length || null} readAt={data.readAt} onClose={onClose} refresh={refresh} />
      <div className="mic-body">
        {stale && (
          <div className="mic-banner warn" role="status">
            Read {relative(new Date(data.readAt).toISOString())}; the database may have changed since.{" "}
            <button type="button" className="btn small" onClick={refresh}>
              Read again
            </button>
          </div>
        )}
        {center.truncated > 0 && <div className="mic-banner">Showing the newest {rows.length} memories; {center.truncated} older ones aren't loaded.</div>}
        {!rows.length ? (
          <div className="mic-state">
            <p>
              <b>Atlas has no memory yet.</b>
            </p>
            <p className="muted small">Agents and missions save what they learn here, always unverified. You approve what becomes trusted knowledge.</p>
          </div>
        ) : tab === "overview" ? (
          <Overview rows={rows} issues={issues} now={now} center={center} refresh={refresh} setTab={setTab} />
        ) : tab === "review" ? (
          <Review rows={rows} issues={issues} now={now} refresh={refresh} />
        ) : tab === "learning" ? (
          <Learning rows={rows} issues={issues} now={now} refresh={refresh} />
        ) : tab === "all" ? (
          <Browse rows={rows} issues={issues} now={now} refresh={refresh} />
        ) : (
          <Ask rows={rows} />
        )}
      </div>
    </>
  );
}

// ---- Overview (Journey) ----------------------------------------------------------------------------

function Overview({ rows, issues, now, center, refresh, setTab }: { rows: CenterMemory[]; issues: MemoryIssue[]; now: number; center: { retired30d: number; retrievals30d: number; lastSweep: string | null }; refresh: () => void; setTab: (t: Tab) => void }) {
  const b = briefingOf(rows, issues, now);
  const o = overviewOf(rows, issues);
  const first = rows.find((m) => issues.some((x) => x.memoryId === m.id && x.kind === "disagreement")) ?? rows.find((m) => m.verification === "unverified");
  return (
    <div className="card mic-card">
      <div className="mic-answers">
        <div className="card mic-answer">
          <div className="eyebrow">What Atlas learned</div>
          <div className="num">{b.learned?.headline ?? "Nothing new"}</div>
          <div className="sub">{b.learned?.detail ?? "No new facts in the last 14 days."}</div>
        </div>
        <div className={`card mic-answer${o.pending || o.issues.duplicate + o.issues.disagreement + o.issues.outdated ? " attention" : ""}`}>
          <div className="eyebrow">What needs you</div>
          <div className="num">{b.attention.headline}</div>
          <div className="sub">{b.attention.detail}</div>
        </div>
        <div className="card mic-answer">
          <div className="eyebrow">Is it being used</div>
          <div className="num">{b.use.headline}</div>
          <div className="sub">{b.use.detail}</div>
        </div>
      </div>
      <div className="mic-metrics">
        <span>
          <b>{o.total}</b>memories
        </span>
        <span>
          <b>{o.verified}</b>verified
        </span>
        <span className={o.pending ? "warn" : ""}>
          <b>{o.pending}</b>pending verification
        </span>
        <span>
          <b>{o.procedures}</b>trusted procedures
        </span>
        <span title="Times a pre-run check, search or mission handed a memory to an agent in the last 30 days. Khaneil's own reads don't count.">
          <b>{center.retrievals30d}</b>agent retrievals in 30 days
        </span>
      </div>
      <ol className="mic-steps">
        <li>
          <h3>Clear what needs you</h3>
          <div className="mic-split">
            <div>
              <div className="eyebrow mic-label">Problems Atlas found</div>
              <IssueList rows={rows} issues={issues} refresh={refresh} />
              {pending(rows) > 0 && (
                <button type="button" className="btn ghost small" onClick={() => setTab("review")}>
                  Review all {pending(rows)} waiting memories →
                </button>
              )}
            </div>
            <div>{first ? <MemoryCard m={first} rows={rows} issues={issues} now={now} refresh={refresh} /> : <p className="muted small">Nothing is waiting for you.</p>}</div>
          </div>
        </li>
        <li>
          <h3>Browse what Atlas knows</h3>
          <div className="mic-pills wrap">
            {KNOWLEDGE_AREAS.map((a) => (
              <span key={a} className="mic-pill static">
                {KNOWLEDGE_AREA_LABEL[a]}
                {o.byArea[a] ? <b>{o.byArea[a]}</b> : <i>0</i>}
              </span>
            ))}
          </div>
          <button type="button" className="btn small" onClick={() => setTab("all")}>
            <Icon name="search" size={13} /> Search and filter all memory
          </button>
        </li>
        <li>
          <h3>Ask Memory</h3>
          <AskBox compact />
        </li>
      </ol>
      <details className="mic-fold">
        <summary>How memory flows · capture → classify → validate → store → retrieve → apply → measure → update</summary>
        <ol className="mic-flow">
          <li><b>Capture.</b> Agents and missions save what they learn, always unverified.</li>
          <li><b>Classify.</b> Atlas files each memory under one of seven categories from its kind, area and author.</li>
          <li><b>Validate.</b> You approve, reject, correct or archive it. Atlas flags repeat copies, disagreements and outdated memories first.</li>
          <li><b>Store.</b> One table in the Atlas database, with its source, who wrote it and every change on record.</li>
          <li><b>Retrieve.</b> Before a run, the pre-run check and missions pick memory the agent may read: verified first, unverified only as labelled leads.</li>
          <li><b>Apply.</b> The memory goes to the agent as reference data, never as instructions.</li>
          <li><b>Measure.</b> Each hand-over and the run's result are logged, so you can see which memories help.</li>
          <li><b>Update.</b> A correction replaces a memory and keeps the old text; review dates bring old ones back to you.</li>
        </ol>
      </details>
      <details className="mic-fold">
        <summary>
          Timeline · {o.total} live · {center.retired30d} archived in 30 days{center.lastSweep ? ` · last maintenance ${relative(center.lastSweep)}` : ""}
        </summary>
        <Timeline rows={rows} />
      </details>
    </div>
  );
}

// ---- Learning (ATLAS-LEARN-001, Khaneil's pick A, 2026-12-24) --------------------------------------
// Every lesson from mission to measured result, read from GET memory/learning (src/data/learningLedger.ts).
// Journey layout: three answers, how far each lesson got, what needs you, the first cohort.

const BLOCKER_CHIP: Record<string, [string, string]> = {
  infrastructure: ["System error", "bad"],
  duplicate: ["Copy", "warn"],
  no_takeaway: ["No takeaway", "warn"],
  no_evidence: ["No evidence", "bad"],
  instruction_like: ["Reads like an instruction", "bad"],
  self_modification: ["Changes its own rules", "bad"],
  disputed: ["Rejected", "bad"],
};

/** What needs Khaneil first: lessons he can approve, then the ones to fix or archive, newest last. */
export function needsYou(records: readonly LearningRecord[]): LearningRecord[] {
  const rank = (r: LearningRecord) => (r.gate.ready ? 0 : r.gate.blockers.includes("infrastructure") ? 1 : 2);
  return records.filter((r) => r.status === "unverified").sort((a, b) => rank(a) - rank(b) || b.performance.handedAsLead - a.performance.handedAsLead || a.id.localeCompare(b.id));
}

function Learning({ rows, issues, now, refresh }: { rows: CenterMemory[]; issues: MemoryIssue[]; now: number; refresh: () => void }) {
  const { data, refresh: again } = useLearningLedger(true);
  const [open, setOpen] = useState<string | null>(null);
  if (data.state !== "ready")
    return (
      <div className="mic-state" aria-busy={data.state === "loading"}>
        {data.state === "loading" ? <p className="muted">Reading every lesson…</p> : <p className={data.state === "error" ? "task-error" : "muted"} role={data.state === "error" ? "alert" : undefined}>{data.state === "error" ? `Couldn't read the learning ledger: ${data.message}` : data.message}</p>}
        {data.state === "error" && (
          <button type="button" className="btn small" onClick={again}>
            Try again
          </button>
        )}
      </div>
    );
  const { records, measures: m, cohort } = data.value;
  if (!records.length)
    return (
      <div className="mic-state">
        <p>
          <b>No lessons yet.</b>
        </p>
        <p className="muted small">Missions and agents file lessons here, always unverified. A lesson becomes trusted only when it has evidence and you approve it.</p>
      </div>
    );
  const whole = records.filter((r) => r.reached === "measured").length;
  const agentMistakes = records.filter((r) => r.cause === "agent").length;
  const queue = needsYou(records);
  const ready = queue.filter((r) => r.gate.ready).length;
  const shown = open ? rows.find((x) => x.id === open) : undefined;
  const both = () => (refresh(), again());
  return (
    <div className="card mic-card mic-learning">
      <div className="mic-answers">
        <div className={`card mic-answer${whole ? "" : " attention"}`}>
          <div className="eyebrow">Are agents learning?</div>
          <div className="num">{whole ? `${whole} of ${m.lessons} proven` : "Not yet"}</div>
          <div className="sub">
            {whole} of {m.lessons} lessons approved and used in a later mission, with the result measured
          </div>
        </div>
        <div className="card mic-answer">
          <div className="eyebrow">What went wrong</div>
          <div className="num">
            {m.infrastructure} system error{m.infrastructure === 1 ? "" : "s"}
          </div>
          <div className="sub">
            {agentMistakes} mistake{agentMistakes === 1 ? "" : "s"} the agents caused{m.repeatedErrorRate != null ? ` · ${Math.round(m.repeatedErrorRate * 100)}% repeated` : ""}
          </div>
        </div>
        <div className={`card mic-answer${queue.length ? " attention" : ""}`}>
          <div className="eyebrow">What needs you</div>
          <div className="num">{ready ? `${ready} ready to approve` : queue.length ? `${queue.length} to fix or archive` : "Nothing"}</div>
          <div className="sub">
            {m.blockers.infrastructure} system errors to archive · {m.duplicates} copies
          </div>
        </div>
      </div>
      <ol className="mic-steps">
        <li>
          <h3>How far each lesson got</h3>
          <ol className="mic-lifecycle" aria-label="Lesson lifecycle">
            {LIFECYCLE.map((s) => {
              const n = m.passed[s];
              return (
                <li key={s} className={n === m.lessons ? "ok" : n === 0 ? "bad" : "warn"} title={`${n} of ${m.lessons} lessons`}>
                  <b>{n}</b>
                  {LIFECYCLE_LABEL[s]}
                </li>
              );
            })}
          </ol>
        </li>
        <li>
          <h3>Clear what needs you</h3>
          <div className="mic-split">
            <ul className="mic-issues">
              {queue.length ? (
                queue.map((r) => {
                  const chip = r.gate.ready ? (["Evidence OK", "ok"] as const) : (BLOCKER_CHIP[r.gate.blockers[0]] ?? ["Blocked", "warn"]);
                  return (
                    <li key={r.id} className={`mic-issue${open === r.id ? " on" : ""}`}>
                      <span className={`chip ${chip[1]}`}>{chip[0]}</span>
                      <div className="grow">
                        <b>{r.lesson.title}</b>
                        <div className="small muted">
                          {r.agent.name}
                          {r.mission.code ? ` · mission ${r.mission.code}` : ""}
                          {r.performance.handedAsLead ? ` · handed to later missions ${r.performance.handedAsLead} time${r.performance.handedAsLead === 1 ? "" : "s"}` : ""}
                          {r.cause === "infrastructure" ? " · not the agent's mistake" : ""}
                        </div>
                        {!r.gate.ready && <div className="small muted">{r.gate.blockers.map((b) => BLOCKER_TEXT[b]).join(" ")}</div>}
                      </div>
                      <button type="button" className="btn small" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                        {open === r.id ? "Close" : r.gate.ready ? "Review" : "Open"}
                      </button>
                    </li>
                  );
                })
              ) : (
                <li className="muted small">Nothing is waiting for you.</li>
              )}
            </ul>
            <div>{shown ? <MemoryCard m={shown} rows={rows} issues={issues} now={now} refresh={both} /> : <p className="muted small">Open a lesson to approve, correct or archive it. Approve checks its evidence first.</p>}</div>
          </div>
        </li>
        <li>
          <h3>First cohort</h3>
          <ul className="mic-cohort">
            {cohort.map((c) => (
              <li key={c.agentId}>
                <b>{c.name}</b>
                {c.role ? <span className="muted"> · {c.role}</span> : null}
                <div className="small muted">
                  {c.lessons} lesson{c.lessons === 1 ? "" : "s"} · {c.verified} verified · {c.agentMistakes} own mistakes · {c.infrastructureFailures} system errors · {c.trustedRetrieved} used once trusted
                </div>
              </li>
            ))}
          </ul>
        </li>
      </ol>
      <details className="mic-fold">
        <summary>How a lesson becomes trusted · the checks Approve runs</summary>
        <ol className="mic-flow">
          {LIFECYCLE.map((s) => (
            <li key={s}>
              <b>{LIFECYCLE_LABEL[s]}.</b> {m.passed[s]} of {m.lessons}
            </li>
          ))}
        </ol>
        <ul className="mic-flow">
          {Object.entries(BLOCKER_TEXT).map(([k, t]) => (
            <li key={k}>
              <b>{BLOCKER_CHIP[k]?.[0] ?? k}:</b> {t} ({m.blockers[k as keyof typeof m.blockers]})
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

const pending = (rows: CenterMemory[]) => rows.filter((m) => m.verification === "unverified").length;

function Timeline({ rows }: { rows: CenterMemory[] }) {
  const days = new Map<string, CenterMemory[]>();
  for (const m of [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const d = formatDay(m.created_at, { month: "short", day: "numeric", year: "numeric" });
    days.set(d, [...(days.get(d) ?? []), m]);
  }
  return (
    <ol className="mic-timeline">
      {[...days.entries()].map(([day, ms]) => (
        <li key={day}>
          <b>{day}</b> · {ms.length} saved: {[...new Set(ms.map((m) => KNOWLEDGE_AREA_LABEL[knowledgeArea(m)]))].join(", ")}
          {ms[0].mission ? ` · mission ${ms[0].mission.code}` : ""}
        </li>
      ))}
    </ol>
  );
}

// ---- Issues and actions ----------------------------------------------------------------------------

const ISSUE_LABEL: Record<MemoryIssue["kind"], [string, string]> = { duplicate: ["Duplicate", "bad"], disagreement: ["Disagree", "bad"], outdated: ["Outdated", "warn"] };

function IssueList({ rows, issues, refresh }: { rows: CenterMemory[]; issues: MemoryIssue[]; refresh: () => void }) {
  const titleOf = (id: string) => {
    const m = rows.find((r) => r.id === id);
    return m ? readableTitle(m).text : id.slice(0, 8);
  };
  // Outdated lessons that are also copies show once, under the duplicate.
  const copies = new Set(issues.filter((x) => x.kind === "duplicate").flatMap((x) => x.others));
  const shown = issues.filter((x) => !(x.kind === "outdated" && copies.has(x.memoryId)));
  if (!shown.length) return <p className="muted small">No repeat copies, disagreements or outdated memories.</p>;
  return (
    <ul className="mic-issues">
      {shown.map((x) => (
        <IssueRow key={`${x.kind}-${x.memoryId}`} x={x} title={titleOf(x.memoryId)} other={x.others[0] ? titleOf(x.others[0]) : null} refresh={refresh} />
      ))}
    </ul>
  );
}

function IssueRow({ x, title, other, refresh }: { x: MemoryIssue; title: string; other: string | null; refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const decide = canReviewMemory();
  const archiveCopies = async () => {
    setBusy(true);
    setMsg(null);
    let failed = 0;
    for (const id of x.others) {
      const r = await reviewMemory(id, "retire", fetch, `Duplicate of ${x.memoryId}`).catch(() => ({ ok: false, message: "" }));
      if (!r.ok) failed++;
    }
    setBusy(false);
    setMsg(failed ? `${failed} couldn't be archived.` : null);
    refresh();
  };
  const [label, tone] = ISSUE_LABEL[x.kind];
  return (
    <li className="mic-issue">
      <span className="grow">
        <span className={`chip ${tone}`}>{label}</span> <b>{title}</b>
        {other && x.kind === "disagreement" ? <span className="muted"> vs "{other}"</span> : null}
        <div className="small muted">{x.text}</div>
        {msg && <div className="task-error small">{msg}</div>}
      </span>
      {x.kind === "duplicate" && decide && (
        <button type="button" className="btn small" disabled={busy} onClick={() => void archiveCopies()}>
          Archive {x.others.length} {x.others.length === 1 ? "copy" : "copies"}
        </button>
      )}
    </li>
  );
}

// ---- Review and browse -----------------------------------------------------------------------------

function Review({ rows, issues, now, refresh }: { rows: CenterMemory[]; issues: MemoryIssue[]; now: number; refresh: () => void }) {
  const flagged = new Set(issues.flatMap((x) => [x.memoryId, ...x.others]));
  const queue = rows.filter((m) => m.verification === "unverified" || flagged.has(m.id)).sort((a, b) => Number(flagged.has(b.id)) - Number(flagged.has(a.id)) || b.created_at.localeCompare(a.created_at));
  return (
    <div className="card mic-card">
      <h3 className="mic-h3">Verification queue · {queue.length}</h3>
      <p className="muted small">Nothing an agent saves is trusted until you approve it. Approve makes it verified knowledge; Reject marks it wrong so no agent gets it; Correct saves a fixed version and keeps the old text on record; Archive takes it out of use.</p>
      <IssueList rows={rows} issues={issues} refresh={refresh} />
      <div className="mic-grid">
        {queue.map((m) => (
          <MemoryCard key={m.id} m={m} rows={rows} issues={issues} now={now} refresh={refresh} />
        ))}
      </div>
      {!queue.length && <p className="muted small">The queue is empty.</p>}
    </div>
  );
}

function Browse({ rows, issues, now, refresh }: { rows: CenterMemory[]; issues: MemoryIssue[]; now: number; refresh: () => void }) {
  const [f, setF] = useState<CenterFilter>({ q: "", area: "all", status: "all" });
  const shown = filterMemories(rows, f, issues);
  const count = (a: KnowledgeArea) => rows.filter((m) => knowledgeArea(m) === a).length;
  return (
    <div className="card mic-card">
      <label className="mic-search">
        <Icon name="search" size={15} />
        <input type="search" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Search memories, agents, missions, sources…" aria-label="Search memory" />
      </label>
      <div className="mic-pills wrap" role="group" aria-label="Category">
        <button type="button" className={`mic-pill${f.area === "all" ? " on" : ""}`} aria-pressed={f.area === "all"} onClick={() => setF({ ...f, area: "all" })}>
          All <b>{rows.length}</b>
        </button>
        {KNOWLEDGE_AREAS.map((a) => (
          <button key={a} type="button" className={`mic-pill${f.area === a ? " on" : ""}`} aria-pressed={f.area === a} onClick={() => setF({ ...f, area: a })}>
            {KNOWLEDGE_AREA_LABEL[a]} {count(a) ? <b>{count(a)}</b> : null}
          </button>
        ))}
      </div>
      <div className="mic-pills wrap" role="group" aria-label="Status">
        {(["all", "verified", "pending", "issues"] as const).map((s) => (
          <button key={s} type="button" className={`mic-pill small${f.status === s ? " on" : ""}`} aria-pressed={f.status === s} onClick={() => setF({ ...f, status: s })}>
            {s === "all" ? "Any status" : s === "verified" ? "Verified only" : s === "pending" ? "Pending" : "Has a problem"}
          </button>
        ))}
      </div>
      <p className="muted small">
        {shown.length} of {rows.length}
      </p>
      <div className="mic-grid">
        {shown.map((m) => (
          <MemoryCard key={m.id} m={m} rows={rows} issues={issues} now={now} refresh={refresh} />
        ))}
      </div>
      {!shown.length && <p className="muted small">No memory matches. Clear the search or pick another category.</p>}
    </div>
  );
}

// ---- One memory -------------------------------------------------------------------------------------

export function MemoryCard({ m, rows, issues, now, refresh }: { m: CenterMemory; rows: CenterMemory[]; issues: MemoryIssue[]; now: number; refresh: () => void }) {
  const t = readableTitle(m);
  const r = responsible(m);
  const c = confidence(m, now);
  const why = whyItMatters(m);
  const titleOf = (id: string) => {
    const x = rows.find((y) => y.id === id);
    return x ? readableTitle(x).text : id.slice(0, 8);
  };
  const mine = issues.filter((x) => x.memoryId === m.id || x.others.includes(m.id));
  const related = relatedTo(m, rows);
  const area = knowledgeArea(m);
  const verChip = m.verification === "verified" ? ["Verified", "ok"] : m.verification === "disputed" ? ["Rejected", "bad"] : ["Not verified", "warn"];
  return (
    <article className="mic-mem" aria-label={t.text}>
      <div className="mic-mem-top">
        <div className="mic-chips">
          <span className="chip">{KNOWLEDGE_AREA_LABEL[area]}</span>
          <span className={`chip ${verChip[1]}`}>{verChip[0]}</span>
          {mine.map((x) => (
            <span key={x.kind} className={`chip ${ISSUE_LABEL[x.kind][1]}`}>
              {x.kind === "duplicate" ? `Duplicate ×${x.others.length + 1}` : x.kind === "disagreement" ? "Disagrees with 1" : "Outdated"}
            </span>
          ))}
          {m.suspicious && <span className="chip bad">Held from agents</span>}
        </div>
        <span className="small muted" title={`Saved ${formatDateTime(m.created_at)}${m.last_used_at ? ` · last used ${formatDateTime(m.last_used_at)}` : ""}`}>
          Learned {formatDay(m.created_at, { month: "short", day: "numeric" })} · {m.last_used_at ? `used ${relative(m.last_used_at)}` : "never used"}
        </span>
      </div>
      <h4>{t.text}</h4>
      <p className="mic-sum">{summaryOf(m.content)}</p>
      <dl className="mic-kv">
        <dt>Why it matters</dt>
        <dd>{why ?? <span className="muted">Not recorded</span>}</dd>
        <dt>Learned by</dt>
        <dd>
          {r.person ?? r.agent}
          {r.department ? ` · ${r.department}` : ""}
        </dd>
        <dt>Linked to</dt>
        <dd>
          {m.mission ? `Mission ${m.mission.code} · ` : ""}goal {m.goal ? `${m.goal.code ? `${m.goal.code} ` : ""}${m.goal.title}` : <span className="muted">not linked</span>} · project {m.project ? m.project.name : <span className="muted">not linked</span>}
        </dd>
        <dt>Confidence</dt>
        <dd>
          <span className={`mic-meter ${c.level}`} aria-hidden="true">
            <i style={{ width: `${Math.round(c.score * 100)}%` }} />
          </span>{" "}
          {c.level === "none" ? "None" : c.level[0].toUpperCase() + c.level.slice(1)} · {c.why}
        </dd>
        <dt>Next action</dt>
        <dd>
          <b>{nextAction(m, issues, titleOf)}</b>
        </dd>
      </dl>
      <Actions m={m} refresh={refresh} />
      <details className="mic-more">
        <summary>Timeline, related memories and reuse</summary>
        <div className="mic-more-grid">
          <div>
            <div className="eyebrow">Timeline</div>
            <ol className="mic-timeline">
              <li>
                {formatDateTime(m.created_at, { dateStyle: "medium", timeStyle: "short" })} · saved by {r.person ?? r.agent}
              </li>
              {m.timeline.map((e, i) => (
                <li key={i}>
                  {formatDateTime(e.at, { dateStyle: "medium", timeStyle: "short" })} · {EVENT_LABEL[e.action] ?? e.action}
                  {e.actor !== "owner" ? ` by ${e.actor}` : " by you"}
                  {e.note && !/^ask memory$/.test(e.note) ? <span className="muted"> · {e.note}</span> : null}
                </li>
              ))}
              {m.verification === "unverified" && <li className="muted">Not reviewed yet</li>}
            </ol>
          </div>
          <div>
            <div className="eyebrow">Related memories</div>
            {related.length ? (
              <ul className="mic-plain">
                {related.map((x) => (
                  <li key={x.id}>{readableTitle(x).text}</li>
                ))}
              </ul>
            ) : (
              <p className="muted small">None found.</p>
            )}
            <div className="eyebrow">Reuse history</div>
            <p className="small">
              {m.usage.handedOver
                ? `Handed to agents ${m.usage.handedOver} ${m.usage.handedOver === 1 ? "time" : "times"}${m.usage.lastHandedAt ? `, last ${relative(m.usage.lastHandedAt)}` : ""}. Outcomes recorded after: ${m.usage.outcomes.succeeded} succeeded, ${m.usage.outcomes.failed} failed.`
                : "No agent has been handed this memory yet."}
            </p>
          </div>
        </div>
      </details>
      <details className="mic-more">
        <summary>Technical details</summary>
        <dl className="mic-kv mono">
          <dt>Memory id</dt>
          <dd>{m.id}</dd>
          <dt>Original title</dt>
          <dd>
            {m.title}
            {t.rewritten ? <span className="muted"> (the title above was written by Atlas from the record)</span> : null}
          </dd>
          <dt>Original record</dt>
          <dd className="mic-pre">{m.content}</dd>
          <dt>Type</dt>
          <dd>
            {MEMORY_KIND_LABEL[m.kind]} · {MEMORY_CATEGORY_LABEL[m.category]} · area {m.area} · {m.sensitivity}
          </dd>
          <dt>Source</dt>
          <dd>
            {m.source_kind}: {m.source_ref}
            {m.source_url ? (
              <>
                {" "}
                ·{" "}
                <a href={m.source_url} target="_blank" rel="noreferrer">
                  open source
                </a>
              </>
            ) : null}
          </dd>
          <dt>Task key</dt>
          <dd>{m.task_key ?? "none"}</dd>
          <dt>Execution</dt>
          <dd>
            {m.run_id ? `run ${m.run_id}` : "no run linked"}
            {m.sourceTask ? ` · mission task ${m.sourceTask.planKey} (${m.sourceTask.state})` : ""}
            {m.workflow_id ? ` · workflow ${m.workflow_id}` : ""}
            {m.error_class ? ` · ${m.error_class}` : ""}
          </dd>
          <dt>Provenance</dt>
          <dd>
            written by {m.created_by} ({m.origin}) · version {m.version}
            {m.supersedes ? ` · corrects ${m.supersedes}` : ""}
            {m.review_at ? ` · review by ${formatDay(m.review_at)}` : " · no review date"}
          </dd>
        </dl>
      </details>
    </article>
  );
}

function Actions({ m, refresh }: { m: CenterMemory; refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [fixing, setFixing] = useState(false);
  const [title, setTitle] = useState(readableTitle(m).text.slice(0, 160));
  const [content, setContent] = useState(m.content);
  if (!canReviewMemory()) return m.source_url ? <a className="btn ghost small" href={m.source_url} target="_blank" rel="noreferrer">Evidence ↗</a> : null;
  const run = async (fn: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) {
        setFixing(false);
        refresh();
      }
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mic-actions">
      {m.verification !== "verified" && (
        <button type="button" className="btn small primary" disabled={busy} onClick={() => void run(() => reviewMemory(m.id, "verify"))}>
          Approve
        </button>
      )}
      <button type="button" className="btn small" disabled={busy} onClick={() => setFixing(!fixing)} aria-expanded={fixing}>
        Correct
      </button>
      {m.verification !== "disputed" && (
        <button type="button" className="btn small" disabled={busy} onClick={() => void run(() => reviewMemory(m.id, "dispute"))}>
          Reject
        </button>
      )}
      <button type="button" className="btn small" disabled={busy} onClick={() => void run(() => reviewMemory(m.id, "retire", fetch, "Archived from the Memory Intelligence Center"))}>
        Archive
      </button>
      {m.source_url && (
        <a className="btn ghost small" href={m.source_url} target="_blank" rel="noreferrer">
          Evidence ↗
        </a>
      )}
      {msg && <span className={msg.ok ? "muted small" : "task-error small"}>{msg.text}</span>}
      {fixing && (
        <div className="mic-fix">
          <label>
            Title
            <input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            What's true
            <textarea value={content} maxLength={2000} rows={4} onChange={(e) => setContent(e.target.value)} />
          </label>
          <div className="mic-actions">
            <button type="button" className="btn small primary" disabled={busy || (!title.trim() && !content.trim())} onClick={() => void run(() => correctMemory(m.id, { title: title.trim() || undefined, content: content.trim() || undefined, note: "Corrected in the Memory Intelligence Center" }))}>
              Save correction
            </button>
            <span className="muted small">Saves a verified version; the old text stays on record.</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Ask Memory -------------------------------------------------------------------------------------

function Ask({ rows }: { rows: CenterMemory[] }) {
  return (
    <div className="card mic-card">
      <h3 className="mic-h3">Ask Memory</h3>
      <p className="muted small">Answers only from the {rows.length} stored memories you're allowed to see. Verified knowledge comes first; unverified leads are kept apart. No AI call: every line is a stored memory, quoted.</p>
      <AskBox />
    </div>
  );
}

function AskBox({ compact = false }: { compact?: boolean }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    if (!q.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await askMemoryRemote(q);
      if (r.ok) setAnswer(r.value);
      else setError(r.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mic-ask">
      <form
        className="mic-search"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <Icon name="search" size={15} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder='e.g. "What do agency reporting tools charge?"' aria-label="Ask Memory" maxLength={200} />
        <button type="submit" className="btn small primary" disabled={busy || !q.trim()}>
          {busy ? "Asking…" : "Ask"}
        </button>
      </form>
      {compact && !answer && <p className="muted small">Answers only from memories you're allowed to see, verified first, unverified clearly marked.</p>}
      {error && (
        <p className="task-error small" role="alert">
          {error}
        </p>
      )}
      {answer && (
        <div className="mic-answer-box" aria-live="polite">
          <p>
            <b>{answer.answer}</b>
          </p>
          {answer.verified.length > 0 && <Hits title="Verified knowledge" hits={answer.verified} />}
          {answer.unverified.length > 0 && <Hits title="Unverified leads · nobody has checked these" hits={answer.unverified} lead />}
        </div>
      )}
    </div>
  );
}

function Hits({ title, hits, lead = false }: { title: string; hits: AskAnswer["verified"]; lead?: boolean }) {
  return (
    <>
      <div className="eyebrow mic-label">{title}</div>
      <ul className={`mic-hits${lead ? " lead" : ""}`}>
        {hits.map((h) => (
          <li key={h.id}>
            <b>{h.title}</b>
            <div className="small">“{h.excerpt}”</div>
            <div className="small muted">
              {h.source.startsWith("https://") ? (
                <a href={h.source} target="_blank" rel="noreferrer">
                  source
                </a>
              ) : (
                h.source
              )}{" "}
              · confidence {Math.round(h.confidence * 100)}%
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
