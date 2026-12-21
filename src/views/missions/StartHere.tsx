import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { Icon } from "../../components/Icon";
import { GLOSSARY, startHere, type StartStepId } from "../../commandCenter/startHere";
import { load, save } from "../../lib/storage";
import { useMissions } from "../../missions/client";
import { OPEN_TUTORIAL_EVENT } from "../../tutorial/steps";
import "../../styles/start-here.css";

// Start here strip and glossary (design v2, 2026-12-21), at the foot of Mission Control. Steps 2-4
// come from the missions; only "took the tour" and "hidden" are kept on this device (atlas:startHere).

/** Window events the App shell answers: open the Showcase tour or the Needs you drawer. */
export const OPEN_SHOWCASE_EVENT = "atlas-open-showcase";
export const OPEN_NEEDS_YOU_EVENT = "atlas-open-needs-you";

const KEY = "startHere";
interface Saved { tourTaken: boolean; hidden: boolean }
const read = (): Saved => {
  const v = load<Partial<Saved> | null>(KEY, null);
  return { tourTaken: v?.tourTaken === true, hidden: v?.hidden === true };
};
let saved = read();
const listeners = new Set<() => void>();
function update(p: Partial<Saved>) {
  saved = { ...saved, ...p };
  save(KEY, saved);
  listeners.forEach((l) => l());
}
const useSaved = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => saved,
  );

export function StartHereStrip() {
  const s = useSaved();
  const { data } = useMissions();
  const missions = data.state === "ready" ? data.value.missions : null;
  const strip = startHere({ ...s, missions });
  const [words, setWords] = useState(false);

  const go = (id: StartStepId) => {
    if (id === "tour") {
      update({ tourTaken: true });
      window.dispatchEvent(new Event(OPEN_TUTORIAL_EVENT));
    } else if (id === "create") {
      const box = document.querySelector<HTMLInputElement>(".ask-box input");
      box?.scrollIntoView({ behavior: "smooth", block: "center" });
      box?.focus({ preventScroll: true });
    } else window.dispatchEvent(new Event(OPEN_NEEDS_YOU_EVENT));
  };

  return (
    <>
      {strip.show && (
        <section className="start-here" aria-label="Start here">
          <span className="start-tag">Start here</span>
          <ol className="start-steps">
            {strip.steps.map((st, i) => (
              <Fragment key={st.id}>
                {i > 0 && <li className={`start-line${st.done && strip.steps[i - 1].done ? " done" : ""}`} aria-hidden />}
                <li className={`start-step${st.done ? " done" : ""}${strip.next === st.id ? " next" : ""}`}>
                  <button type="button" onClick={() => go(st.id)} aria-label={`${st.label}${st.done ? " (done)" : ""}`}>
                    <span className="start-dot">{st.done ? <Icon name="check" size={13} /> : i + 1}</span>
                    {st.label}
                  </button>
                </li>
              </Fragment>
            ))}
          </ol>
          <button type="button" className="start-link" onClick={() => setWords(true)}>What the words mean</button>
          <button type="button" className="start-link" onClick={() => update({ hidden: true })}>Hide</button>
        </section>
      )}
      {!strip.show && (
        <p className="start-words-only">
          <button type="button" className="start-link" onClick={() => setWords(true)}>What the words in Atlas mean</button>
          {s.hidden && strip.next && <> · <button type="button" className="start-link" onClick={() => update({ hidden: false })}>Show Start here</button></>}
        </p>
      )}
      {words && <Glossary onClose={() => setWords(false)} />}
    </>
  );
}

function Glossary({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <>
      <div className="scrim glossary-scrim" onClick={onClose} />
      <div className="glossary" role="dialog" aria-modal="true" aria-labelledby="glossary-title">
        <div className="glossary-head">
          <h2 id="glossary-title">What the words mean</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={14} /></button>
        </div>
        <dl>
          {GLOSSARY.map((g) => (
            <div key={g.term}>
              <dt>{g.term}</dt>
              <dd>{g.means}</dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  );
}
