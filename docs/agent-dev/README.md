# Agent capability development (ATLAS-AGENT-DEV-001)

Agents get new deterministic Python tools without Khaneil engineering each one, and without any agent
running code it just wrote. Plan and pilot design (Jan 2, 2027): project files
`ai-ops-atlas/agent-dev-001/Atlas-AGENT-DEV-001-Discovery-and-Pilot-2027-01-02.pdf`.

## The rule everything rests on
In production, only code that is on `main` and whose sha256 matches its `catalog/skills/skills.yaml`
history entry runs, and only in the no-network tool sandbox. New code is written and tested in a Claude
Code session (engineering bridge) and CI, which hold none of Atlas's runtime secrets. The Oracle worker
holds the runtime token and has network, so generated code never runs inside it.

## Lifecycle
Gap (`src/skills/gaps.ts`) → tool proposal (improvement proposal) → code (engineering bridge, `tool_build`)
→ sandbox run and tests (CI) → static security check → Khaneil merges → `skills.yaml` entry, `kind: tool`
→ mission use (site runs the tool, the crew gets a cited data block) → outcome in the mission receipt.

## What is on main after step 1
- `kind: tool` in the skill schema (`src/skills/types.ts` `ToolSpec`, `TOOL_LIMITS`; parsed in `parse.ts`).
  Code and schema live in `tools/<id>/`; no model, no packages, public data only, at most 10 s, 96 MB and
  1 MB of output, $0 and 20 runs a day.
- No tool can be registered yet: a tool lists the `tool.run_sandboxed` capability, which does not exist
  until the sandbox step, and `authorizeSkill` refuses every tool skill while the sandbox is off.
- The gap detector: permission gaps (a missing grant, Khaneil's decision), failures that are quota or
  outages (never a capability gap), a step failing its own checks at least twice in 7 days (a tool gap),
  and an approved tool that already fits (reuse, or assign it, before building another).

## Pilot tool measurements (sandbox, CI container, Jan 2)
price-evidence 1.0.0 (sha256 `da2fac4c…`): 30 regression runs, p50 23 ms, max 33 ms, child peak memory about 13 MB.

## Steps and approvals
| Step | What | Needs |
| --- | --- | --- |
| 1 | Gap detector + tool kind (this) | Approved Jan 2 (card) |
| 2 | Sandbox harness and static checker, CI only (`ops/tool-sandbox/`) | Approved Jan 2 ("go apply") |
| 3 | Pilot tool `price-evidence` for Leila (`tools/price-evidence/`, built by Claude Code, tested in the sandbox, not registered). The `tool_build` bridge template for later tools waits on #911 | Approved Jan 2 ("go apply") |
| 4 | `tool-sandbox` service on Oracle, `tool.run_sandboxed` grant, switch `ATLAS_TOOL_SANDBOX` | OK: permission change, new execution, rebuild |
| 5 | Yusuf's read-only `capability_gaps` tool and the outcome comparison | With step 1's OK |
| Live | 2 to 3 Leila missions (about 2 cents each) | Each mission, as today |
