import { useMissionReceipt } from "../../missions/client";
import { receiptCard } from "../../missions/receiptView";
import { formatDateTime } from "../../lib/timezone";
import "../../styles/receipt.css";

// Mission Receipt at the top of a mission (design A, Khaneil picked 2026-12-22): three plain answers
// (outcome, proof, cost), numbered "why" lines, details folded underneath. Read only; the outcome comes from
// the site's receipt (src/missions/receipt.ts), never from this screen.

export function MissionReceiptCard({ id, version }: { id: string; version: unknown }) {
  const load = useMissionReceipt(id, version);
  if (!load || load.state === "loading")
    return (
      <section className="receipt-card" aria-label="Mission receipt" aria-busy="true">
        <p className="muted small">Reading the mission receipt…</p>
      </section>
    );
  if (load.state === "error")
    return (
      <section className="receipt-card" aria-label="Mission receipt">
        <p className="muted small selectable">Couldn't read the mission receipt: {load.message}</p>
      </section>
    );
  const c = receiptCard(load.value, (iso) => formatDateTime(iso));
  return (
    <section className="receipt-card" aria-label="Mission receipt">
      <div className="receipt-sub small">Mission receipt · {c.subtitle}</div>
      <div className="receipt-answers">
        {c.answers.map((a) => (
          <div key={a.label} className={`receipt-answer ${a.tone}`}>
            <div className="q">{a.label}</div>
            <div className="num">{a.value}</div>
            <span className="receipt-pill">{a.sub}</span>
          </div>
        ))}
      </div>
      <div className="receipt-why-title">{c.whyTitle}</div>
      <ol className="receipt-why">
        {c.why.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ol>
      <div className="receipt-folds">
        {c.folds.map((f) =>
          f.lines.length ? (
            <details key={f.label}>
              <summary>
                {f.label} · <span className="muted">{f.summary}</span>
              </summary>
              <ul>
                {f.lines.map((l, i) => (
                  <li key={i} className="selectable">
                    {l}
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <div key={f.label} className="receipt-fold-flat">
              {f.label} · <span className="muted">{f.summary}</span>
            </div>
          ),
        )}
      </div>
    </section>
  );
}
