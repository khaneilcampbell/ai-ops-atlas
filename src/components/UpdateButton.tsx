import { useEffect, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { isTauri } from "../lib/env";

type InstallState = { busy: boolean; pct?: number; error?: string };

/**
 * What the button says. While the download runs it shows the percentage; once the update is
 * installed it says Atlas is closing. Khaneil's rule (2026-12-21): after an update Atlas quits
 * and stays closed, and Khaneil opens it again by hand. It never reopens on its own.
 */
export function updateLabel(state: InstallState): string {
  if (state.error) return "Update failed, retry";
  if (!state.busy) return "Update available";
  if (state.pct !== undefined && state.pct < 100) return `Updating… ${state.pct}%`;
  return state.pct === undefined ? "Updating…" : "Updated, closing…";
}

/**
 * Quits Atlas after an installed update. Nothing reopens it: no restart, no window.
 * `update_quit` first lets the new build take over the unlocked Keychain item without opening
 * (src-tauri/src/handoff.rs), so the next launch asks for Touch ID only, not the login password
 * as well (Khaneil, 2026-12-22). It quits by itself; plain exit is the fallback if it can't run.
 */
export async function quitAfterUpdate(
  exit: (code?: number) => Promise<void> = async (code) =>
    (await import("@tauri-apps/plugin-process")).exit(code),
  quit: () => Promise<void> = async () =>
    (await import("@tauri-apps/api/core")).invoke("update_quit"),
): Promise<void> {
  // A failed handover only means the next launch asks for the password once, as before.
  await quit().catch(() => undefined);
  await exit(0);
}

const RECHECK_MS = 10 * 60 * 1000;
// Coming back to the window checks again, but not more than once a minute.
const FOCUS_GAP_MS = 60 * 1000;

/**
 * Shown in the header once a newer build of main is published. The desktop app checks the
 * signed update feed on launch, every ten minutes and whenever the window comes back into focus; pressing the button downloads the
 * update, verifies its signature and replaces the app, then quits. Atlas stays closed until
 * Khaneil opens it again (Khaneil's rule, 2026-12-21); that first launch asks for Touch ID only.
 * Hovering the button shows the feed's notes: the newest CHANGELOG.md entries.
 */
export function UpdateButton() {
  const [update, setUpdate] = useState<Update | null>(null);
  const [state, setState] = useState<InstallState>({ busy: false });

  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    let last = 0;
    const look = () => {
      last = Date.now();
      return check()
        .then((u) => live && u && setUpdate(u))
        // Offline or the feed is missing: try again at the next check.
        .catch(() => undefined);
    };
    const onFocus = () => {
      if (Date.now() - last > FOCUS_GAP_MS) void look();
    };
    const first = setTimeout(look, 5000);
    const every = setInterval(look, RECHECK_MS);
    window.addEventListener("focus", onFocus);
    return () => {
      live = false;
      clearTimeout(first);
      clearInterval(every);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  if (!update) return null;

  const install = async () => {
    setState({ busy: true });
    let total = 0;
    let done = 0;
    try {
      await update.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data.contentLength ?? 0;
        if (e.event === "Progress") {
          done += e.data.chunkLength;
          if (total) setState({ busy: true, pct: Math.round((done / total) * 100) });
        }
      });
      // Installed: say so, then quit without reopening. Khaneil opens the new version by hand.
      setState({ busy: true, pct: 100 });
      await quitAfterUpdate();
    } catch (e) {
      setState({ busy: false, error: String(e) });
    }
  };

  return (
    <button
      className="pill-mode update"
      onClick={() => void install()}
      disabled={state.busy}
      title={
        state.error
          ? `The update failed: ${state.error}. Press to try again.`
          : `Install version ${update.version}. Atlas closes once it's installed; open it again yourself.${update.body ? `\n\nWhat's new:\n${update.body}` : ""}`
      }
    >
      <span className="dot" />
      {updateLabel(state)}
    </button>
  );
}
