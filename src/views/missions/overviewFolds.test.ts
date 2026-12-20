import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SECTION_FOLD } from "./overviewFolds";

// Links open a group and scroll to a section inside it. If a section moves to another group, the
// link silently does nothing, so this reads MissionControl.tsx and checks where each one sits.
const page = readFileSync(new URL("../MissionControl.tsx", import.meta.url), "utf8");

function foldOf(id: string): string | null {
  const at = page.indexOf(`id="${id}"`);
  if (at < 0) return null;
  const before = page.slice(0, at);
  const open = before.lastIndexOf("<Fold id=\"");
  const close = before.lastIndexOf("</Fold>");
  if (open < 0 || close > open) return null;
  return before.slice(open + 10).split("\"")[0];
}

describe("Mission Control sections", () => {
  for (const [section, fold] of Object.entries(SECTION_FOLD)) {
    it(`${section} sits in the ${fold} group`, () => expect(foldOf(section)).toBe(fold));
  }
});
