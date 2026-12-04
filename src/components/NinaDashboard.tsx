import { useEffect, useMemo, useState } from "react";
import { NINA_AGENT_ID } from "../nina/knowledge";
import { STUDIO_STATIONS, WEBSITE_STUDIO } from "../nina/studio";
import { ninaDashboard, type DashRow, type DashSection, type Freshness } from "../nina/dashboard";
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

/** Nina's dashboard sections from live Atlas state, re-judged each minute. Shared with her studio in the office. */
export function useNinaSections(enabled = true): DashSection[] {
  const property = propertyByDomain("khaneilcampbell.com");
  const data = usePropertyData(property?.id ?? "");
  const { catalog, repos } = useAtlas();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [enabled]);
  return useMemo(
    () => (enabled && property && data ? ninaDashboard({ property, site: data.site, deploys: data.deploys, agents: catalog.agents, snapshot: repoData(repos[property.repository]), now }) : []),
    [enabled, property, data, catalog.agents, repos, now],
  );
}

export function NinaDashboard({ agentId }: { agentId: string }) {
  const sections = useNinaSections(agentId === NINA_AGENT_ID);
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

/** The studio named in the building panel, from the same list the office draws (src/nina/studio.ts). */
export function WebsiteStudioInside({ projectId }: { projectId: string }) {
  if (projectId !== WEBSITE_STUDIO.projectId) return null;
  return (
    <section aria-label={WEBSITE_STUDIO.name}>
      <div className="section-title">{WEBSITE_STUDIO.name}</div>
      <p className="muted small">Nina's floor inside this building, on the first free shared floor (Floor {WEBSITE_STUDIO.floors[0]} today). Each station shows a row of her dashboard; none has a control. Enter building to see it.</p>
      <ul>
        {STUDIO_STATIONS.map((s) => (
          <li key={s.id}>
            <strong>{s.label}</strong>: {s.capability}
          </li>
        ))}
      </ul>
    </section>
  );
}
