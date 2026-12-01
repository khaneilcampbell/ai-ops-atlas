import { isHostedWeb, isTauri } from "../lib/env";

// Where Atlas Radio can really play. MusicKit JS plays full tracks only where the browser can
// decrypt Apple's protected streams (FairPlay in Safari, Widevine in Chrome/Edge/Firefox) and where
// the developer token endpoint exists. Nothing here claims playback works; the panel shows the
// result and the reason.

export type RadioPlatform =
  /** Hosted web page (Cloudflare Pages) or the local preview with Apple credentials in its env. */
  | "web"
  /** The Mac app: MusicKit JS isn't enabled in its WebView yet (see docs/atlas-radio.md). */
  | "desktop";

export const radioPlatform = (): RadioPlatform => (isTauri() ? "desktop" : "web");

/** Hosted page or local preview: the only places /api/music/token answers. */
export const hasTokenEndpoint = (): boolean => !isTauri() && (isHostedWeb() || import.meta.env.DEV);

export type DrmProbe = { supported: true; system: "FairPlay" | "Widevine" } | { supported: false; reason: string };

const CONFIG: MediaKeySystemConfiguration[] = [
  { initDataTypes: ["sinf", "skd", "cenc"], audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }] },
  { audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }] },
];

/** Asks the browser whether it can decrypt protected audio. Never plays anything. */
export async function probeProtectedPlayback(nav: Pick<Navigator, "requestMediaKeySystemAccess"> | undefined = typeof navigator !== "undefined" ? navigator : undefined): Promise<DrmProbe> {
  if (!nav || typeof nav.requestMediaKeySystemAccess !== "function") return { supported: false, reason: "This window has no Encrypted Media Extensions, so it can't play protected Apple Music audio." };
  for (const [system, ids] of [["FairPlay", ["com.apple.fps", "com.apple.fps.1_0"]], ["Widevine", ["com.widevine.alpha"]]] as const) {
    for (const id of ids) {
      try {
        await nav.requestMediaKeySystemAccess(id, CONFIG);
        return { supported: true, system };
      } catch {
        /* try the next one */
      }
    }
  }
  return { supported: false, reason: "This window can't decrypt FairPlay or Widevine audio, so Apple Music can only play previews here." };
}

/** The official fallback: open Apple Music itself (the Music app on a Mac, the web player elsewhere). */
export const APPLE_MUSIC_URL = "https://music.apple.com/";
