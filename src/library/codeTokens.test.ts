import { describe, expect, it } from "vitest";
import { langOf, sandboxedDocument, tokenize } from "./codeTokens";

const kinds = (line: string, lang: Parameters<typeof tokenize>[1]) => tokenize(line, lang).tokens.filter((t) => t.kind !== "plain").map((t) => `${t.kind}:${t.text}`);

describe("Code viewer tokens", () => {
  it("picks a language from extension or MIME", () => {
    expect(langOf("ts", "")).toBe("js");
    expect(langOf("", "text/x-python")).toBe("py");
    expect(langOf("yml", "")).toBe("yaml");
    expect(langOf("svg", "image/svg+xml")).toBe("xml");
    expect(langOf("log", "")).toBe("log");
    expect(langOf("txt", "text/plain")).toBe("plain");
  });

  it("marks keywords, strings, numbers and comments without losing a character", () => {
    const line = 'const n = 42; // "answer"';
    expect(kinds(line, "js")).toEqual(["keyword:const", "number:42", 'comment:// "answer"']);
    expect(tokenize(line, "js").tokens.map((t) => t.text).join("")).toBe(line);
    expect(kinds("SELECT name FROM t -- all", "sql")).toEqual(["keyword:SELECT", "keyword:FROM", "comment:-- all"]);
    expect(kinds("def f(x='a#b'):  # c", "py")).toEqual(["keyword:def", "string:'a#b'", "comment:# c"]);
    expect(kinds("status: active # live", "yaml")).toEqual(["key:status", "comment:# live"]);
  });

  it("carries block comments across lines", () => {
    const a = tokenize("x = 1 /* start", "js");
    expect(a.inBlock).toBe(true);
    const b = tokenize("still */ y", "js", true);
    expect(b.tokens[0]).toEqual({ kind: "comment", text: "still */" });
    expect(b.inBlock).toBe(false);
  });

  it("marks log levels", () => {
    expect(kinds("2026-12-04 12:00 ERROR Upload failed", "log")).toEqual(["level:ERROR"]);
  });

  it("puts a script-blocking policy in front of any HTML", () => {
    const doc = sandboxedDocument('<meta http-equiv="Content-Security-Policy" content="script-src *"><script>alert(1)</script>');
    expect(doc.indexOf("default-src 'none'")).toBeLessThan(doc.indexOf("script-src *"));
    expect(doc).toMatch(/^<!doctype html><meta http-equiv="Content-Security-Policy"/);
  });
});
