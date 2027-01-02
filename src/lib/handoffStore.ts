/**
 * When Khaneil opened each Fix with Claude handoff in Claude Code, kept on this device only. It is
 * Atlas's own record of a click, never proof that a session started (see repairStatus).
 */
const KEY = "atlas.fixHandoffs.v1";
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

type Store = Record<string, string>;

function read(): Store {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: Store = {};
    for (const [k, v] of Object.entries(raw)) if (/^[a-f0-9]{8}$/.test(k) && typeof v === "string" && !Number.isNaN(Date.parse(v))) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

export function handoffOpenedAt(key: string): string | undefined {
  return read()[key];
}

export function recordHandoff(key: string, now = new Date()): void {
  const s = read();
  s[key] = now.toISOString();
  for (const [k, v] of Object.entries(s)) if (now.getTime() - Date.parse(v) > KEEP_MS) delete s[k];
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: the handoff still opens, only the reminder is lost */
  }
}

/**
 * The folder on this Mac where Claude Desktop should open a Fix with Claude session (the Atlas
 * clone). Kept on this device only, never in the repository, because it is a path on Khaneil's Mac.
 */
const FOLDER_KEY = "atlas.fixFolder.v1";

/** An absolute (or ~/) path with no control characters; anything else is refused. */
export function validFolder(path: string): string | undefined {
  const p = path.trim().replace(/\/+$/, "");
  // eslint-disable-next-line no-control-regex
  if (!p || p.length > 500 || /[\u0000-\u001f\u007f]/.test(p)) return undefined;
  return p.startsWith("/") || p.startsWith("~/") ? p : undefined;
}

export function fixFolder(): string | undefined {
  try {
    return validFolder(localStorage.getItem(FOLDER_KEY) ?? "");
  } catch {
    return undefined;
  }
}

/** Saves the folder, or clears it when the path is empty. Returns what was saved. */
export function setFixFolder(path: string): string | undefined {
  const p = validFolder(path);
  try {
    if (p) localStorage.setItem(FOLDER_KEY, p);
    else localStorage.removeItem(FOLDER_KEY);
  } catch {
    /* storage unavailable: the link opens without a folder */
  }
  return p;
}
