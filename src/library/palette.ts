// Library accent colors: one named accent per category and per smart collection, so the same
// purpose reads in the same color in the navigation, the Home tiles, the grid cards and the
// category chips. Only names live here; the colors themselves are CSS variables in
// src/styles/library.css (`.acc-<name>`), so screens stay themeable and logic never holds a hex.

import type { ArtifactCategory } from "./taxonomy";

export const ACCENTS = ["blue", "plum", "green", "teal", "ochre", "rust", "slate", "rose", "indigo", "red", "gold"] as const;
export type Accent = (typeof ACCENTS)[number];

export const CATEGORY_ACCENT: Record<ArtifactCategory, Accent> = {
  reports: "blue",
  documents: "plum",
  spreadsheets: "green",
  "structured-data": "slate",
  intelligence: "gold",
  research: "teal",
  recommendations: "ochre",
  "action-plans": "rust",
  "execution-logs": "slate",
  media: "rose",
  engineering: "indigo",
  financial: "green",
  archived: "slate",
};

/** Keyed by SMART_COLLECTIONS id (src/library/collections.ts). Unknown ids fall back to gold. */
export const COLLECTION_ACCENT: Record<string, Accent> = {
  "system-health": "blue",
  "benjaire-business": "ochre",
  "website-ops": "teal",
  security: "red",
  career: "plum",
  financial: "green",
  engineering: "indigo",
  research: "teal",
  executive: "gold",
};

export const accentClass = (a: Accent | undefined) => `acc-${a ?? "gold"}`;
export const categoryAccent = (c: ArtifactCategory | null | undefined) => accentClass(c ? CATEGORY_ACCENT[c] : undefined);
export const collectionAccent = (id: string) => accentClass(COLLECTION_ACCENT[id]);
