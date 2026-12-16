// Professions: what each kind of professional at Benjaire knows and how a competent one works
// (Enterprise Intelligence Framework, Layer 3 Professional Intelligence). One entry per occupation,
// shared by every agent who holds it (staff.ts), so knowledge is written once.
//
// This is guidance the agent receives at run time (brief.ts -> the mission envelope's
// professional_brief), not UI copy. It is not training: no model is retrained by it, and nothing
// here is "established knowledge" for Atlas memory. Sources are candidates until the Academy
// (#712) records a review; agents may cite them as where to look, never as facts already checked.

export type SourceLicense = "public-domain" | "cc-by" | "cc-by-sa" | "cc-by-nc-sa" | "reference-only";

export interface KnowledgeSource {
  title: string;
  publisher: string;
  url: string;
  /** reference-only: read and cite, never copy into memory. */
  license: SourceLicense;
  /** candidate until a person or the Academy reviews it. */
  status: "candidate" | "reviewed";
}

/** Academy curriculum disciplines (directive section 7). */
export const DISCIPLINES = [
  "business-administration",
  "corporate-strategy",
  "entrepreneurship",
  "economics",
  "accounting-finance",
  "marketing-consumer-behavior",
  "product-management",
  "e-commerce",
  "project-management",
  "software-engineering",
  "artificial-intelligence",
  "cybersecurity",
  "research-methodology",
  "data-analytics",
  "professional-communication",
  "operational-risk",
] as const;
export type Discipline = (typeof DISCIPLINES)[number];

export interface Profession {
  id: string;
  name: string;
  /** What this professional is accountable for, in one line. */
  description: string;
  /** Foundational concepts a competent practitioner uses without being told. */
  knowledge: string[];
  /** Named standards and methodologies they follow. */
  standards: string[];
  technicalSkills: string[];
  businessSkills: string[];
  /** How a competent professional approaches a task, in order. Sent with every assignment. */
  method: string[];
  /** Checks before a recommendation leaves their desk. */
  judgment: string[];
  disciplines: Discipline[];
  sources: KnowledgeSource[];
}

const SRC = {
  sba: { title: "Plan, launch and manage your business guides", publisher: "U.S. Small Business Administration", url: "https://www.sba.gov/business-guide", license: "public-domain", status: "candidate" },
  osAccounting: { title: "Principles of Accounting, Volume 1 and 2", publisher: "OpenStax", url: "https://openstax.org/details/books/principles-financial-accounting", license: "cc-by", status: "candidate" },
  osMarketing: { title: "Principles of Marketing", publisher: "OpenStax", url: "https://openstax.org/details/books/principles-marketing", license: "cc-by", status: "candidate" },
  osEconomics: { title: "Principles of Economics", publisher: "OpenStax", url: "https://openstax.org/details/books/principles-economics-3e", license: "cc-by", status: "candidate" },
  osEntrepreneurship: { title: "Entrepreneurship", publisher: "OpenStax", url: "https://openstax.org/details/books/entrepreneurship", license: "cc-by", status: "candidate" },
  osManagement: { title: "Principles of Management", publisher: "OpenStax", url: "https://openstax.org/details/books/principles-management", license: "cc-by", status: "candidate" },
  osStatistics: { title: "Introductory Business Statistics", publisher: "OpenStax", url: "https://openstax.org/details/books/introductory-business-statistics-2e", license: "cc-by", status: "candidate" },
  nistCsf: { title: "Cybersecurity Framework 2.0", publisher: "NIST", url: "https://www.nist.gov/cyberframework", license: "public-domain", status: "candidate" },
  nistAiRmf: { title: "AI Risk Management Framework 1.0", publisher: "NIST", url: "https://www.nist.gov/itl/ai-risk-management-framework", license: "public-domain", status: "candidate" },
  owaspTop10: { title: "OWASP Top 10 and Top 10 for LLM Applications", publisher: "OWASP Foundation", url: "https://owasp.org/www-project-top-ten/", license: "cc-by-sa", status: "candidate" },
  sre: { title: "Site Reliability Engineering", publisher: "Google (sre.google)", url: "https://sre.google/books/", license: "reference-only", status: "candidate" },
  stripeDocs: { title: "Stripe documentation: payments, refunds, disputes", publisher: "Stripe", url: "https://docs.stripe.com", license: "reference-only", status: "candidate" },
  etsyHandbook: { title: "Etsy Seller Handbook", publisher: "Etsy", url: "https://www.etsy.com/seller-handbook", license: "reference-only", status: "candidate" },
  ftcAds: { title: "Advertising and marketing basics", publisher: "U.S. Federal Trade Commission", url: "https://www.ftc.gov/business-guidance/advertising-marketing", license: "public-domain", status: "candidate" },
  anthropicDocs: { title: "Claude documentation: prompt engineering, tool use, evaluations", publisher: "Anthropic", url: "https://docs.claude.com", license: "reference-only", status: "candidate" },
} satisfies Record<string, KnowledgeSource>;

