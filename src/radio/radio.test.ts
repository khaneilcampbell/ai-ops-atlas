import { describe, expect, it, vi } from "vitest";
import { createRadioEngine, type EngineDeps } from "./engine";
import { classifyError } from "./errors";
import { mapItem, mapPlaybackState, mapPlaylist, mapSearch, queueDescriptor, repeatValue, mapRepeat } from "./musickit";
import { probeProtectedPlayback } from "./platform";
import { categoriesOf, DEFAULT_CATEGORIES, DEFAULT_PREFS, normalizePrefs, renameCategory, setBuildingSuggestion, suggestionFor, toggleCategory, toggleFavorite, type RadioPrefs } from "./prefs";
import { artworkUrl, type MusicProvider, type PlaybackSnapshot, type ProviderEvents } from "./types";

const pl = { id: "p.abc", name: "Focus" };

describe("Atlas Radio preferences", () => {
  it("always has the seven Atlas categories, keeps custom labels, and drops junk", () => {
    const p = normalizePrefs({ volume: 7, favorites: [pl, { id: 3 }], categories: [{ id: "deep-work", label: "  Heads down ", playlists: [pl] }, { id: "mine", label: "Gym", playlists: [] }, { nope: 1 }], defaultPlaylist: "x" });
    expect(p.categories.map((c) => c.id)).toEqual([...DEFAULT_CATEGORIES.map((c) => c.id), "mine"]);
    expect(p.categories.find((c) => c.id === "deep-work")).toEqual({ id: "deep-work", label: "Heads down", playlists: [pl] });
    expect(p.volume).toBe(1);
    expect(p.favorites).toEqual([pl]);
    expect(p.defaultPlaylist).toBeNull();
    expect(normalizePrefs(null)).toEqual(DEFAULT_PREFS);
  });

  it("toggles favorites and labels without touching Apple Music data", () => {
    let p = toggleFavorite(DEFAULT_PREFS, pl);
    expect(p.favorites).toEqual([pl]);
    p = toggleCategory(toggleCategory(p, "after-hours", pl), "creative", pl);
    expect(categoriesOf(p, pl.id)).toEqual(["creative", "after-hours"]);
    p = toggleCategory(p, "creative", pl);
    expect(categoriesOf(p, pl.id)).toEqual(["after-hours"]);
    expect(toggleFavorite(p, pl).favorites).toEqual([]);
  });

  it("renames a label but never to blank", () => {
    expect(renameCategory(DEFAULT_PREFS, "after-hours", "Late night").categories.find((c) => c.id === "after-hours")!.label).toBe("Late night");
    expect(renameCategory(DEFAULT_PREFS, "after-hours", "   ")).toBe(DEFAULT_PREFS);
  });

  it("a building only suggests playlists from its assigned label", () => {
    const key = "service:financial:banks";
    let p: RadioPrefs = setBuildingSuggestion(DEFAULT_PREFS, key, "business-ops");
    expect(suggestionFor(p, key)).toBeNull(); // label has no playlists yet
    p = toggleCategory(p, "business-ops", pl);
    expect(suggestionFor(p, key)).toMatchObject({ category: { id: "business-ops" }, playlists: [pl] });
    expect(suggestionFor(setBuildingSuggestion(p, key, null), key)).toBeNull();
  });
});

describe("MusicKit mapping", () => {
  it("maps playback states and repeat modes", () => {
    expect([0, 1, 2, 3, 4, 5, 8, 10, 99].map(mapPlaybackState)).toEqual(["none", "loading", "playing", "paused", "stopped", "ended", "waiting", "ended", "none"]);
    expect([0, 1, 2].map(mapRepeat)).toEqual(["none", "one", "all"]);
    expect(repeatValue("all")).toBe(2);
  });

  it("maps a media item and fills artwork templates", () => {
    const t = mapItem({ id: "1", attributes: { name: "Song", artistName: "Artist", albumName: "Album", durationInMillis: 200000, artwork: { url: "https://is1-ssl.mzstatic.com/x/{w}x{h}bb.jpg", bgColor: "112233" } } });
    expect(t).toEqual({ id: "1", title: "Song", artist: "Artist", album: "Album", durationMs: 200000, artwork: { url: "https://is1-ssl.mzstatic.com/x/{w}x{h}bb.jpg", bg: "112233" } });
    expect(artworkUrl(t!.artwork, 80)).toBe("https://is1-ssl.mzstatic.com/x/80x80bb.jpg");
    expect(mapItem(undefined)).toBeNull();
  });

  it("maps library playlists and search results", () => {
    expect(mapPlaylist({ id: "p.1", attributes: { name: "Mine" } }, "library")).toEqual({ id: "p.1", name: "Mine", trackCount: undefined, artwork: undefined, description: undefined, source: "library" });
    const r = mapSearch({ songs: { data: [{ id: "s", attributes: { name: "S", artistName: "A" } }] }, artists: { data: [{ id: "a", attributes: { name: "A" } }] } });
    expect(r.songs).toEqual([{ kind: "songs", id: "s", title: "S", subtitle: "A", artwork: undefined, url: undefined }]);
    expect(r.artists[0].subtitle).toBeUndefined();
    expect(r.albums).toEqual([]);
  });

  it("queues songs, albums and playlists, never artists", () => {
    expect(queueDescriptor({ kind: "songs", id: "1" })).toEqual({ song: "1" });
    expect(queueDescriptor({ kind: "playlists", id: "p.1" })).toEqual({ playlist: "p.1" });
    expect(queueDescriptor({ kind: "artists", id: "1" })).toBeNull();
  });
});

