// Atlas Intelligence Library: what an artifact is FOR, kept apart from what format it is in.
// `format` (src/library/model.ts) says how the bytes are encoded (PDF, spreadsheet, JSON...);
// `category` says the business purpose (a report, an action plan, an execution log...). A category
// is derived from metadata the Library already holds (MIME type, title, output key, workflow, how it
// arrived), so nothing is copied or moved: one stored file, one category, any number of collections.
// A manual correction (Phase 2, column `category_override` in db/d1/library/0002) wins over the
// derived value. The rules are deterministic and explainable: `reason` says which rule matched.

import { normalMime, type OutputFormat } from "./model";

export const CATEGORIES = [
  "reports",
  "documents",
  "spreadsheets",
  "structured-data",
  "intelligence",
  "research",
  "recommendations",
  "action-plans",
  "execution-logs",
  "media",
  "engineering",
  "financial",
  "archived",
] as const;
export type ArtifactCategory = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<ArtifactCategory, string> = {
  reports: "Reports",
  documents: "Documents",
  spreadsheets: "Spreadsheets",
  "structured-data": "Structured Data",
  intelligence: "Intelligence & Insights",
  research: "Research",
  recommendations: "Recommendations",
  "action-plans": "Action Plans",
  "execution-logs": "Execution Logs",
  media: "Media & Visualizations",
  engineering: "Engineering & Code",
  financial: "Financial Records",
  archived: "Archived Outputs",
};

export const isCategory = (s: unknown): s is ArtifactCategory => typeof s === "string" && (CATEGORIES as readonly string[]).includes(s);

/** What classification reads. All of it is already stored on a version. */
export interface ClassifyInput {
  title: string;
  mime: string;
  format: OutputFormat;
  outputKey?: string | null;
  workflow?: string | null;
  via?: string | null;
  /** Set when the version was archived (Phase 2, `archived_at`). */
  archived?: boolean;
}

export interface Classification {
  category: ArtifactCategory;
  /** A finer label inside the category, e.g. "work-report", "run-record", "issue-log". */
  subtype: string;
  /** Which rule matched, shown on hover so a wrong guess is easy to correct. */
  reason: string;
}

const EXT_BY_MIME: Record<string, string> = {
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
  "text/tab-separated-values": "tsv",
  "application/json": "json",
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "text/x-log": "log",
  "application/x-yaml": "yaml",
  "application/yaml": "yaml",
  "text/yaml": "yaml",
  "application/xml": "xml",
  "text/xml": "xml",
  "text/html": "html",
  "application/javascript": "js",
  "text/javascript": "js",
  "application/typescript": "ts",
  "text/x-python": "py",
  "application/sql": "sql",
};

const KNOWN_EXT = new Set([...Object.values(EXT_BY_MIME), "rpt", "tsx", "jsx", "yml", "mjs", "cjs"]);

/**
 * The file extension: from the original filename or title when it ends in a known one (".rpt" has no
 * registered MIME type, so only its name says what it is), else from the MIME type.
 */
export function extensionOf(name: string | null | undefined, mime: string): string {
  const m = /\.([a-z0-9]{1,5})$/i.exec((name ?? "").trim());
  const fromName = m?.[1].toLowerCase();
  if (fromName && KNOWN_EXT.has(fromName)) return fromName === "yml" ? "yaml" : fromName;
  return EXT_BY_MIME[normalMime(mime)] ?? fromName ?? "";
}

type Rule = { test: RegExp; category: ArtifactCategory; subtype: string };

// Purpose rules, most specific first. They read the title, output key and workflow together.
const PURPOSE: Rule[] = [
  { test: /\bwork[- ]report\b/, category: "reports", subtype: "work-report" },
  // Agent Intelligence Report files (Dec 15, 2026): "<Agent> — Intelligence Report (PDF)", "… Workbook (XLSX)", "… Data (JSON)".
  { test: /\bintelligence (report|workbook|data)\b/, category: "reports", subtype: "work-report" },
  { test: /\bself[- ]reports?\b/, category: "reports", subtype: "agent-self-reports" },
  { test: /\b(run|run[- ]record|execution[- ]log|activity[- ]log|source[- ]log|sources)\b/, category: "execution-logs", subtype: "run-record" },
  { test: /\b(next[- ]steps|action[- ]plan|remediation[- ]plan|to[- ]?do)\b/, category: "action-plans", subtype: "action-plan" },
  { test: /\b(recommendations?|optimi[sz]ation)\b/, category: "recommendations", subtype: "recommendations" },
  { test: /\b(issue[- ]log|findings)\b/, category: "reports", subtype: "issue-log" },
  { test: /\b(fixes|changes?[- ]summary|applied)\b/, category: "reports", subtype: "change-summary" },
  { test: /\b(invoice|expense|ledger|finance|financial|budget|spend|p&l|trade|portfolio[- ]value)\b/, category: "financial", subtype: "financial-record" },
  { test: /\b(price[- ]watch|prices|market[- ]research|research|discovery|competitor|survey)\b/, category: "research", subtype: "research" },
  { test: /\b(brief|briefing|insights?|intelligence|opportunit(y|ies)|alignment|consistency|experience)\b/, category: "intelligence", subtype: "insight" },
  { test: /\b(security|detection|vulnerab|incident)\b/, category: "intelligence", subtype: "security" },
  { test: /\b(report|review|assessment|health|reliability|audit|summary)\b/, category: "reports", subtype: "report" },
];

const CODE_EXT = new Set(["js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "sql", "yaml", "xml", "html"]);

/** The category an artifact belongs to, and why. */
export function classify(a: ClassifyInput): Classification {
  if (a.archived) return { category: "archived", subtype: "archived", reason: "Archived" };
  const mime = normalMime(a.mime);
  const ext = extensionOf(a.title, mime);
  if (mime.startsWith("image/")) return { category: "media", subtype: ext === "svg" ? "vector" : "image", reason: "Image file" };
  if (ext === "log") return { category: "execution-logs", subtype: "log", reason: "Log file" };
  if (CODE_EXT.has(ext)) return { category: "engineering", subtype: ext, reason: `${ext.toUpperCase()} source or configuration` };
  if (a.format === "report" || a.via === "agent_report") return { category: "reports", subtype: "agent-report", reason: "Agent report" };
  // Words in titles and keys: "system-health-next-steps" reads as "system health next steps".
  const words = [a.title, a.outputKey ?? "", a.workflow ?? ""].join(" ").toLowerCase().replace(/[_:.-]+/g, " ");
  for (const r of PURPOSE) if (r.test.test(words)) return { category: r.category, subtype: r.subtype, reason: `Named “${(r.test.exec(words)?.[0] ?? "").trim()}”` };
  switch (a.format) {
    case "spreadsheet":
      return { category: "spreadsheets", subtype: ext || "table", reason: "Spreadsheet file" };
    case "data":
      return { category: "structured-data", subtype: "json", reason: "Structured data file" };
    case "pdf":
      return { category: "documents", subtype: "pdf", reason: "PDF document" };
    case "document":
    case "text":
      return { category: "documents", subtype: ext || "text", reason: "Text document" };
    default:
      return { category: "documents", subtype: ext || "file", reason: "Other file" };
  }
}
