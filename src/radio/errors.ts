// Atlas Radio's error states. Every failure the brief lists maps to one code with plain words, so
// the panel never shows a raw MusicKit error and never pretends something worked.

export type RadioErrorCode =
  | "not_connected"
  | "credentials_missing"
  | "credentials_invalid"
  | "authorization_declined"
  | "authorization_expired"
  | "subscription_unavailable"
  | "init_failed"
  | "playback_unsupported"
  | "playlist_unavailable"
  | "offline"
  | "region_restricted"
  | "playback_failed";

export interface RadioError {
  code: RadioErrorCode;
  message: string;
}

export const ERROR_TEXT: Record<RadioErrorCode, string> = {
  not_connected: "Apple Music isn't connected. Connect your account in Atlas Radio settings.",
  credentials_missing: "Atlas doesn't have Apple Music developer credentials yet, so it can't reach Apple Music. Setup steps are in Settings.",
  credentials_invalid: "The Apple Music developer key on the Atlas site isn't valid. Check the key in the site's secrets.",
  authorization_declined: "Apple Music access wasn't granted. Connect again when you're ready.",
  authorization_expired: "Your Apple Music sign-in expired. Connect again to keep listening.",
  subscription_unavailable: "This Apple Music account can't play full songs. An active Apple Music subscription is needed.",
  init_failed: "Apple Music couldn't start in this window. Check your connection and try again.",
  playback_unsupported: "This browser or window can't play protected Apple Music audio.",
  playlist_unavailable: "That playlist isn't available any more.",
  offline: "Atlas can't reach Apple Music right now. Check your internet connection.",
  region_restricted: "That item isn't available in your Apple Music region.",
  playback_failed: "Apple Music couldn't play that. Try another song or playlist.",
};

export const radioError = (code: RadioErrorCode, message = ERROR_TEXT[code]): RadioError => ({ code, message });

/** Turns a MusicKit error, HTTP status or browser error into one of Atlas's codes. */
export function classifyError(e: unknown, fallback: RadioErrorCode = "playback_failed"): RadioError {
  if (e && typeof e === "object" && "code" in e && typeof (e as { code: unknown }).code === "string" && (e as { code: string }).code in ERROR_TEXT) return e as RadioError;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return radioError("offline");
  const o = (e && typeof e === "object" ? e : {}) as { errorCode?: unknown; name?: unknown; status?: unknown; message?: unknown };
  const tag = [o.errorCode, o.name, o.message].filter((v) => typeof v === "string").join(" ").toUpperCase();
  const status = typeof o.status === "number" ? o.status : undefined;
  if (/SUBSCRIPTION/.test(tag)) return radioError("subscription_unavailable");
  if (/TOKEN_EXPIRED|USER_TOKEN|EXPIRED/.test(tag) || status === 401) return radioError("authorization_expired");
  if (/AUTHORIZATION_ERROR|ACCESS_DENIED|NOT ?ALLOWED|USER_CANCEL|CANCELLED|POPUP/.test(tag) || status === 403) return radioError("authorization_declined");
  if (/CONTENT_RESTRICTED|REGION|STOREFRONT|GEO/.test(tag)) return radioError("region_restricted");
  if (/CONTENT_UNAVAILABLE|NOT_FOUND/.test(tag) || status === 404) return radioError(fallback === "playlist_unavailable" ? "playlist_unavailable" : "playback_failed");
  if (/MEDIA_KEY|MEDIA_SESSION|UNSUPPORTED|DRM|KEY_SYSTEM|EME/.test(tag)) return radioError("playback_unsupported");
  if (/NETWORK|FAILED TO FETCH|LOAD FAILED|TIMEOUT/.test(tag)) return radioError("offline");
  return radioError(fallback);
}
