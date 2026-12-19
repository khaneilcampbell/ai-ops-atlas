# Atlas user guide

Atlas is Khaneil's private, single-owner AI command center: one place to oversee businesses (Benjaire), projects, repositories, AI agents, n8n workflows, infrastructure and personal work. It is not a public SaaS product: there is no account registration, no organizations or invitations, and no subscription plans. It shows them as buildings on a city map, tracks their work in the Task Center, and runs reviewed workflows with your approval at every risky step.

This guide is task-first. For how each part works inside, see the linked docs.

## Install

| Version | Needs | Notes |
| --- | --- | --- |
| Mac app | macOS 12 or later | Keys are kept in the macOS Keychain and unlocked with Touch ID once per launch. Updates install from the Update button in the header. |
| Hosted web | A Cloudflare Pages site with Cloudflare Access | Read-only for write actions; keys are Cloudflare secrets. See [packaging.md](packaging.md). |
| Local preview | Node 22, `npm ci && npm run dev` | Public GitHub data only. For development. |

The Mac app is signed with Atlas's own certificate, not an Apple Developer ID, and isn't notarized, so the first open needs **System Settings > Privacy & Security > Open Anyway**. See [packaging.md](packaging.md).

## First run

There is no setup popup: Atlas has one owner. On a device with no workspace yet, Atlas quietly creates the Atlas HQ workspace with every cataloged project and agent, every tool, the executable workflow templates and the time zone from Settings. There is no screen to edit it (the Hub page was removed on 2026-12-17); the Task Center adds or turns on an agent from its task. A device that already has a workspace keeps it as it is; the only exception is that the old default name "Benjaire" becomes Atlas HQ once, since the workspace holds career as well as the Benjaire business (they stay apart as portfolio categories).

## Mission Control

Mission Control opens with a **Command brief**: eight plain answers (what agents are doing, which workflows are running, what needs you, which projects moved, which systems have problems, what agents produced, what is costing money, which business goals need action). Each one opens the screen with the detail. It reads only records already in Atlas and adds no polling or model calls.

## Workspace (no screen since 2026-12-17)

Hub, the Workspace page, was removed at Khaneil's ask: Atlas has one owner, so its setup, tool library, agent library, template library and owner controls were leftovers from when Atlas was planned as a product for other people. The Atlas HQ workspace record stays on the device (same storage key and shape) because it still decides which agents may take work:

- A task whose agent **isn't in the workspace yet** shows **Add to Atlas HQ**; one whose agent is **turned off** shows **Turn on**. Both are in the task panel in the Task Center.
- Agent model limits and notes set earlier on the Hub page keep their saved values.
- Tools are connected in **Settings > Connections** (GitHub token, Anthropic key, website sync).
- Usage and costs are in **Intel > API**.

Tools, permissions, memory scope and building are protected. They change only through a reviewed pull request to the Agent Registry (`catalog/*.yaml`, `src/intelligence/capabilities.ts`).

A turned-off agent, or a step that needs a higher model tier than its limit, stops Workflow Intelligence from starting a run that uses it, with the reason shown. Turning an agent off while a run is going holds that agent's next steps until it is turned back on, and the Task Center won't start new tasks for it. Work already sent finishes and stays in history.

Follow live work in the **Task Center** ([task-center.md](task-center.md)) and results and diagnostics in **Mission Control > Production health**.

## Security and approvals

- Keys live in the macOS Keychain or Cloudflare secrets, never in the page, local storage, exports or logs. Any workspace text, note or import that looks like a key is refused.
- Repository changes, deploys, spending and customer messages always wait for a person's approval. Agents and automations can't change workspace or agent settings.
- The hosted site checks every request with Cloudflare Access and an owner allowlist. See [production-readiness.md](production-readiness.md).

## Usage and costs

**Intel > API** has the full breakdown of tasks, runs and spend ([api-usage.md](api-usage.md)).

## Backup and export

- **Everything on this device** (tasks, runs, memory, business records, settings, workspaces): Settings > Data > Backup. Restoring can be undone once.

## Troubleshooting

| You see | Do this |
| --- | --- |
| Mac app shows site integrations as "isn't linked" | Settings > Website sync: enter the site address and make a key, then set the site's `USAGE_SYNC_TOKEN`. |
| GitHub is Degraded | Usually an expired token or rate limit. Replace the token in Settings > Connections. |
| "Run can't start" in Workflow Intelligence | The message names the agent. Open one of its tasks in the Task Center and click **Add to Atlas HQ** or **Turn on**. |
| A task says its agent "isn't in the workspace yet" | Click **Add to Atlas HQ** next to the message in the task panel, then Start. Adding only lets the workspace use the agent; its caps and limits don't change. |
| Storage is full | Settings > Data > Clear and refetch removes the GitHub cache; then back up. |
