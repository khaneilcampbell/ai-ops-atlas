// Project Digital Authority (Khaneil's brief, Phase 4): the permanent initiative behind LS-007,
// "Strengthen the professional brand at khaneilcampbell.com", which Nina (site-builder) already owns in
// the Life Strategy Center. Nothing new is stored: these are draft rows for the shared goal table
// (atlas.goals via src/strategy), all "proposed" until Khaneil confirms them and sets their targets.
// Progress comes only from verified measurements (src/strategy/goals.ts), never from a model.
//
// The backlog ranking is plain arithmetic over the seven factors in the brief, so the same inputs always
// give the same order and Khaneil can see why an item ranks where it does.

import type { StrategySeed } from "../strategy/seeds";
import type { MetricUnit, ProgressMethod, StrategyPriority } from "../strategy/types";
import { NINA_AGENT_ID } from "./knowledge";

export const PDA_PARENT = "LS-007";
export const PDA_CODE = "PDA-001";

const base = (): Omit<StrategySeed, "code" | "level" | "parent" | "title" | "description" | "successCriteria" | "priority" | "metricUnit" | "targetValue" | "progressMethod" | "note"> => ({
  id: null,
  domain: "career",
  status: "proposed",
  targetDate: null,
  ownerConfirmedAt: null,
  archivedAt: null,
  updatedAt: null,
  approvalRequired: true,
  budgetLimitUsd: null,
  baselineValue: null,
  dependsOn: [],
  linkedObjectiveIds: [],
  ownerAgentId: NINA_AGENT_ID,
  sensitivity: "standard",
});

const SET_BY_YOU = "Target left blank for you to set when you confirm it.";

const measure = (code: string, title: string, description: string, successCriteria: string, metricUnit: MetricUnit | null, targetValue: number | null, priority: StrategyPriority, note: string | null, progressMethod: ProgressMethod = "verified_measurement"): StrategySeed => ({
  ...base(),
  code,
  level: "initiative",
  parent: PDA_CODE,
  title: `Digital Authority · ${title}`,
  description,
  successCriteria,
  priority,
  metricUnit,
  targetValue,
  progressMethod,
  note,
});

/** The initiative and its eight measurable objectives (the brief's list), as draft goal rows. */
export const DIGITAL_AUTHORITY: readonly StrategySeed[] = [
  {
    ...base(),
    code: PDA_CODE,
    level: "quarterly",
    parent: PDA_PARENT,
    title: "Project Digital Authority",
    description: "Make khaneilcampbell.com a credible, continuously improving engineering portfolio, run by Nina through Observe, Analyze, Strategize, Execute, Validate, Learn.",
    successCriteria: "The objectives below that Khaneil confirms are met, each on a verified measurement.",
    priority: "high",
    metricUnit: null,
    targetValue: null,
    progressMethod: "milestones",
    note: "Permanent: Khaneil reviews it each quarter rather than closing it.",
  },
  measure("PDA-002", "Website reliability", "Share of 30-minute checks where the site and every sitemap page answered (NINA-001).", "Monthly availability at or above the target.", "percent", 99.9, "high", "99.9% proposed from the GitHub Pages track record; you can change it."),
  measure("PDA-003", "Engineering quality", "Share of the site's required checks green on main: site audit, security, SEO, links, Lighthouse accessibility 100, CodeQL, workflow lint.", "Every required check green on main for the month.", "percent", 100, "high", null),
  measure("PDA-004", "Portfolio completeness", "Case studies published with problem, role, tools, verified results and evidence links, each approved by Khaneil.", "The number of approved case studies reaches the target.", "count", null, "medium", SET_BY_YOU),
  measure("PDA-005", "Search discoverability", "Pages indexed and search impressions from Google Search Console. Unavailable until Search Console is connected; never estimated.", "Indexed pages and impressions at or above the target.", "count", null, "medium", "Needs Search Console connected. Target left blank for you to set."),
  measure("PDA-006", "Professional credibility", "Consistency findings closed across the site, GitHub profile and résumé (NINA-009), counted from Khaneil-approved changes.", "Open consistency findings at or below the target.", "count", null, "medium", SET_BY_YOU),
  measure("PDA-007", "Recruiter engagement", "Recruiter contacts Khaneil records as coming from the site. No visitor analytics by Khaneil's decision (2026-12-04), so this is owner-reported only.", "Recorded recruiter contacts at or above the target.", "count", null, "medium", "No analytics on the site by your decision; you record these. Target left blank for you to set."),
  measure("PDA-008", "Qualified professional inquiries", "Inquiries through the contact page that Khaneil marks qualified.", "Qualified inquiries at or above the target.", "count", null, "medium", SET_BY_YOU),
  measure("PDA-009", "Career opportunity alignment", "Share of the requirements in Khaneil's target AI Solutions Engineer roles that the site shows evidence for (NINA-005, with Grace).", "Evidence coverage at or above the target.", "percent", null, "high", SET_BY_YOU),
];

