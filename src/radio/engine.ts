import { useSyncExternalStore } from "react";
import { classifyError, radioError, type RadioError } from "./errors";
import { probeProtectedPlayback, radioPlatform, type DrmProbe, type RadioPlatform } from "./platform";
import { loadPrefs, savePrefs, type RadioPrefs } from "./prefs";
import { fetchDeveloperToken, type DeveloperToken } from "./token";
import type { MusicPlaylist, MusicProvider, MusicSearchItem, PlaybackSnapshot, ProviderCapabilities, RepeatMode } from "./types";

// Atlas Radio's engine: one module-level owner of the single playback provider and its state. It
// lives outside React, so changing views, entering buildings or re-rendering never restarts music.
// Components read it through useRadio()/useRadioTime() (useSyncExternalStore).

export type Phase = "idle" | "starting" | "ready" | "unavailable" | "error";

export interface RadioState extends PlaybackSnapshot {
  platform: RadioPlatform;
  phase: Phase;
  /** Blocks Atlas Radio (no credentials, couldn't start, signed out). */
  error: RadioError | null;
  /** A one-off problem with the last action; the player keeps working. */
  notice: RadioError | null;
  drm: DrmProbe | null;
  capabilities: ProviderCapabilities | null;
  playlists: { state: "idle" | "loading" | "ready" | "error"; items: MusicPlaylist[]; error?: RadioError };
  prefs: RadioPrefs;
  offline: boolean;
}

const EMPTY_SNAPSHOT: PlaybackSnapshot = { authorized: false, state: "none", nowPlaying: null, duration: 0, volume: 0.7, shuffle: false, repeat: "none", queue: [], queuePosition: -1, storefront: null };

/** Seams for tests: a fake provider and token source. */
export interface EngineDeps {
  platform: () => RadioPlatform;
  token: () => Promise<DeveloperToken>;
  createProvider: (token: string) => Promise<MusicProvider & { renewToken?(t: string): void }>;
  probe: () => Promise<DrmProbe>;
  loadPrefs: () => RadioPrefs;
  savePrefs: (p: RadioPrefs) => void;
  now: () => number;
}

const defaultDeps: EngineDeps = {
  platform: radioPlatform,
  token: () => fetchDeveloperToken(),
  createProvider: async (token) => new (await import("./musickit")).MusicKitWebProvider(token),
  probe: () => probeProtectedPlayback(),
  loadPrefs,
  savePrefs,
  now: () => Date.now(),
};

