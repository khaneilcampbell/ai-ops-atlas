#!/bin/bash
# Atlas Engineering Vault: set up the daily sync (double-click to run once).
# Installs a Mac job that refreshes the vault from Atlas main every day at 6:00 AM.
# It only reads the public Atlas code and writes inside this vault. No keys, no paid calls.
# To turn it off later: launchctl bootout gui/$(id -u)/com.atlas.vault-sync
set -u
SYNC_DIR="$(cd "$(dirname "$0")" && pwd)"
VAULT="$(cd "$SYNC_DIR/../.." && pwd)"
BASE="$HOME/Library/Application Support/AtlasVaultSync"
REPO="$BASE/ai-ops-atlas"
LABEL="com.atlas.vault-sync"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
echo "Vault: $VAULT"
mkdir -p "$BASE" "$HOME/Library/LaunchAgents"
if ! command -v git >/dev/null || ! git --version >/dev/null 2>&1; then
  echo "Git is missing. macOS will offer to install the Command Line Tools; accept, then double-click this file again."; xcode-select --install 2>/dev/null; read -n1 -p "Press any key to close."; exit 1
fi
PY=""
for c in /usr/bin/python3 "$(command -v python3)"; do
  [ -x "$c" ] && "$c" -c "import sys; sys.exit(0 if sys.version_info >= (3,9) else 1)" 2>/dev/null && { PY="$c"; break; }
done
[ -z "$PY" ] && { echo "No Python 3.9 or newer found."; read -n1; exit 1; }
echo "Python: $PY"
"$PY" -c "import yaml" 2>/dev/null || "$PY" -m pip install --user --quiet pyyaml || { echo "Could not install PyYAML."; read -n1; exit 1; }
if [ ! -d "$REPO/.git" ]; then
  echo "Downloading Atlas code (read-only copy)..."
  git clone --quiet --filter=blob:none https://github.com/khaneilcampbell/ai-ops-atlas.git "$REPO" || { echo "Clone failed."; read -n1; exit 1; }
fi
# Run a private copy of the sync script (outside Documents), checked by fingerprint before every run.
rm -f "$BASE/atlas_vault_sync.py"; cp "$SYNC_DIR/atlas_vault_sync.py" "$BASE/atlas_vault_sync.py"
chmod 500 "$BASE/atlas_vault_sync.py"
SUM="$(shasum -a 256 "$BASE/atlas_vault_sync.py" | cut -d' ' -f1)"
cat > "$BASE/run-sync.sh" <<RUN
#!/bin/bash
exec >>"$BASE/sync.log" 2>&1
cd "$REPO" || { echo "exit 1"; exit 1; }
echo "=== \$(date) ==="
[ "\$(shasum -a 256 "$BASE/atlas_vault_sync.py" | cut -d' ' -f1)" = "$SUM" ] || { echo "Sync script changed unexpectedly; not running."; echo "exit 3"; exit 3; }
"$PY" "$BASE/atlas_vault_sync.py" --n8n "$SYNC_DIR/n8n-snapshot.json" --repo "$REPO" --vault "$VAULT" --fetch
echo "exit \$?"
RUN
chmod +x "$BASE/run-sync.sh"
# A tiny app runs the sync, so macOS can ask once for Documents access and remember it.
APP="$BASE/Atlas Vault Sync.app"
rm -rf "$APP"; chmod 700 "$BASE"
osacompile -o "$APP" -e "do shell script \"/bin/bash '$BASE/run-sync.sh'\"" || { echo "Could not build the helper app."; read -n1; exit 1; }
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/usr/bin/open</string><string>-g</string><string>$APP</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>6</integer><key>Minute</key><integer>0</integer></dict>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string></dict>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
launchctl bootstrap "gui/$(id -u)" "$PLIST" && echo "Daily job installed (6:00 AM)."
echo "Running a first sync now as the scheduled job would..."
echo "If macOS asks whether Atlas Vault Sync may access your Documents folder, click Allow."
: > "$BASE/sync.log"
launchctl kickstart "gui/$(id -u)/$LABEL"
for i in $(seq 1 240); do grep -q "^exit" "$BASE/sync.log" && break; sleep 2; done
tail -15 "$BASE/sync.log"
cp "$BASE/sync.log" "$SYNC_DIR/last-sync.log" 2>/dev/null
if grep -q "^exit 0" "$BASE/sync.log"; then echo; echo "DONE: the vault will now refresh every day at 6:00 AM."
else echo; echo "The scheduled run didn't finish cleanly. If you clicked Don't Allow, open System Settings > Privacy & Security > Files and Folders, switch on Documents for Atlas Vault Sync, then double-click this file again."; fi
read -n1 -p "Press any key to close."
