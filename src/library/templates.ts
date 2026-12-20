// Report templates for the Artifact Publishing Contract (docs/artifact-publishing-contract.md).
// A producer names one in `template`; the Library then checks the file has the sections a reader
// expects and says which are missing (a warning, never a refusal). Section names are matched loosely
// against headings in Markdown, structured text (.rpt/.txt) and top-level JSON keys.

import { detectSections } from "./viewers";

export interface ReportTemplate {
  id: string;
  name: string;
  /** Who reads it and what it's for. */
  purpose: string;
  /** Each section: a label and the words a heading or JSON key may use for it. */
  sections: { label: string; match: RegExp }[];
}

const S = (label: string, match: RegExp) => ({ label, match });
const SUMMARY = S("Executive summary", /executive summary|summary|overview|headline|tl;?dr/i);
const RECS = S("Recommendations", /recommendation|next steps?|action plan|actions?\b/i);

export const REPORT_TEMPLATES: ReportTemplate[] = [
  {
    id: "system-health",
    name: "System Health Report",
    purpose: "What ran, what failed, what was fixed and what Khaneil should do next.",
    sections: [SUMMARY, S("Checks", /checks?|results?|status/i), S("Issues", /issues?|findings?|failures?|problems?/i), S("Fixes applied", /fix(es)?|applied|remediation|changes?/i), RECS],
  },
  {
    id: "business-intelligence",
    name: "Business Intelligence Report",
    purpose: "Commerce and market findings with the evidence and the decision they support.",
    sections: [SUMMARY, S("Key metrics", /metrics?|kpis?|numbers|revenue|sales/i), S("Findings", /findings?|insights?|analysis|opportunit/i), S("Risks", /risks?|concerns?|watch/i), RECS],
  },
  {
    id: "website-operations",
    name: "Website Operations Report",
    purpose: "Availability, performance, SEO and accessibility of the website, with fixes.",
    sections: [SUMMARY, S("Availability", /availability|uptime|reliability/i), S("Performance", /performance|speed|lighthouse|core web vitals/i), S("SEO and accessibility", /seo|accessibility|a11y/i), RECS],
  },
  {
    id: "workflow-execution",
    name: "Workflow Execution Report",
    purpose: "One run of an automation: inputs, steps, outputs and errors.",
    sections: [SUMMARY, S("Run", /run|execution|trigger/i), S("Steps", /steps?|nodes?|stages?/i), S("Outputs", /outputs?|deliverables?|files?/i), S("Errors", /errors?|failures?|warnings?/i)],
  },
  {
    // Every agent's Intelligence Report data file (ops/self-reports/engine.cjs agentData), Khaneil 2026-12-15.
    id: "agent-intelligence",
    name: "Agent Intelligence Report",
    purpose: "One agent's verified work, the goals and missions it served, its risks and the next actions, from the Atlas Data Intelligence Center.",
    sections: [
      SUMMARY,
      S("Strategic alignment", /alignment|strategic|goals?|missions?/i),
      S("Role indicators", /kpis?|indicators?|performance/i),
      S("Accomplishments", /accomplishments?|deliverables?|contributions?/i),
      S("Impact", /impact|outcomes?|value/i),
      S("Knowledge", /knowledge|competenc|lessons?|memory/i),
      S("Collaboration", /collaboration|organization|team/i),
      S("Risks", /risks?|blockers?|opportunit/i),
      RECS,
      S("Evidence", /evidence|provenance|sources?/i),
    ],
  },
];

export const templateById = (id: string | null | undefined) => REPORT_TEMPLATES.find((t) => t.id === id) ?? null;

/** Headings (or top-level JSON keys) found in a file's text. */
export function headingsOf(text: string): string[] {
  const t = text.trimStart();
  if (t.startsWith("{")) {
    try {
      const v = JSON.parse(text) as unknown;
      if (v && typeof v === "object" && !Array.isArray(v)) return Object.keys(v).map((k) => k.replace(/[_-]+/g, " "));
    } catch {
      // not JSON: fall through to text headings
    }
  }
  const md = [...text.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => m[1]);
  return [...md, ...detectSections(text).map((s) => s.title)];
}

/** The template's sections a file doesn't have. Empty when every section is present. */
export function missingSections(text: string, template: ReportTemplate): string[] {
  const heads = headingsOf(text);
  return template.sections.filter((s) => !heads.some((h) => s.match.test(h))).map((s) => s.label);
}
