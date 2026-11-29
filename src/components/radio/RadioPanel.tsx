import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../Icon";
import { openExternal } from "../bits";
import { radio, useRadio, useRadioTime, type RadioState } from "../../radio/engine";
import { APPLE_MUSIC_URL } from "../../radio/platform";
import { categoriesOf, isFavorite, renameCategory, toggleCategory, toggleFavorite } from "../../radio/prefs";
import { classifyError, type RadioError } from "../../radio/errors";
import { artworkUrl, type MusicArtwork, type MusicPlaylist, type MusicSearchItem, type MusicSearchResults, type SearchKind } from "../../radio/types";
import { SetupSteps } from "./SetupSteps";

type Tab = "now" | "playlists" | "browse" | "queue" | "settings";
const TABS: { id: Tab; label: string }[] = [
  { id: "now", label: "Now Playing" },
  { id: "playlists", label: "My Playlists" },
  { id: "browse", label: "Browse" },
  { id: "queue", label: "Queue" },
  { id: "settings", label: "Settings" },
];

const fmt = (s: number) => (Number.isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");

export function RadioPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useRadio();
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState<Tab>("now");
  const panel = useRef<HTMLDivElement>(null);

  // Opening the panel is the first use: load MusicKit and configure it (no sign-in yet).
  useEffect(() => {
    if (open) void radio().start();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const go = (t: Tab) => {
    setExpanded(true);
    setTab(t);
  };

  return (
    <div ref={panel} tabIndex={-1} className={`radio-panel ${expanded ? "expanded" : "compact"}`} role="dialog" aria-label="Atlas Radio">
      <div className="radio-head">
        <Icon name="music" size={15} />
        <b>Atlas Radio</b>
        <StatusChip s={s} />
        <span className="grow" />
        <button className="icon-btn" onClick={() => setExpanded((x) => !x)} aria-label={expanded ? "Collapse Atlas Radio" : "Expand Atlas Radio"} title={expanded ? "Collapse" : "Expand"}>
          <Icon name={expanded ? "collapse" : "expand"} size={14} />
        </button>
        <button className="icon-btn" onClick={onClose} aria-label="Close Atlas Radio" title="Close (music keeps playing)">
          <Icon name="close" size={14} />
        </button>
      </div>

      <Blocker s={s} onSetup={() => go("settings")} />
      {s.notice && (
        <div className="radio-notice" role="alert">
          <span>{s.notice.message}</span>
          <button className="text-btn small" onClick={() => radio().dismissNotice()}>Dismiss</button>
        </div>
      )}

      {!expanded ? (
        <>
          <MiniPlayer s={s} />
          <div className="radio-compact-links">
            <button className="text-btn small" onClick={() => go("playlists")}>My Playlists</button>
            <button className="text-btn small" onClick={() => go("browse")}>Browse</button>
            <button className="text-btn small" onClick={() => go("queue")}>Queue</button>
            <button className="text-btn small" onClick={() => go("settings")}>Settings</button>
          </div>
        </>
      ) : (
        <>
          <nav className="radio-tabs" role="tablist" aria-label="Atlas Radio sections">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : undefined} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="radio-body" role="tabpanel" aria-label={TABS.find((t) => t.id === tab)!.label}>
            {tab === "now" && <NowPlaying s={s} />}
            {tab === "playlists" && <Playlists s={s} />}
            {tab === "browse" && <Browse s={s} />}
            {tab === "queue" && <Queue s={s} />}
            {tab === "settings" && <Settings s={s} />}
          </div>
        </>
      )}
    </div>
  );
}

function StatusChip({ s }: { s: RadioState }) {
  const [label, cls] =
    s.platform === "desktop" ? ["Web only for now", "warn"]
    : s.phase === "starting" ? ["Starting…", ""]
    : s.error ? [s.error.code === "credentials_missing" ? "Setup needed" : s.error.code === "authorization_expired" ? "Sign-in expired" : "Unavailable", "bad"]
    : s.offline ? ["Offline", "bad"]
    : s.authorized ? ["Connected", "good"]
    : s.phase === "ready" ? ["Not connected", ""]
    : ["Off", ""];
  return <span className={`radio-status ${cls}`}><span className="dot" />{label}</span>;
}

/** What stops Atlas Radio from playing, with the one action that fixes it. */
function Blocker({ s, onSetup }: { s: RadioState; onSetup: () => void }) {
  if (s.platform === "desktop") {
    return (
      <div className="radio-blocker">
        <p><b>Atlas Radio plays on the Atlas web page for now.</b> The Mac app's window can't sign in to Apple Music or play its protected audio yet, so nothing here pretends to play.</p>
        <div className="radio-actions">
          <a className="btn primary" href={APPLE_MUSIC_URL} target="_blank" rel="noreferrer noopener" onClick={(e) => openExternal(e, APPLE_MUSIC_URL)}>Open Apple Music</a>
        </div>
        <small className="muted">{s.drm ? (s.drm.supported ? `This window reports ${s.drm.system} support. Mac playback is the next phase.` : s.drm.reason) : "Checking this window's protected audio support…"}</small>
      </div>
    );
  }
  if (s.phase === "starting" && !s.authorized) return <div className="radio-blocker" role="status"><p>Starting Apple Music…</p></div>;
  if (s.error?.code === "credentials_missing" || s.error?.code === "credentials_invalid") {
    return (
      <div className="radio-blocker">
        <p>{s.error.message}</p>
        <div className="radio-actions"><button className="btn primary" onClick={onSetup}>Show setup steps</button></div>
      </div>
    );
  }
  if (s.error) {
    return (
      <div className="radio-blocker">
        <p>{s.error.message}</p>
        <div className="radio-actions">
          {s.error.code === "authorization_expired" && s.phase === "ready" ? <ConnectButton /> : <button className="btn" onClick={() => void radio().start()}>Try again</button>}
        </div>
      </div>
    );
  }
  if (s.phase === "ready" && !s.authorized) {
    return (
      <div className="radio-blocker">
        <p>Connect your Apple Music account to play your playlists while you work in Atlas.</p>
        <div className="radio-actions"><ConnectButton /></div>
        <small className="muted">Apple opens its own sign-in window. Atlas never sees or stores your Apple ID or password.</small>
        {s.drm && !s.drm.supported && <small className="radio-warn">{s.drm.reason}</small>}
      </div>
    );
  }
  return null;
}

function ConnectButton() {
  return <button className="btn primary" onClick={() => void radio().connect()}>Connect Apple Music</button>;
}

const Art = memo(function Art({ art, size, alt = "" }: { art?: MusicArtwork; size: number; alt?: string }) {
  const src = artworkUrl(art, size * 2);
  return (
    <span className="radio-art" style={{ width: size, height: size, background: art?.bg ? `#${art.bg}` : undefined }}>
      {src ? <img src={src} alt={alt} width={size} height={size} loading="lazy" decoding="async" /> : <Icon name="music" size={Math.round(size / 2.4)} />}
    </span>
  );
});

/** Controls exist only when they can work; otherwise they're disabled with the reason as their title. */
function usable(s: RadioState): string | null {
  if (s.platform === "desktop") return "Atlas Radio plays on the Atlas web page for now.";
  if (s.phase !== "ready") return s.error?.message ?? "Apple Music isn't ready yet.";
  if (!s.authorized) return "Connect Apple Music first.";
  return null;
}

function Transport({ s, big }: { s: RadioState; big?: boolean }) {
  const why = usable(s);
  const empty = !s.nowPlaying && !s.queue.length;
  const playing = s.state === "playing";
  const size = big ? 20 : 16;
  return (
    <div className={`radio-transport${big ? " big" : ""}`}>
      <button className="icon-btn" disabled={!!why || empty} title={why ?? (empty ? "Pick a playlist or song first." : "Previous")} aria-label="Previous track" onClick={() => void radio().previous()}>
        <Icon name="skip-prev" size={size} />
      </button>
      <button className="icon-btn radio-play" disabled={!!why || empty} title={why ?? (empty ? "Pick a playlist or song first." : playing ? "Pause" : "Play")} aria-label={playing ? "Pause" : "Play"} onClick={() => void radio().toggle()}>
        <Icon name={playing ? "pause" : "play"} size={size} />
      </button>
      <button className="icon-btn" disabled={!!why || empty} title={why ?? (empty ? "Pick a playlist or song first." : "Next")} aria-label="Next track" onClick={() => void radio().next()}>
        <Icon name="skip-next" size={size} />
      </button>
    </div>
  );
}

function Progress({ s }: { s: RadioState }) {
  const t = useRadioTime();
  const disabled = !!usable(s) || !s.duration;
  return (
    <div className="radio-progress">
      <span>{fmt(t)}</span>
      <input type="range" min={0} max={Math.max(1, s.duration)} step={1} value={Math.min(t, s.duration || 0)} disabled={disabled} aria-label="Playback position" aria-valuetext={`${fmt(t)} of ${fmt(s.duration)}`} onChange={(e) => void radio().seek(Number(e.target.value))} />
      <span>{fmt(s.duration)}</span>
    </div>
  );
}

function Volume({ s }: { s: RadioState }) {
  return (
    <label className="radio-volume" title="Volume">
      <Icon name="volume" size={14} />
      <input type="range" min={0} max={1} step={0.01} value={s.volume} aria-label="Volume" aria-valuetext={`${Math.round(s.volume * 100)}%`} onChange={(e) => radio().setVolume(Number(e.target.value))} />
    </label>
  );
}

const STATE_TEXT: Record<RadioState["state"], string> = { none: "Nothing playing", loading: "Loading…", playing: "Playing", paused: "Paused", stopped: "Stopped", ended: "Ended", waiting: "Buffering…" };

function MiniPlayer({ s }: { s: RadioState }) {
  const np = s.nowPlaying;
  return (
    <div className="radio-mini">
      <Art art={np?.artwork} size={56} alt={np ? `${np.album ?? np.title} artwork` : ""} />
      <div className="radio-mini-text">
        <div className="radio-title">{np?.title ?? "Nothing playing"}</div>
        <div className="radio-artist">{np?.artist ?? (s.authorized ? "Pick a playlist to start" : "Apple Music")}</div>
        <div className="radio-state">{STATE_TEXT[s.state]}</div>
      </div>
      <Transport s={s} />
      <div className="radio-mini-row">
        <Progress s={s} />
        <Volume s={s} />
      </div>
    </div>
  );
}

function NowPlaying({ s }: { s: RadioState }) {
  const np = s.nowPlaying;
  const why = usable(s);
  const caps = s.capabilities;
  const upNext = s.queue.slice(s.queuePosition + 1, s.queuePosition + 4);
  const nextRepeat = s.repeat === "none" ? "all" : s.repeat === "all" ? "one" : "none";
  return (
    <div className="radio-now">
      <Art art={np?.artwork} size={200} alt={np ? `${np.album ?? np.title} artwork` : ""} />
      <div className="radio-now-main">
        <div className="radio-title big">{np?.title ?? "Nothing playing"}</div>
        <div className="radio-artist">{np ? [np.artist, np.album].filter(Boolean).join(" · ") : s.authorized ? "Pick a playlist in My Playlists, or search in Browse." : "Connect Apple Music to start."}</div>
        <div className="radio-state">{STATE_TEXT[s.state]}</div>
        <Progress s={s} />
        <div className="radio-now-controls">
          <button className={`icon-btn${s.shuffle ? " on" : ""}`} disabled={!!why || !caps?.shuffle} aria-pressed={s.shuffle} aria-label="Shuffle" title={why ?? (s.shuffle ? "Shuffle on" : "Shuffle off")} onClick={() => void radio().setShuffle(!s.shuffle)}>
            <Icon name="shuffle" size={16} />
          </button>
          <Transport s={s} big />
          <button className={`icon-btn${s.repeat !== "none" ? " on" : ""}`} disabled={!!why || !caps?.repeat} aria-label={`Repeat: ${s.repeat}`} title={why ?? `Repeat ${s.repeat === "none" ? "off" : s.repeat === "one" ? "this song" : "all"}`} onClick={() => void radio().setRepeat(nextRepeat)}>
            <Icon name="repeat" size={16} />
            {s.repeat === "one" && <span className="radio-one">1</span>}
          </button>
        </div>
        <Volume s={s} />
        {upNext.length > 0 && (
          <div className="radio-upnext">
            <div className="eyebrow">Up next</div>
            {upNext.map((t, i) => (
              <div key={`${t.id}-${i}`} className="radio-row small"><Art art={t.artwork} size={28} /><span className="grow ellipsis">{t.title}</span><span className="muted ellipsis">{t.artist}</span></div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Playlists({ s }: { s: RadioState }) {
  const [filter, setFilter] = useState<string>("all");
  const { state, items, error } = s.playlists;
  const why = usable(s);
  const shown = useMemo(() => {
    if (filter === "all") return items;
    if (filter === "favorites") return items.filter((p) => isFavorite(s.prefs, p.id));
    const cat = s.prefs.categories.find((c) => c.id === filter);
    return cat ? items.filter((p) => cat.playlists.some((x) => x.id === p.id)) : items;
  }, [filter, items, s.prefs]);
  if (why) return <p className="muted">{why}</p>;
  return (
    <div className="radio-playlists">
      <div className="radio-filters" role="group" aria-label="Filter playlists">
        <button className={filter === "all" ? "on" : undefined} onClick={() => setFilter("all")}>All</button>
        <button className={filter === "favorites" ? "on" : undefined} onClick={() => setFilter("favorites")}><Icon name="heart" size={11} /> Favorites</button>
        {s.prefs.categories.map((c) => (
          <button key={c.id} className={filter === c.id ? "on" : undefined} onClick={() => setFilter(c.id)}>{c.label}{c.playlists.length ? ` · ${c.playlists.length}` : ""}</button>
        ))}
        <span className="grow" />
        <button onClick={() => void radio().loadPlaylists()} disabled={state === "loading"} title="Read playlists from Apple Music again"><Icon name="refresh" size={11} className={state === "loading" ? "spin" : undefined} /> Refresh</button>
      </div>
      {state === "loading" && !items.length && <p className="muted" role="status">Reading your Apple Music library…</p>}
      {state === "error" && <p className="radio-warn" role="alert">{error?.message}</p>}
      {state === "ready" && !items.length && <p className="muted">Your Apple Music library has no playlists yet.</p>}
      {items.length > 0 && !shown.length && <p className="muted">No playlists here yet. Use a playlist's label button to add it.</p>}
      <ul className="radio-list">
        {shown.map((p) => <PlaylistRow key={p.id} p={p} s={s} />)}
      </ul>
    </div>
  );
}

function PlaylistRow({ p, s }: { p: MusicPlaylist; s: RadioState }) {
  const fav = isFavorite(s.prefs, p.id);
  const cats = categoriesOf(s.prefs, p.id);
  const ref = { id: p.id, name: p.name };
  return (
    <li className="radio-row">
      <Art art={p.artwork} size={40} />
      <span className="grow">
        <span className="radio-title ellipsis">{p.name}</span>
        <span className="radio-artist">{p.trackCount != null ? `${p.trackCount} songs` : "Library playlist"}{cats.length ? ` · ${cats.map((c) => s.prefs.categories.find((x) => x.id === c)?.label).join(", ")}` : ""}</span>
      </span>
      <button className={`icon-btn${fav ? " on" : ""}`} aria-pressed={fav} aria-label={fav ? `Remove ${p.name} from Atlas favorites` : `Add ${p.name} to Atlas favorites`} title={fav ? "Atlas favorite" : "Add to Atlas favorites"} onClick={() => radio().updatePrefs((x) => toggleFavorite(x, ref))}>
        <Icon name="heart" size={14} />
      </button>
      <details className="radio-cats">
        <summary className="icon-btn" aria-label={`Atlas labels for ${p.name}`} title="Atlas labels"><Icon name="tag" size={14} /></summary>
        <div className="radio-cats-menu">
          {s.prefs.categories.map((c) => (
            <label key={c.id}><input type="checkbox" checked={cats.includes(c.id)} onChange={() => radio().updatePrefs((x) => toggleCategory(x, c.id, ref))} /> {c.label}</label>
          ))}
        </div>
      </details>
      <button className="icon-btn radio-play small" aria-label={`Play ${p.name}`} title="Play" onClick={() => void radio().playPlaylist(p.id)}>
        <Icon name="play" size={13} />
      </button>
    </li>
  );
}

const KIND_LABEL: Record<SearchKind, string> = { songs: "Songs", albums: "Albums", artists: "Artists", playlists: "Playlists" };

function Browse({ s }: { s: RadioState }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ q: string; results?: MusicSearchResults; error?: RadioError; loading?: boolean }>({ q: "" });
  const why = s.phase === "ready" ? null : usable(s);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2 || why) return;
    let live = true;
    const t = setTimeout(() => {
      setRes({ q: term, loading: true });
      radio().search(term).then(
        (results) => live && setRes({ q: term, results }),
        (e) => live && setRes({ q: term, error: classifyError(e, "init_failed") }),
      );
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, why]);
  if (why) return <p className="muted">{why}</p>;
  const any = res.results && Object.values(res.results).some((l) => l.length);
  return (
    <div className="radio-browse">
      <label className="radio-search">
        <Icon name="search" size={14} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Apple Music: songs, albums, artists, playlists" aria-label="Search Apple Music" />
      </label>
      {res.loading && <p className="muted" role="status">Searching Apple Music…</p>}
      {res.error && <p className="radio-warn" role="alert">{res.error.message}</p>}
      {res.results && !any && <p className="muted">No Apple Music results for “{res.q}”.</p>}
      {res.results && (Object.keys(KIND_LABEL) as SearchKind[]).map((k) => res.results![k].length > 0 && (
        <section key={k}>
          <div className="eyebrow">{KIND_LABEL[k]}</div>
          <ul className="radio-list">
            {res.results![k].map((item) => <ResultRow key={`${k}:${item.id}`} item={item} canPlay={s.authorized} />)}
          </ul>
        </section>
      ))}
      {!s.authorized && <small className="muted">Searching works now; playing needs your Apple Music account connected.</small>}
    </div>
  );
}

function ResultRow({ item, canPlay }: { item: MusicSearchItem; canPlay: boolean }) {
  return (
    <li className="radio-row">
      <Art art={item.artwork} size={36} />
      <span className="grow">
        <span className="radio-title ellipsis">{item.title}</span>
        {item.subtitle && <span className="radio-artist ellipsis">{item.subtitle}</span>}
      </span>
      {item.kind !== "artists" && (
        <button className="text-btn small" disabled={!canPlay} title={canPlay ? "Play after the current song" : "Connect Apple Music first."} onClick={() => void radio().queueNext(item)}>Play next</button>
      )}
      <button className="icon-btn radio-play small" disabled={!canPlay} aria-label={`Play ${item.title}`} title={canPlay ? (item.kind === "artists" ? "Play top songs" : "Play") : "Connect Apple Music first."} onClick={() => void radio().playItem(item)}>
        <Icon name="play" size={13} />
      </button>
    </li>
  );
}

function Queue({ s }: { s: RadioState }) {
  const why = usable(s);
  if (why) return <p className="muted">{why}</p>;
  if (!s.queue.length) return <p className="muted">The queue is empty. Play a playlist or song to fill it.</p>;
  return (
    <div className="radio-queue">
      <ol className="radio-list">
        {s.queue.map((t, i) => (
          <li key={`${t.id}-${i}`} className={`radio-row${i === s.queuePosition ? " current" : ""}${i < s.queuePosition ? " past" : ""}`}>
            <Art art={t.artwork} size={32} />
            <span className="grow">
              <span className="radio-title ellipsis">{t.title}</span>
              <span className="radio-artist ellipsis">{i === s.queuePosition ? `Now playing · ${t.artist}` : t.artist}</span>
            </span>
            {i !== s.queuePosition && s.capabilities?.queueJump && (
              <button className="icon-btn small" aria-label={`Play ${t.title} now`} title="Play this now" onClick={() => void radio().jumpTo(i)}><Icon name="play" size={12} /></button>
            )}
          </li>
        ))}
      </ol>
      <small className="muted">Use “Play next” in Browse to add songs. Removing songs from the queue isn't offered by Apple Music on the web, so Atlas doesn't show a button for it.</small>
    </div>
  );
}

function Settings({ s }: { s: RadioState }) {
  const p = s.prefs;
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="radio-settings">
      <section>
        <div className="eyebrow">Apple Music connection</div>
        <p>
          <StatusChip s={s} />{" "}
          {s.authorized ? `Connected${s.storefront ? ` · storefront ${s.storefront.toUpperCase()}` : ""}.` : s.platform === "desktop" ? "Connect from the Atlas web page." : "Not connected."}
        </p>
        <div className="radio-actions">
          {s.authorized ? <button className="btn" onClick={() => void radio().disconnect()}>Disconnect</button> : s.phase === "ready" ? <ConnectButton /> : null}
        </div>
        <small className="muted">Subscription: Apple only tells Atlas whether full songs can play when playback starts. If the account has no active Apple Music subscription, Atlas says so then.</small>
      </section>

      <section>
        <div className="eyebrow">Playback</div>
        <label className="radio-field">Default playlist
          <select value={p.defaultPlaylist?.id ?? ""} onChange={(e) => {
            const pl = s.playlists.items.find((x) => x.id === e.target.value);
            radio().updatePrefs((x) => ({ ...x, defaultPlaylist: pl ? { id: pl.id, name: pl.name } : null }));
          }}>
            <option value="">None</option>
            {p.defaultPlaylist && !s.playlists.items.some((x) => x.id === p.defaultPlaylist!.id) && <option value={p.defaultPlaylist.id}>{p.defaultPlaylist.name}</option>}
            {s.playlists.items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        {p.defaultPlaylist && <button className="btn small" disabled={!!usable(s)} title={usable(s) ?? undefined} onClick={() => void radio().playPlaylist(p.defaultPlaylist!.id)}>Play {p.defaultPlaylist.name}</button>}
        <label className="radio-field">Preferred volume <Volume s={s} /></label>
        <label className="radio-check"><input type="checkbox" checked={p.miniPlayer} onChange={(e) => radio().updatePrefs((x) => ({ ...x, miniPlayer: e.target.checked }))} /> Show the song beside the music button while playing</label>
        <label className="radio-check"><input type="checkbox" checked={p.reconnectOnOpen} onChange={(e) => radio().updatePrefs((x) => ({ ...x, reconnectOnOpen: e.target.checked }))} /> Reconnect Apple Music when Atlas opens (it never starts playing by itself)</label>
      </section>

      <section>
        <div className="eyebrow">Atlas playlist labels</div>
        <small className="muted">Labels live only in Atlas. They don't create or change anything in Apple Music.</small>
        <ul className="radio-labels">
          {p.categories.map((c) => (
            <li key={c.id}>
              {editing === c.id ? (
                <input autoFocus defaultValue={c.label} aria-label={`Rename ${c.label}`} maxLength={40}
                  onBlur={(e) => { radio().updatePrefs((x) => renameCategory(x, c.id, e.target.value)); setEditing(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setEditing(null); }} />
              ) : (
                <button className="text-btn small" onClick={() => setEditing(c.id)} title="Rename">{c.label}</button>
              )}
              <span className="muted small">{c.playlists.length} playlist{c.playlists.length === 1 ? "" : "s"}</span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <div className="eyebrow">Compatibility</div>
        <ul className="radio-compat">
          <li><b>Where:</b> {s.platform === "desktop" ? "Mac app" : "Web page"}</li>
          <li><b>Player:</b> {s.platform === "desktop" ? "Not enabled in the Mac app yet" : "Apple MusicKit JS v3"}</li>
          <li><b>Protected audio:</b> {s.drm ? (s.drm.supported ? `${s.drm.system} available` : s.drm.reason) : "Checking…"}</li>
        </ul>
      </section>

      {(s.error?.code === "credentials_missing" || s.error?.code === "credentials_invalid" || s.platform === "desktop") && <SetupSteps />}
    </div>
  );
}
