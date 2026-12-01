import { classifyError, radioError } from "./errors";
import type { MusicPlaylist, MusicProvider, MusicSearchItem, MusicSearchResults, MusicTrack, PlaybackSnapshot, PlaybackState, ProviderEvents, RepeatMode, SearchKind } from "./types";

// The MusicKit JS v3 provider (Apple's official web SDK). The SDK script loads from Apple's CDN only
// when Atlas Radio is first used, so it never touches the map's first paint. Everything shown comes
// from MusicKit's own events; nothing is simulated.
// https://developer.apple.com/musickit/web/

export const MUSICKIT_SRC = "https://js-cdn.music.apple.com/musickit/v3/musickit.js";

/* The parts of MusicKit's instance Atlas uses. Typed loosely: Apple ships no TypeScript types. */
interface MKMediaItem {
  id: string;
  title?: string;
  artistName?: string;
  albumName?: string;
  playbackDuration?: number;
  attributes?: { name?: string; artistName?: string; albumName?: string; durationInMillis?: number; artwork?: { url: string; bgColor?: string } };
  artwork?: { url: string; bgColor?: string };
}
interface MKInstance {
  isAuthorized: boolean;
  storefrontId?: string;
  storefrontCountryCode?: string;
  playbackState: number;
  nowPlayingItem?: MKMediaItem;
  currentPlaybackTime: number;
  currentPlaybackDuration: number;
  volume: number;
  shuffleMode: number;
  repeatMode: number;
  developerToken?: string;
  queue: { items: MKMediaItem[]; position: number };
  authorize(): Promise<string>;
  unauthorize(): Promise<void>;
  setQueue(o: Record<string, unknown>): Promise<unknown>;
  playNext(o: Record<string, unknown>): Promise<unknown>;
  play(): Promise<void>;
  pause(): void | Promise<void>;
  stop(): void | Promise<void>;
  skipToNextItem(): Promise<void>;
  skipToPreviousItem(): Promise<void>;
  seekToTime(t: number): Promise<void>;
  changeToMediaAtIndex(i: number): Promise<void>;
  addEventListener(name: string, cb: (e: unknown) => void): void;
  removeEventListener(name: string, cb: (e: unknown) => void): void;
  api: { music(path: string, params?: Record<string, unknown>): Promise<{ data: { data?: unknown[]; results?: Record<string, { data?: unknown[] }> } }> };
}
interface MKGlobal {
  configure(o: { developerToken: string; app: { name: string; build: string } }): Promise<MKInstance>;
}
declare global {
  interface Window {
    MusicKit?: MKGlobal;
  }
}

let loading: Promise<MKGlobal> | null = null;

/** Adds Apple's script once. A failed load can be retried. */
export function loadMusicKit(doc: Document = document, timeoutMs = 20_000): Promise<MKGlobal> {
  if (window.MusicKit) return Promise.resolve(window.MusicKit);
  if (loading) return loading;
  loading = new Promise<MKGlobal>((resolve, reject) => {
    const timer = setTimeout(() => fail(new Error("NETWORK timeout loading MusicKit")), timeoutMs);
    const done = () => {
      clearTimeout(timer);
      doc.removeEventListener("musickitloaded", done);
      if (window.MusicKit) resolve(window.MusicKit);
      else fail(new Error("MusicKit loaded without its API"));
    };
    function fail(e: Error) {
      clearTimeout(timer);
      doc.removeEventListener("musickitloaded", done);
      loading = null;
      reject(e);
    }
    doc.addEventListener("musickitloaded", done);
    const s = doc.createElement("script");
    s.src = MUSICKIT_SRC;
    s.async = true;
    s.crossOrigin = "anonymous";
    s.dataset.webComponents = "false";
    s.onerror = () => fail(new Error("NETWORK MusicKit script failed to load"));
    doc.head.appendChild(s);
  });
  return loading;
}

/* ── Pure mapping (tested) ─────────────────────────────── */

const STATES: Record<number, PlaybackState> = { 0: "none", 1: "loading", 2: "playing", 3: "paused", 4: "stopped", 5: "ended", 6: "loading", 8: "waiting", 9: "waiting", 10: "ended" };
export const mapPlaybackState = (n: number): PlaybackState => STATES[n] ?? "none";
export const mapRepeat = (n: number): RepeatMode => (n === 1 ? "one" : n === 2 ? "all" : "none");
export const repeatValue = (m: RepeatMode): number => (m === "one" ? 1 : m === "all" ? 2 : 0);

