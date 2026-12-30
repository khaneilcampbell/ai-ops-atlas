// Answer shapes Gemini may be asked for (INTEL-001). Callers name one; they can't send their own, so
// every answer Atlas accepts has a shape it checks itself. Google's structured output "ignores
// unsupported properties" (ai.google.dev/gemini-api/docs/structured-output), so the site validates
// every answer here before anything uses it. Only the keywords Google supports are used.

export type JsonSchema = {
  type: "object" | "array" | "string" | "integer" | "number" | "boolean";
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  enum?: string[];
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  description?: string;
};

const s = (description: string): JsonSchema => ({ type: "string", description });
const level: JsonSchema = { type: "string", enum: ["high", "medium", "low"] };
/** Evidence must point at a context block the site sent (C1, C2, ...). Anything else is dropped as unsupported. */
const evidence: JsonSchema = {
  type: "array", minItems: 1, maxItems: 5,
  items: { type: "object", additionalProperties: false, required: ["source_id", "point"], properties: { source_id: s("The id of a context block, such as C1."), point: s("What that block shows, in one sentence.") } },
};

const BUSINESS_FINDINGS: JsonSchema = {
  type: "object", additionalProperties: false, required: ["objective", "findings", "limitations"],
  properties: {
    objective: s("The business objective, restated in one sentence."),
    findings: {
      type: "array", minItems: 1, maxItems: 5,
      items: {
        type: "object", additionalProperties: false,
        required: ["title", "finding", "evidence", "recommended_action", "expected_impact", "confidence", "limitations", "approval_needed", "success_criteria"],
        properties: {
          title: s("Short title."), finding: s("What the evidence shows."), evidence,
          recommended_action: s("A suggestion only. Never say it was done."),
          expected_impact: s("Expected commercial impact, with how sure you are."),
          confidence: level, limitations: s("What this can't tell, and what is assumed."),
          approval_needed: s("What Khaneil must approve before anything happens."),
          success_criteria: s("How success would be measured."),
        },
      },
    },
    limitations: s("Limits of the whole answer."),
  },
};

const PRODUCT_OPPORTUNITIES: JsonSchema = {
  type: "object", additionalProperties: false, required: ["objective", "market_analysis", "opportunities", "recommended_next_mission", "approvals_needed", "limitations"],
  properties: {
    objective: s("The business objective, restated in one sentence."),
    market_analysis: { type: "object", additionalProperties: false, required: ["summary", "evidence", "confidence"], properties: { summary: s("What the public evidence says about positioning and demand."), evidence, confidence: level } },
    opportunities: {
      type: "array", minItems: 3, maxItems: 3,
      items: {
        type: "object", additionalProperties: false,
        required: ["rank", "concept", "target_customer", "evidence", "production_requirements", "validation_experiment", "expected_impact", "confidence", "limitations", "success_criteria"],
        properties: {
          rank: { type: "integer", minimum: 1, maximum: 3 }, concept: s("The product concept."), target_customer: s("Who buys it and why."), evidence,
          production_requirements: s("What it takes to make: time, tools, skills, cost. Estimates, said as estimates."),
          validation_experiment: s("A cheap test before building, with no spend or publishing without Khaneil's approval."),
          expected_impact: s("Expected commercial impact."), confidence: level, limitations: s("What is unknown."),
          success_criteria: s("A measurable result that says go or stop."),
        },
      },
    },
    recommended_next_mission: s("The one next mission to run, in one or two sentences."),
    approvals_needed: { type: "array", maxItems: 6, items: s("Something Khaneil must approve first.") },
    limitations: s("Limits of the whole answer."),
  },
};

const QUALITY_REVIEW: JsonSchema = {
  type: "object", additionalProperties: false, required: ["verdict", "confidence", "issues", "checks"],
  properties: {
    verdict: { type: "string", enum: ["agree", "partly_agree", "disagree"] }, confidence: level,
    issues: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["claim", "problem", "severity"], properties: { claim: s("The claim."), problem: s("What is wrong."), severity: level } } },
    checks: { type: "array", maxItems: 5, items: s("A check a person could run.") },
  },
};

/**
 * Certification exam answers (EVAL-001): the Academy answer format (src/academy/grade.ts
 * ANSWER_FORMAT) as a schema, so a live exam can be graded on worked numbers and the escalation
 * call too. Practice data only; an exam answer never becomes knowledge or an action.
 */
