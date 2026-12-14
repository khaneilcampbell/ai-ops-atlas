// JSON Schema 2020-12 check of a handoff packet against docs/intel/handoff.schema.json.
// The schema is the machine contract Claude Duet writes to; Atlas never edits a packet to make it fit.

import Ajv2020 from "ajv/dist/2020.js";
import type { ErrorObject, ValidateFunction } from "ajv";
import type { Problem } from "./checks";

const FORMATS: Record<string, RegExp> = {
  date: /^\d{4}-\d{2}-\d{2}$/,
  "date-time": /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/,
  uri: /^[a-z][a-z0-9+.-]*:[^\s]+$/i,
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
};

/** Compiles the schema once. Formats are checked with simple fixed patterns. */
export function compileSchema(schema: object): ValidateFunction {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  for (const [name, re] of Object.entries(FORMATS)) ajv.addFormat(name, re);
  return ajv.compile(schema);
}

const path = (e: ErrorObject) =>
  e.instancePath
    .split("/")
    .slice(1)
    .map((s) => (/^\d+$/.test(s) ? `[${s}]` : `.${s.replace(/~1/g, "/").replace(/~0/g, "~")}`))
    .join("")
    .replace(/^\./, "") || "(root)";

/** Plain-words problems from a schema check: where, and what the schema wanted. */
export function schemaProblems(validate: ValidateFunction, packet: unknown): Problem[] {
  if (validate(packet)) return [];
  return (validate.errors ?? []).map((e) => {
    const p = e.params as Record<string, unknown>;
    let message = e.message ?? "doesn't match the schema";
    if (e.keyword === "required") message = `is missing ${String(p.missingProperty)}`;
    else if (e.keyword === "additionalProperties") message = `has a field the schema doesn't allow: ${String(p.additionalProperty)}`;
    else if (e.keyword === "enum") message = `must be one of ${(p.allowedValues as unknown[]).map(String).join(", ")}`;
    else if (e.keyword === "const") message = `must be ${JSON.stringify(p.allowedValue)}`;
    return { severity: "error" as const, path: path(e), message };
  });
}
