# Shared Intelligence Inbox

Claude Duet hands research, requirements and reviews to Atlas as one JSON packet per handoff. Packets
live in `docs/intel/inbox/<handoff_id>.json`, are checked by `npm run intel:validate`, and Claude Code
builds from a packet alone after Khaneil approves it.

| File | What it is |
| --- | --- |
| `handoff.schema.json` | The machine contract (JSON Schema 2020-12, version 1.0), written by Duet |
| `PROTOCOL.md` | Roles, fields, lifecycle and rules, written by Duet |
| `inbox/` | One packet per file, named after its `handoff_id` |

## Commands

```
npm run intel:validate                   # every packet in the inbox
npm run intel:validate -- <file.json>    # one packet (duplicates are still checked inbox-wide)
npm run intel:dry-run                    # validate, then print the rows recording would write
npm run intel:dry-run -- --missions m.json   # m.json = {"PASSION-001": "<atlas.missions id>"}
```

Exit code 1 means at least one packet failed. Nothing here connects to a database, n8n, Cloudflare or
any network service. Logic and tests: `src/intelInbox/`.

## What a packet must pass

1. **Schema**: `handoff.schema.json`, every error with its field path.
2. **Identity**: `handoff_id` looks like `DUET-HO-0001`, matches the file name and is unique in the
   inbox. A revision gets a new id and names the old one in `supersedes`.
3. **Evidence**: evidence ids are unique and every finding or recommended decision points only at
   evidence the packet carries.
4. **No secrets**: no key, token, password or database URL anywhere (the shapes in
   `src/intelligence/guard.ts` and `scripts/secret-scan.mjs`), `security.contains_secrets` is false,
   and links are public https pages. The matched text is never printed. Text that reads like an
   instruction to a model is a warning, kept as data and never followed.
5. **read_first**: repository paths that exist, or public https links.

## Recording a packet in Atlas (dry run only)

No new table. A packet that passes becomes:

| Atlas table | Rows | Key fields |
| --- | --- | --- |
| `atlas.department_handoffs` (0005) | one | `message_id` = `handoff_id`, `source_department` = `external_intelligence`, `source_agent` = `claude_duet`, `message_type` from `atlas_mapping` (or the packet type), findings as labeled lines with evidence ids, evidence as references |
| `atlas.decisions` (0001 + 0010 journal) | one per recommended decision | `origin` = `agent`, `created_by` = `claude_duet`, `owner_confirmed_at` empty, `chosen_option` empty, options when there are 2 to 6 |

- `department_handoffs.mission_id` is required, so a packet whose mission has no `atlas.missions`
  row **waits in the inbox** (the dry run says so). PASSION-001 has no row yet.
- Handoff rows are append-only (a trigger refuses updates) and inserts skip an existing
  `message_id`, so recording the same packet twice adds nothing.
- Duet's rows have no `from_task_id`, so the mission engine never turns them into agent lessons or
  memory; they show in the mission's handoff list in Mission Control.
- Recording for real needs Khaneil's approval. Once #696 (migration 0017) merges, proposed decisions
  should go through its proposal engine rather than as journal rows.

## For Claude Code

See "Intelligence handoffs" in `CLAUDE.md`: given a handoff id, read only the packet and its
`read_first` files, and stop at any approval marked pending.
