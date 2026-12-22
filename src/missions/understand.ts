import { WORK_KINDS, workKind } from "./departments";

// Plain-word understanding for Ask Atlas (Khaneil, 2026-12-22: "I need Atlas more intelligence").
//
// The planner (planner.ts) only plans work whose trigger words appear in the objective, so everyday
// wording like "test all agents connectivity" matched nothing and Ask Atlas asked which department
// to use. This reads what the request means in everyday words and names the department work it
// needs. It adds nothing new: the answer is turned into the planner's own words (WORK_PHRASE) and
// appended to the objective, so the missions engine re-plans the same text on send and still
// decides every step, agent, cost and approval. No model is called; the same words give the same
// answer.

/** Work the planner can reach from words: department work with trigger words of its own. */
export const PLANNABLE_WORK = WORK_KINDS.filter((w) => !w.local && w.signals.source !== "$^").map((w) => w.id);

/**
 * For each reachable work kind, words its own trigger words match. Appended to the objective as the
 * focus, so the engine reaches the same work when it re-plans the text (understand.test.ts checks).
 */
export const WORK_PHRASE: Readonly<Record<string, string>> = {
  "research.market": "market research",
  "research.competitors": "competitor analysis",
  "requirements.customer": "customer requirements",
  "research.customer_feedback": "customer feedback review",
  "engineering.feasibility": "technical feasibility review",
  "engineering.architecture": "solution architecture design",
  "engineering.prototype": "prototype build",
  "review.code_quality": "code quality review",
  "review.release_readiness": "release readiness",
  "review.reliability": "workflow reliability review",
  "monitor.health": "system health monitoring",
  "review.security": "security review",
  "review.access": "access and permissions review",
  "commercial.pricing": "pricing",
  "commercial.strategy": "go-to-market strategy",
  "commercial.launch_materials": "marketing materials",
  "commercial.metrics": "sales metrics",
  "career.research": "career and job search",
  "finance.unit_economics": "unit economics and margins",
};

/**
 * Everyday words and what they mean in Atlas's work. Order is priority: the first meanings found
 * come first. Each meaning names work the planner keeps on its own (reviews of built work are left
 * out on purpose: without engineering work the planner drops them).
 */
export const MEANINGS: readonly { id: string; re: RegExp; work: string[]; reads: string }[] = [
  {
    id: "health",
    re: /\b(test(s|ing)?|check[- ]?up|connect(ed|ion|ions|ivity)?|online|offline|ping\w*|alive|up and running|running|work(s|ing)? properly|still work\w*|broken|down|errors?|fail(s|ed|ing|ures?)?|crash\w*|diagnos\w*|troubleshoot\w*|debug\w*|stuck|stall\w*|heartbeat|status of|is everything ok|okay)\b/i,
    work: ["monitor.health"],
    reads: "a system health check",
  },
  {
    id: "security",
    re: /\b(hack\w*|breach\w*|vulnerab\w*|passwords?|secrets?|leak\w*|attack\w*|phish\w*|malware|safe(ty)?|protect\w*|tokens?|keys?|who can (see|access|change)|logins?)\b/i,
    work: ["review.access"],
    reads: "an access and permissions review",
  },
  {
    id: "competitors",
    re: /\b(rivals?|other (companies|brands|shops|sellers|stores|businesses)|who else|compare\w*|comparison|versus|vs\.?|benchmark\w*|copy\w*)\b/i,
    work: ["research.competitors"],
    reads: "competitor analysis",
  },
  {
    id: "market",
    re: /\b(look into|find out|investigat\w*|explor\w*|stud(y|ies)|analy[sz]\w*|trends?|trending|industry|audience|niche|ideas?|what sells|best[- ]?sell\w*|popular|worth (it|doing|selling))\b/i,
    work: ["research.market"],
    reads: "market research",
  },
  {
    id: "customers",
    re: /\b(buyers?|shoppers?|people want|they want|what (do )?(people|buyers|shoppers) (want|need|like)|surveys?|personas?|target (market|audience)|needs)\b/i,
    work: ["requirements.customer"],
    reads: "customer requirements",
  },
  {
    id: "feedback",
    re: /\b(ratings?|stars|what (people|customers|buyers) (say|think)|testimonials?|sentiment)\b/i,
    work: ["research.customer_feedback"],
    reads: "a customer feedback review",
  },
  {
    id: "build",
    re: /\b(make|create|code|coding|app|tool|feature|automat\w*|script|integrat\w*|set ?up|add (a|an|new))\b/i,
    work: ["engineering.feasibility"],
    reads: "a technical feasibility review",
  },
  {
    id: "pricing",
    re: /\b(how much|charge|price point|cost to buy|worth paying|discounts?|offers?|deals?)\b/i,
    work: ["commercial.pricing"],
    reads: "a pricing recommendation",
  },
  {
    id: "marketing",
    re: /\b(promot\w*|advertis\w*|ads?|social media|instagram|tiktok|facebook|pinterest|posts?|content|brand\w*|announce\w*|newsletter|emails? to customers|seo)\b/i,
    work: ["commercial.launch_materials"],
    reads: "marketing materials (drafts)",
  },
  {
    id: "numbers",
    re: /\b(how (are|is) .{1,30} doing|performance|numbers|stats|statistics|analytics|orders|income|earnings|conversions?|traffic|visitors)\b/i,
    work: ["commercial.metrics"],
    reads: "sales performance metrics",
  },
  {
    id: "money",
    re: /\b(costs?|expenses?|profit\w*|spend\w*|money|cheaper|save money|afford\w*|budget\w*)\b/i,
    work: ["finance.unit_economics"],
    reads: "unit economics (read-only)",
  },
  {
    id: "strategy",
    re: /\b(grow\w*|scale|scaling|expand\w*|strateg\w*|next steps?|business plan|roadmap|priorit\w*|get (more )?customers|first (sale|customers?))\b/i,
    work: ["commercial.strategy"],
    reads: "a go-to-market strategy",
  },
  {
    id: "career",
    re: /\b(hire me|apply\w*|applications?|positions?|linkedin|recruiters?|openings?|salary|salaries)\b/i,
    work: ["career.research"],
    reads: "career and job-market research",
  },
];