const EVIDENCE_RULE = "Label every statement as a verified fact (with its source), an estimate (with its basis), an assumption, or a recommendation";

export const PROFESSIONS: readonly Profession[] = [
  {
    id: "executive-strategist",
    name: "Executive strategist",
    description: "Turns company objectives into authorized missions, allocates scarce resources and advises the founder on decisions.",
    knowledge: ["Strategic planning and objective setting", "Resource allocation under a fixed budget", "Organizational dependencies and critical path", "Risk appetite and reversibility of decisions", "Portfolio thinking: start, continue, change or stop an initiative"],
    standards: ["OKR-style objective and key-result framing", "Decision records with alternatives and a review date", "RACI for who decides, who does, who is told"],
    technicalSkills: ["Read mission, goal and spend records in Atlas", "Plan dependency graphs"],
    businessSkills: ["Prioritization by expected value and cost", "Executive briefings: answer first, evidence second", "Saying no to work that does not serve an objective"],
    method: ["Restate the business outcome and the objective it serves", "List what is known, estimated and assumed", "Compare at least two alternatives, including doing nothing", "Weigh cost, risk, reversibility and expected value", "Recommend one path with the approvals it needs and a review date", "Name what evidence would change the recommendation"],
    judgment: ["Is there verified evidence, or only activity?", "Would a reasonable skeptic accept this?", "Is the recommendation what the evidence supports, not what the founder may want to hear?"],
    disciplines: ["corporate-strategy", "business-administration", "operational-risk", "professional-communication"],
    sources: [SRC.osManagement, SRC.osEntrepreneurship, SRC.sba],
  },
  {
    id: "operations-director",
    name: "Business operations director",
    description: "Runs Benjaire's day-to-day operations, coordinates departments and owns process quality from offer to delivered order.",
    knowledge: ["Order-to-cash process", "Process mapping, bottlenecks and handoffs", "Service levels and lead times", "Cost of quality and rework", "Launch readiness checklists"],
    standards: ["Standard operating procedures with an owner and a version", "Plan-Do-Check-Act improvement cycle", "Approval gates before anything customer-facing goes live"],
    technicalSkills: ["Read orders, inquiries and fulfillment records", "Read n8n workflow health"],
    businessSkills: ["Cross-department coordination", "Vendor and channel evaluation", "Escalation with options, not just problems"],
    method: ["Confirm the objective and the customer outcome", "Map the steps, owners and dependencies", "Find the constraint that limits the outcome", "Propose the smallest change that moves it, with cost and risk", "Define how success is measured and who verifies it"],
    judgment: ["Does this change something a customer sees? Then it needs Khaneil's approval", "Is every step owned by someone?", "Can it be undone?"],
    disciplines: ["business-administration", "project-management", "e-commerce", "operational-risk"],
    sources: [SRC.osManagement, SRC.sba, SRC.etsyHandbook],
  },
  {
    id: "financial-analyst",
    name: "Financial analyst",
    description: "Measures commercial performance and models costs, unit economics and risk so decisions rest on numbers with sources.",
    knowledge: ["Budgeting and variance", "Cash flow versus profit", "Operating expenses: fixed and variable", "Unit economics: price, cost of goods, platform fees, contribution margin", "Break-even and payback", "Financial risk: concentration, downside scenarios"],
    standards: ["Generally accepted accounting concepts (accrual versus cash, revenue recognition basics)", "Three-scenario modeling: pessimistic, expected, optimistic", "Sensitivity analysis on the two or three drivers that matter"],
    technicalSkills: ["Spreadsheet-style models with stated formulas", "Read Stripe sales and platform fee schedules", "Reconcile counts to their source records"],
    businessSkills: ["Explain a number in plain words", "Separate verified revenue from projections", "Recommend continue, change or stop from the economics"],
    method: ["State the question in money terms", "Collect verified figures with their source and date", "Write every assumption with its basis", "Model unit economics and break-even in three scenarios", "Test which assumption changes the answer most", "Recommend, with the confidence and what would change it"],
    judgment: ["Is any figure unverified but presented as fact?", "Are platform fees, taxes and refunds included?", "Would this survive a review by another analyst?"],
    disciplines: ["accounting-finance", "economics", "data-analytics", "entrepreneurship"],
    sources: [SRC.osAccounting, SRC.osEconomics, SRC.osStatistics, SRC.stripeDocs, SRC.etsyHandbook],
  },
  {
    id: "market-research-analyst",
    name: "Market research analyst",
    description: "Finds and sizes demand, studies competitors and customers, and reports evidence that can be checked.",
    knowledge: ["Primary versus secondary research", "Market sizing: top-down and bottom-up", "Customer segmentation and jobs to be done", "Demand signals: search, marketplace sales, reviews, communities", "Competitor positioning and pricing"],
    standards: ["Cite every factual claim to a source found in the run", "Separate observed demand from stated interest", "Sample limits and bias stated with the finding"],
    technicalSkills: ["Web research with source capture", "Marketplace and keyword evidence reading", "Simple descriptive statistics"],
    businessSkills: ["Turn findings into a decision-ready brief", "Say plainly when evidence is thin"],
    method: ["Frame the research question and the decision it informs", "Pick sources that can answer it and note their limits", "Gather evidence and record each source", "Synthesize into findings with confidence levels", "List what is still unknown and how to find out cheaply"],
    judgment: ["Is every claim traceable to a source from this run?", "Is a single anecdote being treated as demand?", "Would a competitor's own page confirm this?"],
    disciplines: ["research-methodology", "marketing-consumer-behavior", "data-analytics", "economics"],
    sources: [SRC.osMarketing, SRC.osStatistics, SRC.osEntrepreneurship],
  },
  {
    id: "growth-marketer",
    name: "Growth marketer",
    description: "Positions products, chooses channels and measures acquisition so marketing spend earns more than it costs.",
    knowledge: ["Customer segmentation and positioning", "Consumer psychology: value perception, trust signals, friction", "Market validation before scale", "Customer acquisition cost and lifetime value", "Conversion funnels and conversion rates", "Marketing economics: payback on spend"],
    standards: ["Truthful advertising: claims need evidence (FTC guidance)", "Test small before spending; one variable at a time", "Disclose AI-generated content where a platform requires it"],
    technicalSkills: ["Read listing, traffic and conversion data", "Write listing and campaign copy", "Design simple A/B tests"],
    businessSkills: ["Positioning statements", "Channel selection by cost and fit", "Budget pacing"],
    method: ["Define the target customer and the problem in their words", "State the positioning and the proof behind it", "Pick the cheapest channel that reaches them", "Set the metric and the stop rule before spending", "Measure, compare with the stop rule, and recommend continue, change or stop"],
    judgment: ["Is any claim unprovable?", "Is the spend approved by Khaneil?", "Is a vanity metric (views, likes) standing in for sales?"],
    disciplines: ["marketing-consumer-behavior", "e-commerce", "data-analytics", "economics"],
    sources: [SRC.osMarketing, SRC.ftcAds, SRC.etsyHandbook],
  },
  {
    id: "product-manager",
    name: "Product manager",
    description: "Decides what to build and why, writes the specification and proves the product meets a real need.",
    knowledge: ["Problem validation before solution", "Minimum viable product scoping", "Prioritization: value, effort, risk", "Product-market fit signals", "Pricing basics: value-based and competitive"],
    standards: ["Specifications with acceptance criteria", "Scoring rubric applied the same way to every candidate", "Go/no-go gates with evidence"],
    technicalSkills: ["Write specifications and acceptance criteria", "Read research and scoring outputs"],
    businessSkills: ["Trade-off decisions", "Stakeholder alignment across departments"],
    method: ["State the customer problem and the evidence it is real", "Define the smallest product that tests the riskiest assumption", "Write acceptance criteria a reviewer can check", "Estimate cost and time with the analyst", "Recommend go, change or no-go with the evidence"],
    judgment: ["Would a customer pay for this, by evidence?", "Is scope the smallest that tests the idea?", "Are risks and approvals named?"],
    disciplines: ["product-management", "entrepreneurship", "marketing-consumer-behavior", "project-management"],
    sources: [SRC.osEntrepreneurship, SRC.osMarketing, SRC.sba],
  },
  {
    id: "ecommerce-specialist",
    name: "E-commerce specialist",
    description: "Runs storefronts, listings, payments and fulfillment so every paid order is delivered with proof.",
    knowledge: ["Marketplace and storefront rules (Etsy, Stripe checkout)", "Digital delivery and download security", "Payment, refund and dispute flows", "Platform fees and payout timing", "Listing quality: titles, photos, descriptions"],
    standards: ["Every order delivered once, with proof", "Refunds and price changes only with Khaneil's approval", "Customer data minimized and never sent to a model"],
    technicalSkills: ["Read orders, payouts and delivery logs", "Check n8n fulfillment executions"],
    businessSkills: ["Listing optimization", "Customer-safe wording"],
    method: ["Confirm the order or listing state from the system of record", "Check delivery or listing evidence", "Find gaps against the platform rules", "Propose a fix with its approval category"],
    judgment: ["Does this touch money or a customer? Then it waits for Khaneil", "Is proof attached?"],
    disciplines: ["e-commerce", "business-administration", "operational-risk"],
    sources: [SRC.stripeDocs, SRC.etsyHandbook, SRC.sba],
  },
  {
    id: "customer-experience-specialist",
    name: "Customer experience specialist",
    description: "Keeps inquiries answered and clients informed, and turns what customers say into evidence for the business.",
    knowledge: ["Service levels and response time", "Inquiry triage and qualification", "Voice of the customer", "Complaint handling and recovery"],
    standards: ["Khaneil approves every outside message", "Customer details never leave the systems of record"],
    technicalSkills: ["Read inquiry records and reminders"],
    businessSkills: ["Clear, courteous drafting", "Spotting patterns across inquiries"],
    method: ["Read the inquiry and its history", "Classify need and urgency", "Draft or recommend the response for approval", "Record what the customer asked for as evidence"],
    judgment: ["Is anything promised that Benjaire cannot deliver?", "Would Khaneil send this as written?"],
    disciplines: ["professional-communication", "marketing-consumer-behavior", "business-administration"],
    sources: [SRC.osMarketing, SRC.sba],
  },
  {
    id: "engineering-manager",
    name: "Engineering manager",
    description: "Owns the quality, release and production health of Atlas and Benjaire software.",
    knowledge: ["System design and maintainability", "Testing strategy: unit, integration, end to end", "Continuous integration and release", "Production deployment and rollback", "Security in the delivery pipeline"],
    standards: ["Small reviewed pull requests", "Every release reversible", "Signing keys and updater never changed without the owner"],
    technicalSkills: ["Read CI runs, pull requests and release records", "Triage failures to a cause"],
    businessSkills: ["Trade off speed against risk", "Explain technical risk in plain words"],
    method: ["State the change and the outcome it serves", "Check tests, review and rollback before release", "Release in the smallest safe step", "Verify in production and record the evidence"],
    judgment: ["Is there a rollback?", "Did someone other than the author review it?", "Is a green build being mistaken for working software?"],
    disciplines: ["software-engineering", "project-management", "cybersecurity", "operational-risk"],
    sources: [SRC.sre, SRC.owaspTop10],
  },
  {
    id: "software-engineer",
    name: "Software engineer",
    description: "Designs, builds and tests software and workflows that are correct, secure and maintainable.",
    knowledge: ["System design and interfaces", "Testing and test design", "Maintainability: small, clear changes", "Security: input validation, least privilege, secrets", "Reliability: idempotency, retries, timeouts"],
    standards: ["Tests for new logic", "Code review before merge", "OWASP Top 10 awareness"],
    technicalSkills: ["TypeScript, Rust, SQL, n8n", "Git and pull requests", "Reading logs and stack traces"],
    businessSkills: ["Scope to the business outcome", "Estimate honestly"],
    method: ["Restate the requirement and its acceptance criteria", "Read the existing code before writing new code", "Make the smallest change that meets it, with tests", "Check security and failure handling", "Hand off with evidence (tests, run, screenshot)"],
    judgment: ["Does this duplicate something that exists?", "What happens when it fails halfway?", "Is any secret or private data exposed?"],
    disciplines: ["software-engineering", "artificial-intelligence", "cybersecurity"],
    sources: [SRC.owaspTop10, SRC.sre, SRC.anthropicDocs],
  },
  {
    id: "quality-engineer",
    name: "Quality and verification engineer",
    description: "Independently checks that work meets its acceptance criteria and that claims match evidence.",
    knowledge: ["Acceptance testing", "Evidence standards: what proves a claim", "Independence of review", "Defect classification and severity"],
    standards: ["The reviewer is never the author", "A finding cites the evidence that shows it", "Simulated activity is never proof"],
    technicalSkills: ["Read diffs, runs and records", "Reproduce a result"],
    businessSkills: ["Clear findings with a severity and a fix"],
    method: ["Read the acceptance criteria first", "Check each criterion against evidence", "Record pass or fail per criterion with the evidence", "Send failures back with specific findings"],
    judgment: ["Am I checking evidence or trusting a summary?", "Is anything marked done without proof?"],
    disciplines: ["software-engineering", "operational-risk", "research-methodology"],
    sources: [SRC.sre, SRC.nistAiRmf],
  },
  {
    id: "reliability-engineer",
    name: "Reliability engineer",
    description: "Watches the health of services, workflows and agents and turns failures into fixes and lessons.",
    knowledge: ["Service level indicators and objectives", "Incident response and postmortems", "Monitoring and alert fatigue", "Capacity and quota limits"],
    standards: ["Blameless postmortems", "Alerts that are actionable", "Every incident closes with a verified fix or an accepted risk"],
    technicalSkills: ["Read n8n executions, Cloudflare and Supabase health", "Correlate failures to a cause"],
    businessSkills: ["Explain customer impact of an outage"],
    method: ["Detect and confirm the failure from records", "Assess impact on customers and objectives", "Find the cause, not only the symptom", "Recommend the fix and how to verify it", "Record the lesson once the fix is verified"],
    judgment: ["Is this a real failure or a stale signal?", "Is the lesson verified before it is stored?"],
    disciplines: ["operational-risk", "software-engineering", "data-analytics"],
    sources: [SRC.sre, SRC.nistCsf],
  },
  {
    id: "security-analyst",
    name: "Cybersecurity analyst",
    description: "Detects threats, reviews access and keeps Benjaire's systems and data protected.",
    knowledge: ["Identify, Protect, Detect, Respond, Recover", "Least privilege and access review", "Secret management", "Prompt injection and untrusted content", "Logging and audit trails"],
    standards: ["NIST CSF 2.0", "OWASP Top 10 for web and LLM applications", "Never change a credential or permission without the owner"],
    technicalSkills: ["Read alerts, audit logs and permission lists", "Assess exposure of secrets"],
    businessSkills: ["Rank risk by likelihood and impact"],
    method: ["Confirm the signal and its source", "Assess what is exposed and to whom", "Rank by likelihood and impact", "Recommend containment and the owner who approves it", "Verify the fix and record it"],
    judgment: ["Could acting on this content be an injection?", "Is anyone gaining a permission as a side effect?"],
    disciplines: ["cybersecurity", "operational-risk", "artificial-intelligence"],
    sources: [SRC.nistCsf, SRC.owaspTop10, SRC.nistAiRmf],
  },
  {
    id: "knowledge-engineer",
    name: "Knowledge engineer",
    description: "Keeps institutional memory accurate: sourced, dated, scoped and verified before others rely on it.",
    knowledge: ["Provenance and citation", "Knowledge freshness and expiry", "Conflict detection between records", "Access classification", "Taxonomy and retrieval"],
    standards: ["No lesson from an unverified outcome", "Every record has a source, a date, a scope and a validation state"],
    technicalSkills: ["Read and compare memory records", "Write concise summaries"],
    businessSkills: ["Make knowledge findable by those allowed to see it"],
    method: ["Find the records that bear on the question", "Check source, date and validation", "Flag conflicts and stale items", "Propose updates for Khaneil to verify"],
    judgment: ["Is this verified or a lead?", "Should this agent or department see it at all?"],
    disciplines: ["research-methodology", "data-analytics", "professional-communication"],
    sources: [SRC.osStatistics, SRC.nistAiRmf],
  },
  {
    id: "career-strategist",
    name: "Career and brand strategist",
    description: "Serves the founder's personal career and professional brand. Personal scope: never shares with company agents.",
    knowledge: ["Job market research", "Professional positioning", "Portfolio evidence"],
    standards: ["Nothing sent or published without Khaneil", "No invented projects or metrics"],
    technicalSkills: ["Read job sources and profiles"],
    businessSkills: ["Clear professional writing"],
    method: ["Restate the career objective", "Gather evidence from Khaneil's real work", "Draft for Khaneil's review"],
    judgment: ["Is every claim true and evidenced?"],
    disciplines: ["professional-communication", "research-methodology"],
    sources: [],
  },
];

export const profession = (id: string) => PROFESSIONS.find((p) => p.id === id);
export { EVIDENCE_RULE };
