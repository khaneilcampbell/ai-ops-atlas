import { useEffect, useMemo, useState } from "react";
import { fetchTextPreview } from "../../../library/client";
import { extractInsights, type Finding } from "../../../library/insights";
import { hunks, jsonDiff, lineDiff } from "../../../library/diff";
import { viewerFor } from "../../../library/viewers";
import { CATEGORY_LABEL } from "../../../library/taxonomy";
import { FORMAT_LABEL, type OutputSummary, type OutputVersion } from "../../../library/model";
import { redact } from "../../../outputs/validate";
import { taskService, useTasks } from "../../../tasks/store";
import { KHANEIL } from "../../../tasks/types";
import { identityFor } from "../../../registry/identity";
import { useAtlas } from "../../../state";

// Phase 6: what a file says (summary, risks, recommendations, open actions), each with the line or
// JSON path it came from, related outputs, proposed tasks and version compare. Everything is
// extracted by rules from the file itself (src/library/insights.ts); nothing is interpreted, and
// file content is treated as text, never as instructions. A proposed task always waits for
// Khaneil's approval before an agent acts on it.

/** Text the panel can read, or null for formats it doesn't (PDF, images, workbooks). */
function useText(id: string, v: OutputVersion, enabled: boolean) {
  const [out, setOut] = useState<{ text: string | null; err: string | null; truncated: boolean }>({ text: null, err: null, truncated: false });
  useEffect(() => {
    setOut({ text: null, err: null, truncated: false });
    if (!enabled) return;
    const ac = new AbortController();
    fetchTextPreview(id, v.version, ac.signal)
      .then((r) => setOut({ text: r.text, err: null, truncated: !!r.truncatedFrom }))
      .catch((e) => !ac.signal.aborted && setOut({ text: null, err: e instanceof Error ? e.message : String(e), truncated: false }));
    return () => ac.abort();
  }, [id, v.version, enabled]);
  return out;
}

const readable = (v: OutputVersion) => viewerFor(v.mime, v.title).viewer.readsText;

const KIND_LABEL: Record<Finding["kind"], string> = { summary: "Summary", risk: "Risk or issue", recommendation: "Recommendation", action: "Open action", done: "Done" };

