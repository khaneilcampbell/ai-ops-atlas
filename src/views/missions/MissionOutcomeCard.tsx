import { ExternalLink } from "../../components/bits";
import { openLibrary } from "../../library/client";
import { useMissionReceipt, type DetailState } from "../../missions/client";
import { missionOutcome, PRODUCT_STATUS_LABEL, type OutcomeAnswer, type OutcomeProduct, type ProductLink } from "../../missions/outcome";
import { formatDateTime } from "../../lib/timezone";
import { MissionReceiptCard } from "./MissionReceiptCard";
import "../../styles/outcome.css";

// Mission Outcome (ATLAS-UX-DEL-001, Khaneil picked design A on 2026-12-26): five plain answers on top
// (requested, accomplished, finished product, verified, next), the finished products with what opens them,
// numbered next steps, and the Mission Receipt folded underneath. The same card is shown in Mission Control
// and in Workflow Intelligence, both read from the site's receipt and the mission's stored deliverables, so
// the two can never disagree. Read only: it opens records, it never starts, reruns or regenerates anything.

const ICON: Record<OutcomeProduct["status"], string> = { verified: "✓", produced: "DOC", failed: "!", simulated: "SIM", missing: "—" };

function Answer({ n, a }: { n: number; a: OutcomeAnswer }) {
  return (
    <div className={`outcome-answer ${a.tone}${n === 1 ? " wide" : ""}`}>
      <div className="q">
        {n} · {a.label}
      </div>
      <div className={`v${n === 1 ? " small-v" : ""}`}>{a.value}</div>
      <span className="outcome-pill">{a.sub}</span>
    </div>
  );
}

function Open({ l }: { l: ProductLink }) {
  if (l.type === "library")
    return (
      <button type="button" className="btn small" onClick={() => openLibrary({ id: l.id })} title="Opens the stored document in the Intelligence Library">
        Open in Library
      </button>
    );
  return (
    <ExternalLink href={l.href} className="btn small" title={l.href}>
      {l.type === "pull_request" ? l.label : "Open source"} ↗
    </ExternalLink>
  );
}

function Product({ p }: { p: OutcomeProduct }) {
  const opens = p.links.filter((l) => l.type === "library" || l.type === "pull_request");
  const sources = p.links.filter((l) => l.type === "web");
  const runs = p.links.filter((l) => l.type === "n8n_execution");
  return (
    <li className={`outcome-product ${p.status}`}>
      <div className="outcome-ico" aria-hidden="true">
        {ICON[p.status]}
      </div>
      <div className="grow">
        <div>
          <b>{p.title}</b>
          {p.version ? ` v${p.version}` : ""} <span className={`outcome-pill ${p.status}`}>{PRODUCT_STATUS_LABEL[p.status]}</span>
        </div>
        {p.note && <div className="small muted selectable">{p.note}</div>}
        {(sources.length > 0 || runs.length > 0 || p.records.length > 0 || (p.summary && p.summary !== p.note)) && (
          <details className="outcome-more small">
            <summary>
              {[
                p.summary && p.summary !== p.note ? (p.status === "simulated" ? "Read the placeholder" : "Read the summary") : "",
                sources.length ? `${sources.length} source${sources.length === 1 ? "" : "s"}` : "",
                runs.length + p.records.length ? `${runs.length + p.records.length} record${runs.length + p.records.length === 1 ? "" : "s"}` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </summary>
            {p.summary && p.summary !== p.note && <p className="outcome-summary selectable">{p.summary}</p>}
            {sources.length > 0 && (
              <ol className="outcome-links">
                {sources.map((l) => (
                  <li key={l.type === "web" ? l.href : l.label}>
                    {l.type === "web" && <ExternalLink href={l.href}>{l.label}</ExternalLink>}
                  </li>
                ))}
              </ol>
            )}
            {runs.length + p.records.length > 0 && (
              <ul className="outcome-links">
                {runs.map((l) => (
                  <li key={l.label}>{l.type === "n8n_execution" && <ExternalLink href={l.href}>{l.label} ↗</ExternalLink>}</li>
                ))}
                {p.records.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
          </details>
        )}
      </div>
      <div className="outcome-open">
        {opens.length ? opens.map((l) => <Open key={l.type === "library" ? l.id : l.label} l={l} />) : p.status === "missing" ? <span className="btn small" aria-disabled="true">No file to open</span> : null}
      </div>
    </li>
  );
}

export function MissionOutcomeCard({ id, version, detail }: { id: string; version: unknown; detail: DetailState | null }) {
  const receipt = useMissionReceipt(id, version);
  if (!receipt || receipt.state === "loading" || !detail || detail.state === "loading")
    return (
      <section className="outcome-card" aria-label="Mission outcome" aria-busy="true">
        <p className="muted small">Reading the mission outcome…</p>
      </section>
    );
  if (receipt.state === "error" || detail.state === "error")
    return (
      <section className="outcome-card" aria-label="Mission outcome">
        <p className="muted small selectable">Couldn't read the mission outcome: {receipt.state === "error" ? receipt.message : detail.state === "error" ? detail.message : ""}</p>
      </section>
    );
  const r = receipt.value;
  // Now, only to tell whether n8n still keeps a run (it prunes runs after about a week).
  const o = missionOutcome(r, detail.value.deliverables, Date.now(), detail.value.events);
  const a = o.answers;
  const sub =
    r.mode === "dry_run"
      ? `Dry run${r.verification.acceptedByOwner && r.timeline.completedAt ? ` · accepted by Khaneil ${formatDateTime(r.timeline.completedAt)}` : ""}`
      : r.verification.acceptedByOwner && r.timeline.completedAt
        ? `Accepted by Khaneil ${formatDateTime(r.timeline.completedAt)}`
        : `Started ${formatDateTime(r.timeline.createdAt)}`;
  return (
    <section className="outcome-card" aria-label="Mission outcome">
      <div className="outcome-sub small">
        Mission outcome · {sub} · expects {o.expected}
      </div>
      <div className="outcome-answers">
        <Answer n={1} a={a.requested} />
        <Answer n={2} a={a.accomplished} />
        <Answer n={3} a={a.product} />
        <Answer n={4} a={a.verified} />
        <Answer n={5} a={a.next} />
      </div>
      <h3 className="outcome-h">Finished products</h3>
      <ul className="outcome-products">
        {o.report && (
          <li className="outcome-product filed">
            <div className="outcome-ico" aria-hidden="true">
              DOC
            </div>
            <div className="grow">
              <div>
                <b>Mission report</b> <span className="outcome-pill">In the Library</span>
              </div>
              <div className="small muted">Every deliverable below in one document, filed when you accepted the mission ({formatDateTime(o.report.at)}).</div>
            </div>
            <div className="outcome-open">
              <Open l={{ type: "library", id: o.report.id, label: "Mission report" }} />
            </div>
          </li>
        )}
        {o.products.map((p) => (
          <Product key={p.key} p={p} />
        ))}
      </ul>
      <h3 className="outcome-h">What to do next</h3>
      <ol className="outcome-next">
        {o.next.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ol>
      {o.outstanding.length > 0 && (
        <>
          <h3 className="outcome-h">Outstanding</h3>
          <ul className="outcome-next">
            {o.outstanding.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </>
      )}
      <details className="outcome-proof">
        <summary>
          Proof and verification · <span className="muted">{r.outcomeLabel}, {r.evidence.filter((e) => e.verified).length} of {r.evidence.length} reports checked</span>
        </summary>
        <MissionReceiptCard id={id} version={version} />
      </details>
    </section>
  );
}