// ---------------------------------------------------------------- backlog ranking

/** Each factor scored 1 (low) to 5 (high). Effort, risk, dependencies and cost count against an item. */
export interface InitiativeScores {
  relevance: number;
  impact: number;
  evidence: number;
  effort: number;
  risk: number;
  dependencies: number;
  cost: number;
}

export const RANK_WEIGHTS: Readonly<InitiativeScores> = { relevance: 3, impact: 3, evidence: 2, effort: 1, risk: 2, dependencies: 1, cost: 1 };

/** 0 to 100. Higher is better: value factors add, burden factors subtract. Out-of-range scores are clamped. */
export function rankScore(s: InitiativeScores): number {
  const c = (v: number) => Math.min(5, Math.max(1, Math.round(v)));
  const w = RANK_WEIGHTS;
  const good = w.relevance * c(s.relevance) + w.impact * c(s.impact) + w.evidence * c(s.evidence);
  const bad = w.effort * c(s.effort) + w.risk * c(s.risk) + w.dependencies * c(s.dependencies) + w.cost * c(s.cost);
  const best = (w.relevance + w.impact + w.evidence) * 5 - (w.effort + w.risk + w.dependencies + w.cost) * 1;
  const worst = (w.relevance + w.impact + w.evidence) * 1 - (w.effort + w.risk + w.dependencies + w.cost) * 5;
  return Math.round(((good - bad - worst) / (best - worst)) * 100);
}

export interface BacklogItem {
  id: string;
  title: string;
  objective: string;
  /** Where the finding came from, so the item can be checked. */
  evidence: string;
  scores: InitiativeScores;
  /** What Khaneil must do or approve, if anything. */
  needsKhaneil: string | null;
}

/** The first backlog, from findings verified in the Phase 0 audit (docs/nina/phase-0-audit.md). */
export const PHASE0_BACKLOG: readonly BacklogItem[] = [
  { id: "pda-b1", title: "Publish the Website Reliability Monitor", objective: "PDA-002", evidence: "n8n draft TabixgdIOwQocr2R; no site monitoring today", scores: { relevance: 5, impact: 5, evidence: 5, effort: 1, risk: 1, dependencies: 2, cost: 1 }, needsKhaneil: "Merge Atlas PR #628, then publish the workflow in n8n" },
  { id: "pda-b2", title: "Add the SEO audit to the site's checks", objective: "PDA-003", evidence: "khaneilcampbell.com PR #52; 0 failures on main", scores: { relevance: 4, impact: 3, evidence: 5, effort: 1, risk: 1, dependencies: 1, cost: 1 }, needsKhaneil: "Merge website PR #52" },
  { id: "pda-b3", title: "Connect Google Search Console", objective: "PDA-005", evidence: "No search data source; analytics declined by design", scores: { relevance: 4, impact: 4, evidence: 4, effort: 2, risk: 1, dependencies: 1, cost: 1 }, needsKhaneil: "Verify the domain in Search Console and share read access" },
  { id: "pda-b4", title: "Shorten the SOC automation lab description to 160 characters", objective: "PDA-003", evidence: "seo_audit.py warning: 161 characters", scores: { relevance: 2, impact: 1, evidence: 5, effort: 1, risk: 1, dependencies: 1, cost: 1 }, needsKhaneil: "Approve the new wording" },
  { id: "pda-b5", title: "Close or refresh the October copy-alignment pull request #7", objective: "PDA-006", evidence: "Open since October, older than #47", scores: { relevance: 3, impact: 2, evidence: 4, effort: 2, risk: 1, dependencies: 1, cost: 1 }, needsKhaneil: "Decide whether its claims still apply" },
  { id: "pda-b6", title: "Write a case study for AI Ops Atlas", objective: "PDA-004", evidence: "Projects page lists the commerce pipeline and SOC lab, not Atlas", scores: { relevance: 5, impact: 5, evidence: 3, effort: 4, risk: 2, dependencies: 2, cost: 2 }, needsKhaneil: "Approve the draft before it is published; private details stay out" },
];

/** The backlog best first; ties keep their listed order. */
export const rankedBacklog = (items: readonly BacklogItem[] = PHASE0_BACKLOG) =>
  items.map((item, i) => ({ item, i, score: rankScore(item.scores) })).sort((a, b) => b.score - a.score || a.i - b.i).map(({ item, score }) => ({ ...item, score }));
