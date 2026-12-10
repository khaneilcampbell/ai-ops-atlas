// A small JSON Schema subset and its validator: enough for strict tool inputs without a new
// dependency. Unknown properties are refused, strings and numbers are bounded.

export type Schema =
  | { type: "string"; description?: string; enum?: readonly string[]; minLength?: number; maxLength?: number; pattern?: string }
  | { type: "integer"; description?: string; minimum: number; maximum: number }
  | { type: "boolean"; description?: string }
  | { type: "array"; description?: string; items: Schema; maxItems: number }
  | { type: "object"; description?: string; properties: Record<string, Schema>; required?: readonly string[]; additionalProperties: false };

export type Obj = Extract<Schema, { type: "object" }>;

/** The first problem with `value`, or null when it matches. */
export function check(schema: Schema, value: unknown, path = "arguments"): string | null {
  switch (schema.type) {
    case "string": {
      if (typeof value !== "string") return `${path} must be text`;
      if (schema.enum && !schema.enum.includes(value)) return `${path} must be one of ${schema.enum.join(", ")}`;
      if (schema.minLength !== undefined && value.trim().length < schema.minLength) return `${path} needs at least ${schema.minLength} characters`;
      if (schema.maxLength !== undefined && value.length > schema.maxLength) return `${path} allows at most ${schema.maxLength} characters`;
      if (schema.pattern && !new RegExp(schema.pattern).test(value)) return `${path} has the wrong format`;
      return null;
    }
    case "integer":
      if (typeof value !== "number" || !Number.isInteger(value)) return `${path} must be a whole number`;
      return value < schema.minimum || value > schema.maximum ? `${path} must be between ${schema.minimum} and ${schema.maximum}` : null;
    case "boolean":
      return typeof value === "boolean" ? null : `${path} must be true or false`;
    case "array": {
      if (!Array.isArray(value)) return `${path} must be a list`;
      if (value.length > schema.maxItems) return `${path} allows at most ${schema.maxItems} items`;
      for (let i = 0; i < value.length; i++) {
        const p = check(schema.items, value[i], `${path}[${i}]`);
        if (p) return p;
      }
      return null;
    }
    case "object": {
      if (value === null || typeof value !== "object" || Array.isArray(value)) return `${path} must be an object`;
      const v = value as Record<string, unknown>;
      for (const k of Object.keys(v)) if (!(k in schema.properties)) return `${path}.${k} is not a known field`;
      for (const k of schema.required ?? []) if (v[k] === undefined) return `${path}.${k} is required`;
      for (const [k, s] of Object.entries(schema.properties)) {
        if (v[k] === undefined) continue;
        const p = check(s, v[k], `${path}.${k}`);
        if (p) return p;
      }
      return null;
    }
  }
}
