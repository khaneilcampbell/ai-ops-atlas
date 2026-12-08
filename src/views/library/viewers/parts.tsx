import { useMemo, useState, type ReactNode } from "react";
import { Icon } from "../../../components/Icon";
import { CopyButton as SharedCopy } from "../../../components/bits";

// Small pieces every Library viewer shares: search box, segmented switch, copy, highlighted text
// and the sortable table. Kept apart so viewers in other files use them without an import cycle.

/** Marks every match of `q` (case-insensitive) in `s`. */
export function highlight(s: string, q: string): ReactNode {
  if (!q) return s;
  const lower = s.toLowerCase();
  const needle = q.toLowerCase();
  const out: ReactNode[] = [];
  let at = 0;
  let i = lower.indexOf(needle);
  while (i !== -1 && out.length < 200) {
    if (i > at) out.push(s.slice(at, i));
    out.push(<mark key={i}>{s.slice(i, i + q.length)}</mark>);
    at = i + q.length;
    i = lower.indexOf(needle, at);
  }
  out.push(s.slice(at));
  return out;
}

export function SearchBox({ value, onChange, label, count }: { value: string; onChange: (s: string) => void; label: string; count?: number }) {
  return (
    <label className="lib-viewer-search">
      <Icon name="search" size={13} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} />
      {value && count !== undefined && <span className="lib-sub" aria-live="polite">{count} match{count === 1 ? "" : "es"}</span>}
    </label>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="lib-seg" role="group" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" className={k === value ? "on" : ""} aria-pressed={k === value} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** The shared copy button (src/components/bits.tsx), icon-only in viewer toolbars. */
export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  return <SharedCopy text={() => value} title={label} compact />;
}

export function SortableTable({ head, rows, q = "", limit = 200 }: { head: string[]; rows: string[][]; q?: string; limit?: number }) {
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const [max, setMax] = useState(limit);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const num = (s: string) => (s.trim() !== "" && !Number.isNaN(Number(s.replace(/[$,%]/g, ""))) ? Number(s.replace(/[$,%]/g, "")) : null);
    return [...rows].sort((a, b) => {
      const x = a[sort.col] ?? "";
      const y = b[sort.col] ?? "";
      const nx = num(x);
      const ny = num(y);
      return (nx !== null && ny !== null ? nx - ny : x.localeCompare(y)) * sort.dir;
    });
  }, [rows, sort]);
  return (
    <div className="lib-preview table">
      <table>
        <thead>
          <tr>
            {head.map((c, i) => (
              <th key={i} aria-sort={sort?.col === i ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                <button type="button" onClick={() => setSort(sort?.col === i ? { col: i, dir: sort.dir === 1 ? -1 : 1 } : { col: i, dir: 1 })}>
                  {c}
                  {sort?.col === i ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, max).map((r, i) => (
            <tr key={i}>
              {head.map((_, j) => (
                <td key={j} className={/^-?[$]?[\d,.]+%?$/.test((r[j] ?? "").trim()) ? "num" : undefined}>{highlight(r[j] ?? "", q)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {sorted.length > max && (
        <button type="button" className="lib-link" onClick={() => setMax(max + limit)}>
          Show {Math.min(limit, sorted.length - max)} more of {sorted.length - max} rows
        </button>
      )}
    </div>
  );
}

