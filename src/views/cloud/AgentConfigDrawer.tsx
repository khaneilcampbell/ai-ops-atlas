import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { catalog } from "../../catalog";
import { AgentAvatar } from "../../components/AgentIdentity";
import { identityFor } from "../../registry/identity";
import { relative } from "../../lib/time";
import { AI_POLICY_LABEL, type AiPolicy, type FreeSlot } from "../../intelligence/agentConfig";
import { checkAgentConfig, configFromDraft, draftFrom, fetchAgentConfig, saveAgentConfig, type AgentConfigState, type AgentConfigView, type CheckAnswer } from "../../infra/agentConfig";
import "../../styles/agentConfig.css";

// Configure drawer (ATLAS-CTRL-001, Khaneil picked layout A, 2026-12-30): beside the Cloud page, it shows an agent's
// AI setting and walks Draft → Check (server, no AI call) → Review → Confirm (Touch ID on the Mac) → Saved and
// read back → Verified by the next call that used the new revision. Nothing shows as done on a button press alone.

const SLOT_LABEL: Record<FreeSlot, string> = { light: "Light steps", advanced: "Advanced steps" };
const modelName = (m: string | undefined) => (m ? m.replace(/^gemini-/, "").replace(/-/g, " ").replace(/\b(\w)/g, (c) => c.toUpperCase()) : "—");

export function useAgentConfig(agent: string | null) {
  const [data, setData] = useState<AgentConfigState>({ state: "loading" });
  const refresh = useCallback(() => {
    if (!agent) return;
    fetchAgentConfig(agent).then(setData).catch((e: unknown) => setData({ state: "error", message: e instanceof Error ? e.message : String(e) }));
  }, [agent]);
  useEffect(() => {
    setData({ state: "loading" });
    refresh();
  }, [refresh]);
  return { data, refresh, setData };
}

export function AgentConfigDrawer({ agent, onClose }: { agent: string; onClose: () => void }) {
  const { data, refresh, setData } = useAgentConfig(agent);
  const id = identityFor(agent, catalog.agents);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="acfg-scrim" onClick={onClose}>
      <aside className="acfg" role="dialog" aria-modal="true" aria-label={`Configure ${id.name}`} onClick={(e) => e.stopPropagation()}>
        <div className="acfg-head">
          <AgentAvatar identity={id} size={36} />
          <div className="grow">
            <h2>Configure {id.name}</h2>
            <span className="muted small">{id.role || "Atlas agent"} · runs on the Oracle worker</span>
          </div>
          <button className="text-btn" onClick={onClose} aria-label="Close">Close</button>
        </div>
        {data.state === "ready" ? <Body view={data.value} onSaved={(v) => setData({ state: "ready", value: v })} refresh={refresh} /> : <p className="muted acfg-pad">{data.state === "loading" ? "Reading the saved setting…" : data.message}</p>}
      </aside>
    </div>,
    document.body,
  );
}

type Draft = { policy: AiPolicy; models: Partial<Record<FreeSlot, string>> };
type Step = { kind: "edit" } | { kind: "checking" } | { kind: "review"; check: CheckAnswer } | { kind: "saving" } | { kind: "done"; message: string; ok: boolean };

