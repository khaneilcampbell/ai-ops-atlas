import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { githubGet } from "../github/transport";
import {
  DEFAULT_CHECKS,
  claudeCodeLink,
  findRepairPr,
  handoffKey,
  handoffPrompt,
  isDuplicate,
  repairStatus,
  type HandoffContext,
  type RepairFacts,
} from "../lib/claudeHandoff";
import { fixIssueUrl } from "../lib/fixWithClaude";
import { handoffOpenedAt, recordHandoff } from "../lib/handoffStore";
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
  const { facts, mark } = useRepair(request, key);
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
            Opened in Claude Code
          </span>
        ))}
      <button type="button" className="btn small fix-claude" aria-haspopup="dialog" aria-label={`Fix with Claude: ${request.title}`} onClick={() => setOpen(true)}>
        <Icon name="spark" size={12} /> {facts.pr?.state === "open" ? "Open repair" : "Fix with Claude"}
      </button>
      {open && <FixDialog request={withKey} facts={facts} onOpened={mark} onClose={() => setOpen(false)} />}
    </span>
  );
}

function FixDialog({ request, facts, onOpened, onClose }: { request: HandoffContext; facts: RepairFacts; onOpened: () => void; onClose: () => void }) {
  const first = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const prompt = handoffPrompt(request) ?? "";
  const link = claudeCodeLink(request);
  const issue = fixIssueUrl(request);
  const dup = isDuplicate(facts);
  const checks = (request.checks?.length ? request.checks : DEFAULT_CHECKS).slice(0, 3).map((c) => c.replace(/ \(.*\)$/, ""));
  const title = `Fix with Claude · ${request.title}`;
  if (!link) return null;
  const go = (e: React.MouseEvent) => {
    onOpened();
    openExternal(e, link.url);
    onClose();
  };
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
          <div><b>What you approve</b>Opening a Claude Code session on your plan. Nothing starts until you press send there. No API cost.</div>
        </div>

        {dup && (
          <p className="fix-dup" role="status">
            {facts.pr?.state === "open" ? (
              <>A repair for this is already open: <a href={facts.pr.url} target="_blank" rel="noreferrer noopener" onClick={(e) => openExternal(e, facts.pr!.url)}>see the pull request</a>. Opening it again starts a second session.</>
            ) : (
              <>You opened this in Claude Code {facts.openedAt ? formatDateTime(facts.openedAt) : "recently"}. Atlas can't see whether it was sent; opening it again starts a second session.</>
            )}
          </p>
        )}

        <ol className="fix-steps">
          <li>Confirm here.</li>
          <li>Claude Code opens with the request and repository filled in. Press send.</li>
          <li>Atlas shows the draft PR next to this item when it appears on GitHub.</li>
        </ol>

        <details className="fix-details">
          <summary>Details: repository, run, log excerpt, checks</summary>
          <pre className="selectable">{prompt}</pre>
        </details>
        {link.trimmed && <p className="muted small">The request is too long for a link, so the link leaves out the log. Use Copy prompt and paste the whole request instead.</p>}

        <div className="fix-acts">
          <a ref={first} className="run-btn fix-go" href={link.url} target="_blank" rel="noreferrer noopener" onClick={go}>
            <Icon name="spark" size={13} /> {dup ? "Open again in Claude Code" : "Open in Claude Code"}
          </a>
          <CopyButton text={() => prompt} label="Copy prompt" title="Copies the whole repair request to paste into Claude Code" />
          <button type="button" className="btn small" onClick={onClose}>Cancel</button>
        </div>
        {issue && (
          <div className="fix-alt">
            <a className="linklike" href={issue} target="_blank" rel="noreferrer noopener" onClick={(e) => openExternal(e, issue)} title="The older path: a pre-filled, labeled GitHub issue. Press Create there and the Fix with Claude task picks it up.">
              Create GitHub issue instead
            </a>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
