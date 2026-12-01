---
paths:
  - ".github/**"
  - "scripts/*signing*"
  - "scripts/macos-resign.sh"
  - "src-tauri/tauri.conf.json"
  - "src-tauri/src/secrets.rs"
  - "src-tauri/src/handoff.rs"
  - "src-tauri/src/actions/**"
  - "src/actions/**"
  - "src/components/UpdateButton.tsx"
---
# High-risk area

You are in a file CLAUDE.md lists as high risk (signing and release, secrets, the updater, write
actions). Say so in the PR's Risk section and keep the change minimal.

- Never change the updater public key in `src-tauri/tauri.conf.json`.
- Never print, log or commit a secret, token or key; `scripts/secret-scan.mjs` runs in CI.
- Workflows: pin actions by commit SHA, `persist-credentials: false`, least `permissions`, no
  repository code in jobs that hold signing secrets or write tokens.
- Don't rename required checks or change branch protection without Khaneil's OK. Required:
  "Frontend (types, tests, build)", "Desktop shell (Rust tests)", "Dependency audit",
  "Security policy", "Analyze (javascript-typescript)", "Analyze (rust)", "Analyze (actions)".
  A required job must always report; skip steps inside it, never the whole workflow by path.
- Rust or Tauri changes: run CI by hand with "Also build the macOS app" before asking to merge.
