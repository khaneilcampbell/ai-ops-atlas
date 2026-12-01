# Atlas Radio (Apple Music) — Phase 1

Atlas Radio puts Apple Music in the header: a music button opens a floating panel with a compact
player, Now Playing, My Playlists, Browse, Queue and Settings. It uses Apple's official MusicKit JS
v3 and the Apple Music API. It is a user experience service: it never goes through n8n, agents or
missions, and nothing in Atlas depends on it.

## Architecture

```
App header ── RadioButton (always mounted, tiny)
                 │  first click lazy-loads ↓
                 └─ RadioPanel (compact player · Now Playing · My Playlists · Browse · Queue · Settings)
                         │ reads / calls
Radio engine (src/radio/engine.ts, module-level singleton, outside React)
   ├─ RadioState store  ── useRadio()      (snapshot from MusicKit events)
   ├─ time store        ── useRadioTime()  (position only, so the panel doesn't re-render 4×/s)
   ├─ prefs             ── atlas:radio in local preferences (volume, favorites, labels, building suggestions)
   └─ one MusicProvider (src/radio/types.ts)
         └─ MusicKitWebProvider (src/radio/musickit.ts) ── Apple's musickit.js, loaded on first use
                 └─ developer token ← GET /api/music/token (functions/api/music/token.ts → server/appleMusic.ts)
                                         signs ES256 with the Cloudflare secret APPLE_MUSIC_PRIVATE_KEY
```

- One provider per window; `start()` is idempotent. View changes, entering buildings and React
  re-renders never touch it, because it lives outside the component tree.
- All playback state comes from MusicKit events (`playbackStateDidChange`, `nowPlayingItemDidChange`,
  `queueItemsDidChange`, `playbackTimeDidChange`, …). Nothing is simulated.
- Sign-in runs only from the Connect click (Apple opens its own window). Playback starts only from a
  click. "Reconnect when Atlas opens" restores the sign-in MusicKit kept, and never plays by itself.
- The developer token lives 12 hours and is renewed an hour before it expires without restarting
  playback. The Music User Token is MusicKit's own (kept by MusicKit in the browser); Atlas never
  reads or stores it, and never asks for an Apple ID or password.

## Security

- `APPLE_MUSIC_PRIVATE_KEY` is read only in `server/appleMusic.ts` on Cloudflare. It is never in the
  bundle (no `VITE_` name), the repository, logs, the database or agent data. A bad key answers
  "invalid" without echoing it. `/api/music/token` sits behind Cloudflare Access like every route.
- Optional `APPLE_MUSIC_ORIGINS` writes Apple's `origin` claim so a leaked token only works on the
  Atlas origins.
- Web CSP (`public/_headers`) adds only Apple hosts: the MusicKit script from `js-cdn.music.apple.com`,
  `*.apple.com` for the API, streams and Apple's sign-in window, and `*.mzstatic.com` for artwork.
  No `unsafe-eval`, no wildcard sources. The Mac app's CSP (`src-tauri/tauri.conf.json`) is unchanged.
- Only playlist ids and names, labels and volume are saved. No audio is downloaded or stored.

## Platform support (Phase 1)

| Where | Status |
| --- | --- |
| Hosted web page in Safari (Mac, iPhone) | MusicKit JS with FairPlay. Full playback once the Apple key is set and the account has an Apple Music subscription. Not yet verified with a real key. |
| Hosted web page in Chrome / Edge / Firefox | MusicKit JS with Widevine. Same as above. |
| Local preview (`npm run dev`) | Same code. Signs tokens itself only if `APPLE_MUSIC_*` are in `.env.local`; otherwise shows "credentials missing". |
| Mac app (Tauri WKWebView) | Not enabled. The panel says so, offers "Open Apple Music", and reports whether the window has FairPlay. |

Why the Mac app waits: its WebView only talks to Atlas's own Rust shell (`connect-src ipc:`), so
MusicKit would need Apple hosts added to the high-risk Tauri CSP; Apple's sign-in opens a popup that
must post back to its opener, which Tauri doesn't wire up by default; and whether WKWebView in a
non-App Store app gets FairPlay keys is unproven. Native MusicKit (Swift) needs the app signed by an
Apple Developer team with the MusicKit App Service, and Atlas is currently self-signed.

Recommended Mac path (Phase 1B): a narrowly scoped Tauri command set that drives the Music app
through Apple's scripting interface (play, pause, next, previous, current track, play a library
playlist). It plays your real subscription in Apple's own player, needs no developer key, and needs
only the Automation permission prompt. Native MusicKit is the alternative once the app is signed
with a developer team.

## Setup (one time)

1. Apple Developer Program membership (required for any MusicKit key):
   https://developer.apple.com/programs/enroll/
2. Media ID with MusicKit enabled: https://developer.apple.com/account/resources/identifiers/add/mediaId
3. Private key with Media Services (MusicKit) for that Media ID; download the `.p8` once:
   https://developer.apple.com/account/resources/authkeys/add
   (Apple's guide: https://developer.apple.com/help/account/capabilities/create-a-media-identifier-and-private-key)
4. Team ID (top right of https://developer.apple.com/account) and the key's Key ID.
5. Cloudflare › ai-ops-atlas › Settings › Variables and Secrets (encrypted):
   `APPLE_MUSIC_TEAM_ID`, `APPLE_MUSIC_KEY_ID`, `APPLE_MUSIC_PRIVATE_KEY` (whole `.p8` file), and
   optionally `APPLE_MUSIC_ORIGINS=https://ai-ops-atlas.pages.dev`.
6. Redeploy, open the web page, press the music button, then Connect Apple Music.

## Building suggestions and future soundscapes (Phase 1D)

`prefs.buildingSuggestions` maps a building's map key to an Atlas label; `suggestionFor()` returns
the label's playlists. Phase 1 has no UI for it and never changes playback when entering a building.
`src/radio/soundscape.ts` is the seam for future ambience: Atlas's own sounds only, never mixed,
crossfaded, spatialised or synced with Apple Music audio.

## Known limitations

- Subscription status is only known when playback starts (MusicKit JS reports a subscription error
  then); the panel says so instead of guessing.
- MusicKit JS has no supported "remove from queue", so Atlas offers jump-to and play-next only.
- The CSP host list is Apple's documented set as best known; confirm in the browser console the
  first time a real key is in place.
