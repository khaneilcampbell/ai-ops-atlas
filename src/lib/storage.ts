// Local, non-secret persistence (preferences and cached GitHub metadata).
// Never store tokens here: those live in the macOS Keychain via the Rust side.
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`atlas:${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

// Caches Atlas can always fetch again. When local storage is full (about 5 MB in the Mac app),
// these are dropped first so tasks, workflow runs and settings can still be saved.
export const DISPOSABLE_KEYS = ["atlas:etags", "atlas:repoCache"] as const;

/** Removes the refetchable caches. Returns how many characters that freed. */
export function freeDisposable(except?: string): number {
  let freed = 0;
  for (const k of DISPOSABLE_KEYS) {
    if (k === except) continue;
    try {
      freed += localStorage.getItem(k)?.length ?? 0;
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
  return freed;
}

/**
 * Writes a raw value; if storage is full, drops the refetchable caches and tries once more.
 * Throws if it still can't be saved, so callers can tell the person.
 */
export function writeWithRoom(fullKey: string, raw: string) {
  try {
    localStorage.setItem(fullKey, raw);
  } catch (first) {
    if (!freeDisposable(fullKey)) throw first;
    localStorage.setItem(fullKey, raw);
  }
}

export function save(key: string, value: unknown) {
  try {
    writeWithRoom(`atlas:${key}`, JSON.stringify(value));
  } catch {
    /* storage full or unavailable: the app still works without the cache */
  }
}

export function remove(key: string) {
  try {
    localStorage.removeItem(`atlas:${key}`);
  } catch {
    /* ignore */
  }
}

/** Where a device store keeps its file: local storage on this device, or memory in tests. */
export interface Backend {
  read(): string | null;
  write(raw: string): void;
  /** Calls back when another window changed the stored data. */
  watch?(fn: () => void): () => void;
}

/**
 * The local-storage file behind a device store (tasks, workflow runs, executive, operations, ...).
 * Reads never throw; writes free the refetchable caches when storage is full, then throw if it is
 * still full so the store can tell the person; another window's change calls `watch`.
 */
export function localStorageBackend(fullKey: string): Backend {
  return {
    read: () => {
      try {
        return localStorage.getItem(fullKey);
      } catch {
        return null;
      }
    },
    write: (raw) => writeWithRoom(fullKey, raw),
    watch: (fn) => {
      const on = (e: StorageEvent) => e.key === fullKey && fn();
      window.addEventListener("storage", on);
      return () => window.removeEventListener("storage", on);
    },
  };
}

/** A store file kept in memory, for tests and previews. */
export function memoryBackend(initial: string | null = null): Backend {
  let raw = initial;
  return { read: () => raw, write: (r) => void (raw = r) };
}
