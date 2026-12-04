import { useEffect, useMemo, useState } from "react";
import { NINA_AGENT_ID } from "../nina/knowledge";
import { ninaDashboard, type DashRow, type Freshness } from "../nina/dashboard";
import { propertyByDomain } from "../properties/registry";
import { usePropertyData } from "../properties/state";
import { repoData } from "../lib/derive";
import { relative } from "../lib/time";
import { useAtlas } from "../state";
import { ExternalLink } from "./bits";

// Nina's dashboard, inside her Overview (no new tab). Each row names its source, its age and whether it
// is live, stale, a draft or not set up; the rows come from src/nina/dashboard.ts.

const FRESHNESS: Record<Freshness, { label: string; color: string }> = {
  live: { label: "Live", color: "var(--good)" },
  stale: { label: "Stale", color: "var(--warn)" },
  draft: { label: "Draft", color: "var(--gold-deep)" },
  off: { label: "Not measured", color: "var(--unknown)" },
};
const TONE = { good: "var(--good)", warn: "var(--warn)", bad: "var(--bad)" } as const;

function Row({ r }: { r: DashRow }) {
  const f = FRESHNESS[r.freshness];
  return (
    <>
      <dt>{r.label}</dt>
      <dd>
        <div style={r.tone ? { color: TONE[r.tone] } : undefined}>{r.url ? <ExternalLink href={r.url}>{r.value}</ExternalLink> : r.value}</div>
        <div className="muted small">
          <span style={{ color: f.color, fontWeight: 600 }}>{f.label}</span> · {r.source}
          {r.at ? ` · ${relative(r.at)}` : ""}
        </div>
      </dd>
    </>
  );
}

export function NinaDashboard({ agentId }: { agentId: string }) {
  const property = propertyByDomain("khaneilcampbell.com");
  const data = usePropertyData(property?.id ?? "");
  const { catalog, repos } = useAtlas();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const sections = useMemo(
    () => (property && data ? ninaDashboard({ property, site: data.site, deploys: data.deploys, agents: catalog.agents, snapshot: repoData(repos[property.repository]), now }) : []),
    [property, data, catalog.agents, repos, now],
  );
  if (agentId !== NINA_AGENT_ID || !sections.length) return null;
  return (
    <div aria-label="Nina's website dashboard">
      {sections.map((s) => (
        <div key={s.title}>
          <div className="section-title">{s.title}</div>
          <dl className="kv">
            {s.rows.map((r) => (
              <Row key={r.label} r={r} />
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