describe("error states", () => {
  it("maps MusicKit errors to Atlas's codes", () => {
    expect(classifyError({ errorCode: "SUBSCRIPTION_ERROR" }).code).toBe("subscription_unavailable");
    expect(classifyError({ errorCode: "AUTHORIZATION_ERROR" }).code).toBe("authorization_declined");
    expect(classifyError({ status: 401 }).code).toBe("authorization_expired");
    expect(classifyError({ errorCode: "CONTENT_RESTRICTED" }).code).toBe("region_restricted");
    expect(classifyError({ errorCode: "MEDIA_KEY" }).code).toBe("playback_unsupported");
    expect(classifyError(new Error("Failed to fetch")).code).toBe("offline");
    expect(classifyError({ errorCode: "CONTENT_UNAVAILABLE" }, "playlist_unavailable").code).toBe("playlist_unavailable");
    expect(classifyError({ code: "credentials_missing", message: "x" })).toEqual({ code: "credentials_missing", message: "x" });
  });
});

describe("protected playback probe", () => {
  it("reports FairPlay, Widevine or why neither works", async () => {
    const only = (id: string) => ({ requestMediaKeySystemAccess: vi.fn(async (k: string) => { if (k !== id) throw new Error("no"); return {} as MediaKeySystemAccess; }) });
    expect(await probeProtectedPlayback(only("com.apple.fps"))).toEqual({ supported: true, system: "FairPlay" });
    expect(await probeProtectedPlayback(only("com.widevine.alpha"))).toEqual({ supported: true, system: "Widevine" });
    expect((await probeProtectedPlayback(only("none"))).supported).toBe(false);
    expect((await probeProtectedPlayback({} as Navigator)).supported).toBe(false);
  });
});

/* ── Engine with a fake provider (no Apple calls) ───────────── */

function fakeProvider() {
  let events: ProviderEvents | null = null;
  const snap: PlaybackSnapshot = { authorized: false, state: "none", nowPlaying: null, duration: 0, volume: 1, shuffle: false, repeat: "none", queue: [], queuePosition: -1, storefront: "us" };
  const emit = (p: Partial<PlaybackSnapshot>) => { Object.assign(snap, p); events?.snapshot({ ...snap }); };
  const p: MusicProvider & { emit: typeof emit; renewToken: (t: string) => void } = {
    kind: "musickit-web",
    capabilities: { shuffle: true, repeat: true, queueJump: true, queueAdd: true, queueRemove: false, volume: true },
    initialize: vi.fn(async (e: ProviderEvents) => { events = e; e.snapshot({ ...snap }); }),
    authorize: vi.fn(async () => emit({ authorized: true })),
    disconnect: vi.fn(async () => emit({ authorized: false, state: "stopped" })),
    getPlaylists: vi.fn(async () => [{ id: "p.1", name: "Mine", source: "library" as const }]),
    search: vi.fn(),
    playPlaylist: vi.fn(async () => emit({ state: "playing", nowPlaying: { id: "1", title: "Song", artist: "A" } })),
    playItem: vi.fn(),
    queueNext: vi.fn(),
    play: vi.fn(async () => emit({ state: "playing" })),
    pause: vi.fn(async () => emit({ state: "paused" })),
    next: vi.fn(), previous: vi.fn(), seek: vi.fn(),
    setVolume: vi.fn(async (v: number) => emit({ volume: v })),
    setShuffle: vi.fn(), setRepeat: vi.fn(), jumpTo: vi.fn(),
    dispose: vi.fn(),
    emit,
    renewToken: vi.fn<(t: string) => void>(),
  };
  return p;
}

function deps(over: Partial<EngineDeps> = {}) {
  const provider = fakeProvider();
  let saved: RadioPrefs = DEFAULT_PREFS;
  const d: EngineDeps = {
    platform: () => "web",
    token: vi.fn(async () => ({ ok: true as const, token: "dev.tok.en", expiresAt: Date.now() + 12 * 3600_000 })),
    createProvider: vi.fn(async () => provider),
    probe: async () => ({ supported: true as const, system: "FairPlay" as const }),
    loadPrefs: () => saved,
    savePrefs: (p) => { saved = p; },
    now: () => Date.now(),
    ...over,
  };
  return { d, provider, prefs: () => saved };
}

