// Version compare for the Library: a line diff for text and a path diff for JSON. Bounded so a
// large file degrades to "too large to compare here" instead of freezing the page.

export type DiffLine = { op: "same" | "add" | "del"; text: string; a?: number; b?: number };

export const MAX_DIFF_LINES = 4000;

/** Longest-common-subsequence line diff. Returns null when either side is too long. */
export function lineDiff(a: string, b: string): DiffLine[] | null {
  const A = a.split(/\r?\n/);
  const B = b.split(/\r?\n/);
  if (A.length > MAX_DIFF_LINES || B.length > MAX_DIFF_LINES) return null;
  // Trim the shared start and end first: most report versions differ in a few places.
  let s = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let e = 0;
  while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  const a2 = A.slice(s, A.length - e);
  const b2 = B.slice(s, B.length - e);
  const n = a2.length;
  const m = b2.length;
  // The table grows with the changed middle only; past ~4M cells it's too slow for the page.
  if (n * m > 4_000_000) return null;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a2[i] === b2[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DiffLine[] = A.slice(0, s).map((text, i) => ({ op: "same", text, a: i + 1, b: i + 1 }));
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a2[i] === b2[j]) {
      out.push({ op: "same", text: a2[i], a: s + i + 1, b: s + j + 1 });
      i++;
      j++;
    } else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) {
      out.push({ op: "add", text: b2[j], b: s + j + 1 });
      j++;
    } else {
      out.push({ op: "del", text: a2[i], a: s + i + 1 });
      i++;
    }
  }
  for (let k = 0; k < e; k++) out.push({ op: "same", text: A[A.length - e + k], a: A.length - e + k + 1, b: B.length - e + k + 1 });
  return out;
}

/** Only the changed lines with a little context, for display. */
export function hunks(lines: DiffLine[], context = 2): (DiffLine | { op: "gap"; count: number })[] {
  const keep = new Set<number>();
  lines.forEach((l, i) => {
    if (l.op !== "same") for (let k = i - context; k <= i + context; k++) keep.add(k);
  });
  const out: (DiffLine | { op: "gap"; count: number })[] = [];
  let gap = 0;
  lines.forEach((l, i) => {
    if (keep.has(i)) {
      if (gap) out.push({ op: "gap", count: gap });
      gap = 0;
      out.push(l);
    } else gap++;
  });
  if (gap) out.push({ op: "gap", count: gap });
  return out;
}

export type JsonChange = { path: string; op: "added" | "removed" | "changed"; before?: string; after?: string };

const show = (v: unknown) => {
  const s = JSON.stringify(v);
  return s.length > 120 ? `${s.slice(0, 117)}…` : s;
};
const key = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`);

/** Changes between two JSON values by path, at most `limit`. */
export function jsonDiff(a: unknown, b: unknown, limit = 300): JsonChange[] {
  const out: JsonChange[] = [];
  const walk = (x: unknown, y: unknown, path: string) => {
    if (out.length >= limit) return;
    const ox = x !== null && typeof x === "object";
    const oy = y !== null && typeof y === "object";
    if (ox && oy && Array.isArray(x) === Array.isArray(y)) {
      const kx = Object.keys(x as object);
      const ky = Object.keys(y as object);
      for (const k of kx) {
        const p = Array.isArray(x) ? `${path}[${k}]` : path + key(k);
        if (!(k in (y as object))) out.push({ path: p, op: "removed", before: show((x as Record<string, unknown>)[k]) });
        else walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], p);
      }
      for (const k of ky) if (!(k in (x as object))) out.push({ path: Array.isArray(y) ? `${path}[${k}]` : path + key(k), op: "added", after: show((y as Record<string, unknown>)[k]) });
      return;
    }
    if (JSON.stringify(x) !== JSON.stringify(y)) out.push({ path, op: "changed", before: show(x), after: show(y) });
  };
  walk(a, b, "$");
  return out.slice(0, limit);
}
