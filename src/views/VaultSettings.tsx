import { clockLabel, useVaultSync, vaultLine } from "../lib/obsidianSync";

/**
 * Settings → Obsidian vault (KNOW-001). The technical side of the Library's Refresh vault button:
 * whether the daily job is set up, which vault it writes, when it runs and how the last run ended.
 * Read-only: setup, the script and its permissions stay with the vault's own "Set up daily sync".
 */
export function VaultSettings() {
  const vault = useVaultSync();
  if (!vault.available) {
    return (
      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <h2 className="grow">Obsidian vault</h2>
        </div>
        <div className="setting">
          <div className="grow muted small">The vault syncs on your Mac. Open the Mac app to see its status or refresh it from the Library.</div>
        </div>
      </section>
    );
  }
  const s = vault.status;
  const daily = clockLabel(s?.dailyAt ?? null);
  return (
    <section className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <h2 className="grow">Obsidian vault</h2>
        <span className="chip">{s?.installed ? "Daily sync on" : "Not set up"}</span>
      </div>
      <div className="setting">
        <div className="grow muted small">
          A Mac job refreshes your Obsidian vault from Atlas every day. Refresh vault in the Library starts the same job right away. It uses its own copy of the sync script, checked by fingerprint, and its own Documents permission. Atlas
          doesn't run the script, hold a key or change your notes.
        </div>
      </div>
      <div className="setting">
        <div className="grow">
          <div className="label">Vault</div>
          <div className="muted small mono selectable">{s?.vault ?? "Not recorded"}</div>
        </div>
      </div>
      <div className="setting">
        <div className="grow">
          <div className="label">Schedule</div>
          <div className="muted small">{s?.installed ? (daily ? `Every day at ${daily}` : "Daily (time not recorded)") : "Off"}</div>
        </div>
      </div>
      <div className="setting">
        <div className="grow">
          <div className="label">Last run</div>
          <div className="muted small">
            {vault.error ?? vaultLine(s)}
            {s?.lastStarted ? ` · started ${s.lastStarted}` : ""}
          </div>
        </div>
      </div>
      <div className="setting">
        <div className="grow">
          <div className="label">Set up or update</div>
          <div className="muted small">
            {s?.installed
              ? "To move the job to a newer sync script, double-click \"Set up daily sync\" in the vault's 09 — Engineering Operations/Sync folder again. To turn it off: launchctl bootout gui/$(id -u)/com.atlas.vault-sync"
              : "Double-click \"Set up daily sync\" in the vault's 09 — Engineering Operations/Sync folder once, and click Allow when macOS asks about Documents."}
          </div>
        </div>
      </div>
    </section>
  );
}
