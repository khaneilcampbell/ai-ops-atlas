import { useCallback, useMemo } from "react";
import type { ProductOpportunity } from "../../business/types";
import { PASSION_PRODUCT_001, roleOf } from "../../commerce/initiative";
import { buildJourney, PIPELINE, type Answer, type Journey } from "../../commerce/journey";
import { useCommercePayments } from "../../data/client";
import { useN8nRuns } from "../../n8n/runs";
import { PASSION_001 } from "../../missions/templates";
import { identityFor } from "../../registry/identity";
import { useAtlas } from "../../state";

// Path to First Revenue: the Journey card on top of Business > Overview (layout A, Khaneil picked
// 2026-12-13). Three plain answers, the eight pipeline steps, what blocks revenue, then folded
// details. Every figure comes from a record (src/commerce/journey.ts); nothing is filled in.

const DOT: Record<string, string> = { operational: "good", verified: "good", connected: "warn", configured: "warn", degraded: "bad", disconnected: "bad", not_connected: "none" };

function figure(a: Answer): { big: string; of: string } {
  if (a.value === null) return { big: "Not measurable yet", of: "" };
  if (a.unit === "usd") return { big: `$${a.value % 1 ? a.value.toFixed(2) : a.value}`, of: a.target !== null ? `of $${a.target}` : "" };
  if (a.unit === "days") return { big: `${a.value} days`, of: "left" };
  return { big: String(a.value), of: a.target !== null ? `of ${a.target}` : "" };
}

function AnswerTile({ a }: { a: Answer }) {
  const f = figure(a);
  const share = a.value !== null && a.target ? Math.min(100, (a.unit === "days" ? (a.target - a.value) / a.target : a.value / a.target) * 100) : 0;
  return (
    <div className={`card rj-answer${a.value === null ? " missing" : ""}`}>
      <div className="eyebrow">{a.label}</div>
      <div className="num">
        {f.big} {f.of && <small>{f.of}</small>}
      </div>
      {a.value !== null && a.target !== null && (
        <div className={`rj-bar${a.unit === "days" ? " time" : ""}`} aria-hidden>
          <i style={{ width: `${share}%` }} />
        </div>
      )}
      <div className="sub">{a.why}</div>
    </div>
  );
}

export function RevenueJourneyCard({ j, lead }: { j: Journey; lead: string | null }) {
  return (
    <section className="card card-pad rj-card" aria-label="Path to First Revenue">
      <div className="eyebrow">
        {j.mission.name} · {j.mission.code}
        {lead ? ` · ${lead} leads` : ""}
      </div>
      <div className="rj-answers">
        {j.answers.map((a) => (
          <AnswerTile key={a.label} a={a} />
        ))}
      </div>

      <div className="eyebrow rj-gap">Where the product is{j.product ? `: ${j.product}` : ""}</div>
      <ol className="rj-steps">
        {PIPELINE.map((s, i) => (
          <li key={s} className={j.step === null ? "" : i < j.step ? "done" : i === j.step ? "now" : ""} aria-current={i === j.step ? "step" : undefined}>
            <b>{i + 1}</b>
            {s}
          </li>
        ))}
      </ol>
      <p className="rj-phone-step muted small">{j.step === null ? "No product recorded yet" : `Step ${j.step + 1} of ${PIPELINE.length} · ${PIPELINE[j.step]}`}</p>

      <div className="eyebrow rj-gap">What's blocking revenue</div>
      {j.blockers.length ? (
        j.blockers.map((b) => (
          <div key={b.title} className="rj-block">
            <b>{b.title}</b> {b.detail}
          </div>
        ))
      ) : (
        <p className="muted small">Nothing recorded is blocking revenue.</p>
      )}

      <details className="rj-details">
        <summary>Details: tools, agents, costs</summary>
        <div className="biz-table-card">
          <table className="table compact">
            <thead>
              <tr>
                <th>Tool</th>
                <th>Status (from real runs)</th>
                <th>Used by</th>
                <th>Free allowance or fees</th>
              </tr>
            </thead>
            <tbody>
              {j.tools.map((t) => (
                <tr key={t.id} title={t.reason}>
                  <td>{t.name}</td>
                  <td>
                    <span className={`rj-dot ${DOT[t.state] ?? "none"}`} /> {t.stateLabel}
                  </td>
                  <td>{t.usedBy.join(", ") || "Nobody yet"}</td>
                  <td>{t.allowance}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small">
          Working on this mission: {j.responsible.join(", ")}. No paid plan is on; every spend, listing, price change, refund or email waits for your approval.
        </p>
      </details>
    </section>
  );
}

/** Reads the ledger and n8n runs, then shows the card. Real records only. */
export function RevenueJourney({ products }: { products: readonly ProductOpportunity[] }) {
  const { catalog } = useAtlas();
  // People names (Sofia, Nadia…), as the Agents tab shows them.
  const agentName = useCallback((id: string) => identityFor(id, catalog.agents).name.split(" ")[0], [catalog]);
  const ledger = useCommercePayments(PASSION_PRODUCT_001.startedOn);
  const n8n = useN8nRuns();
  const runs = n8n.value?.state === "ok" ? n8n.value.workflows : null;
  const j = useMemo(
    () => buildJourney({ initiative: PASSION_PRODUCT_001, missionCode: PASSION_001, missionName: "Path to First Revenue", products, ledger, runs, agentName, now: Date.now() }),
    [products, ledger, runs, agentName],
  );
  const director = roleOf(PASSION_PRODUCT_001, "commercial_director");
  return <RevenueJourneyCard j={j} lead={director ? agentName(director.agentId) : null} />;
}