/** Reviews of built work: the planner drops them unless engineering work is planned too, so never guessed. */
export const REVIEWS_OF_BUILT_WORK = ["review.code_quality", "review.reliability", "review.security", "review.release_readiness"];

/** At most this many kinds of work from one reading, so a vague request doesn't become a huge plan. */
export const MAX_MEANINGS = 3;

export interface Understanding {
  /** Work the request needs, in priority order (known, reachable work only). */
  work: string[];
  /** What Atlas read the request as, in plain words, one per meaning. */
  reads: string[];
  /** true when everyday words named the work; false when only a guess from the work names. */
  confident: boolean;
}

const STOP = new Set(["the", "and", "for", "with", "all", "our", "my", "your", "this", "that", "from", "into", "about", "atlas", "please", "can", "you", "want", "need", "should", "would", "could"]);
const wordsOf = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
const stem = (w: string) => w.replace(/(ing|ers|er|ies|es|s|ed)$/, "");

/** What a request means in Atlas's work. Pure: same words, same answer. */
export function understand(text: string): Understanding {
  const found = MEANINGS.filter((m) => m.re.test(text)).slice(0, MAX_MEANINGS);
  if (found.length) {
    const work = [...new Set(found.flatMap((m) => m.work))].filter((w) => PLANNABLE_WORK.includes(w));
    return { work, reads: found.map((m) => m.reads), confident: true };
  }
  // No everyday meaning: guess from the work's own names (stems shared with the request).
  const mine = new Set(wordsOf(text).map(stem));
  const guesses = PLANNABLE_WORK.filter((id) => !REVIEWS_OF_BUILT_WORK.includes(id)).map((id) => ({ id, n: wordsOf(workKind(id)!.label).filter((w) => mine.has(stem(w))).length }))
    .filter((g) => g.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, MAX_MEANINGS)
    .map((g) => g.id);
  return { work: guesses, reads: guesses.map((id) => workKind(id)!.label.toLowerCase()), confident: false };
}

/** The planner's own words for some work, joined: the focus appended to the objective. */
export const focusFor = (work: readonly string[]): string =>
  work.map((w) => WORK_PHRASE[w]).filter(Boolean).join(", ");

/** Tap-to-answer label for some work: its name as the Departments list shows it. */
export const labelOf = (work: string): string => workKind(work)?.label ?? work;
