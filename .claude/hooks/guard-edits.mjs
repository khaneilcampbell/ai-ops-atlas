#!/usr/bin/env node
// PreToolUse hook: stops edits that CLAUDE.md forbids before they cost a review round.
// Exit 2 blocks the tool call and shows the message to Claude. Anything unexpected lets the edit through.
import { readFileSync } from "node:fs";

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}
const file = String(input?.tool_input?.file_path ?? "");
const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const rel = file.startsWith(root) ? file.slice(root.length).replace(/^\/+/, "") : file;

const BLOCK = [
  [/^CHANGELOG\.md$/, "Don't edit CHANGELOG.md (every PR editing its top line conflicted). Add changelog.d/<branch-name>.md with one line instead (CLAUDE.md, Every change)."],
  [/(^|\/)latest\.json$/, "Never edit latest.json; the publish job owns it (CLAUDE.md, Rollback)."],
];
for (const [re, why] of BLOCK) {
  if (re.test(rel)) {
    process.stderr.write(why + "\n");
    process.exit(2);
  }
}
