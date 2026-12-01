import { useMemo, useRef, useState } from "react";
import { SEED_MEMORY } from "../../intelligence/knowledge";
import { useIntel } from "../../intelligence/app";
import { fromDevice, fromLibrary, fromOrganization, mergeKnowledge, ORIGIN_LABEL, rememberProblem, searchTerms, type KnowledgeHit, type KnowledgeOrigin, type OriginLoad } from "../../intelligenceCore/knowledge";
import { canRemember, rememberOutput, searchLibrary, searchOrganization } from "../../intelligenceCore/knowledgeClient";
import { openLibrary } from "../../library/client";
import { relative } from "../../lib/time";
import { useAtlas } from "../../state";

// Organizational knowledge in the Intelligence Core: one search across organization memory
// (PostgreSQL), this device's knowledge, and the Output Library, with each result's source and
// trust. Khaneil can keep an approved output as project knowledge; nothing else is written here.

type Loads = { organization: OriginLoad<unknown>; device: OriginLoad<unknown>; library: OriginLoad<unknown> };
const IDLE: Loads = { organization: { kind: "idle" }, device: { kind: "idle" }, library: { kind: "idle" } };

function OriginState({ origin, load, count }: { origin: KnowledgeOrigin; load: OriginLoad<unknown>; count: number }) {
  const cls = load.kind === "ok" ? "f-live" : load.kind === "unavailable" ? "f-unavailable" : "f-loading";
  const text = load.kind === "ok" ? `${count} found` : load.kind === "unavailable" ? load.message : load.kind === "loading" ? "Searching" : "Not searched yet";
  return (
    <li>
      <b>{ORIGIN_LABEL[origin]}</b>
      <span className={`icore-fresh ${cls}`}>{load.kind === "ok" ? "Read" : load.kind === "unavailable" ? "Unavailable" : load.kind === "loading" ? "Searching" : "Idle"}</span>
      <span>{text}</span>
    </li>
  );
}

function Hit({ h, byKey }: { h: KnowledgeHit; byKey: Map<string, KnowledgeHit> }) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = h.output ? rememberProblem(h.output) : null;
  return (
    <article className="icore-exec-card icore-know-hit" aria-label={`${ORIGIN_LABEL[h.origin]}: ${h.title}`}>
      <header>
        <b className="selectable">{h.title}</b>
        <span className={`icore-know-origin o-${h.origin}`}>{ORIGIN_LABEL[h.origin]}</span>
      </header>
      <p className="icore-exec-sum selectable">{h.snippet}</p>
      <p className="icore-exec-meta">
        <span className={`icore-know-trust t-${h.trust}`}>{h.trustLabel}</span>
        {h.stale ? " · due for review" : ""}
        {h.at ? ` · ${relative(h.at)}` : ""}
        {h.sample ? " · development example" : ""} ·{" "}
        {h.link ? (
          <a href={h.link} target="_blank" rel="noreferrer">
            {h.source}
          </a>
        ) : (
          <span className="selectable">{h.source}</span>
        )}
      </p>
      {h.flags.map((f) => (
        <p key={f} className="icore-exec-held">
          {f}
        </p>
      ))}
      {h.linked.length > 0 && (
        <p className="icore-exec-meta">
          Linked: {h.linked.map((k) => byKey.get(k)?.title ?? k).join(", ")}
        </p>
      )}
      {h.output && (
        <div className="icore-exec-actions">
          <button type="button" className="ghost" onClick={() => openLibrary()}>
            Open in the Library
          </button>
          <button
            type="button"
            disabled={busy || !!problem || !canRemember() || h.linked.length > 0}
            onClick={async () => {
              setBusy(true);
              const r = await rememberOutput(h.output!);
              setNote(r.message);
              setBusy(false);
            }}
          >
            {h.linked.length > 0 ? "Already remembered" : "Remember as knowledge"}
          </button>
          {(problem || !canRemember()) && h.linked.length === 0 && <small>{problem ?? "Outputs are remembered from the Atlas web page."}</small>}
        </div>
      )}
      {note && (
        <p className="icore-exec-meta" role="status">
          {note}
        </p>
      )}
    </article>
  );
}

export function KnowledgeConsole() {
  const { catalog } = useAtlas();
  const { file } = useIntel(catalog);
  const [text, setText] = useState("");
  const [loads, setLoads] = useState<Loads>(IDLE);
  const [hits, setHits] = useState<KnowledgeHit[]>([]);
  const [asked, setAsked] = useState<string | null>(null);
  const run = useRef(0);
  const device = useMemo(() => [...SEED_MEMORY, ...file.memory], [file.memory]);

  const search = async (raw: string) => {
    const q = raw.replace(/\s+/g, " ").trim();
    const words = searchTerms(q);
    if (!words.length) return;
    const id = ++run.current;
    const now = Date.now();
    setAsked(q);
    const local = fromDevice(device, words, now);
    setLoads({ organization: { kind: "loading" }, device: { kind: "ok", items: local }, library: { kind: "loading" } });
    setHits(mergeKnowledge([local]));
    const [org, lib] = await Promise.all([searchOrganization(q), searchLibrary(q)]);
    if (id !== run.current) return;
    const orgHits = org.kind === "ok" ? fromOrganization(org.items, words, now) : [];
    const libHits = lib.kind === "ok" ? fromLibrary(lib.items, words) : [];
    setLoads({ organization: org, device: { kind: "ok", items: local }, library: lib });
    setHits(mergeKnowledge([orgHits, local, libHits]));
  };

  const byKey = useMemo(() => new Map(hits.map((h) => [h.key, h])), [hits]);
  const count = (o: KnowledgeOrigin) => hits.filter((h) => h.origin === o).length;

  return (
    <section className="icore-card wide icore-exec icore-know" aria-label="Organizational Knowledge">
      <header>
        <h3>Organizational Knowledge</h3>
        <span className="icore-fresh f-cached">Search, no model</span>
      </header>
      <form
        className="icore-exec-form"
        onSubmit={(e) => {
          e.preventDefault();
          void search(text);
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search memory and outputs. For example: Benjaire candle research" aria-label="Search organizational knowledge" maxLength={200} />
        <button type="submit" disabled={!searchTerms(text).length}>
          Search
        </button>
      </form>
      <ul className="icore-list icore-know-origins" aria-label="Knowledge sources">
        {(["organization", "device", "library"] as const).map((o) => (
          <OriginState key={o} origin={o} load={loads[o]} count={count(o)} />
        ))}
      </ul>
      {asked && !hits.length && loads.organization.kind !== "loading" && <p className="icore-exec-meta">Nothing in Atlas matches "{asked}".</p>}
      {hits.slice(0, 8).map((h) => (
        <Hit key={h.key} h={h} byKey={byKey} />
      ))}
      {hits.length > 8 && <p className="icore-exec-meta">{hits.length - 8} more. Narrow the search to see them.</p>}
    </section>
  );
}