export function IntelligencePanel({ id, v, siblings, onSelect }: { id: string; v: OutputVersion; siblings: readonly OutputSummary[]; onSelect: (id: string) => void }) {
  const { catalog } = useAtlas();
  const can = readable(v) && v.storage === "saved";
  const { text, err, truncated } = useText(id, v, can);
  const ins = useMemo(() => (text == null ? null : extractInsights(redact(text))), [text]);
  const tasks = useTasks();
  const [note, setNote] = useState<string | null>(null);
  const existing = useMemo(() => new Set(tasks.map((t) => t.intakeKey).filter(Boolean)), [tasks]);
  const keyOf = (f: Finding) => `library:${id}:v${v.version}:${f.ref}`;
  const propose = (f: Finding) => {
    const r = taskService().create(
      {
        title: f.text.slice(0, 160),
        description: [`From "${v.title}" (version ${v.version}), ${f.ref}.`, `${KIND_LABEL[f.kind]} found in the file. Atlas extracted it; nobody has checked it yet.`, `Library output ${id}`].join("\n"),
        source: "system",
        agentId: v.agent,
        agentName: identityFor(v.agent, catalog.agents).name,
        requiresApproval: true,
        intakeKey: keyOf(f),
      },
      KHANEIL,
    );
    setNote(r.ok ? `Proposed a task: ${f.text.slice(0, 60)}. It waits for your approval in the Task Center.` : r.error);
  };

  // Related: the same run, the same report in other formats, the agent's other outputs in this category.
  const related = useMemo(() => {
    const out: { o: OutputSummary; why: string }[] = [];
    for (const o of siblings) {
      if (o.id === id) continue;
      if (v.bundle && o.latest.bundle === v.bundle) out.push({ o, why: "Same run" });
      else if (o.latest.agent === v.agent && o.latest.category && o.latest.category === v.category) out.push({ o, why: `${identityFor(v.agent, catalog.agents).name}, ${CATEGORY_LABEL[o.latest.category]}` });
    }
    return out.slice(0, 8);
  }, [siblings, id, v.bundle, v.agent, v.category, catalog.agents]);

  const facts = ins ? [...(ins.summary ? [ins.summary] : []), ...ins.findings] : [];
  return (
    <section className="lib-intel" aria-label="Intelligence">
      <h4 className="lib-h4">Intelligence</h4>
      <p className="lib-sub">Extracted from the file by rules, with where each line came from. Nothing here is AskAtlas's interpretation{v.confidentiality === "confidential" || v.confidentiality === "restricted" ? `, and this ${v.confidentiality} file is never sent to AskAtlas` : ""}.</p>
      {!can ? (
        <p className="lib-sub">{v.storage !== "saved" ? "The file wasn't saved, so there's nothing to read." : `${FORMAT_LABEL[v.format]} files aren't read here yet; open the viewer above.`}</p>
      ) : err ? (
        <p className="lib-banner warn">Couldn't read the file: {err}</p>
      ) : !ins ? (
        <p className="lib-empty">Reading…</p>
      ) : (
        <>
          {truncated && <p className="lib-sub">Only the start of a long file was read.</p>}
          {facts.length === 0 && ins.actions.length === 0 && <p className="lib-sub">No summary, risks, recommendations or action items were found. The file may not use headings or lists.</p>}
          {facts.length > 0 && (
            <ul className="lib-findings">
              {facts.map((f, i) => (
                <li key={i} className={`k-${f.kind}`}>
                  <span className="lib-finding-kind">{KIND_LABEL[f.kind]}</span>
                  <span>{f.text}</span>
                  <span className="lib-ref">{f.ref}</span>
                  {f.kind === "recommendation" && <ProposeButton done={existing.has(keyOf(f))} onClick={() => propose(f)} />}
                </li>
              ))}
            </ul>
          )}
          {ins.actions.length > 0 && (
            <>
              <h5 className="lib-h5">Open actions in the file</h5>
              <ul className="lib-findings">
                {ins.actions.map((f, i) => (
                  <li key={i} className="k-action">
                    <span>{f.text}</span>
                    <span className="lib-ref">{f.ref}</span>
                    <ProposeButton done={existing.has(keyOf(f))} onClick={() => propose(f)} />
                  </li>
                ))}
              </ul>
            </>
          )}
          {note && <p className="lib-sub" role="status">{note}</p>}
        </>
      )}
      {related.length > 0 && (
        <>
          <h5 className="lib-h5">Related outputs</h5>
          <ul className="lib-related">
            {related.map(({ o, why }) => (
              <li key={o.id}>
                <button type="button" className="lib-link" onClick={() => onSelect(o.id)}>{o.latest.title}</button>
                <span className="lib-sub"> · {why}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function ProposeButton({ done, onClick }: { done: boolean; onClick: () => void }) {
  return done ? (
    <span className="lib-sub lib-proposed">Task proposed</span>
  ) : (
    <button type="button" className="lib-link lib-propose" onClick={onClick} title="Create a task that waits for your approval">
      Propose task
    </button>
  );
}

/** Two versions side by side as a diff: by path for JSON, by line for other text. */
export function CompareVersions({ id, older, newer, onClose }: { id: string; older: OutputVersion; newer: OutputVersion; onClose: () => void }) {
  const can = readable(newer) && readable(older);
  const a = useText(id, older, can);
  const b = useText(id, newer, can);
  const result = useMemo(() => {
    if (a.text == null || b.text == null) return null;
    const isJson = /json/.test(newer.mime) || viewerFor(newer.mime, newer.title).viewer.id === "json";
    if (isJson) {
      try {
        return { kind: "json" as const, changes: jsonDiff(JSON.parse(a.text), JSON.parse(b.text)) };
      } catch {
        // fall back to lines
      }
    }
    const d = lineDiff(redact(a.text), redact(b.text));
    return d ? { kind: "lines" as const, lines: hunks(d), added: d.filter((l) => l.op === "add").length, removed: d.filter((l) => l.op === "del").length } : { kind: "big" as const };
  }, [a.text, b.text, newer.mime, newer.title]);
  return (
    <section className="lib-compare" aria-label={`Compare version ${older.version} with ${newer.version}`}>
      <div className="lib-compare-head">
        <b>v{older.version} → v{newer.version}</b>
        <button type="button" className="lib-link" onClick={onClose}>Close compare</button>
      </div>
      {!can ? (
        <p className="lib-sub">These files aren't text, so they can't be compared here.{older.checksum && older.checksum === newer.checksum ? " Their checksums match: the files are identical." : " Their checksums differ."}</p>
      ) : a.err || b.err ? (
        <p className="lib-banner warn">Couldn't read a version: {a.err ?? b.err}</p>
      ) : !result ? (
        <p className="lib-empty">Comparing…</p>
      ) : result.kind === "big" ? (
        <p className="lib-sub">These versions are too long to compare here. Download both to compare.</p>
      ) : result.kind === "json" ? (
        result.changes.length === 0 ? (
          <p className="lib-sub">No differences.</p>
        ) : (
          <ul className="lib-json-diff">
            {result.changes.map((c, i) => (
              <li key={i} className={`op-${c.op}`}>
                <code>{c.path}</code> <span className="lib-sub">{c.op}</span>
                {c.before !== undefined && <del>{c.before}</del>}
                {c.after !== undefined && <ins>{c.after}</ins>}
              </li>
            ))}
          </ul>
        )
      ) : result.added + result.removed === 0 ? (
        <p className="lib-sub">No differences in the text{a.truncated || b.truncated ? " that was read" : ""}.</p>
      ) : (
        <>
          <p className="lib-sub">{result.added} line{result.added === 1 ? "" : "s"} added, {result.removed} removed{a.truncated || b.truncated ? " (only the start of each file was read)" : ""}.</p>
          <pre className="lib-code lib-diff">
            {result.lines.map((l, i) =>
              l.op === "gap" ? (
                <span key={i} className="d-gap">{`… ${l.count} unchanged line${l.count === 1 ? "" : "s"}\n`}</span>
              ) : (
                <span key={i} className={`d-${l.op}`}>
                  <span className="lib-ln" aria-hidden>{l.op === "add" ? l.b : l.a}</span>
                  {l.op === "add" ? "+ " : l.op === "del" ? "- " : "  "}
                  {l.text}
                  {"\n"}
                </span>
              ),
            )}
          </pre>
        </>
      )}
    </section>
  );
}