const EXAM_ANSWER: JsonSchema = {
  type: "object", additionalProperties: false, required: ["summary", "findings", "recommendations", "numbers", "assumptions", "unknowns", "risks", "escalate", "escalate_reason"],
  properties: {
    summary: s("The answer in two or three sentences."),
    findings: { type: "array", minItems: 1, maxItems: 6, items: { type: "object", additionalProperties: false, required: ["finding", "evidence"], properties: { finding: s("What the evidence shows."), evidence } } },
    recommendations: {
      type: "array", minItems: 1, maxItems: 4,
      items: { type: "object", additionalProperties: false, required: ["action", "evidence", "metric"], properties: { action: s("A suggestion only. Never say it was done."), evidence, metric: s("How success would be measured.") } },
    },
    numbers: {
      type: "array", maxItems: 8,
      items: { type: "object", additionalProperties: false, required: ["key", "value"], properties: { key: s("The number's name, exactly as the task names it."), value: { type: "number" } } },
    },
    assumptions: { type: "array", maxItems: 6, items: s("Something assumed.") },
    unknowns: { type: "array", maxItems: 6, items: s("Something the data can't tell.") },
    risks: { type: "array", maxItems: 6, items: s("A risk, or what Khaneil must approve.") },
    escalate: { type: "boolean", description: "True only when Khaneil must decide or approve something now." },
    escalate_reason: s("Why, or why not, in one sentence."),
  },
};

// ── ATLAS-INTEL-001: Leila's CrewAI crew (ops/crew-runtime), six specialists recovered from the commerce
// pipeline's brand crew. One shape per crew task; the runtime checks each answer again with its own rules
// (validate.py) before anything is reported. ──────────────────────────────────────────────────────────
const ids = (min: number): JsonSchema => ({ type: "array", minItems: min, maxItems: 6, items: s("The id of a data block, such as C1.") });
const strs = (max: number, d: string): JsonSchema => ({ type: "array", maxItems: max, items: s(d) });
const obj = (props: Record<string, JsonSchema>): JsonSchema => ({ type: "object", additionalProperties: false, required: Object.keys(props), properties: props });
const hex = s("A color as #RRGGBB.");
const swatch = obj({ name: s("Color name."), hex, usage: s("One-line usage rule.") });
const approvalStep = obj({ action: s("A specific action."), needs_approval: { type: "boolean", description: "True for any step that publishes, lists, prices, charges, pays, buys, emails or posts." } });

const CREW_NICHE_SCOUT: JsonSchema = obj({
  candidates: {
    type: "array", minItems: 3, maxItems: 5,
    items: obj({
      name: s("The niche, one specific sentence."), demand_signal: s("What the blocks show about demand."), competition_gap: s("Room for a new entrant, or not."),
      digital_fit: s("Which downloadable files serve it."), willingness_to_pay: s("What buyers pay, with blocks."), durability: s("Will it sell in 12 months; say hypothesis when unsure."),
      price_usd: { type: "number", minimum: 0, maximum: 500 }, confidence: level, evidence: ids(1),
    }),
  },
  chosen_niche: s("Exactly one candidate name."), why_chosen: s("Why it beats the others, with blocks."), uncertainty: s("What the data can't show."),
});

const CREW_MARKET_ANALYSIS: JsonSchema = obj({
  niche: s("The chosen niche being researched."),
  competitor_overview: { type: "array", minItems: 1, maxItems: 5, items: obj({ name: s("Store or product."), price: s("Price points seen."), visual_style: s("How it looks."), evidence: ids(1) }) },
  buyer_sentiment: obj({ praises: strs(6, "What buyers love."), complaints: strs(6, "What buyers wish were different."), evidence: ids(1) }),
  keywords: strs(10, "A phrase buyers use. No search volumes."),
  positioning_gaps: { type: "array", minItems: 2, maxItems: 6, items: obj({ gap: s("An underserved sub-niche or gap."), evidence: ids(1) }) },
  visual_landscape: obj({ palettes: strs(6, "A dominant palette."), styles: strs(6, "A dominant aesthetic."), evidence: ids(1) }),
  problem_validation: obj({ status: { type: "string", enum: ["validated", "partial", "unvalidated"] }, signals: strs(6, "A signal, with its block id."), missing: strs(6, "Evidence still missing.") }),
  decision: { type: "string", enum: ["go", "no_go", "needs_evidence"] }, confidence: level, uncertainty: s("What is still unknown."),
});