export function mapItem(i: MKMediaItem | undefined): MusicTrack | null {
  if (!i) return null;
  const a = i.attributes ?? {};
  const art = a.artwork ?? i.artwork;
  return {
    id: String(i.id),
    title: i.title ?? a.name ?? "Unknown title",
    artist: i.artistName ?? a.artistName ?? "",
    album: i.albumName ?? a.albumName,
    durationMs: a.durationInMillis ?? (i.playbackDuration ? i.playbackDuration : undefined),
    artwork: art?.url ? { url: art.url, bg: art.bgColor } : undefined,
  };
}

interface Resource {
  id: string;
  type?: string;
  attributes?: { name?: string; artistName?: string; curatorName?: string; trackCount?: number; artwork?: { url: string; bgColor?: string }; description?: { short?: string; standard?: string }; url?: string };
  relationships?: { tracks?: { meta?: { total?: number } } };
}

export function mapPlaylist(r: Resource, source: MusicPlaylist["source"]): MusicPlaylist {
  const a = r.attributes ?? {};
  return {
    id: r.id,
    name: a.name ?? "Untitled playlist",
    trackCount: a.trackCount ?? r.relationships?.tracks?.meta?.total,
    artwork: a.artwork?.url ? { url: a.artwork.url, bg: a.artwork.bgColor } : undefined,
    description: a.description?.short ?? a.description?.standard,
    source,
  };
}

export const SEARCH_KINDS: SearchKind[] = ["songs", "albums", "artists", "playlists"];

export function mapSearch(results: Record<string, { data?: unknown[] }> | undefined): MusicSearchResults {
  const out = { songs: [], albums: [], artists: [], playlists: [] } as MusicSearchResults;
  for (const kind of SEARCH_KINDS) {
    for (const raw of (results?.[kind]?.data ?? []) as Resource[]) {
      const a = raw.attributes ?? {};
      const item: MusicSearchItem = {
        kind,
        id: raw.id,
        title: a.name ?? "Untitled",
        subtitle: kind === "songs" || kind === "albums" ? a.artistName : kind === "playlists" ? a.curatorName : undefined,
        artwork: a.artwork?.url ? { url: a.artwork.url, bg: a.artwork.bgColor } : undefined,
        url: a.url,
      };
      out[kind].push(item);
    }
  }
  return out;
}

/** setQueue / playNext descriptor for a search result. Library playlists ("p.…") play the same way. */
export function queueDescriptor(item: Pick<MusicSearchItem, "kind" | "id">): Record<string, string> | null {
  if (item.kind === "songs") return { song: item.id };
  if (item.kind === "albums") return { album: item.id };
  if (item.kind === "playlists") return { playlist: item.id };
  return null;
}

/* ── Provider ──────────────────────────────────────────── */

const EVENTS = ["playbackStateDidChange", "nowPlayingItemDidChange", "queueItemsDidChange", "queuePositionDidChange", "playbackVolumeDidChange", "authorizationStatusDidChange", "shuffleModeDidChange", "repeatModeDidChange", "playbackDurationDidChange", "storefrontIdentifierDidChange"];

export class MusicKitWebProvider implements MusicProvider {
  readonly kind = "musickit-web" as const;
  // MusicKit JS documents queue jumps and play-next; it has no supported "remove from queue".
  readonly capabilities = { shuffle: true, repeat: true, queueJump: true, queueAdd: true, queueRemove: false, volume: true };
  private mk: MKInstance | null = null;
  private events: ProviderEvents | null = null;
  private onChange = () => this.emit();
  private onTime = () => this.events?.time(this.mk?.currentPlaybackTime ?? 0);
  private onError = (e: unknown) => this.events?.error(classifyError(e));

  constructor(private readonly developerToken: string) {}

  async initialize(events: ProviderEvents): Promise<void> {
    this.events = events;
    let MK: MKGlobal;
    try {
      MK = await loadMusicKit();
    } catch (e) {
      throw classifyError(e, "init_failed");
    }
    try {
      this.mk = await MK.configure({ developerToken: this.developerToken, app: { name: "Atlas", build: "1" } });
    } catch (e) {
      throw classifyError(e, "init_failed");
    }
    for (const n of EVENTS) this.mk.addEventListener(n, this.onChange);
    this.mk.addEventListener("playbackTimeDidChange", this.onTime);
    this.mk.addEventListener("mediaPlaybackError", this.onError);
    this.emit();
  }

  /** A renewed developer token, without restarting playback. */
  renewToken(token: string) {
    if (this.mk) this.mk.developerToken = token;
  }

  private need(): MKInstance {
    if (!this.mk) throw radioError("init_failed");
    return this.mk;
  }

