import { useCallback, useEffect, useMemo, useState } from "react";
import { departmentLabel, journeyAnswers, journeySteps, type ObservabilitySummary } from "../../observability/journey";
import { isTauri } from "../../lib/env";
import { fetchSite, siteFailure } from "../../lib/http";
import { formatDateTime } from "../../lib/timezone";
import { identityFor } from "../../registry/identity";
import { useAtlas } from "../../state";
import "../../styles/observability.css";

// Observability Center, Journey layout (Khaneil picked A, 2026-12-18; ATLAS-OBS-001 section 21).
// Live numbers come only from the site (GET /api/observability): Atlas's own mission, task and review
// records, the gateway log and the telemetry export counters. The Mac app can't reach it without the
// Access session, so there it says where the live view is.

type Load = { state: "loading" } | { state: "ok"; summary: ObservabilitySummary } | { state: "error"; message: string } | { state: "mac" };

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const dur = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1)} h`);

export function ObservabilityJourney() {
  const { catalog } = useAtlas();
  const name = useCallback((id: string) => (id === "owner" ? "Khaneil" : identityFor(id, catalog.agents).name.split(" ")[0]), [catalog]);
  const [load, setLoad] = useState<Load>(isTauri() ? { state: "mac" } : { state: "loading" });

  useEffect(() => {
    if (isTauri()) return;
    let live = true;
    void (async () => {
      try {
        const r = await fetchSite("/api/observability", { cache: "no-store" });
        if (!live) return;
        if (!r.ok) return setLoad({ state: "error", message: await siteFailure(r) });
        setLoad({ state: "ok", summary: (await r.json()) as ObservabilitySummary });
      } catch (e) {
        if (live) setLoad({ state: "error", message: e instanceof Error ? e.message : "The site couldn't be read." });
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  const s = load.state === "ok" ? load.summary : null;
  const answers = useMemo(() => journeyAnswers(s, name), [s, name]);
  const steps = useMemo(() => journeySteps(s), [s]);
  const m = s?.metrics ?? null;

  return (
    <section className="ob-card" aria-label="Is Atlas working?">
      <div className="eyebrow">Observability · from Atlas's own records</div>
      <h3 className="ob-title">Is Atlas working?</h3>
      {load.state === "mac" ? (
        <p className="muted small">The live view is on the web page (this building there). Mission records and telemetry counters stay on the site.</p>
      ) : load.state === "error" ? (
        <p className="muted small selectable">Couldn't read the site: {load.message}</p>
      ) : (
        <>
          <div className="ob-answers">
            {answers.map((a) => (
              <div key={a.label} className={`ob-answer ${a.tone}`}>
                <div className="q">{a.label}</div>
                <div className="num">
                  {a.big}
                  {a.badge && <span className="ob-pill">{a.badge}</span>}
                </div>
                <div className="why">{a.why}</div>
              </div>
            ))}
          </div>
          <ol className="ob-steps">
            {steps.map((st, i) => (
              <li key={st.title}>
                <span className="n">{i + 1}</span>
                <span>
                  <b>{st.title}</b>
                  <span className="text"> · {st.text}</span>
                  {st.badge && <span className={`ob-pill ${st.tone === "warn" ? "warn" : ""}`}>{st.badge}</span>}
                </span>
              </li>
            ))}
          </ol>
          <details className="ob-details">
            <summary>Details: agents, definitions</summary>
            {m && (
              <table className="ob-table">
                <thead>
                  <tr>
                    <th>Agent</th>
                    <th>Done</th>
                    <th>Failed</th>
                    <th>First try</th>
                    <th>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(m.agents)
                    .sort((a, b) => b[1].assigned - a[1].assigned)
                    .map(([id, a]) => (
                      <tr key={id}>
                        <td>{name(id)}</td>
                        <td>
                          {a.completed}/{a.assigned}
                        </td>
                        <td>{a.failed}</td>
                        <td>{a.firstAttempt.denominator ? `${a.firstAttempt.numerator}/${a.firstAttempt.denominator}` : "—"}</td>
                        <td>${a.costUsd.toFixed(2)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
            {m && (
              <p className="muted small">
                Tasks {m.tasks.assigned}: completion {pct(m.tasks.completion.value)} ({m.tasks.completion.numerator}/{m.tasks.completion.denominator}), first try {pct(m.tasks.firstAttempt.value)}, retried {pct(m.tasks.retried.value)}
                {m.tasks.queueWaitMs ? `, queue wait median ${dur(m.tasks.queueWaitMs.p50)} (${m.tasks.queueWaitMs.n} tasks)` : ""}. Departments: {Object.keys(m.departments).map(departmentLabel).join(", ")}.
              </p>
            )}
            <p className="muted small">
              Verified mission = an independent reviewer passed every deliverable; divided by completed plus failed missions (cancelled ones apart). Fewer than 10 in the denominator is shown, not ranked. "—" means not available, never zero. Costs are estimates from mission reports.
              {m ? ` Not measured yet: ${m.unavailable.map((u) => u.split(":")[0].toLowerCase()).join(", ")}.` : ""}
              {s ? ` Read ${formatDateTime(s.at)}; last ${s.windowDays} days.` : ""}
            </p>
          </details>
        </>
      )}
    </section>
  );
}
