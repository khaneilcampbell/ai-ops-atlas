import { useMemo, useState } from "react";
import "../../styles/life-strategy.css";
import { useAtlas } from "../../state";
import { COMMAND_EXAMPLES, runCommand, type CommandAnswer, type StrategyPage } from "../../strategy/commands";
import { decisionQueue } from "../../strategy/decisions";
import { loadSettings } from "../../strategy/settings";
import { requestStrategyPage } from "../strategy/openPage";
import { useStrategyInput } from "../strategy/useStrategyInput";

// The Life Strategy workstation in the Command Center (Phase 6): the state of Khaneil's objectives at a
// glance and a box for plain-words commands (src/strategy/commands.ts: a fixed phrase table, no model).
// It reads the same records as the Life Strategy page and never changes anything; changes open the
// page, where Khaneil makes them. A screen in the existing Intelligence Core, so the Command Center's
// building, rooms and model are unchanged.

export function LifeStrategyConsole() {
  const { setView } = useAtlas();
  const { input, stored } = useStrategyInput();
  const settings = useMemo(loadSettings, []);
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState<CommandAnswer | null>(null);
  const annual = input.seeds.filter((s) => s.level === "annual");
  const confirmed = annual.filter((s) => s.ownerConfirmedAt).length;
  const queue = useMemo(() => decisionQueue(input.approvals ?? [], input.tasks, input.seeds, settings.domainWeights, input.now), [input, settings.domainWeights]);

  const open = (page: StrategyPage) => {
    requestStrategyPage(page);
    setView("life-strategy");
  };
  const ask = (q: string) => {
    const a = runCommand(q, input, settings.domainWeights);
    if (a.kind === "open") return open(a.page);
    setAnswer(a);
  };

  return (
    <section className="icore-card wide ls-console" aria-label="Life Strategy">
      <header>
        <h3>Life Strategy</h3>
        <span className={`icore-fresh f-${stored.state === "ready" ? "live" : "cached"}`}>{stored.state === "ready" ? "From your database" : "Drafts only"}</span>
      </header>
      <div className="ls-console-stats">
        <button type="button" className="ls-console-stat" onClick={() => open("Objectives")}><b>{confirmed}/{annual.length}</b><span>objectives confirmed</span></button>
        <button type="button" className="ls-console-stat" onClick={() => open("Decisions")}><b>{queue.length}</b><span>waiting for you</span></button>
        <button type="button" className="ls-console-stat" onClick={() => open("Reports")}><b>{input.measurements.length}</b><span>verified numbers</span></button>
      </div>
      <form className="ls-console-ask" onSubmit={(e) => (e.preventDefault(), ask(text))}>
        <label className="sr-only" htmlFor="ls-console-q">Ask about your Life Strategy</label>
        <input id="ls-console-q" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder="Ask: brief me, what needs my decision, weekly review…" />
        <button type="submit" className="ls-btn">Ask</button>
      </form>
      <div className="ls-console-examples">
        {COMMAND_EXAMPLES.map((q) => <button key={q} type="button" className="cc-link" onClick={() => (setText(q), ask(q))}>{q}</button>)}
      </div>
      {answer ? (
        <div className="ls-console-answer" role="status" aria-live="polite">
          {answer.kind === "answer" ? (
            <>
              <b>{answer.title}</b>
              <ul className="icore-list">{answer.lines.map((l, i) => <li key={i}><span>{l.text}</span><span className="ls-src">Source: {l.source}</span></li>)}</ul>
            </>
          ) : (
            <p>{answer.text}</p>
          )}
          {answer.kind !== "unknown" && answer.kind !== "open" && answer.open ? <button type="button" className="cc-link" onClick={() => open(answer.open!)}>Open {answer.open}</button> : null}
          <p className="ls-src">Worked out from Atlas records with no model.</p>
        </div>
      ) : null}
    </section>
  );
}
