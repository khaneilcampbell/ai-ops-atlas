import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SECTION_FOLD } from "./overviewFolds";

// Links open a group and scroll to a section inside it. If a section moves to another group, the
// link silently does nothing, so this reads MissionControl.tsx and checks where each one sits.
const page = readFileSync(new URL("../MissionControl.tsx", import.meta.url), "utf8");

function foldAt(at: number): string | null {
  const before = page.slice(0, at);
  const open = before.lastIndexOf("<Fold id=\"");
  const close = before.lastIndexOf("</Fold>");
  if (open < 0 || close > open) return null;
  return before.slice(open + 10).split("\"")[0];
}

// A section may sit in a shared block (`const work = (...)`, which the Missions view also shows); then
// the group is where that block is placed on Overview.
function foldOf(id: string): string | null {
  const at = page.indexOf(`id="${id}"`);
  if (at < 0) return null;
  const block = /const (\w+) = \(/g;
  let owner: string | null = null;
  for (let m = block.exec(page); m && m.index < at; m = block.exec(page)) {
    const end = page.indexOf("\n  );", m.index);
    if (end > at) owner = m[1];
  }
  return owner ? foldAt(page.indexOf(`{${owner}}`, page.indexOf("<Fold id=\""))) : foldAt(at);
}

describe("Mission Control sections", () => {
  for (const [section, fold] of Object.entries(SECTION_FOLD)) {
    it(`${section} sits in the ${fold} group`, () => expect(foldOf(section)).toBe(fold));
  }
});
