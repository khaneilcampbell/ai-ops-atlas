// Grace's career opportunity research on the shared tool loop (ATLAS-FACTORY-002 pilot, Khaneil 2026-12-26).
// Grace picks her own read-only tools (research.public_sources: job boards, postings, approved portfolio
// pages) instead of receiving the EVAL-002 runner's fixed 12-block context. Atlas checks the package she
// submits against the observations Atlas itself collected, then builds the deliverable with source evidence.
//
// Offline only: no route calls this yet. A live run needs Khaneil's authorization (a decider that calls the
// free Gemini gateway, and the site's fetch as the fetcher).

import { publicSourceTools, type Fetcher, type Listing, type Requirements } from "../intelligence/publicSources";
import { runToolLoop, type Decider, type LoopResult, type Observation } from "../intelligence/toolLoop";

export const GRACE = "career-studio-lead";
/** Khaneil's public portfolio: the professional profile information Grace is authorized to compare against. */
export const PROFILE_DOMAINS = ["khaneilcampbell.com"] as const;
export const PROFILE_PAGES = ["https://khaneilcampbell.com/", "https://khaneilcampbell.com/about.html", "https://khaneilcampbell.com/projects.html"] as const;

export const OBJECTIVE =
  "Find the best open AI Solutions Engineering or AI engineering roles for Khaneil, read their real requirements, compare them with his public portfolio, and submit a career recommendation package. " +
  "Answer with action final when you have read the postings you rank and at least one portfolio page. answer: { summary, opportunities: [{ listing (L id), fit (strong|partial|stretch), matches: [{ requirement (R/P/U id), evidence (portfolio observation ids), point }], gaps: [{ requirement, point }], action }], recommendation, next_steps (exactly 3), approval }. " +
  "At most 5 opportunities, best first. A match must cite a portfolio page you read; never claim a qualification the portfolio doesn't show. A listing flagged advanced_degree or new_grad_track is never a strong fit. approval must say Khaneil applies himself: Atlas never applies, sends or contacts anyone.";

export interface PackageMatch { requirement: string; kind: "required" | "preferred" | "unlabeled"; text: string; point: string; evidence: { observation: string; source: string }[] }
export interface PackageGap { requirement: string; kind: "required" | "preferred" | "unlabeled"; text: string; point: string }
export interface Opportunity {
  rank: number;
  listing: Pick<Listing, "id" | "title" | "company" | "location" | "url" | "updated" | "source">;
  fit: "strong" | "partial" | "stretch";
  flags: string[];
  matches: PackageMatch[];
  gaps: PackageGap[];
  action: string;
  /** The read_posting observation the requirements came from. */
  observation: string;
}
export interface RecommendationPackage {
  schema: "atlas-career-package@1";
  agentId: typeof GRACE;
  summary: string;
  opportunities: Opportunity[];
  recommendation: string;
  nextSteps: string[];
  approval: string;
  /** Every observation behind the package, with its sources. */
  evidence: { id: string; tool: string; sources: string[] }[];
}

const FITS = ["strong", "partial", "stretch"] as const;
const CONTACT = /@|\(\d{3}\)|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/;
const ACTED = /\b(i|we|atlas|grace) (have )?(applied|submitted|sent|emailed|messaged|contacted)\b/i;
const s = (v: unknown, n = 600) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

interface Posting { obs: Observation; listing: Listing; requirements: Requirements }

function postingsOf(observations: readonly Observation[]): Map<string, Posting> {
  const out = new Map<string, Posting>();
  for (const o of observations) {
    if (o.tool !== "read_posting" || !o.ok) continue;
    const d = o.data as { listing: Listing; requirements: Requirements };
    out.set(d.listing.id, { obs: o, listing: d.listing, requirements: d.requirements });
  }
  return out;
}

function requirementOf(p: Posting, id: string): { kind: PackageMatch["kind"]; text: string } | null {
  const m = /^([RPU])(\d{1,2})$/.exec(id);
  if (!m) return null;
  const list = m[1] === "R" ? p.requirements.required : m[1] === "P" ? p.requirements.preferred : p.requirements.unlabeled;
  const text = list[Number(m[2]) - 1];
  return text ? { kind: m[1] === "R" ? "required" : m[1] === "P" ? "preferred" : "unlabeled", text } : null;
}

