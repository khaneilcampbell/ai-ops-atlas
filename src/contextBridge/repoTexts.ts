// Reads the repository files the snapshot is built from, through functions the caller passes in
// (Node's fs in the Vite build and in tests). Fixed paths only: nothing here takes a path from a
// request.

import { SECTIONS } from "../lib/sections";
import type { RepoTexts } from "./snapshot";

export interface RepoFs {
  read(path: string): string;
  list(dir: string): string[];
}

export function readRepoTexts(fs: RepoFs, commit: string | null = null): RepoTexts {
  const yaml = (dir: string) => Object.fromEntries(fs.list(dir).filter((f) => f.endsWith(".yaml")).map((f) => [f, fs.read(`${dir}/${f}`)]));
  return {
    catalog: yaml("catalog"),
    changelog: fs.read("CHANGELOG.md"),
    fragments: fs.list("changelog.d").filter((f) => f.endsWith(".md") && f !== "README.md").map((f) => fs.read(`changelog.d/${f}`)),
    architecture: fs.read("docs/ARCHITECTURE.md"),
    features: fs.read("docs/FEATURE_INVENTORY.md"),
    audit: fs.read("docs/ENGINEERING_AUDIT.md"),
    sections: SECTIONS.map((s) => ({ id: s.id, label: s.label, tabs: s.tabs.map((t) => t.label) })),
    commit,
  };
}
