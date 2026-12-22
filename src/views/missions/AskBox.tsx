import { useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import { openMissionControl } from "../../intelligenceCore/askRequest";
import { readyMade } from "../../missions/readyMade";
import { requestReadyMade } from "../../missions/readyMadeRequest";
import { reveal } from "./overviewFolds";
import "../../styles/ask-box.css";

// The Ask box at the top of Mission Control (design v2, Khaneil approved 2026-12-21): one place to
// say what you want done. The words go to the existing natural-language planner (Mission Control,
// ⌘⇧K) in Execute mode, which drafts the plan; Khaneil sends it and then approves it, as before.
// The ready-made chips are the same ready-made missions as in Missions > New mission: tapping one
// opens that form already filled in. Nothing here creates, runs or approves anything.

export function AskBox() {
  const [text, setText] = useState("");
  const starters = useMemo(() => readyMade().slice(0, 4), []);
  const plan = () => {
    openMissionControl(text);
    setText("");
  };
  return (
    <section className="ask-box" aria-label="Ask Atlas for a mission">
      <form
        className="ask-row"
        onSubmit={(e) => {
          e.preventDefault();
          plan();
        }}
      >
        <span className="ask-spark" aria-hidden>
          <Icon name="spark" size={16} />
        </span>
        <label className="ask-field">
          <span className="sr-only">What do you want done?</span>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="What do you want done? Try “Get 3 new Etsy listings live this week under $5”" maxLength={600} />
        </label>
        <kbd className="ask-kbd" title="Opens Mission Control from anywhere">⌘⇧K</kbd>
        <button type="submit" className="ask-go">
          Plan mission <span aria-hidden>→</span>
        </button>
      </form>
      <div className="ask-under">
        <span className="ask-tag">Ready-made</span>
        <div className="ask-starters">
          {starters.map((s) => (
            <button
              key={s.template}
              type="button"
              className="ask-starter"
              title={`${s.headline}. Opens New mission filled in.`}
              onClick={() => {
                requestReadyMade(s.template);
                reveal("mc-missions");
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
        <span className="ask-note">Nothing starts until you approve it</span>
      </div>
    </section>
  );
}