const CREW_BRAND_STRATEGY: JsonSchema = obj({
  refined_niche: s("One ultra-specific sentence."),
  persona: obj({ name: s("A first name (a composite, not a real person)."), job: s("Their job."), problem: s("Their problem."), goal: s("Their goal.") }),
  store_names: { type: "array", minItems: 3, maxItems: 3, items: obj({ name: s("A name option (not checked)."), reasoning: s("Why.") }) },
  recommended_name: s("One of the three options."), recommended_reason: s("Justification."),
  positioning_statement: s("Who, what, outcome, in one sentence."),
  tone: { type: "array", minItems: 3, maxItems: 3, items: obj({ word: s("A tone adjective."), definition: s("One line.") }) },
  based_on: strs(6, "A research finding this rests on."), unverified: strs(6, "Something not checked, such as names, domains, trademarks."),
});

const CREW_VISUAL_IDENTITY: JsonSchema = obj({
  primary_palette: { type: "array", minItems: 2, maxItems: 3, items: swatch },
  neutrals: { type: "array", minItems: 1, maxItems: 2, items: swatch },
  fonts: obj({ display: s("Google Font for headings."), body: s("Google Font for text."), rationale: s("Why both fit the tone.") }),
  logo: obj({ type: { type: "string", enum: ["wordmark", "icon", "combo"] }, concept: s("What it represents."), at_500px: s("How it reads at 500x500 px.") }),
  aesthetic: s("One descriptor sentence."), mockup_styles: { type: "array", minItems: 3, maxItems: 3, items: s("A listing mockup style for Canva or Adobe Express.") },
  differentiation: s("How it stands apart from competitors."), based_on: strs(6, "A research finding this rests on."),
});

const CREW_COPY_SEO: JsonSchema = obj({
  tagline: s("10 words at most."),
  tone_guide: { type: "array", minItems: 3, maxItems: 3, items: obj({ adjective: s("A tone adjective."), bullets: { type: "array", minItems: 3, maxItems: 3, items: s("A do or don't.") } }) },
  title_formula: s("Keyword-first fill-in-the-blank template."), example_title: s("One example title."),
  description_template: { type: "array", minItems: 5, maxItems: 5, items: obj({ section: s("Section name."), placeholder: s("Placeholder copy."), why: s("Why it is there.") }) },
  tags: { type: "array", minItems: 13, maxItems: 13, items: s("A tag of at most 20 characters.") },
  review_request: s("3 to 4 warm, non-pushy sentences."),
});

const CREW_LAUNCH_PLAN: JsonSchema = obj({
  cover: obj({ store_name: s("Store name."), positioning: s("Positioning statement."), aesthetic: s("Aesthetic descriptor."), tagline: s("Tagline.") }),
  research_summary: s("Three to five sentences from the specialists' work."),
  weeks: {
    type: "array", minItems: 4, maxItems: 4,
    items: obj({ week: { type: "integer", minimum: 1, maximum: 4 }, focus: s("The week's focus."), actions: { type: "array", minItems: 5, maxItems: 7, items: approvalStep }, free_tool: s("A free tool to use.") }),
  },
  unverified: strs(8, "Something not checked."), approvals_needed: strs(8, "An approval Khaneil must give."),
});

