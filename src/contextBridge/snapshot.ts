// Builds the repository snapshot the bridge answers from: the catalog, the changelog, the
// architecture and feature docs, the engineering audit and the app's sections. Plain text in,
// plain data out, so the same code runs in a test, the export script and the Pages endpoint.
// Live facts (n8n runs, goals, memory) are added only by a caller that read them from production.

import { workforceClass, workforceCounts } from "../catalog/essentialRoles";
import { buildCatalog } from "../catalog/parse";
import type { AgentFact, ChangeFact, ContextSnapshot, FeatureFact, GapFact, LiveFacts, SourceOfTruthFact, SourceRef, UiSectionFact, WorkflowFact } from "./types";

export interface RepoTexts {
  /** catalog/*.yaml by file name. */
  catalog: Record<string, string>;
  /** CHANGELOG.md and the changelog.d fragments. */
  changelog: string;
  fragments: string[];
  architecture: string;
  features: string;
  audit: string;
  sections: UiSectionFact[];
  commit?: string | null;
}

const ENTRY = /^-\s+(\d{4}-\d{2}-\d{2})\s*·\s*(.+)$/;
const PR = /\(#(\d+)\)\s*$/;

export function parseChanges(texts: string[]): ChangeFact[] {
  const out: ChangeFact[] = [];
  const seen = new Set<string>();
  for (const t of texts)
    for (const line of t.split("\n")) {
      const m = ENTRY.exec(line.trim());
      if (!m || seen.has(line.trim())) continue;
      seen.add(line.trim());
      const pr = PR.exec(m[2]);
      out.push({ date: m[1], text: m[2].replace(PR, "").trim(), pr: pr ? Number(pr[1]) : null });
    }
  return out.sort((a, b) => b.date.localeCompare(a.date) || (b.pr ?? 0) - (a.pr ?? 0));
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim().replace(/`/g, ""));
const isRule = (line: string) => /^\|\s*-{3}/.test(line.trim());

/** Rows of the markdown tables under each `## ` heading, keyed by heading. */
function tables(md: string): { heading: string; rows: string[][] }[] {
  const out: { heading: string; rows: string[][] }[] = [];
  let heading = "";
  let header = false;
  for (const line of md.split("\n")) {
    if (line.startsWith("## ")) {
      heading = line.replace(/^##\s+(\d+\.\s*)?/, "").trim();
      header = false;
      continue;
    }
    if (!line.trim().startsWith("|")) {
      header = false;
      continue;
    }
    if (isRule(line)) {
      header = true;
      continue;
    }
    if (!header) continue; // the header row itself
    let t = out.find((x) => x.heading === heading);
    if (!t) out.push((t = { heading, rows: [] }));
    t.rows.push(cells(line));
  }
  return out;
}

export function parseFeatures(md: string): FeatureFact[] {
  return tables(md).flatMap((t) =>
    t.rows.filter((r) => r.length >= 5).map(([capability, ui, logic, state, records]) => ({ area: t.heading, capability, ui, logic, state, records })),
  );
}

export function parseSourcesOfTruth(md: string): SourceOfTruthFact[] {
  const t = tables(md).find((x) => /source of truth/i.test(x.heading));
  return (t?.rows ?? []).filter((r) => r.length >= 3).map(([thing, source, readThrough]) => ({ thing, source, readThrough }));
}

export function parseLayers(md: string): string[] {
  const t = tables(md).find((x) => /layers/i.test(x.heading));
  return (t?.rows ?? []).map((r) => `${r[0]}: ${r[2] ?? ""} (folders ${r[1] ?? ""}; may import ${r[3] ?? ""})`);
}

export function parseAuditFindings(md: string): GapFact[] {
  const out: GapFact[] = [];
  let severity: GapFact["severity"] | null = null;
  const lines = md.split("\n");
  lines.forEach((line, i) => {
    const h = /^###\s+(High|Medium|Low)\b/i.exec(line);
    if (h) severity = h[1].toLowerCase() as GapFact["severity"];
    else if (/^#{1,3}\s/.test(line)) severity = null;
    const f = /^\*\*([HML]\d+)\.\s+(.+?)\*\*\s*$/.exec(line.trim());
    if (f && severity) {
      const detail = lines.slice(i + 1, i + 6).join(" ").split(/\s-\s(Affected|Remedy):/)[0].trim();
      out.push({ id: `audit-${f[1]}`, severity, title: f[2], detail, source: "docs/ENGINEERING_AUDIT.md" });
    }
  });
  return out;
}

const isN8n = (l: { label: string; url: string }) => /n8n/i.test(l.label) || /\.n8n\.cloud\//.test(l.url);

export function buildSnapshot(texts: RepoTexts, live: LiveFacts = {}, liveSources: SourceRef[] = [], now = new Date()): ContextSnapshot {
  const readAt = now.toISOString();
  const { catalog, issues } = buildCatalog(texts.catalog);
  const agents: AgentFact[] = catalog.agents.map((a) => ({
    id: a.id,
    name: a.name,
    classification: workforceClass(a),
    registryType: a.registry?.classification?.type ?? null,
    project: a.projectId,
    purpose: a.purpose,
    status: a.status,
    trigger: a.trigger ?? null,
    lastRun: a.lastRun,
    model: a.model ?? null,
    runtime: a.runtime ?? null,
    ownedBy: a.ownedBy ?? null,
    capabilities: a.capabilities ?? [],
    permissions: a.permissions ?? [],
    history: a.history.slice(0, 10),
    workflows: a.links.filter(isN8n),
  }));
  const workflows: WorkflowFact[] = agents.flatMap((a) =>
    a.workflows.map((w) => ({ id: /workflow\/([A-Za-z0-9]+)/.exec(w.url)?.[1] ?? w.url, label: w.label, url: w.url, agentId: a.id, agentStatus: a.status, trigger: a.trigger })),
  );
  const gaps: GapFact[] = [
    ...parseAuditFindings(texts.audit),
    ...issues.map((iss, i) => ({ id: `catalog-${i + 1}`, severity: "medium" as const, title: `Catalog problem in ${iss.file}`, detail: iss.message, source: `catalog/${iss.file}` })),
    ...agents
      .filter((a) => a.status === "attention")
      .map((a) => ({ id: `agent-${a.id}`, severity: "high" as const, title: `${a.name} needs attention`, detail: a.trigger ?? a.purpose, source: "catalog status" })),
  ];
  const repo = (id: string, label: string, ref: string): SourceRef => ({ id, label, ref, verification: "repository", readAt, sourceType: "repository", freshnessClass: "repository" });
  return {
    generatedAt: readAt,
    commit: texts.commit ?? null,
    projects: catalog.projects.map((p) => ({ id: p.id, name: p.name, status: p.status, summary: p.summary, district: p.district ?? null, agents: p.agentIds.length })),
    agents,
    workforce: workforceCounts(catalog.agents),
    workflows,
    changes: parseChanges([...texts.fragments, texts.changelog]),
    features: parseFeatures(texts.features),
    sourcesOfTruth: parseSourcesOfTruth(texts.architecture),
    layers: parseLayers(texts.architecture),
    gaps,
    ui: texts.sections,
    live,
    sources: [
      repo("catalog", "Agent and project catalog", "catalog/*.yaml"),
      repo("changelog", "Changelog", "CHANGELOG.md + changelog.d/"),
      repo("architecture", "Architecture", "docs/ARCHITECTURE.md"),
      repo("features", "Feature inventory", "docs/FEATURE_INVENTORY.md"),
      repo("audit", "Engineering audit", "docs/ENGINEERING_AUDIT.md"),
      repo("sections", "App sections", "src/lib/sections.ts"),
      repo("marketing", "Marketing campaigns", "src/growth/marketing/campaigns.ts"),
      ...liveSources,
    ],
  };
}
