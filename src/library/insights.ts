// Document intelligence without a model: what a file says about itself, pulled out by rules and
// always pointing at where it came from (a line number or a JSON path). These are facts from the
// file, never interpretation. File content is untrusted: nothing here follows instructions in it,
// and the result is shown as plain text. AskAtlas interpretation is separate and off in the Library.

import { detectSections } from "./viewers";

export type FindingKind = "summary" | "risk" | "recommendation" | "action" | "done";
export interface Finding {
  kind: FindingKind;
  text: string;
  /** Where in the file: "line 12" or "$.checks[3].status". */
  ref: string;
}
export interface Insights {
  summary: Finding | null;
  findings: Finding[];
  /** Open action items ("- [ ]" or under a next-steps heading) that could become tasks. */
  actions: Finding[];
}

const SUMMARY_KEYS = ["executive_summary", "executiveSummary", "summary", "headline", "overview", "tldr"];
const RISK = /\b(risk|fail(ed|ing|ure)?|error|issue|warn(ing)?|critical|outage|down|broken|vulnerab|breach|overdue|missing|stale|blocked)\b/i;
const REC_HEAD = /recommend|suggest|optimi[sz]ation|improvement/i;
const ACTION_HEAD = /next steps?|action plan|actions?|to ?do|follow[- ]ups?/i;
const RISK_HEAD = /risks?|issues?|findings?|problems?|concerns?|failures?|errors?/i;
const SUMMARY_HEAD = /executive summary|summary|overview|tl;?dr|headline/i;
const MAX = 40;

const clean = (s: string) =>
  s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);

/** Findings from Markdown, structured text (.rpt/.txt) or JSON. */
export function extractInsights(text: string): Insights {
  const t = text.trimStart();
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      return fromJson(JSON.parse(text));
    } catch {
      // not JSON
    }
  }
  return fromText(text);
}

function fromText(text: string): Insights {
  const lines = text.split(/\r?\n/);
  // Heading per line: Markdown "#", plus the structured-text headings the report viewer detects.
  const headAt = new Map<number, { title: string; level: number }>();
  for (const s of detectSections(text)) headAt.set(s.line, { title: s.title, level: s.level });
  lines.forEach((l, i) => {
    const m = /^(#{1,6})\s+(.+)$/.exec(l);
    if (m) headAt.set(i, { title: m[2], level: m[1].length });
  });
  // The section a line sits in: the nearest enclosing heading that names a kind ("## Storage" under
  // "# Recommendations" is still recommendations).
  const KINDS = [SUMMARY_HEAD, ACTION_HEAD, REC_HEAD, RISK_HEAD];
  const stack: { title: string; level: number }[] = [];
  let head = "";
  let summary: Finding | null = null;
  const findings: Finding[] = [];
  const actions: Finding[] = [];
  for (let i = 0; i < lines.length; i++) {
    const h = headAt.get(i);
    if (h) {
      while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop();
      stack.push(h);
      head = [...stack].reverse().find((x) => KINDS.some((k) => k.test(x.title)))?.title ?? h.title;
      continue;
    }
    const raw = lines[i];
    if (/^[=\-~]{3,}\s*$/.test(raw)) continue;
    const line = raw.trim();
    if (!line) continue;
    const ref = `line ${i + 1}`;
    const task = /^[-*]\s+\[( |x|X)\]\s+(.+)$/.exec(line);
    const bullet = /^(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line)?.[1];
    if (!summary && SUMMARY_HEAD.test(head) && !bullet) {
      summary = { kind: "summary", text: clean(line), ref };
      continue;
    }
    if (task) {
      const item = { kind: task[1] === " " ? ("action" as const) : ("done" as const), text: clean(task[2]), ref };
      (item.kind === "action" ? actions : findings).push(item);
      continue;
    }
    if (bullet && ACTION_HEAD.test(head)) actions.push({ kind: "action", text: clean(bullet), ref });
    else if (bullet && REC_HEAD.test(head)) findings.push({ kind: "recommendation", text: clean(bullet), ref });
    else if ((bullet && RISK_HEAD.test(head)) || (bullet && RISK.test(bullet))) findings.push({ kind: "risk", text: clean(bullet ?? line), ref });
    if (findings.length >= MAX && actions.length >= MAX) break;
  }
  // No summary heading: the first prose line, if it reads like a sentence.
  if (!summary) {
    const i = lines.findIndex((l, n) => !headAt.has(n) && /^[A-Z].{30,}[.!]$/.test(l.trim()) && !/^[-*#|>]/.test(l.trim()) && !l.includes("]("));
    if (i >= 0) summary = { kind: "summary", text: clean(lines[i]), ref: `line ${i + 1}` };
  }
  return { summary, findings: findings.slice(0, MAX), actions: actions.slice(0, MAX) };
}

const pathKey = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`);

function fromJson(v: unknown): Insights {
  let summary: Finding | null = null;
  const findings: Finding[] = [];
  const actions: Finding[] = [];
  const walk = (x: unknown, path: string, key: string, depth: number) => {
    if (depth > 6 || findings.length + actions.length > MAX * 2) return;
    if (typeof x === "string") {
      if (!summary && SUMMARY_KEYS.includes(key)) summary = { kind: "summary", text: clean(x), ref: path };
      else if (/recommend|suggest/i.test(key) || /recommend/i.test(path)) findings.push({ kind: "recommendation", text: clean(x), ref: path });
      else if (/next|action|todo|follow/i.test(path)) actions.push({ kind: "action", text: clean(x), ref: path });
      else if (/risk|issue|error|problem/i.test(path)) findings.push({ kind: "risk", text: clean(x), ref: path });
      return;
    }
    if (Array.isArray(x)) {
      x.forEach((y, i) => walk(y, `${path}[${i}]`, key, depth + 1));
      return;
    }
    if (x && typeof x === "object") {
      const o = x as Record<string, unknown>;
      // A check-like record that failed: name it with its status.
      const status = typeof o.status === "string" ? o.status : null;
      const name = typeof o.name === "string" ? o.name : typeof o.title === "string" ? o.title : null;
      if (status && name && /fail|error|warn|down|critical/i.test(status)) findings.push({ kind: "risk", text: `${clean(name)}: ${status}`, ref: path });
      for (const [k, y] of Object.entries(o)) if (!(status && name && (k === "status" || k === "name" || k === "title"))) walk(y, path + pathKey(k), k, depth + 1);
    }
  };
  walk(v, "$", "", 0);
  return { summary, findings: findings.slice(0, MAX), actions: actions.slice(0, MAX) };
}