export function createRadioEngine(deps: EngineDeps = defaultDeps) {
  let state: RadioState = {
    ...EMPTY_SNAPSHOT,
    platform: deps.platform(),
    phase: "idle",
    error: null,
    notice: null,
    drm: null,
    capabilities: null,
    playlists: { state: "idle", items: [] },
    prefs: deps.loadPrefs(),
    offline: typeof navigator !== "undefined" && navigator.onLine === false,
  };
  state.volume = state.prefs.volume;
  let time = 0;
  const listeners = new Set<() => void>();
  const timeListeners = new Set<() => void>();
  let provider: (MusicProvider & { renewToken?(t: string): void }) | null = null;
  let starting: Promise<void> | null = null;
  let renewTimer: ReturnType<typeof setTimeout> | null = null;

  const set = (patch: Partial<RadioState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };
  const setPrefs = (p: RadioPrefs) => {
    deps.savePrefs(p);
    set({ prefs: p });
  };

  function onSnapshot(s: PlaybackSnapshot) {
    const lostAuth = state.authorized && !s.authorized && state.prefs.wasConnected;
    set({ ...s, ...(lostAuth && { error: radioError("authorization_expired"), playlists: { state: "idle", items: [] } }) });
  }

  function scheduleRenewal(expiresAt: number) {
    if (renewTimer) clearTimeout(renewTimer);
    // Renew an hour before expiry (at least a minute from now) without touching playback.
    const wait = Math.max(60_000, expiresAt - deps.now() - 3600_000);
    renewTimer = setTimeout(async () => {
      const t = await deps.token();
      if (t.ok) {
        provider?.renewToken?.(t.token);
        scheduleRenewal(t.expiresAt);
      } else {
        set({ notice: t.error });
        scheduleRenewal(deps.now() + 3600_000 + 5 * 60_000);
      }
    }, wait);
  }

  /** Loads MusicKit and configures it. Safe to call often; does nothing heavy until first use. */
  function start(): Promise<void> {
    if (state.platform === "desktop") {
      if (state.phase === "idle") {
        set({ phase: "unavailable" });
        void deps.probe().then((drm) => set({ drm }));
      }
      return Promise.resolve();
    }
    if (provider || starting) return starting ?? Promise.resolve();
    starting = (async () => {
      set({ phase: "starting", error: null });
      void deps.probe().then((drm) => set({ drm }));
      const t = await deps.token();
      if (!t.ok) {
        set({ phase: "error", error: t.error });
        return;
      }
      try {
        const p = await deps.createProvider(t.token);
        await p.initialize({ snapshot: onSnapshot, time: (s) => { time = s; timeListeners.forEach((l) => l()); }, error: (e) => set({ notice: classifyError(e) }) });
        provider = p;
        scheduleRenewal(t.expiresAt);
        set({ phase: "ready", capabilities: p.capabilities });
        if (state.authorized) {
          // MusicKit kept the earlier sign-in. Apply Atlas's volume and read the playlists.
          void p.setVolume(state.prefs.volume);
          void loadPlaylists();
        } else if (state.prefs.wasConnected) {
          set({ error: radioError("authorization_expired") });
        }
      } catch (e) {
        set({ phase: "error", error: classifyError(e, "init_failed") });
      }
    })().finally(() => {
      starting = null;
    });
    return starting;
  }

  async function act(fn: (p: MusicProvider) => Promise<unknown>) {
    if (!provider) return set({ notice: radioError(state.phase === "error" && state.error ? state.error.code : "not_connected") });
    try {
      set({ notice: null });
      await fn(provider);
    } catch (e) {
      set({ notice: classifyError(e) });
    }
  }

  async function loadPlaylists() {
    if (!provider || !state.authorized) return;
    set({ playlists: { ...state.playlists, state: "loading", error: undefined } });
    try {
      set({ playlists: { state: "ready", items: await provider.getPlaylists() } });
    } catch (e) {
      set({ playlists: { state: "error", items: state.playlists.items, error: classifyError(e, "init_failed") } });
    }
  }

  if (typeof window !== "undefined") {
    window.addEventListener("online", () => set({ offline: false, notice: state.notice?.code === "offline" ? null : state.notice }));
    window.addEventListener("offline", () => set({ offline: true }));
  }

  return {
    getState: () => state,
    getTime: () => time,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    subscribeTime(l: () => void) {
      timeListeners.add(l);
      return () => void timeListeners.delete(l);
    },
    start,
    /** Quietly restores a previous connection after launch, only if the person allowed it. */
    restoreOnLaunch() {
      if (state.platform === "web" && state.prefs.wasConnected && state.prefs.reconnectOnOpen) void start();
    },
    /** Call from a click: Apple opens its own sign-in window, which browsers only allow from a click. */
    async connect() {
      if (!provider) {
        await start();
        if (!provider) return;
      }
      try {
        set({ notice: null });
        await provider.authorize();
        setPrefs({ ...state.prefs, wasConnected: true });
        set({ error: null });
        await provider.setVolume(state.prefs.volume);
        await loadPlaylists();
      } catch (e) {
        set({ notice: classifyError(e, "authorization_declined") });
      }
    },
    async disconnect() {
      setPrefs({ ...state.prefs, wasConnected: false });
      await act((p) => p.disconnect());
      set({ error: null, playlists: { state: "idle", items: [] } });
    },
    loadPlaylists,
    playPlaylist: (id: string) => act((p) => p.playPlaylist(id)),
    playItem: (item: Pick<MusicSearchItem, "kind" | "id">) => act((p) => p.playItem(item)),
    queueNext: (item: Pick<MusicSearchItem, "kind" | "id">) => act((p) => p.queueNext(item)),
    search: async (q: string) => {
      if (!provider) throw radioError("not_connected");
      return provider.search(q);
    },
    toggle: () => act((p) => (state.state === "playing" ? p.pause() : p.play())),
    next: () => act((p) => p.next()),
    previous: () => act((p) => p.previous()),
    seek: (s: number) => act((p) => p.seek(s)),
    jumpTo: (i: number) => act((p) => p.jumpTo(i)),
    setShuffle: (on: boolean) => act((p) => p.setShuffle(on)),
    setRepeat: (m: RepeatMode) => act((p) => p.setRepeat(m)),
    setVolume(v: number) {
      setPrefs({ ...state.prefs, volume: v });
      if (provider) void act((p) => p.setVolume(v));
      else set({ volume: v });
    },
    updatePrefs: (fn: (p: RadioPrefs) => RadioPrefs) => setPrefs(fn(state.prefs)),
    dismissNotice: () => set({ notice: null }),
  };
}

export type RadioEngine = ReturnType<typeof createRadioEngine>;

let engine: RadioEngine | null = null;
/** The one engine for this window. */
export const radio = (): RadioEngine => (engine ??= createRadioEngine());

export function useRadio(): RadioState {
  const e = radio();
  return useSyncExternalStore(e.subscribe, e.getState);
}

/** Playback position only; used by progress bars so the rest of the panel doesn't re-render. */
export function useRadioTime(): number {
  const e = radio();
  return useSyncExternalStore(e.subscribeTime, e.getTime);
}
