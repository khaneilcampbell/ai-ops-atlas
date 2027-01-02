import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { githubGet } from "../github/transport";
import {
  DEFAULT_CHECKS,
  claudeAppLink,
  claudeCodeLink,
  findRepairPr,
  handoffKey,
  handoffPrompt,
  handoffTarget,
  isDuplicate,
  repairStatus,
  type HandoffContext,
  type HandoffTarget,
  type RepairFacts,
} from "../lib/claudeHandoff";
import { fixIssueUrl } from "../lib/fixWithClaude";
import { fixFolder, handoffOpenedAt, recordHandoff, setFixFolder } from "../lib/handoffStore";
import { isTauri } from "../lib/env";
import { canStartHere, cancelRepair, fetchStart, progressSteps, startRepair, type StartState, type StartView } from "../engineering/startClient";
import { DAILY_DISPATCH_CAP } from "../engineering/requests";

/** Khaneil's Atlas clone on his Mac (checked 2027-01-02); he can change it in the dialog, kept per device. */
const DEFAULT_ATLAS_FOLDER = "/Users/khaneil/Documents/GitHub/ai-ops-atlas";
import { formatDateTime } from "../lib/timezone";
import { CopyButton, openExternal } from "./bits";
import { Icon } from "./Icon";
import "../styles/runSheet.css";
import "../styles/fixWithClaude.css";

// One read of recent pull requests per repository per page load, and only for items already handed
// off, so a screen full of buttons costs no GitHub calls.
const pullCache = new Map<string, Promise<unknown>>();
const recentPulls = (repo: string) => {
  if (!pullCache.has(repo)) pullCache.set(repo, githubGet(`/repos/${repo}/pulls?state=all&per_page=30&sort=created&direction=desc`, { cache: false }).catch(() => null));
  return pullCache.get(repo)!;
};

function useRepair(request: HandoffContext, key: string) {
  const [openedAt, setOpenedAt] = useState(() => handoffOpenedAt(key));
  const [pr, setPr] = useState<RepairFacts["pr"]>();
  useEffect(() => {
    if (!openedAt) return;
    let live = true;
    void recentPulls(request.repo).then((b) => live && setPr(findRepairPr(b, key) ?? undefined));
    return () => {
      live = false;
    };
  }, [openedAt, request.repo, key]);
  const mark = useCallback(() => {
    recordHandoff(key);
    setOpenedAt(handoffOpenedAt(key));
  }, [key]);
  return { facts: { openedAt, pr } as RepairFacts, mark };
}

/**
 * "Fix with Claude" for one item (ATLAS-FIX-001, design C). The button opens a Journey dialog with
 * the full repair request; "Open in Claude Code" opens a new Claude Code session on Khaneil's plan
 * with that request and the repository filled in. Nothing starts until Khaneil presses send there.
 * "Create GitHub issue" keeps the older labeled-issue path as a separate choice.
 */
export function FixWithClaude({ request }: { request: HandoffContext }) {
  const key = handoffKey(request);
  const withKey = { ...request, marker: key };
  const [open, setOpen] = useState(false);
  const { facts: seen, mark } = useRepair(request, key);
  const start = useStart(key, request.repo, open || !!seen.openedAt);
  const latest = start.state.state === "ready" ? start.state.latest : null;
  const facts: RepairFacts = latest?.execution?.sessionUrl && !latest.canceledAt ? { ...seen, sessionUrl: latest.execution.sessionUrl } : seen;
  if (!handoffPrompt(withKey)) return null;
  const status = repairStatus(facts);
  const showPill = !!facts.openedAt;
  const merged = facts.pr?.state === "merged" ? facts.pr : null;
  return (
    <span className="fix-claude-wrap">
      {merged ? (
        <a className="chip fix-pill done" href={merged.url} target="_blank" rel="noreferrer noopener" onClick={(e) => openExternal(e, merged.url)} title="Pull request merged on GitHub.">
          <Icon name="check" size={11} /> Fixed in PR #{merged.number}
        </a>
      ) : showPill &&
        (status.url ? (
          <a className={`chip fix-pill ${status.state}`} href={status.url} target="_blank" rel="noreferrer noopener" onClick={(e) => openExternal(e, status.url!)} title={status.evidence}>
            {status.label}{facts.pr?.number ? ` · #${facts.pr.number}` : ""}
          </a>
        ) : (
          <span className={`chip fix-pill ${status.state}`} title={status.evidence}>
            {facts.sessionUrl ? "Session started" : "Opened in Claude Code"}
          </span>
        ))}
      <button type="button" className="btn small fix-claude" aria-haspopup="dialog" aria-label={`Fix with Claude: ${request.title}`} onClick={() => setOpen(true)}>
        <Icon name="spark" size={12} /> {facts.pr?.state === "open" ? "Open repair" : "Fix with Claude"}
      </button>
      {open && <FixDialog request={withKey} facts={facts} start={start} onOpened={mark} onClose={() => setOpen(false)} />}
    </span>
  );
}

/**
 * The item's direct-start state (ATLAS-CLAUDE-001): read only for an item whose dialog is open or that
 * was handed off before, so a screen full of buttons reads nothing. `set` takes the site's answer to a
 * start or cancel, so the dialog shows it without a second read.
 */
