// Atlas Radio: the shapes every playback provider shares, so the web (MusicKit JS) and a future
// native Mac provider drive the same interface. Only metadata Apple Music returns is kept here;
// no audio is ever stored.

export interface MusicArtwork {
  /** Apple's template URL with {w} and {h}, or a plain URL. */
  url: string;
  bg?: string;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  artwork?: MusicArtwork;
}

export interface MusicPlaylist {
  id: string;
  name: string;
  /** Library playlists don't always report a count; undefined means Apple didn't say. */
  trackCount?: number;
  artwork?: MusicArtwork;
  description?: string;
  /** "library" for the person's own playlists, "catalog" for Apple Music editorial ones. */
  source: "library" | "catalog";
}

export type SearchKind = "songs" | "albums" | "artists" | "playlists";

export interface MusicSearchItem {
  kind: SearchKind;
  id: string;
  title: string;
  subtitle?: string;
  artwork?: MusicArtwork;
  url?: string;
}

export type MusicSearchResults = Record<SearchKind, MusicSearchItem[]>;

export type PlaybackState = "none" | "loading" | "playing" | "paused" | "stopped" | "ended" | "waiting";
export type RepeatMode = "none" | "one" | "all";

/** What a provider tells the store. Time is reported separately (it changes several times a second). */
export interface PlaybackSnapshot {
  authorized: boolean;
  state: PlaybackState;
  nowPlaying: MusicTrack | null;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  queue: MusicTrack[];
  queuePosition: number;
  storefront: string | null;
}

export interface ProviderEvents {
  snapshot(s: PlaybackSnapshot): void;
  time(seconds: number): void;
  error(e: unknown): void;
}

/** Features a provider really supports. The interface disables and explains the rest. */
export interface ProviderCapabilities {
  shuffle: boolean;
  repeat: boolean;
  queueJump: boolean;
  queueAdd: boolean;
  queueRemove: boolean;
  volume: boolean;
}

/**
 * Atlas's playback provider, adapted from the Phase 1 brief to what MusicKit really offers. Only
 * one provider exists at a time (src/radio/engine.ts owns it).
 */
export interface MusicProvider {
  readonly kind: "musickit-web";
  readonly capabilities: ProviderCapabilities;
  initialize(events: ProviderEvents): Promise<void>;
  authorize(): Promise<void>;
  disconnect(): Promise<void>;
  getPlaylists(): Promise<MusicPlaylist[]>;
  search(query: string): Promise<MusicSearchResults>;
  playPlaylist(id: string): Promise<void>;
  playItem(item: Pick<MusicSearchItem, "kind" | "id">): Promise<void>;
  queueNext(item: Pick<MusicSearchItem, "kind" | "id">): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  seek(seconds: number): Promise<void>;
  setVolume(volume: number): Promise<void>;
  setShuffle(on: boolean): Promise<void>;
  setRepeat(mode: RepeatMode): Promise<void>;
  jumpTo(index: number): Promise<void>;
  /** Removes listeners and stops playback; the provider can't be used afterwards. */
  dispose(): void;
}

export const artworkUrl = (a: MusicArtwork | undefined, size: number): string | undefined =>
  a?.url ? a.url.replace("{w}", String(size)).replace("{h}", String(size)).replace("{f}", "jpg") : undefined;