describe("radio engine", () => {
  it("starts one provider however often it's asked, and connects from a click", async () => {
    const { d, provider, prefs } = deps();
    const e = createRadioEngine(d);
    await Promise.all([e.start(), e.start(), e.start()]);
    expect(d.createProvider).toHaveBeenCalledTimes(1);
    expect(e.getState()).toMatchObject({ phase: "ready", authorized: false, error: null });
    await e.connect();
    expect(provider.authorize).toHaveBeenCalledTimes(1);
    expect(provider.setVolume).toHaveBeenCalledWith(DEFAULT_PREFS.volume);
    expect(e.getState().authorized).toBe(true);
    expect(e.getState().playlists).toMatchObject({ state: "ready", items: [{ id: "p.1" }] });
    expect(prefs().wasConnected).toBe(true);
    await e.start();
    expect(d.createProvider).toHaveBeenCalledTimes(1);
  });

  it("state comes only from provider events, so playback reflects MusicKit", async () => {
    const { d } = deps();
    const e = createRadioEngine(d);
    await e.start();
    await e.connect();
    await e.playPlaylist("p.1");
    expect(e.getState()).toMatchObject({ state: "playing", nowPlaying: { title: "Song" } });
    await e.toggle();
    expect(e.getState().state).toBe("paused");
  });

  it("names missing credentials and never creates a provider", async () => {
    const { d } = deps({ token: async () => ({ ok: false as const, error: { code: "credentials_missing" as const, message: "missing" } }) });
    const e = createRadioEngine(d);
    await e.start();
    expect(e.getState()).toMatchObject({ phase: "error", error: { code: "credentials_missing" } });
    expect(d.createProvider).not.toHaveBeenCalled();
    await e.toggle();
    expect(e.getState().notice?.code).toBe("credentials_missing");
  });

  it("an expired Apple sign-in shows as expired, not as a working player", async () => {
    const { d, provider } = deps();
    const e = createRadioEngine(d);
    await e.start();
    await e.connect();
    provider.emit({ authorized: false });
    expect(e.getState().error?.code).toBe("authorization_expired");
  });

  it("a declined sign-in is a notice and doesn't mark the account connected", async () => {
    const { d, provider, prefs } = deps();
    provider.authorize = vi.fn(async () => { throw { errorCode: "AUTHORIZATION_ERROR" }; });
    const e = createRadioEngine(d);
    await e.start();
    await e.connect();
    expect(e.getState().notice?.code).toBe("authorization_declined");
    expect(prefs().wasConnected).toBe(false);
  });

  it("the Mac app doesn't start MusicKit; it says why", async () => {
    const { d } = deps({ platform: () => "desktop" });
    const e = createRadioEngine(d);
    await e.start();
    expect(e.getState().phase).toBe("unavailable");
    expect(d.token).not.toHaveBeenCalled();
    expect(d.createProvider).not.toHaveBeenCalled();
  });

  it("restores a previous connection on launch only when allowed", async () => {
    const off = deps({ loadPrefs: () => ({ ...DEFAULT_PREFS, wasConnected: true, reconnectOnOpen: false }) });
    createRadioEngine(off.d).restoreOnLaunch();
    expect(off.d.token).not.toHaveBeenCalled();
    const on = deps({ loadPrefs: () => ({ ...DEFAULT_PREFS, wasConnected: true }) });
    createRadioEngine(on.d).restoreOnLaunch();
    expect(on.d.token).toHaveBeenCalledTimes(1);
  });

  it("disconnect forgets the connection", async () => {
    const { d, provider, prefs } = deps();
    const e = createRadioEngine(d);
    await e.start();
    await e.connect();
    await e.disconnect();
    expect(provider.disconnect).toHaveBeenCalled();
    expect(prefs().wasConnected).toBe(false);
    expect(e.getState()).toMatchObject({ authorized: false, error: null, playlists: { state: "idle" } });
  });
});

describe("security and loading", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  it("the web CSP allows Apple's MusicKit hosts and nothing broad", () => {
    const csp = readFileSync("public/_headers", "utf8").match(/Content-Security-Policy: (.*)/)![1];
    expect(csp).toMatch(/script-src 'self' https:\/\/js-cdn\.music\.apple\.com;/);
    expect(csp).not.toMatch(/unsafe-eval|\* |https: |script-src[^;]*\*/);
  });
  it("the Mac app's security settings are unchanged by Atlas Radio", () => {
    expect(readFileSync("src-tauri/tauri.conf.json", "utf8")).not.toMatch(/music\.apple|mzstatic/);
  });
  it("no Apple Music secret is readable by the page", () => {
    const files = readdirSync("src", { recursive: true }).map(String).filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith(".test.ts"));
    for (const f of files) expect(readFileSync(`src/${f}`, "utf8"), f).not.toMatch(/env\.APPLE_MUSIC|VITE_APPLE|BEGIN PRIVATE KEY/);
  });
  it("the panel and MusicKit load only when the music button is first used", () => {
    expect(readFileSync("src/components/radio/RadioButton.tsx", "utf8")).toMatch(/lazy\(\(\) => import\("\.\/RadioPanel"\)/);
    expect(readFileSync("src/radio/engine.ts", "utf8")).toMatch(/await import\("\.\/musickit"\)/);
  });
});