function useStart(marker: string, repo: string, enabled: boolean) {
  const [state, setState] = useState<StartState>(() => (canStartHere(repo) ? { state: "loading" } : { state: "off", message: "" }));
  useEffect(() => {
    if (!enabled || !canStartHere(repo)) return;
    let live = true;
    fetchStart(marker, repo)
      .then((s) => live && setState(s))
      .catch((e: unknown) => live && setState({ state: "error", message: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [enabled, marker, repo]);
  const set = useCallback((v: StartView, used: boolean) => setState((s) => (s.state === "ready" ? { state: "ready", latest: v, startsLeft: Math.max(0, s.startsLeft - (used ? 1 : 0)) } : s)), []);
  return { state, set };
}

function FixDialog({ request, facts, start, onOpened, onClose }: { request: HandoffContext; facts: RepairFacts; start: ReturnType<typeof useStart>; onOpened: () => void; onClose: () => void }) {
  const first = useRef<HTMLAnchorElement>(null);
  const firstBtn = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; openInstead?: string | null } | null>(null);
  const direct = start.state.state === "ready" ? start.state : null;
  const latest = direct?.latest && !direct.latest.canceledAt && direct.latest.status !== "failed" ? direct.latest : null;
  useEffect(() => {
    (firstBtn.current ?? first.current)?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const prompt = handoffPrompt(request) ?? "";
  const target: HandoffTarget = handoffTarget(typeof navigator === "undefined" ? undefined : navigator, isTauri());
  const [folder, setFolder] = useState(() => fixFolder() ?? DEFAULT_ATLAS_FOLDER);
  const link = claudeAppLink(request, target, undefined, target === "mac" ? folder : undefined);
  const web = target === "web" ? null : claudeCodeLink(request);
  const where = target === "mac" ? "the Claude app" : target === "ios" ? "the Claude app" : "Claude Code";
  const issue = fixIssueUrl(request);
  const dup = isDuplicate(facts);
  const checks = (request.checks?.length ? request.checks : DEFAULT_CHECKS).slice(0, 3).map((c) => c.replace(/ \(.*\)$/, ""));
  const title = `Fix with Claude · ${request.title}`;
  if (!link) return null;
  const go = (url: string) => (e: React.MouseEvent) => {
    onOpened();
    openExternal(e, url);
    onClose();
  };
  const approveAndStart = async () => {
    setBusy(true);
    setNote(null);
    const r = await startRepair(request);
    setBusy(false);
    if (r.ok) {
      onOpened();
      start.set(r.request, true);
      return;
    }
    // A start that may have happened (timeout, 500) is stored by the site and shown as "can't tell".
    if (r.request) start.set(r.request, !!r.request.error?.ambiguous);
    setNote({ text: r.message, openInstead: r.openInstead });
  };
  const cancel = async () => {
    if (!latest) return;
    setBusy(true);
    const r = await cancelRepair(latest.id);
    setBusy(false);
    if (r.ok) start.set(r.request, false);
    else setNote({ text: r.message });
  };
  const openApp = (
    <a ref={direct ? undefined : first} className={direct ? "btn small fix-open" : "run-btn fix-go"} href={link.url} {...(target === "mac" ? {} : { target: "_blank", rel: "noreferrer noopener" })} onClick={go(link.url)}>
      {!direct && <Icon name="spark" size={13} />} {dup && !direct ? `Open again in ${where}` : `Open in ${where}`}
    </a>
  );
  return createPortal(
    <div className="run-scrim" onClick={onClose}>
      <div className="run-sheet fix-journey" role="dialog" aria-modal="true" aria-labelledby="fix-journey-title" onClick={(e) => e.stopPropagation()}>
        <div className="run-grab" aria-hidden="true" />
        <div className="run-sh">
          <h3 id="fix-journey-title">{title}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>

        <div className="fix-answers">
          <div><b>What broke</b>{request.detail}</div>
          <div><b>What Claude does</b>One small fix in {request.repo.split("/").pop()}, runs {checks.join(", ")}, then opens a draft PR. It never merges.</div>
          {direct ? (
            <div><b>What you approve</b>One Claude Code session in the cloud on your plan. {direct.startsLeft} of {DAILY_DISPATCH_CAP} starts left today.</div>
          ) : (
            <div><b>What you approve</b>Opening a Claude Code session on your plan. Nothing starts until you press send there. No API cost.</div>
          )}
        </div>

        {dup && !direct && (
          <p className="fix-dup" role="status">
            {facts.pr?.state === "open" ? (
              <>A repair for this is already open: <a href={facts.pr.url} target="_blank" rel="noreferrer noopener" onClick={(e) => openExternal(e, facts.pr!.url)}>see the pull request</a>. Opening it again starts a second session.</>
            ) : (
              <>You opened this in Claude Code {facts.openedAt ? formatDateTime(facts.openedAt) : "recently"}. Atlas can't see whether it was sent; opening it again starts a second session.</>
            )}
          </p>
        )}

        {direct && latest && <Started view={latest} pr={facts.pr} busy={busy} onCancel={cancel} />}
        {direct && !latest && (
          <div className="fix-conf">
            <b>You're approving</b>
            <ul>
              <li>Repository: {request.repo}</li>
              <li>This request only. A changed request needs a new approval.</li>
              <li>One start, now. No API cost; it uses your Claude plan.</li>
            </ul>
          </div>
        )}
        {note && (
          <p className="fix-dup" role="alert">
            {note.text}
            {note.openInstead && (
              <>
                {" "}
                <a href={note.openInstead} target="_blank" rel="noreferrer noopener" onClick={(e) => openExternal(e, note.openInstead!)}>Open it</a>
              </>
            )}
          </p>
        )}

        {!direct && <ol className="fix-steps">
          <li>Confirm here.</li>
          <li>
            {target === "mac"
              ? "The Claude app opens a new Code session in your Atlas folder with the request filled in. Confirm the folder, then press send."
              : `${where === "Claude Code" ? "Claude Code" : "The Claude app"} opens with the request and repository filled in. Press send.`}
          </li>
          <li>Atlas shows the draft PR next to this item when it appears on GitHub.</li>
        </ol>}

        <details className="fix-details">
          <summary>Details: repository, run, log excerpt, checks</summary>
          <pre className="selectable">{prompt}</pre>
        </details>
        {link.trimmed && <p className="muted small">The request is too long for a link, so the link leaves out the log. Use Copy prompt and paste the whole request instead.</p>}
        {target === "mac" && (
          <label className="fix-folder">
            <span>Atlas folder on this Mac</span>
            <input
              type="text"
              spellCheck={false}
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              onBlur={() => setFolder(setFixFolder(folder) ?? DEFAULT_ATLAS_FOLDER)}
              aria-describedby="fix-folder-note"
            />
            <small id="fix-folder-note" className="muted">Claude opens here and pulls the latest main first. If the Claude app isn't installed, nothing opens: use Open in browser below.</small>
          </label>
        )}

        {direct ? (
          <div className="fix-acts">
            {!latest && (
              <button ref={firstBtn} type="button" className="run-btn fix-go fix-start" disabled={busy || direct.startsLeft === 0} onClick={() => void approveAndStart()} title={direct.startsLeft === 0 ? "Today's direct starts are used. Open it in Claude Code instead, or try tomorrow." : "Your approval of this exact request, and one start of the Atlas: Engineering request (direct) task"}>
                <Icon name="check" size={13} /> {busy ? "Starting…" : "Approve and start"}
              </button>
            )}
            {/* After a start, a second session from the app link would be a duplicate; the session link is above. */}
            {!latest && openApp}
            <button type="button" className="btn small" onClick={onClose}>{latest ? "Close" : "Cancel"}</button>
          </div>
        ) : (
          <div className="fix-acts">
            {openApp}
            <CopyButton text={() => prompt} label="Copy prompt" title="Copies the whole repair request to paste into Claude Code" />
            <button type="button" className="btn small" onClick={onClose}>Cancel</button>
          </div>
        )}
        <div className="fix-alt">
          {direct && <CopyButton text={() => prompt} label="Copy prompt" title="Copies the whole repair request to paste into Claude Code" />}
          {web && (
            <a className="linklike" href={web.url} target="_blank" rel="noreferrer noopener" onClick={go(web.url)} title="Opens the same request in Claude Code on the web, claude.ai/code">
              Open in browser
            </a>
          )}
          {issue && (
            <a className="linklike" href={issue} target="_blank" rel="noreferrer noopener" onClick={(e) => openExternal(e, issue)} title="The older path: a pre-filled, labeled GitHub issue. Press Create there and the Fix with Claude task picks it up.">
              Create GitHub issue instead
            </a>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** After a start: the session link and the 4-step line, each step lit only by proof (design C). */
function Started({ view, pr, busy, onCancel }: { view: StartView; pr: RepairFacts["pr"]; busy: boolean; onCancel: () => void }) {
  const steps = progressSteps(view, pr);
  const session = view.execution?.sessionUrl;
  return (
    <div className="fix-started" role="status">
      <div className="fix-started-row">
        {session ? (
          <a className="chip fix-pill submitted" href={session} target="_blank" rel="noreferrer noopener" onClick={(e) => openExternal(e, session)}>
            Session started · open
          </a>
        ) : (
          <span className={`chip fix-pill ${view.status === "unknown" ? "requires_attention" : ""}`}>{view.label}</span>
        )}
        <span className="muted small">{view.evidence}</span>
      </div>
      <ol className="fix-track" aria-label="Progress">
        {steps.map((s) => (
          <li key={s.label} className={s.done ? "done" : undefined} title={s.evidence}>
            {s.label}
          </li>
        ))}
      </ol>
      <p className="muted small">
        Each step lights up only from proof: your approval, Claude Code's session id, then GitHub.{" "}
        <button type="button" className="text-btn inline" disabled={busy} onClick={onCancel} title="Frees this item for a new start. It doesn't stop a session already running in Claude Code.">
          Cancel this request
        </button>
      </p>
    </div>
  );
}