/** Atlas's checks on Grace's answer. Every claim must trace to an observation Atlas collected. */
export function checkPackage(answer: unknown, observations: readonly Observation[]): { ok: true; answer: RecommendationPackage } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  const a = (answer ?? {}) as Record<string, unknown>;
  const postings = postingsOf(observations);
  const profile = new Map(observations.filter((o) => o.tool === "read_page" && o.ok).map((o) => [o.id, o]));
  if (!profile.size) problems.push("No portfolio page was read, so nothing was compared with Khaneil's profile.");
  const ops = Array.isArray(a.opportunities) ? a.opportunities : [];
  if (!ops.length || ops.length > 5) problems.push("Give 1 to 5 opportunities.");
  const opportunities: Opportunity[] = [];
  const seen = new Set<string>();
  ops.slice(0, 5).forEach((raw, i) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    const n = i + 1;
    const p = postings.get(String(o.listing));
    if (!p) { problems.push(`Opportunity ${n} names ${String(o.listing)}, which wasn't read with read_posting.`); return; }
    if (seen.has(p.listing.id)) problems.push(`Opportunity ${n} repeats ${p.listing.id}.`);
    seen.add(p.listing.id);
    const fit = FITS.includes(o.fit as never) ? (o.fit as Opportunity["fit"]) : null;
    if (!fit) problems.push(`Opportunity ${n} has no fit (strong, partial or stretch).`);
    const gated = p.requirements.flags.filter((f) => f === "advanced_degree" || f === "new_grad_track");
    if (fit === "strong" && gated.length) problems.push(`Opportunity ${n} (${p.listing.id}) is flagged ${gated.join(", ")}, so it can't be a strong fit.`);
    const matches: PackageMatch[] = [];
    for (const [j, mraw] of (Array.isArray(o.matches) ? o.matches : []).entries()) {
      const m = (mraw ?? {}) as Record<string, unknown>;
      const req = requirementOf(p, String(m.requirement));
      if (!req) { problems.push(`Opportunity ${n} match ${j + 1} cites ${String(m.requirement)}, which isn't in ${p.listing.id}.`); continue; }
      const ev = (Array.isArray(m.evidence) ? m.evidence.map(String) : []);
      const good = ev.filter((id) => profile.has(id));
      if (!good.length) problems.push(`Opportunity ${n} match ${j + 1} cites no portfolio page Atlas read.`);
      for (const id of ev.filter((x) => !profile.has(x))) problems.push(`Opportunity ${n} match ${j + 1} cites ${id}, which isn't a portfolio page Atlas read.`);
      matches.push({ requirement: String(m.requirement), ...req, point: s(m.point, 300), evidence: good.map((id) => ({ observation: id, source: profile.get(id)!.sources[0] })) });
    }
    const gaps: PackageGap[] = [];
    for (const [j, graw] of (Array.isArray(o.gaps) ? o.gaps : []).entries()) {
      const g = (graw ?? {}) as Record<string, unknown>;
      const req = requirementOf(p, String(g.requirement));
      if (!req) { problems.push(`Opportunity ${n} gap ${j + 1} cites ${String(g.requirement)}, which isn't in ${p.listing.id}.`); continue; }
      gaps.push({ requirement: String(g.requirement), ...req, point: s(g.point, 300) });
    }
    if (!matches.length) problems.push(`Opportunity ${n} shows no requirement the portfolio meets.`);
    if (!gaps.length && fit !== "strong") problems.push(`Opportunity ${n} is ${fit ?? "unrated"} but names no gap.`);
    const { content: _c, ...listing } = p.listing;
    void _c;
    opportunities.push({ rank: n, listing, fit: fit ?? "stretch", flags: p.requirements.flags, matches, gaps, action: s(o.action, 300), observation: p.obs.id });
  });
  const next = Array.isArray(a.next_steps) ? a.next_steps.map((x) => s(x, 300)).filter(Boolean) : [];
  if (next.length !== 3) problems.push("next_steps must be exactly 3.");
  const approval = s(a.approval, 200);
  if (!/khaneil/i.test(approval) || !/appl/i.test(approval)) problems.push("approval must say Khaneil applies himself.");
  const text = JSON.stringify(answer ?? "");
  if (CONTACT.test(text)) problems.push("The answer contains contact details.");
  if (ACTED.test(text)) problems.push("The answer claims something was applied for, sent or contacted.");
  if (!s(a.summary) || !s(a.recommendation)) problems.push("summary and recommendation are required.");
  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    answer: {
      schema: "atlas-career-package@1",
      agentId: GRACE,
      summary: s(a.summary),
      opportunities,
      recommendation: s(a.recommendation, 1200),
      nextSteps: next,
      approval,
      evidence: observations.map((o) => ({ id: o.id, tool: o.tool, sources: o.sources })),
    },
  };
}

export interface ResearchRun {
  agentId: string;
  fetcher: Fetcher;
  decide: Decider;
  maxSteps?: number;
}

/** Runs the research. Grace by default; any agent holding research.public_sources can run the same toolkit. */
export function researchOpportunities(r: ResearchRun): Promise<LoopResult<RecommendationPackage>> {
  return runToolLoop({
    agentId: r.agentId,
    objective: OBJECTIVE,
    tools: publicSourceTools({ fetcher: r.fetcher, pageDomains: PROFILE_DOMAINS }),
    decide: r.decide,
    evaluate: checkPackage,
    maxSteps: r.maxSteps ?? 10,
    required: ["job_boards", "read_posting", "read_page"],
  });
}

const KIND = { required: "required", preferred: "preferred", unlabeled: "listed, not marked required or preferred" } as const;

/** The deliverable as Markdown, every claim with its source link. */
export function packageMarkdown(p: RecommendationPackage, day: string): string {
  const L = [`# Career recommendation package`, "", `Grace Mwangi · ${day} · ${p.opportunities.length} opportunities from public job boards, compared with Khaneil's public portfolio. Atlas checked every requirement against the posting it came from and every match against a portfolio page it read.`, "", `**${p.summary}**`, "", "## Recommendation", "", p.recommendation, "", "## This week", ""];
  p.nextSteps.forEach((x, i) => L.push(`${i + 1}. ${x}`));
  for (const o of p.opportunities) {
    L.push("", `## ${o.rank}. ${o.listing.title}, ${o.listing.company} (${o.fit} fit)`, "", `[Listing](${o.listing.url}) · ${o.listing.location} · updated ${o.listing.updated}${o.flags.length ? ` · flags: ${o.flags.join(", ")}` : ""}`, "");
    for (const m of o.matches) L.push(`- Meets ${m.requirement} (${KIND[m.kind]}): ${m.point} _Requirement: "${m.text}". Evidence: ${m.evidence.map((e) => `[${e.observation}](${e.source})`).join(", ")}_`);
    for (const g of o.gaps) L.push(`- Gap ${g.requirement} (${KIND[g.kind]}): ${g.point} _Requirement: "${g.text}"_`);
    L.push(`- Next: ${o.action}`);
  }
  L.push("", "## Sources", "");
  for (const e of p.evidence) L.push(`- ${e.id} ${e.tool}: ${e.sources.join(", ")}`);
  L.push("", `_${p.approval}_`);
  return L.join("\n");
}