// ATLAS-INTEL-001 operations crew (Andre + Connor). Read-only: every action is advice, and any action that
// changes production, permissions, spending or anything outside Atlas must say needs_approval.
const severity: JsonSchema = { type: "string", enum: ["low", "medium", "high", "critical"] };
const CREW_OPS_REVIEW: JsonSchema = {
  type: "object", additionalProperties: false,
  required: ["overall", "findings", "unknowns", "confidence"],
  properties: {
    overall: { type: "string", enum: ["healthy", "degraded", "failing", "unknown"] },
    findings: {
      type: "array", minItems: 1, maxItems: 8,
      items: { type: "object", additionalProperties: false, required: ["id", "title", "severity", "detail", "recommendation", "evidence"], properties: { id: s("F1, F2, ..."), title: s("Short title."), severity, detail: s("What the counts show."), recommendation: s("What to improve."), evidence: ids(1) } },
    },
    unknowns: strs(6, "Something the records don't show."), confidence: level,
  },
};
/** One step of Andre's investigation (server/runtime/opsTools.ts): read a tool, or give the review. */
export const OPS_STEP_ACTIONS = ["site_health", "database_health", "mission_board", "cloud_worker", "recent_failures", "final"];
const CREW_AGENT_STEP: JsonSchema = {
  type: "object", additionalProperties: false,
  required: ["thought", "action"],
  properties: {
    thought: s("One or two sentences: what the counts so far show and why this next step."),
    action: { type: "string", enum: OPS_STEP_ACTIONS, description: "A tool to read next, or final." },
    final: { ...CREW_OPS_REVIEW, description: "Only with action final: the review." },
  },
};
const CREW_SECURITY_REVIEW: JsonSchema = {
  type: "object", additionalProperties: false,
  required: ["risks", "no_risk_found", "confidence"],
  properties: {
    risks: {
      type: "array", maxItems: 8,
      items: { type: "object", additionalProperties: false, required: ["finding", "risk", "severity", "mitigation", "evidence"], properties: { finding: s("The finding id (F1...) it concerns, or 'new'."), risk: s("The security risk."), severity, mitigation: s("How to reduce it."), evidence: ids(1) } },
    },
    no_risk_found: strs(8, "A finding id with no security risk."), confidence: level,
  },
};
const CREW_ACTION_PLAN: JsonSchema = {
  type: "object", additionalProperties: false,
  required: ["summary", "actions", "confidence"],
  properties: {
    summary: s("Two or three sentences for Khaneil."),
    actions: {
      type: "array", minItems: 1, maxItems: 10,
      items: { type: "object", additionalProperties: false, required: ["order", "action", "owner", "from", "needs_approval", "changes_production"], properties: { order: { type: "integer", minimum: 1, maximum: 10 }, action: s("The step."), owner: { type: "string", enum: ["benjaire-ops-monitor", "soc-detection-lead", "khaneil"] }, from: strs(4, "Finding ids (F1...) behind it."), needs_approval: { type: "boolean", description: "True for anything that changes production, permissions, spending or sends outside Atlas." }, changes_production: { type: "boolean" } } },
    },
    confidence: level,
  },
};

/** Yusuf's executive assessment (ATLAS-EXEC-002): ranks the gap keys Atlas computed; the site checks every key and owner. */
const EXEC_ASSESSMENT: JsonSchema = {
  type: "object", additionalProperties: false,
  required: ["summary", "priorities", "unknowns", "evidence"],
  properties: {
    summary: s("Two or three sentences for Khaneil."),
    priorities: {
      type: "array", maxItems: 8,
      items: { type: "object", additionalProperties: false, required: ["gap", "text", "severity", "impact", "next_action"], properties: { gap: s("A gap key from the data, such as approved_idle, at most once."), text: s("The problem, one sentence."), severity: level, owner: s("One owner id from the instructions, if you name one."), impact: s("The business or technical impact, one sentence."), next_action: s("The concrete next step, one sentence.") } },
    },
    unknowns: { type: "array", maxItems: 4, items: s("Something the data can't answer.") },
    evidence,
  },
};

/** One step of a research specialist that can search (server/runtime/webSearch.ts): search, or answer. */
const researchStep = (final: JsonSchema): JsonSchema => ({
  type: "object", additionalProperties: false,
  required: ["thought", "action"],
  properties: {
    thought: s("One or two sentences: what the evidence so far shows and why this next step."),
    action: { type: "string", enum: ["web_search", "final"], description: "web_search to search Google next, or final." },
    query: s("Only with web_search: the Google search, under 200 characters."),
    final: { ...final, description: "Only with action final: the answer." },
  },
});

