// A small, safe highlighter for the Library's code viewer: splits one line into tokens (comment,
// string, number, keyword, log level, plain). It never builds HTML; the viewer draws each token as a
// React text span. Deliberately simple: a line at a time, no multi-line state beyond block comments.

export type TokenKind = "comment" | "string" | "number" | "keyword" | "level" | "key" | "plain";
export interface Token {
  kind: TokenKind;
  text: string;
}
export type CodeLang = "js" | "py" | "sql" | "yaml" | "xml" | "log" | "html" | "plain";

const KEYWORDS: Record<CodeLang, Set<string>> = {
  js: new Set("const let var function return if else for while do switch case break continue new class extends import from export default async await try catch finally throw typeof instanceof in of null undefined true false this interface type enum implements".split(" ")),
  py: new Set("def return if elif else for while in not and or is None True False class import from as with try except finally raise lambda yield pass break continue global async await".split(" ")),
  sql: new Set("select from where and or not insert into values update set delete create table index alter drop join left right inner outer on group by order having limit offset as distinct union all null is in like between case when then else end primary key references default exists".split(" ")),
  yaml: new Set(["true", "false", "null", "yes", "no", "on", "off"]),
  xml: new Set(),
  html: new Set(),
  log: new Set(),
  plain: new Set(),
};

export function langOf(ext: string, mime: string): CodeLang {
  const e = ext.toLowerCase();
  if (["js", "mjs", "cjs", "ts", "tsx", "jsx"].includes(e) || /javascript|typescript/.test(mime)) return "js";
  if (e === "py" || /python/.test(mime)) return "py";
  if (e === "sql" || /sql/.test(mime)) return "sql";
  if (e === "yaml" || e === "yml" || /yaml/.test(mime)) return "yaml";
  if (e === "html" || e === "htm" || mime === "text/html") return "html";
  if (e === "xml" || e === "svg" || /xml/.test(mime)) return "xml";
  if (e === "log" || mime === "text/x-log") return "log";
  return "plain";
}

const LEVEL = /\b(FATAL|ERROR|ERR|WARN(?:ING)?|INFO|DEBUG|TRACE)\b/;

/** Tokens for one line. `inBlock` carries an open /* comment or <!-- comment across lines. */
export function tokenize(line: string, lang: CodeLang, inBlock = false): { tokens: Token[]; inBlock: boolean } {
  const out: Token[] = [];
  const push = (kind: TokenKind, text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  if (lang === "plain") return { tokens: [{ kind: "plain", text: line }], inBlock: false };
  if (lang === "log") {
    const m = LEVEL.exec(line);
    if (!m) return { tokens: [{ kind: "plain", text: line }], inBlock: false };
    push("plain", line.slice(0, m.index));
    push("level", m[0]);
    push("plain", line.slice(m.index + m[0].length));
    return { tokens: out, inBlock: false };
  }
  const blockOpen = lang === "xml" || lang === "html" ? "<!--" : "/*";
  const blockClose = lang === "xml" || lang === "html" ? "-->" : "*/";
  const lineComment = lang === "py" || lang === "yaml" ? "#" : lang === "sql" ? "--" : lang === "js" ? "//" : null;
  let i = 0;
  if (inBlock) {
    const end = line.indexOf(blockClose);
    if (end === -1) return { tokens: [{ kind: "comment", text: line }], inBlock: true };
    push("comment", line.slice(0, end + blockClose.length));
    i = end + blockClose.length;
  }
  // YAML keys: "name:" at the start of a line.
  if (lang === "yaml" && i === 0) {
    const k = /^(\s*-?\s*)([\w.\- "']+?)(:)(\s|$)/.exec(line);
    if (k) {
      push("plain", k[1]);
      push("key", k[2]);
      push("plain", k[3]);
      i = k[1].length + k[2].length + 1;
    }
  }
  let word = "";
  const flush = () => {
    if (!word) return;
    const kw = lang === "sql" ? KEYWORDS.sql.has(word.toLowerCase()) : KEYWORDS[lang].has(word);
    push(/^\d[\d_.]*$/.test(word) ? "number" : kw ? "keyword" : "plain", word);
    word = "";
  };
  while (i < line.length) {
    const rest = line.slice(i);
    if (rest.startsWith(blockOpen) && lang !== "py" && lang !== "yaml") {
      flush();
      const end = line.indexOf(blockClose, i + blockOpen.length);
      if (end === -1) {
        push("comment", rest);
        return { tokens: out, inBlock: true };
      }
      push("comment", line.slice(i, end + blockClose.length));
      i = end + blockClose.length;
      continue;
    }
    if (lineComment && rest.startsWith(lineComment) && !(lang === "yaml" && i > 0 && !/\s/.test(line[i - 1]))) {
      flush();
      push("comment", rest);
      break;
    }
    const ch = line[i];
    if (ch === '"' || ch === "'" || (ch === "`" && lang === "js")) {
      flush();
      let j = i + 1;
      while (j < line.length && line[j] !== ch) j += line[j] === "\\" ? 2 : 1;
      push("string", line.slice(i, Math.min(line.length, j + 1)));
      i = j + 1;
      continue;
    }
    if (/[\w$]/.test(ch)) {
      word += ch;
      i++;
      continue;
    }
    flush();
    push("plain", ch);
    i++;
  }
  flush();
  return { tokens: out, inBlock: false };
}

/** The HTML viewer's frame content: the file as-is behind a policy that blocks scripts, network and forms. */
export const SANDBOX_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'";
export function sandboxedDocument(html: string): string {
  // Our policy goes first; a policy inside the file can only add restrictions, never lift ours.
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${SANDBOX_POLICY}"><meta name="referrer" content="no-referrer">${html}`;
}
