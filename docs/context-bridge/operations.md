# Live bridge operations (Phase 1)

How to switch the ChatGPT advisor on, check it, switch it off in an emergency and roll it back.
Design and reasoning: `live-bridge-phase1.md`. Everything here is read-only for ChatGPT.

## 1. Settings it needs (Cloudflare Pages, production)

| Name | Kind | What it is | Needed for |
| --- | --- | --- | --- |
| `CONTEXT_BRIDGE_ENABLED` | variable | `1` switches `/mcp` on. Anything else (or unset) keeps it closed. **Default: unset (off).** | the whole bridge |
| `CONTEXT_BRIDGE_OWNER` | variable | The one email allowed to use the bridge | the whole bridge |
| `ACCESS_MCP_AUD` | variable | Audience tag of the separate Access application for `/mcp` (Managed OAuth on) | the whole bridge |
| `ATLAS_ADVISOR_DB` | Hyperdrive binding | Logs in as `atlas_advisor` (read-only views only) | missions, commerce, goals, memory, agent performance, Academy |
| `LIVE` | D1 binding (exists) | `atlas-live`: audit log, rate limits, settings, Mac snapshot, run feed, reports | audit, limits, Mac, reports |
| `N8N_API_KEY` | secret (exists) | n8n public API key; the bridge only sends GET requests | workflow health |

Not used, on purpose: the usage sync key, n8n bridge token, GitHub tokens, Stripe keys, Supabase
service role, the database owner login, Claude credentials. The bridge never forwards ChatGPT's
token to any of them.

## 2. Switch on (in this order)

1. Apply `proposed-migration-advisor.sql` to Supabase (Khaneil's yes needed; `.down.sql` undoes it).
2. Create a Hyperdrive config for the `atlas_advisor` login and bind it as `ATLAS_ADVISOR_DB`.
3. Create the separate Access application for `/mcp` with Managed OAuth, owner email only; copy its
   audience tag into `ACCESS_MCP_AUD`. Do **not** change the site's main Access application.
4. Set `CONTEXT_BRIDGE_OWNER`, then `CONTEXT_BRIDGE_ENABLED=1`, and redeploy.
5. In ChatGPT (Pro, Business or Enterprise), add a custom connector with the URL `https://<site>/mcp`
   and sign in through Access.
6. Ask ChatGPT for `get_bridge_status`, then `get_atlas_data_freshness`. Check the audit rows in
   Settings → Connections.

## 3. Mac app snapshot (optional)

1. Settings → Connections on the site: make a device key (shown once). The site keeps only its hash.
2. Mac app: paste it (Touch ID), then switch on each category you want to share (Touch ID each).
3. The site must also have the category switched on. Either side can switch it off; switching off
   deletes what was stored for it.
4. ChatGPT reads it with `get_mac_snapshot` (the "Mac app snapshot" domain is off by default),
   labeled `synchronized_snapshot` with its age, also while the Mac is asleep.

## 4. Emergency disable (fastest first)

| Step | Effect | Where |
| --- | --- | --- |
| Disconnect in Settings → Connections (`revoke`) | Every call refused at once; nothing else changes | the Atlas page |
| Unset `CONTEXT_BRIDGE_ENABLED` and redeploy | `/mcp` closed for everyone | Cloudflare Pages settings |
| Remove the owner from the `/mcp` Access application | OAuth sign-in refused | Cloudflare Zero Trust |
| Revoke a Mac device key | That Mac's pushes refused; its snapshot removed | Settings → Connections |
| Remove ChatGPT's connector | ChatGPT stops calling | ChatGPT settings |

None of these touch the main site's Access application, the Mac app's other keys or signing.

## 5. Rollback

Revert the pull request. The D1 `bridge_*` tables are left in place and unused (they hold no
secrets: hashes, audit rows, counters, approved snapshot fields). To remove the database role,
run `proposed-migration-advisor.down.sql`. Nothing in this change touches signing, the updater key
or `latest.json`.

## 6. Threat model (summary)

| Threat | Control |
| --- | --- |
| Someone else calls `/mcp` | Separate Access app, owner email re-checked in code (`mcpAccess`), kill switch default off |
| Token leaks into answers or logs | Tokens never reach tools; audit keeps at most 8 arguments, each cleaned and cut to 80 characters; `redactSecrets` on all text |
| ChatGPT asked to change something | No write tools exist; every tool is `readOnlyHint`; no SQL, shell, HTTP or file tool |
| Prompt injection in Atlas data | Text is returned as data with injection flags; the bridge never follows it |
| Database over-reach | `atlas_advisor` reads allowlisted views only, read-only transactions, 3 s timeout, 5 connections |
| Missing data read as zero | Unavailable sources return `not_available` with a reason; empty commerce is "no data", not $0 |
| Stolen Mac device key | Can only replace that Mac's approved snapshot; revocable; hashed on the site |
| Mac sends more than approved | Mac drops unapproved categories; site drops unknown categories and fields again |
| Flooding | 30 calls/minute, 500/day, 64 KB request, bounded pages and response size |
