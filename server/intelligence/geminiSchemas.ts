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

// ── ATLAS-INTEL-001: Leila's CrewAI pilot (ops/crew-runtime). One shape per crew task; the runtime checks
// each answer again with its own rules (validate.py) before anything is reported. ──────────────────────
const ids = (min: number): JsonSchema => ({ type: "array", minItems: min, maxItems: 6, items: s("The id of a data block, such as C1.") });
const strs = (max: number, d: string): JsonSchema => ({ type: "array", maxItems: max, items: s(d) });

const CREW_MARKET_RESEARCH: JsonSchema = {
  type: "object", additionalProperties: false, required: ["question", "candidates", "uncertainty"],
  properties: {
    question: s("The research question, in one sentence."),
    candidates: {
      type: "array", minItems: 1, maxItems: 3,
      items: {
        type: "object", additionalProperties: false,
        required: ["name", "demand_signals", "competition_gaps", "digital_suitability", "willingness_to_pay", "durability", "price_usd", "confidence", "evidence"],
        properties: {
          name: s("The product idea."), demand_signals: s("What the data blocks show about demand."), competition_gaps: s("Gaps in what competitors offer."),
          digital_suitability: s("Why it works as a digital download."), willingness_to_pay: s("What buyers pay for similar products, with blocks."),
          durability: s("Whether demand lasts; say hypothesis when unsure."), price_usd: { type: "number", minimum: 0, maximum: 500 },
          confidence: level, evidence: ids(1),
        },
      },
    },
    uncertainty: s("What the data can't show, including anything not checked."),
  },
};

const CREW_PRODUCT_BRIEF: JsonSchema = {
  type: "object", additionalProperties: false,
  required: ["recommendation", "decision", "customer_problem", "problem_validation", "competitor_overview", "buyer_sentiment", "keywords", "positioning_gaps", "visual_landscape", "confidence", "uncertainty", "evidence"],
  properties: {
    recommendation: s("Exactly one candidate name from the research."), decision: { type: "string", enum: ["go", "no_go", "needs_evidence"] },
    customer_problem: s("The problem the buyer has."),
    problem_validation: {
      type: "object", additionalProperties: false, required: ["status", "signals", "missing"],
      properties: { status: { type: "string", enum: ["validated", "partial", "unvalidated"] }, signals: strs(6, "A signal, with its block id."), missing: strs(6, "Evidence still missing.") },
    },
    competitor_overview: s("Who sells what, at what price, with block ids."), buyer_sentiment: s("What buyers say, with block ids."),
    keywords: strs(15, "A phrase buyers use. No search volumes."), positioning_gaps: strs(6, "A gap Benjaire could fill."),
    visual_landscape: s("How competing products look."), confidence: level, uncertainty: s("What is still unknown."), evidence: ids(1),
  },
};

const CREW_LAUNCH_KIT: JsonSchema = {
  type: "object", additionalProperties: false,
  required: ["persona", "store_names", "positioning", "tone", "palette", "typography", "logo_direction", "mockup_style", "title_formula", "example_title", "tags", "description_template", "review_request", "checklist_30_days", "unverified"],
  properties: {
    persona: s("The target buyer."), store_names: strs(3, "A store name option (not checked)."), positioning: s("One-line positioning."), tone: s("Brand tone."),
    palette: strs(6, "A color as #RRGGBB."), typography: s("Typefaces and use."), logo_direction: s("Logo direction."), mockup_style: s("Mockup style."),
    title_formula: s("Listing title formula."), example_title: s("One example title."), tags: strs(13, "A tag of at most 20 characters."),
    description_template: s("Listing description template."), review_request: s("A polite review request message."),
    checklist_30_days: {
      type: "array", minItems: 5, maxItems: 15,
      items: { type: "object", additionalProperties: false, required: ["day", "action", "needs_approval"], properties: { day: { type: "integer", minimum: 1, maximum: 30 }, action: s("The step."), needs_approval: { type: "boolean", description: "True for any step that publishes, charges, pays or sends." } } },
    },
    unverified: strs(6, "Something not checked, such as store names, domains, trademarks, keyword volumes."),
  },
};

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

export const GEMINI_SCHEMAS: Readonly<Record<string, JsonSchema>> = {
  crew_launch_kit: CREW_LAUNCH_KIT,
  crew_action_plan: CREW_ACTION_PLAN,
  crew_ops_review: CREW_OPS_REVIEW,
  crew_security_review: CREW_SECURITY_REVIEW,
  crew_market_research: CREW_MARKET_RESEARCH,
  crew_product_brief: CREW_PRODUCT_BRIEF,
  business_findings: BUSINESS_FINDINGS,
  exam_answer: EXAM_ANSWER,
  product_opportunities: PRODUCT_OPPORTUNITIES,
  quality_review: QUALITY_REVIEW,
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
