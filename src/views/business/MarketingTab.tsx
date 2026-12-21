import { useMemo } from "react";
import { formatDay } from "../../lib/timezone";
import { useAtlas } from "../../state";
import { identityFor } from "../../registry/identity";
import { BRAND, CAMPAIGNS, MARKETING_TEAM, STAGES, STAGE_STRIP, STATUS_LABEL, marketingView, type Measure, type RowStatus } from "../../growth/marketing";

// Business > Marketing: the Benjaire Creative & Marketing Studio (ATLAS-MKT-001), layout A
// "Journey" (Khaneil picked 2026-12-20). Three plain answers, a publishing pause line, three
// numbered steps, then folded details. Reads src/growth/marketing only; nothing is filled in.

const TONE: Record<RowStatus, string> = { waiting: "warn", post_by_hand: "good", due_by_hand: "warn", will_post: "good", posted: "good", changes: "bad", in_progress: "none" };

const shown = (m: Measure, money = false) => (m.value === null ? "Not available" : money ? `$${m.value}` : m.value.toLocaleString("en-US"));

export function MarketingTab({ now = new Date() }: { now?: Date }) {
  const { catalog } = useAtlas();
  const c = CAMPAIGNS[0];
  const v = useMemo(() => marketingView(c, { now }), [c, now]);
  const name = (id: string | null) => (id ? identityFor(id, catalog.agents).name.split(" ")[0] : "Scripted pipeline");
  const at = STAGES.indexOf(v.stage);
  const base = import.meta.env.BASE_URL;

  return (
    <div className="mkt">
      <div className="rj-answers mkt-answers">
        {v.answers.map((a) => (
          <div key={a.label} className={`card rj-answer${a.missing ? " missing" : ""}`}>
            <div className="eyebrow">{a.label}</div>
            <div className="num">{a.big}</div>
            <div className="sub">{a.sub}</div>
          </div>
        ))}
      </div>

      <div className={`mkt-pause${v.pause.on ? " on" : ""}`} role="status">
        <span className={`rj-dot ${v.pause.on ? "bad" : "none"}`} /> <b>Publishing pause</b> <span className="muted">{v.pause.text}</span>
      </div>

      <ol className="mkt-steps">
        <li>
          <h2>
            <span className="mkt-n">1</span> Post this week's videos <span className="muted">· {v.campaign.id}, {v.campaign.window}</span>
          </h2>
          <ol className="rj-steps mkt-stages" aria-label="Content stages">
            {STAGE_STRIP.map((s, i) => (
              <li key={s.id} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>
                <b>{i + 1}</b>
                {s.label}
              </li>
            ))}
          </ol>
          <p className="rj-phone-step muted small">
            Step {at + 1} of {STAGES.length} · {STAGE_STRIP[at].label}
          </p>
          <div className="card mkt-list">
            {v.rows.map((r) => (
              <div key={r.id} className="mkt-row">
                <img className="mkt-cover" src={`${base}${r.cover}`} alt="" width={48} height={85} loading="lazy" />
                <div className="mkt-what">
                  <div>
                    <b>{r.title}</b> <span className="muted small">· {r.format} · {r.durationS} s{r.aiAssisted ? " · AI-assisted label" : ""}</span>
                  </div>
                  <div className="small">
                    {r.platforms} · {r.when} · {r.qa}
                  </div>
                  <div className="muted small mkt-file">{r.file}</div>
                </div>
                <span className={`chip mkt-status ${TONE[r.status]}`}>
                  <span className={`rj-dot ${TONE[r.status]}`} /> {STATUS_LABEL[r.status]}
                  {r.approvedBy && r.status !== "posted" ? <small> by {r.approvedBy}</small> : null}
                </span>
              </div>
            ))}
          </div>
          <p className="muted small">
            Each video, its captions, cover and the step-by-step publishing guide are in project files under {v.campaign.files.replace("project files ", "")}. An approval names the exact file, so a changed video needs your approval again.
          </p>
        </li>

        <li>
          <h2>
            <span className="mkt-n">2</span> Connect the accounts
          </h2>
          <div className="mkt-accounts">
            {v.accounts.map((a) => (
              <div key={a.platform} className="card card-pad mkt-account">
                <b>{a.label}</b>
                <ul className="muted small">
                  {a.needs.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
                <span className={`chip ${a.state === "connected" ? "good" : ""}`}>{a.stateLabel}</span>
                <a className="small mkt-doc" href={a.doc} target="_blank" rel="noreferrer">
                  Official guide
                </a>
              </div>
            ))}
          </div>
          <p className="muted small">Official sign-in only, with the smallest permission to publish. Atlas never stores your password; the sign-in token stays on the server.</p>
        </li>

        <li>
          <h2>
            <span className="mkt-n">3</span> Watch what works
          </h2>
          <div className="card biz-table-card">
            <table className="table compact">
              <thead>
                <tr>
                  <th>Measure · where it comes from</th>
                  <th>{v.campaign.id}</th>
                </tr>
              </thead>
              <tbody>
                {v.metrics.map(({ id, label, m }) => (
                  <tr key={id}>
                    <td>
                      {label}
                      <div className="muted small">{m.source}</div>
                    </td>
                    <td>
                      {m.value === null ? <span className="na">Not available</span> : shown(m, id === "revenue_usd" || id === "production_cost_usd")}
                      {m.provenance === "estimate" ? " est." : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </li>
      </ol>

      <details className="rj-details">
        <summary>Brand profile · checked on {formatDay(`${BRAND.checkedOn}T12:00:00Z`, { month: "short", day: "numeric", year: "numeric" })}</summary>
        <p className="small">{BRAND.mission.text}</p>
        <div className="mkt-swatches">
          {BRAND.colors.map((k) => (
            <span key={k.token} className="mkt-swatch" title={k.use}>
              <i style={{ background: k.hex }} />
              {k.token} {k.hex}
            </span>
          ))}
        </div>
        <p className="small">
          <b>Voice:</b> {BRAND.voice.join(" · ")}
        </p>
        <p className="small">
          <b>Calls to action:</b> {BRAND.approvedCtas.map((x) => x.text).join(" · ")}
        </p>
        <p className="small">
          <b>Never:</b> {BRAND.restrictions.join(" · ")}
        </p>
        <p className="muted small">Social handles: {BRAND.channels.length ? BRAND.channels.map((x) => x.handle).join(", ") : "none recorded yet"}.</p>
      </details>

      <details className="rj-details">
        <summary>Marketing team · existing agents, no new ones</summary>
        <div className="biz-table-card">
          <table className="table compact">
            <thead>
              <tr>
                <th>Role</th>
                <th>Who</th>
                <th>Never</th>
              </tr>
            </thead>
            <tbody>
              {MARKETING_TEAM.map((r) => (
                <tr key={r.role}>
                  <td>{r.title}</td>
                  <td>{name(r.agent)}</td>
                  <td className="muted small">{r.limits.join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <details className="rj-details">
        <summary>Publishing history · {v.history.length ? `${v.history.length} posts` : "none recorded yet"}</summary>
        <p className="muted small">Posts appear here with the platform's own post id once an account is connected. Videos you post by hand are not recorded automatically.</p>
      </details>

      <details className="rj-details">
        <summary>
          Marketing spend · ${v.campaign.spendUsd} of ${v.campaign.budgetUsd}
        </summary>
        <p className="muted small">The videos were made with free tools and Benjaire's own images and music. No paid promotion, subscription or credits are used without your approval.</p>
      </details>
    </div>
  );
}
