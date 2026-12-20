import { useCallback, useEffect, useState } from "react";
import { currentStep, geminiAnswers, geminiSteps, type GeminiStatus } from "../../intelligence/geminiPanel";
import { GEMINI_PILOT } from "../../intelligence/providers";
import { isTauri } from "../../lib/env";
import { fetchSite, siteFailure } from "../../lib/http";
import { formatDateTime } from "../../lib/timezone";
import { identityFor } from "../../registry/identity";
import { useAtlas } from "../../state";

// Gemini, free tier (INTEL-001): the Journey card in Intel → API (layout A, Khaneil picked 2026-12-18).
// Live status comes only from the site (GET /api/intelligence). The Mac app can't reach it without the
// Access session, so there it shows the pilot and says where the live numbers are.

type Load = { state: "loading" } | { state: "ok"; status: GeminiStatus | null } | { state: "error"; message: string } | { state: "mac" };

export function GeminiJourney() {
  const { catalog } = useAtlas();
  const name = useCallback((id: string) => identityFor(id, catalog.agents).name.split(" ")[0], [catalog]);
  const [load, setLoad] = useState<Load>(isTauri() ? { state: "mac" } : { state: "loading" });
  const [busy, setBusy] = useState(false);

  const read = useCallback(async () => {
    if (isTauri()) return;
    try {
      const r = await fetchSite("/api/intelligence", { cache: "no-store" });
      if (!r.ok) return setLoad({ state: "error", message: await siteFailure(r) });
      const b = (await r.json()) as { gemini?: GeminiStatus | null };
      setLoad({ state: "ok", status: b.gemini ?? null });
    } catch (e) {
      setLoad({ state: "error", message: e instanceof Error ? e.message : "The site couldn't be read." });
    }
  }, []);
  useEffect(() => void read(), [read]);

  const status = load.state === "ok" ? load.status : null;
  const answers = geminiAnswers(status);
  const steps = geminiSteps(status);
  const now = currentStep(steps);
  const allowed = !!status?.configured.enabledInAtlas;

  const toggle = async () => {
    setBusy(true);
    try {
      // Same-origin POST behind Access; the site logs who switched and why.
      await fetch("/api/ops/providers", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "gemini", enabled: !allowed, reason: allowed ? "Switched off from Intel → API" : "Switched on from Intel → API" }) });
    } finally {
      setBusy(false);
      void read();
    }
  };

  return (
    <section className="card card-pad gm-card" aria-label="Gemini, free tier">
      <div className="gm-head">
        <div className="grow">
          <div className="eyebrow">Google Gemini · free tier</div>
          <h2 className="gm-title">Is Gemini working for the agents?</h2>
        </div>
        {load.state === "ok" && status && (
          <label className="gm-switch small">
            Allowed in Atlas
            <input type="checkbox" role="switch" checked={allowed} disabled={busy} onChange={() => void toggle()} aria-label="Allow Gemini in Atlas" />
          </label>
        )}
      </div>

      {load.state === "mac" ? (
        <p className="muted small">Live Gemini status is on the web page (Intel → API there). The key stays on the site, never in this app.</p>
      ) : load.state === "loading" ? (
        <p className="muted small">Reading the site's Gemini status…</p>
      ) : load.state === "error" ? (
        <p className="muted small selectable">Gemini status couldn't be read: {load.message}</p>
      ) : null}

      {load.state !== "mac" && (
        <>
          <div className="gm-answers">
            {answers.map((a) => (
              <div key={a.label} className={`gm-answer ${a.tone}`}>
                <div className="sub">{a.label}</div>
                <div className="num">{a.big}</div>
                <div className="sub">{a.why}</div>
              </div>
            ))}
          </div>
          <ol className="gm-steps">
            {steps.map((s, i) => (
              <li key={s.label} className={s.done ? "done" : i === now ? "now" : ""} aria-current={i === now ? "step" : undefined}>
                <b>{i + 1}</b>
                {s.label}
              </li>
            ))}
          </ol>
        </>
      )}

      <details className="gm-details">
        <summary>Details: quota, agents, requests</summary>
        {status && (
          <table className="gm-table">
            <thead>
              <tr>
                <th>Model</th>
                <th>Used for</th>
                <th>Today</th>
                <th>Limit a day</th>
                <th>Limits from</th>
              </tr>
            </thead>
            <tbody>
              {status.models.map((m) => (
                <tr key={m.model}>
                  <td className="mono">{m.model}</td>
                  <td>{m.slot}</td>
                  <td>{m.usedToday}</td>
                  <td>{m.limits.rpd}</td>
                  <td>{m.limits.verified ? "AI Studio" : <span className="gm-pill">Default, unverified</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted small">
          Agents:{" "}
          {Object.entries(GEMINI_PILOT)
            .map(([id, p]) => `${name(id)} ${status?.pilot.find((x) => x.agent === id)?.usedToday ?? 0}/${p.requestsPerDay}`)
            .join(" · ")}{" "}
          today
          {status && (
            <>
              {" "}· Done {status.today.done} · Failed {status.today.failed} · Waiting for quota {status.today.deferred} · Refused {status.today.denied} · In flight {status.today.reserved} · Tokens {(status.today.inputTokens + status.today.outputTokens).toLocaleString()} · Avg reply {status.today.avgLatencyMs === null ? "—" : `${(status.today.avgLatencyMs / 1000).toFixed(1)} s`} · Last success {status.lastSuccess ? formatDateTime(status.lastSuccess.at) : "never"} · Last health check {status.lastHealth ? `${formatDateTime(status.lastHealth.at)} (${status.lastHealth.note})` : "never"}
            </>
          )}
        </p>
        <p className="muted small">{status?.costUsd.note ?? "Free tier only: Atlas records $0 and never calls a paid model."} Counts reset at midnight Pacific, when Google resets the free quota.</p>
      </details>
    </section>
  );
}
