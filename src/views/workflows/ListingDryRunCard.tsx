import { useMemo } from "react";
import { planDraftWrite } from "../../commerce/listingDryRun";
import { listingJourney } from "../../commerce/listingJourney";
import { ACCOUNT_BRANDS, TOWER_LIGHTS_ETSY_FIELDS, TOWER_LIGHTS_MARKETPLACE, TOWER_LIGHTS_PACKAGE } from "../../commerce/listingPackage.fixture";
import { ROCKSTAR_TERMS } from "../../commerce/initiative";

// Listing dry run, Journey card (ATLAS-COM-LIST-001 P02, design A, Khaneil picked 2026-12-27).
// It plans the Etsy draft steps from the recorded listing package and sends nothing: Atlas has no Etsy
// access. The Etsy draft facts are the ones recorded on 2026-12-27, not read live.

export function ListingDryRunCard() {
  const pkg = TOWER_LIGHTS_PACKAGE;
  const plan = useMemo(() => planDraftWrite(pkg, [TOWER_LIGHTS_MARKETPLACE], ACCOUNT_BRANDS, TOWER_LIGHTS_ETSY_FIELDS, [pkg], ROCKSTAR_TERMS), [pkg]);
  const j = useMemo(() => listingJourney(pkg, plan), [pkg, plan]);

  return (
    <section className="card card-pad lst-card" aria-label="Listing dry run">
      <div className="eyebrow">Listing dry run · {j.heading}</div>
      <h2 className="lst-title">Tower Lights on Etsy: what's left?</h2>
      <div className="wf-banner sim">Dry run. Nothing is sent to Etsy. Draft facts as recorded on Dec 27, not read live.</div>
      <div className="lst-answers">
        {j.answers.map((a) => (
          <div key={a.label} className={`lst-answer ${a.tone}`}>
            <div className="sub">{a.label}</div>
            <div className="num">{a.big}</div>
            <div className="sub">{a.why}</div>
          </div>
        ))}
      </div>
      <ol className="lst-steps">
        {j.steps.map((s, i) => (
          <li key={s.label} className={s.who === "Khaneil" ? "you" : "atlas"}>
            <b>{i + 1}</b>
            <span className="grow">{s.label}</span>
            <span className="lst-who">{s.who === "Khaneil" ? "You" : "Atlas, not sent"}</span>
          </li>
        ))}
      </ol>
      <details className="lst-details">
        <summary>Details: checks, Etsy calls, files, evidence</summary>
        <p className="muted small">
          Checks: {plan.refusals.length === 0 ? "title, 13 tags, $4.99, AI note, brand and duplicates all passed" : plan.refusals.join("; ")}. Retry key{" "}
          <span className="mono">{plan.idempotencyKey}</span>.
        </p>
        <table className="lst-table">
          <thead>
            <tr>
              <th>Etsy call (not sent)</th>
              <th>Path</th>
              <th>Permission</th>
            </tr>
          </thead>
          <tbody>
            {plan.calls.map((c) => (
              <tr key={`${c.endpoint}${c.path}${JSON.stringify(c.body)}`}>
                <td className="mono">{c.endpoint}</td>
                <td className="mono lst-path">{c.method} {c.path}</td>
                <td className="mono">{c.scope}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="lst-table">
          <thead>
            <tr>
              <th>File</th>
              <th>Size</th>
              <th>On the draft</th>
            </tr>
          </thead>
          <tbody>
            {pkg.files.map((f) => (
              <tr key={f.name}>
                <td className="mono lst-path" title={f.sha256 ?? undefined}>{f.name}</td>
                <td>{f.width ? `${f.width}×${f.height} · ` : ""}{(f.bytes / 1_000_000).toFixed(1)} MB</td>
                <td>{f.attachedToMarketplace === true ? "Yes" : f.attachedToMarketplace === false ? "No" : "Reported, not checked"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="muted small">
          {pkg.evidence.map((e) => (
            <li key={e.ref}>
              {e.kind.replace(/_/g, " ")}: <span className="mono lst-path">{e.ref}</span> ({e.by})
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