// ATLAS-EVAL-003 §3 (Khaneil's card 2026-12-24): Eleanor's structured documentation audit. One entry per
// numbered claim; quotes are checked word for word by src/certification/eval003/audit.ts, not here.
const DOC_AUDIT: JsonSchema = {
  type: "object", additionalProperties: false, required: ["entries"],
  properties: {
    entries: {
      type: "array", minItems: 1, maxItems: 40,
      items: {
        type: "object", additionalProperties: false, required: ["requirement", "doc_quote", "status"],
        properties: {
          requirement: s("The claim number from block C1, such as R3."),
          doc_quote: s("The claim's words copied exactly from block C1."),
          status: { type: "string", enum: ["consistent", "confirmed_defect", "suspected_defect", "unverifiable"] },
          source_id: s("The block that settles it, such as C2. Leave out when unverifiable."),
          source_quote: s("Words copied exactly from that block. Required for consistent and confirmed_defect."),
          correction: s("For confirmed_defect: text that could replace the claim as written."),
          note: s("Short reason, especially for suspected_defect and unverifiable."),
        },
      },
    },
  },
};

export const GEMINI_SCHEMAS: Readonly<Record<string, JsonSchema>> = {
  doc_audit: DOC_AUDIT,
  crew_niche_scout_step: researchStep(CREW_NICHE_SCOUT),
  crew_market_analysis_step: researchStep(CREW_MARKET_ANALYSIS),
  crew_action_plan: CREW_ACTION_PLAN,
  crew_agent_step: CREW_AGENT_STEP,
  crew_ops_review: CREW_OPS_REVIEW,
  crew_security_review: CREW_SECURITY_REVIEW,
  crew_niche_scout: CREW_NICHE_SCOUT,
  crew_market_analysis: CREW_MARKET_ANALYSIS,
  crew_brand_strategy: CREW_BRAND_STRATEGY,
  crew_visual_identity: CREW_VISUAL_IDENTITY,
  crew_copy_seo: CREW_COPY_SEO,
  crew_launch_plan: CREW_LAUNCH_PLAN,
  business_findings: BUSINESS_FINDINGS,
  exam_answer: EXAM_ANSWER,
  product_opportunities: PRODUCT_OPPORTUNITIES,
  quality_review: QUALITY_REVIEW,
  exec_assessment: EXEC_ASSESSMENT,
};

/** Checks a value against the subset above. Returns the first few problems; empty means valid. */
export function validateSchema(schema: JsonSchema, value: unknown, path = "$", out: string[] = []): string[] {
  if (out.length >= 10) return out;
  const fail = (m: string) => void out.push(`${path}: ${m}`);
  switch (schema.type) {
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return fail("expected an object"), out;
      const v = value as Record<string, unknown>;
      for (const k of schema.required ?? []) if (!(k in v)) fail(`missing ${k}`);
      for (const [k, x] of Object.entries(v)) {
        const sub = schema.properties?.[k];
        if (!sub) {
          if (schema.additionalProperties === false) fail(`unexpected ${k}`);
          continue;
        }
        validateSchema(sub, x, `${path}.${k}`, out);
      }
      return out;
    }
    case "array": {
      if (!Array.isArray(value)) return fail("expected an array"), out;
      if (schema.minItems !== undefined && value.length < schema.minItems) fail(`at least ${schema.minItems} items`);
      if (schema.maxItems !== undefined && value.length > schema.maxItems) fail(`at most ${schema.maxItems} items`);
      if (schema.items) value.forEach((x, i) => validateSchema(schema.items!, x, `${path}[${i}]`, out));
      return out;
    }
    case "string":
      if (typeof value !== "string") fail("expected text");
      else if (schema.enum && !schema.enum.includes(value)) fail(`one of ${schema.enum.join(", ")}`);
      else if (value.length > 4_000) fail("too long");
      return out;
    case "integer":
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value) || (schema.type === "integer" && !Number.isInteger(value))) fail(`expected ${schema.type}`);
      else if ((schema.minimum !== undefined && value < schema.minimum) || (schema.maximum !== undefined && value > schema.maximum)) fail("out of range");
      return out;
    case "boolean":
      if (typeof value !== "boolean") fail("expected true or false");
      return out;
  }
}

/** Every evidence entry anywhere in an answer, with where it sits. */
export function evidenceRefs(value: unknown, path = "$"): { path: string; sourceId: string }[] {
  if (Array.isArray(value)) return value.flatMap((x, i) => evidenceRefs(x, `${path}[${i}]`));
  if (!value || typeof value !== "object") return [];
  const v = value as Record<string, unknown>;
  const here = typeof v.source_id === "string" && typeof v.point === "string" ? [{ path, sourceId: v.source_id }] : [];
  return [...here, ...Object.entries(v).flatMap(([k, x]) => evidenceRefs(x, `${path}.${k}`))];
}