function Body({ view, onSaved, refresh }: { view: AgentConfigView; onSaved: (v: AgentConfigView) => void; refresh: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(view));
  const [step, setStep] = useState<Step>({ kind: "edit" });
  const [reason, setReason] = useState("");
  useEffect(() => setDraft(draftFrom(view)), [view]);
  const config = useMemo(() => configFromDraft(view, draft), [view, draft]);
  const dirty = JSON.stringify(config) !== JSON.stringify(configFromDraft(view, draftFrom(view)));
  const locked = !view.configurable || step.kind === "checking" || step.kind === "saving";
  const saved = view.saved;
  const effectiveText = view.freeSlots.map((s) => {
    const e = view.effective[s];
    return e ? (e.ok ? `${SLOT_LABEL[s]}: ${modelName(e.model)}` : `${SLOT_LABEL[s]}: refused`) : "";
  }).filter(Boolean).join(" · ") || "No free-tier slots";

  const check = async () => {
    setStep({ kind: "checking" });
    const c = await checkAgentConfig(view.agent, config);
    setStep(c.ok ? { kind: "review", check: c } : { kind: "done", ok: false, message: c.message });
  };
  const confirm = async (change: { config: typeof config } | { toRevision: number }) => {
    setStep({ kind: "saving" });
    const s = await saveAgentConfig(view.agent, saved.revision, change, reason);
    if (s.ok && s.view) onSaved(s.view);
    else refresh();
    setStep({ kind: "done", ok: s.ok, message: s.ok ? `${s.message} It applies to ${view.agent === "benjaire-ops-monitor" ? "Andre's" : "the agent's"} next model call; a call already running keeps the model it started with.` : s.message });
  };

  return (
    <div className="acfg-body">
      <section className="acfg-sec" aria-label="Right now">
        <h3>Right now</h3>
        <div className="acfg-state">
          <div><b>Requested</b><span>{dirty ? "Unsaved change" : "Nothing pending"}</span></div>
          <div><b>Saved</b><span>{saved.revision ? `Revision ${saved.revision} · ${relative(saved.at!)}` : "Atlas default"}</span></div>
          <div><b>Effective</b><span>{effectiveText}</span></div>
          <div><b>Verified by</b><span>{view.verified ? `Call ${view.verified.by.slice(0, 10)}… on ${modelName(view.verified.model)} ✓` : saved.revision ? "Waiting for the next call" : "Not needed (default)"}</span></div>
        </div>
        {view.lastCall ? <p className="muted small">Last model call {relative(view.lastCall.at)}: {view.lastCall.state}{view.lastCall.model ? ` on ${modelName(view.lastCall.model)}` : ""}{view.lastCall.configRev != null ? `, revision ${view.lastCall.configRev}` : ""}.</p> : <p className="muted small">No model calls on record yet.</p>}
        {!view.configurable ? <p className="acfg-note">{view.note}</p> : null}
      </section>

      <section className="acfg-sec" aria-label="How this agent chooses AI">
        <h3>How it chooses AI</h3>
        <div role="radiogroup" className="acfg-opts">
          {view.choices.map((c) => (
            <label key={c.policy} className="acfg-opt" data-on={draft.policy === c.policy || undefined} data-off={!c.available || undefined}>
              <input type="radio" name="policy" disabled={!c.available || locked} checked={draft.policy === c.policy} onChange={() => { setDraft({ ...draft, policy: c.policy }); setStep({ kind: "edit" }); }} />
              <span>
                <span><b>{AI_POLICY_LABEL[c.policy]}</b>{c.policy === "free_only" && c.available ? <span className="acfg-tag good">$0</span> : null}{!c.available ? <span className="acfg-tag">Not available</span> : null}</span>
                <span className="muted small">{c.reason}</span>
              </span>
            </label>
          ))}
        </div>
      </section>

      {draft.policy === "free_only" && view.freeSlots.length ? (
        <section className="acfg-sec" aria-label="Models">
          <h3>Models (free tier)</h3>
          {view.freeSlots.map((s) => (
            <label key={s} className="acfg-row">
              <span>{SLOT_LABEL[s]}</span>
              <select value={draft.models[s] ?? ""} disabled={locked} onChange={(e) => { setDraft({ ...draft, models: { ...draft.models, [s]: e.target.value } }); setStep({ kind: "edit" }); }}>
                {view.freeModels.map((m) => <option key={m} value={m}>{modelName(m)}{m === view.defaults[s] ? " (default)" : ""}</option>)}
              </select>
            </label>
          ))}
          <p className="muted small">Google AI Studio project with no billing. {view.limits ? `${view.limits.maxClass === "aggregate" ? "Public pages and Atlas-computed counts" : "Public pages"} only.` : ""}</p>
        </section>
      ) : null}

      <section className="acfg-sec" aria-label="Limits">
        <h3>Limits (set in code, read only)</h3>
        {view.limits ? <div className="acfg-row"><span>Requests a day</span><span>{view.limits.requestsPerDay} · {view.limits.usedToday} used today</span></div> : null}
        <div className="acfg-row"><span>Providers</span><span>{view.providers.filter((p) => p.allowed).map((p) => `${p.label}${p.configured ? "" : " (not switched on)"}${p.enabled ? "" : " (off)"}`).join(", ") || "None"}</span></div>
        <div className="acfg-row"><span>Spend</span><span>{draft.policy === "free_only" || draft.policy === "no_ai" ? "$0" : "Within the agent's monthly share"}</span></div>
      </section>

      {view.configurable ? (
        <section className="acfg-sec" aria-label="Review and confirm">
          <h3>Review changes</h3>
          {step.kind === "review" ? (
            <>
              <p className="acfg-ok">Atlas checked this on the server: allowed. No AI was called, no permission changes, cost {draft.policy === "free_only" || draft.policy === "no_ai" ? "$0" : "within budget"}.</p>
              <div className="acfg-diff">{step.check.changes.map((c) => <div key={c.field}><span className="minus">− {c.field}: {c.before}</span><br /><span className="plus">+ {c.field}: {c.after}</span></div>)}</div>
              <label className="acfg-row"><span>Note (optional)</span><input value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} placeholder="Why" /></label>
              <p className="muted small">Applies to the next model call. A call already running keeps {saved.revision ? `revision ${saved.revision}` : "the default"}. To undo, restore it from History below.</p>
            </>
          ) : step.kind === "done" ? (
            <p className={step.ok ? "acfg-ok" : "acfg-bad"} role="status">{step.message}</p>
          ) : (
            <p className="muted small">{dirty ? "Check the change first. Atlas checks it on the server and calls no AI." : "Change a setting above to review it."}</p>
          )}
          <div className="acfg-foot">
            {step.kind === "review" ? <button className="btn" onClick={() => setStep({ kind: "edit" })}>Back</button> : null}
            {step.kind === "review" ? (
              <button className="btn primary" onClick={() => confirm({ config })}>Confirm</button>
            ) : (
              <button className="btn primary" disabled={!dirty || locked} onClick={check}>{step.kind === "checking" ? "Checking…" : step.kind === "saving" ? "Saving…" : "Review changes"}</button>
            )}
          </div>
        </section>
      ) : null}

      <section className="acfg-sec" aria-label="History">
        <h3>History</h3>
        {view.history.length ? (
          <ol className="acfg-hist">
            {view.history.map((h) => (
              <li key={h.revision}>
                <span><b>Revision {h.revision}</b> · {h.kind === "rollback" ? "restored" : "changed"} {relative(h.at)} by {h.by}{h.reason ? ` · ${h.reason}` : ""}</span>
                <span className="muted small">{h.changes.map((c) => `${c.field}: ${c.before} → ${c.after}`).join("; ") || "no field change"}</span>
                {h.revision !== saved.revision && view.configurable ? <button className="text-btn small" disabled={locked} onClick={() => confirm({ toRevision: h.revision })}>Restore</button> : h.revision === saved.revision ? <span className="acfg-tag good">Current</span> : null}
              </li>
            ))}
          </ol>
        ) : <p className="muted small">No changes yet. The agent uses Atlas's default models.</p>}
      </section>
    </div>
  );
}
