import { useCallback, useEffect, useState } from "react";
import { advisorAnswers, advisorMac, advisorSite, chipOf, logSummary, MAC_SENDS, type MacBridgeStatus, type SiteBridgeStatus } from "../contextBridge/advisorCard";
import { formatDateTime } from "../lib/timezone";
import "../styles/advisor.css";

/**
 * Settings → Connections → ChatGPT advisor (Journey layout, mockup C). Read-only for ChatGPT.
 * The web page manages the site side (what it can see, log, disconnect, device keys); the Mac app
 * manages its own side (device key in the Keychain, Touch ID per category, sync now).
 */
export function AdvisorSettings() {
  const [site, setSite] = useState<SiteBridgeStatus | null>(null);
  const [mac, setMac] = useState<MacBridgeStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<"see" | "log" | null>(null);
  const [confirmCut, setConfirmCut] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");

  const load = useCallback(() => {
    if (advisorSite.available()) advisorSite.status().then(setSite, (e) => setError(String(e instanceof Error ? e.message : e)));
    if (advisorMac.available()) advisorMac.status().then(setMac, (e) => setError(String(e)));
  }, []);
  useEffect(load, [load]);

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await f();
      if (r && typeof r === "object" && "state" in r) setSite(r as SiteBridgeStatus);
      else if (r && typeof r === "object" && "key_present" in r) setMac(r as MacBridgeStatus);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const chip = chipOf(site);
  const answers = advisorAnswers(site, mac);
  const onDomains = site?.domains.filter((d) => d.enabled).map((d) => d.id) ?? [];
  const revoked = site?.state === "revoked";

  return (
    <section className="card ca" style={{ marginBottom: 16 }} aria-label="ChatGPT advisor">
      <div className="card-head">
        <h2 className="grow">ChatGPT advisor</h2>
        <span className={`chip${chip.tone === "good" ? " ok" : ""}`}>{chip.label}</span>
      </div>

      <div className="ca-answers">
        {answers.map((a) => (
          <div key={a.q} className={`ca-answer${a.tone === "warn" ? " warn" : ""}`}>
            <div className="eyebrow">{a.q}</div>
            <div className="ca-a">{a.a}</div>
          </div>
        ))}
      </div>
      {error && (
        <p className="ca-error small" role="alert">
          {error}
        </p>
      )}

      <ol className="ca-steps">
        <li>
          <div className="ca-row">
            <div className="grow">
              <h3>Choose what ChatGPT can see</h3>
              <div className="ca-sub">{advisorMac.available() ? "Touch ID to add a new kind of Mac data" : "Each kind of data is a switch; off means ChatGPT gets a plain refusal"}</div>
            </div>
            <button className="btn" onClick={() => setOpen(open === "see" ? null : "see")} aria-expanded={open === "see"}>
              {open === "see" ? "Done" : "Edit"}
            </button>
          </div>
          {open === "see" && (
            <ul className="ca-list">
              {site?.domains.map((d) => (
                <li key={d.id}>
                  <div className="grow">
                    <div className="label">{d.label}</div>
                    <div className="muted small">{d.description}</div>
                  </div>
                  <input type="checkbox" className="toggle" aria-label={d.label} checked={d.enabled} disabled={busy} onChange={(e) => void run(() => advisorSite.setDomains(e.target.checked ? [...onDomains, d.id] : onDomains.filter((x) => x !== d.id)))} />
                </li>
              ))}
              {site?.mac?.categories.map((c) => (
                <li key={`site-${c.id}`}>
                  <div className="grow">
                    <div className="label">Mac: {c.label}</div>
                    <div className="muted small">{c.description} Switched on here and on the Mac before it's shared.</div>
                  </div>
                  <input type="checkbox" className="toggle" aria-label={`Mac: ${c.label}`} checked={c.enabled} disabled={busy} onChange={(e) => void run(() => advisorSite.setMacCategory(c.id, e.target.checked))} />
                </li>
              ))}
              {mac &&
                ["app_build", "workday", "library_shared"].map((id) => (
                  <li key={`mac-${id}`}>
                    <div className="grow">
                      <div className="label">This Mac shares: {id.replace("_", " ")}</div>
                      <div className="muted small">{MAC_SENDS.includes(id) ? "Touch ID to switch on." : "Not sent from this Mac yet."}</div>
                    </div>
                    <input type="checkbox" className="toggle" aria-label={`This Mac shares ${id}`} checked={mac.approved.includes(id)} disabled={busy || !MAC_SENDS.includes(id)} onChange={(e) => void run(() => advisorMac.approve(id, e.target.checked))} />
                  </li>
                ))}
              {!site && !mac && <li className="muted small">Open this on the Atlas site or the Mac app to change it.</li>}
            </ul>
          )}
        </li>
        <li>
          <div className="ca-row">
            <div className="grow">
              <h3>Check what it asked</h3>
              <div className="ca-sub">{logSummary(site)}</div>
            </div>
            <button className="btn" disabled={!site} onClick={() => setOpen(open === "log" ? null : "log")} aria-expanded={open === "log"}>
              {open === "log" ? "Hide" : "Log"}
            </button>
          </div>
          {open === "log" && site && (
            <ul className="ca-list">
              {site.recent.length === 0 && <li className="muted small">Nothing asked yet.</li>}
              {site.recent.map((r, i) => (
                <li key={`${r.at}-${i}`}>
                  <span className="ca-when">{formatDateTime(r.at)}</span>
                  <span className="grow">{r.tool ?? r.method}</span>
                  <span className={`chip${r.ok ? " ok" : ""}`}>{r.ok ? "Answered" : `Refused${r.code ? `: ${r.code.replace(/_/g, " ")}` : ""}`}</span>
                </li>
              ))}
            </ul>
          )}
        </li>
        <li>
          <div className="ca-row">
            <div className="grow">
              <h3>{revoked ? "Connect it again" : "Cut it off any time"}</h3>
              <div className="ca-sub">{revoked ? "ChatGPT's calls are refused until you reconnect." : "Every call is refused at once. Nothing else changes."}</div>
            </div>
            {site && revoked && (
              <button className="btn" disabled={busy} onClick={() => void run(advisorSite.reconnect)}>
                Reconnect
              </button>
            )}
            {site && !revoked && (
              <button className="btn danger" disabled={busy} onClick={() => (confirmCut ? void run(advisorSite.disconnect).then(() => setConfirmCut(false)) : setConfirmCut(true))}>
                {confirmCut ? "Confirm disconnect" : "Disconnect"}
              </button>
            )}
            {!site && <span className="muted small">On the Atlas site</span>}
          </div>
        </li>
      </ol>

      <details className="ca-details">
        <summary>Details: setup, devices and sources</summary>
        {site && site.blockers.length > 0 && (
          <ul className="small">
            {site.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )}
        {site?.mac && (
          <>
            <div className="label" style={{ marginTop: 12 }}>Mac devices</div>
            <ul className="ca-list">
              {site.mac.devices.length === 0 && <li className="muted small">No Mac linked.</li>}
              {site.mac.devices.map((d) => (
                <li key={d.id}>
                  <span className="grow">
                    {d.label} <span className="muted small">· last sync {d.lastSeenAt ? formatDateTime(d.lastSeenAt) : "never"}</span>
                  </span>
                  {d.revokedAt ? <span className="chip">Revoked</span> : <button className="btn" disabled={busy} onClick={() => void run(() => advisorSite.revokeDevice(d.id))}>Revoke</button>}
                </li>
              ))}
            </ul>
            <button className="btn" disabled={busy} onClick={() => void run(async () => setNewKey(await advisorSite.newDevice("Mac")))} style={{ marginTop: 8 }}>
              Make a Mac device key
            </button>
            {newKey && (
              <p className="small">
                Paste this into the Mac app now; it won't be shown again: <span className="ca-key">{newKey}</span>
              </p>
            )}
          </>
        )}
        {mac && (
          <>
            <div className="label" style={{ marginTop: 12 }}>This Mac</div>
            <p className="muted small">
              {mac.key_present ? "Device key saved in the Keychain." : "No device key yet. Make one on the Atlas site, then paste it here."}
              {mac.last_error ? ` Last sync failed: ${mac.last_error}` : ""}
            </p>
            {!mac.key_present ? (
              <div className="ca-row">
                <label className="field grow">
                  <input type="password" placeholder="atlas_dev_…" value={pasted} onChange={(e) => setPasted(e.target.value)} aria-label="Device key" />
                </label>
                <button className="btn" disabled={busy || !pasted} onClick={() => void run(() => advisorMac.setKey(pasted)).then(() => setPasted(""))}>
                  Save with Touch ID
                </button>
              </div>
            ) : (
              <div className="ca-row">
                <button className="btn" disabled={busy || mac.approved.length === 0} onClick={() => void run(advisorMac.push)}>
                  Sync now
                </button>
                <button className="btn" disabled={busy} onClick={() => void run(advisorMac.clear)}>
                  Forget this Mac's key
                </button>
              </div>
            )}
          </>
        )}
        <p className="muted small">ChatGPT can only read. It can't start workflows, call models, send messages, pay, trade or change anything in Atlas.</p>
      </details>
    </section>
  );
}