  private emit() {
    const mk = this.mk;
    if (!mk || !this.events) return;
    const snap: PlaybackSnapshot = {
      authorized: mk.isAuthorized,
      state: mapPlaybackState(mk.playbackState),
      nowPlaying: mapItem(mk.nowPlayingItem),
      duration: mk.currentPlaybackDuration || 0,
      volume: mk.volume,
      shuffle: mk.shuffleMode === 1,
      repeat: mapRepeat(mk.repeatMode),
      queue: (mk.queue?.items ?? []).map(mapItem).filter((t): t is MusicTrack => !!t),
      queuePosition: mk.queue?.position ?? -1,
      storefront: mk.storefrontId ?? mk.storefrontCountryCode ?? null,
    };
    this.events.snapshot(snap);
    this.events.time(mk.currentPlaybackTime || 0);
  }

  private async wrap<T>(fn: () => Promise<T> | T, fallback: Parameters<typeof classifyError>[1] = "playback_failed"): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      throw classifyError(e, fallback);
    }
  }

  async authorize() {
    // Must be called from a click: Apple opens its own sign-in window. Atlas never sees the Apple ID.
    await this.wrap(() => this.need().authorize(), "authorization_declined");
    if (!this.need().isAuthorized) throw radioError("authorization_declined");
    this.emit();
  }

  async disconnect() {
    await this.wrap(async () => {
      const mk = this.need();
      await mk.stop();
      await mk.unauthorize();
    }, "init_failed");
    this.emit();
  }

  async getPlaylists(): Promise<MusicPlaylist[]> {
    const mk = this.need();
    if (!mk.isAuthorized) throw radioError("not_connected");
    const out: MusicPlaylist[] = [];
    // Library playlists come 100 at a time; stop at 500 so a huge library can't stall the panel.
    for (let offset = 0; offset < 500; offset += 100) {
      const r = await this.wrap(() => mk.api.music("/v1/me/library/playlists", { limit: 100, offset }), "init_failed");
      const page = (r.data.data ?? []) as Resource[];
      out.push(...page.map((p) => mapPlaylist(p, "library")));
      if (page.length < 100) break;
    }
    return out;
  }

  async search(query: string): Promise<MusicSearchResults> {
    const mk = this.need();
    const sf = mk.storefrontId || "us";
    const r = await this.wrap(() => mk.api.music(`/v1/catalog/${encodeURIComponent(sf)}/search`, { term: query, types: SEARCH_KINDS.join(","), limit: 8 }), "init_failed");
    return mapSearch(r.data.results);
  }

  async playPlaylist(id: string) {
    await this.wrap(() => this.need().setQueue({ playlist: id, startPlaying: true }), "playlist_unavailable");
  }

  async playItem(item: Pick<MusicSearchItem, "kind" | "id">) {
    const mk = this.need();
    if (item.kind === "artists") {
      // An artist plays their top songs from the catalog, as Apple Music's own artist page does.
      const sf = mk.storefrontId || "us";
      const r = await this.wrap(() => mk.api.music(`/v1/catalog/${encodeURIComponent(sf)}/artists/${encodeURIComponent(item.id)}/view/top-songs`, { limit: 20 }));
      const songs = ((r.data.data ?? []) as Resource[]).map((s) => s.id);
      if (!songs.length) throw radioError("playback_failed", "Apple Music has no top songs for that artist in your region.");
      await this.wrap(() => mk.setQueue({ songs, startPlaying: true }));
      return;
    }
    const d = queueDescriptor(item);
    if (d) await this.wrap(() => mk.setQueue({ ...d, startPlaying: true }), item.kind === "playlists" ? "playlist_unavailable" : "playback_failed");
  }

  async queueNext(item: Pick<MusicSearchItem, "kind" | "id">) {
    const d = queueDescriptor(item);
    if (!d) throw radioError("playback_failed", "Artists can't be added to the queue. Play their top songs instead.");
    await this.wrap(() => this.need().playNext(d));
    this.emit();
  }

  play = () => this.wrap(() => this.need().play());
  pause = () => this.wrap(async () => void (await this.need().pause()));
  next = () => this.wrap(() => this.need().skipToNextItem());
  previous = () => this.wrap(() => this.need().skipToPreviousItem());
  seek = (s: number) => this.wrap(() => this.need().seekToTime(Math.max(0, s)));
  jumpTo = (i: number) => this.wrap(() => this.need().changeToMediaAtIndex(i));

  async setVolume(v: number) {
    this.need().volume = Math.min(1, Math.max(0, v));
    this.emit();
  }
  async setShuffle(on: boolean) {
    this.need().shuffleMode = on ? 1 : 0;
    this.emit();
  }
  async setRepeat(m: RepeatMode) {
    this.need().repeatMode = repeatValue(m);
    this.emit();
  }

  dispose() {
    const mk = this.mk;
    if (mk) {
      for (const n of EVENTS) mk.removeEventListener(n, this.onChange);
      mk.removeEventListener("playbackTimeDidChange", this.onTime);
      mk.removeEventListener("mediaPlaybackError", this.onError);
    }
    this.mk = null;
    this.events = null;
  }
}
