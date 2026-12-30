# Atlas Engineering Vault sync

`atlas_vault_sync.py` refreshes Khaneil's Obsidian vault (`~/Documents/Atlas Engineering Vault`) from this
repository: the numbered engineering folders (ATLAS-KB-001) and, since ATLAS-KNOW-001, the `raw/`, `wiki/` and
`outputs/` knowledge layers beside them. The vault lives outside the repository (vault ADR-011); this folder only
holds the generator, so it has version history and tests. No vault text is ever written into the repository.

What it may change in the vault: notes marked `generated: true`, `atlas:auto` blocks, its own state and reports,
and empty folders it creates. Notes you write are never edited, moved or deleted. A generated note whose source
is gone moves to `99 — Archive/Removed from repository/`.

Knowledge layers: generated `raw/Raw Sources.md`, `wiki/index.md`, `wiki/Knowledge Health.md`,
`wiki/agents/Agents and Skills.md`, `wiki/skills/*` (from `catalog/skills/skills.yaml` + `skills/<id>/SKILL.md`)
and `outputs/Outputs.md`. Knowledge Health flags raw notes without `source`/`ingested`/`reliability`, raw files
without a note, wiki notes without `sources` or marked conflicting/outdated, outputs without
`mission`/`agent`/`created`/`sources`/`status`, and broken links. Note text is never copied into generated pages.

## Run

    python3 atlas_vault_sync.py --repo ~/path/to/ai-ops-atlas --vault ~/Documents/"Atlas Engineering Vault" --dry-run

Needs Python 3.9+ and PyYAML. The daily 6 AM job (`Set up daily sync.command`, run once by double-click from the
vault's `09 — Engineering Operations/Sync/` folder) runs a private copy of the script pinned by sha256. To move the
daily job to a new version: copy this script over the vault copy, then double-click the setup file again. The job
never picks up a new script on its own.

## Test

    python3 -m unittest discover -s ops/vault-sync -p 'test_*.py'

`test_knowledge.py` checks the folders, that your notes are untouched, dry runs write nothing, every health flag,
that injected text in notes never reaches generated pages, stable re-runs, archiving, and that the domain names match
`src/skills/types.ts`.

## Refresh from Atlas

The Mac app's Library has a **Refresh vault** button (Settings → Obsidian vault shows the details).
It runs `launchctl kickstart gui/<uid>/com.atlas.vault-sync`, which starts the job this folder's
setup installed, with its pinned script and its own Documents permission. Atlas never runs the
script, never opens the vault and holds no key; it reads the job's log in
`~/Library/Application Support/AtlasVaultSync/sync.log` to show the last run
(`src-tauri/src/vault_sync.rs`, `src/lib/obsidianSync.ts`). The web build shows nothing, because only
the Mac can start the job.
