// Smart collections: saved queries over metadata, never copies of files. An output can sit in any
// number of collections; each is a rule over fields the Library already returns (category, agent,
// workflow, title, output key). The nine built-in collections live here; Khaneil's own are saved
// filters on this device (src/library/prefs.ts) until migration 0002's library_collections exists.

import type { ArtifactCategory } from "./taxonomy";
import type { ListQuery, OutputVersion } from "./model";

export interface CollectionMatchInput {
  title: string;
  agent: string;
  workflow: string | null;
  category?: ArtifactCategory;
  outputKey?: string | null;
}

export interface SmartCollection {
  id: string;
  name: string;
  description: string;
  match: (v: CollectionMatchInput) => boolean;
}

const words = (v: CollectionMatchInput) => [v.title, v.workflow ?? "", v.outputKey ?? ""].join(" ").toLowerCase().replace(/[_:.-]+/g, " ");
const has = (re: RegExp) => (v: CollectionMatchInput) => re.test(words(v));
const agentIn = (...ids: string[]) => (v: CollectionMatchInput) => ids.includes(v.agent);
const any = (...fs: ((v: CollectionMatchInput) => boolean)[]) => (v: CollectionMatchInput) => fs.some((f) => f(v));

/** Agent ids are the catalog's (catalog/*.yaml). Rules are deliberately broad: a collection is a lens, not a filing cabinet. */
export const SMART_COLLECTIONS: SmartCollection[] = [
  { id: "system-health", name: "Atlas System Health", description: "Infrastructure reports, reliability findings and remediation.", match: any(has(/\b(system health|health check|reliability|remediation|fixes|uptime|incident)\b/), agentIn("atlas-health-monitor")) },
  { id: "benjaire-business", name: "Benjaire Business Intelligence", description: "Commerce research, product opportunities, pricing and operations.", match: any(has(/\b(benjaire|product|commerce|shop|price|pricing|opportunit)/), agentIn("benjaire-product-lab", "benjaire-shop-manager", "benjaire-ops-monitor", "benjaire-inquiry-manager", "commerce-operations-manager", "market-research")) },
  { id: "website-ops", name: "Website Operations", description: "Website reliability, SEO, accessibility, performance and deployment.", match: any(has(/\b(website|seo|accessibility|lighthouse|deploy|khaneilcampbell com|portfolio sync|brand consistency)\b/), agentIn("site-builder")) },
  { id: "security", name: "Security Intelligence", description: "Detections, vulnerability findings and incident reports.", match: any(has(/\b(security|detection|vulnerab|incident|alert|cve)/), agentIn("soc-detection-lead")) },
  { id: "career", name: "Career & Portfolio", description: "Professional development, portfolio, job research and career planning.", match: any(has(/\b(career|portfolio|resume|job|interview|linkedin|github profile)\b/), agentIn("career-studio-lead", "github-profile-manager")) },
  { id: "financial", name: "Financial Intelligence", description: "Financial reports, expenses, market research and spend.", match: (v) => v.category === "financial" || has(/\b(finance|financial|expense|spend|budget|trade|invest|market)\b/)(v) || agentIn("trade-desk")(v) },
  { id: "engineering", name: "Engineering & Release", description: "Code reviews, architecture, deployment and release artifacts.", match: (v) => v.category === "engineering" || has(/\b(engineering|release|code review|architecture|deploy|ci|build)\b/)(v) || agentIn("atlas-engineering-review", "atlas-release-manager", "atlas-release-coordinator", "development-hub-lead", "repo-intelligence")(v) },
  { id: "research", name: "Research & Development", description: "Technical research, experiments and emerging technology.", match: (v) => v.category === "research" || has(/\b(research|experiment|discovery|prototype|top 10|ideas)\b/)(v) },
  { id: "executive", name: "Executive Briefings", description: "Consolidated intelligence and briefings from Atlas agents.", match: (v) => v.category === "intelligence" || has(/\b(executive|briefing|brief|self reports|weekly)\b/)(v) },
];

export const collectionById = (id: string) => SMART_COLLECTIONS.find((c) => c.id === id) ?? null;

export const inCollection = (id: string, v: Pick<OutputVersion, "title" | "agent" | "workflow" | "category">, outputKey?: string | null): boolean =>
  !!collectionById(id)?.match({ ...v, outputKey });

/** A custom collection: a name and a saved filter. */
export interface CustomCollection {
  id: string;
  name: string;
  query: Pick<ListQuery, "q" | "category" | "format" | "agent" | "project" | "approval">;
}
