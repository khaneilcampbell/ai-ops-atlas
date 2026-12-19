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

export const GEMINI_SCHEMAS: Readonly<Record<string, JsonSchema>> = {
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
