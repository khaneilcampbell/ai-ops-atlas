"""Curated assessment of every Atlas agent, written 2026-12-06 from the catalog, the map inventory,
n8n and the Atlas database (see evidence.json). build.py joins this with catalog/*.yaml, so names,
titles, buildings, autonomy, tools, inputs, outputs and owned automations always come from the catalog.

Capability codes, one character per column of CAPABILITIES:
  '-' no identified capability   'c' configured, not verified   'v' verified operational
  'p' partially operational or limited   'b' blocked or failing
"""

ASSESSED = "2026-12-06"

CAPABILITIES = [
    ("research", "Research & discovery"),
    ("reasoning", "Reasoning & analysis"),
    ("strategy", "Strategic planning"),
    ("decision", "Decision support"),
    ("workflow", "Workflow execution"),
    ("bi", "Business intelligence"),
    ("software", "Software engineering"),
    ("infra", "Infrastructure mgmt"),
    ("security", "Cybersecurity"),
    ("finance", "Financial analysis"),
    ("career", "Professional development"),
    ("comms", "Communication"),
    ("reports", "Report generation"),
    ("data", "Data processing"),
    ("knowledge", "Knowledge management"),
    ("monitoring", "Autonomous monitoring"),
    ("collab", "Cross-agent collaboration"),
]

# Teams: src/catalog/essentialRoles.ts ESSENTIAL_ROLES (Agent Organization 2.0, 2026-12-01).
# The Executive Division (atlas-executive, atlas-engineer, atlas-qa) is catalog type B/C, so Atlas
# counts it as automation; it is shown here as the orchestration layer because it plans, delegates
# and verifies work for the agents.
TEAMS = [
    ("command", "Atlas Command Center", "#22D3EE", ["agent-operations-lead"]),
    ("executive", "Executive Division (orchestration)", "#38BDF8", ["atlas-executive", "atlas-engineer", "atlas-qa"]),
    ("career", "Personal & Career", "#A78BFA", ["career-studio-lead", "development-hub-lead", "github-profile-manager", "site-builder"]),
    ("business", "Business Operations", "#F59E0B", ["commerce-operations-manager", "benjaire-ops-monitor", "benjaire-inquiry-manager", "benjaire-shop-manager"]),
    ("product", "Product & Growth", "#34D399", ["benjaire-product-lab", "market-research"]),
    ("engineering", "Engineering & Release", "#60A5FA", ["atlas-release-manager", "repo-intelligence", "atlas-engineering-review", "atlas-release-coordinator", "atlas-production-coordinator", "documentation-lead"]),
    ("reliability", "Reliability & Security", "#F87171", ["atlas-health-monitor", "soc-detection-lead"]),
    ("finance", "Financial Intelligence", "#FACC15", ["trade-desk"]),
]

STATUS = {
    "verified": ("Verified operational", "#10B981"),
    "partial": ("Partially operational", "#F59E0B"),
    "configured": ("Configured, not verified", "#3B82F6"),
    "simulated": ("Simulated / visualization only", "#A855F7"),
    "blocked": ("Blocked or failing", "#EF4444"),
    "inactive": ("Inactive or undefined", "#64748B"),
}

# Display names for the three orchestration components (they carry no persona in the catalog).
NAMES = {"atlas-executive": "Atlas Executive", "atlas-engineer": "Atlas Engineer", "atlas-qa": "Atlas QA"}

A = {}

A["agent-operations-lead"] = dict(
    status="verified",
    evidence=["Task desk run 2026-12-05 12:30 UTC (n8n aYk4xDGoE4HgAi2G)",
              "Registry Sheet Sync 2 runs, last 2026-12-05 (atlas.agent_runs)",
              "Mission ATLAS-002: planned, delegated to Leila, report back, approval request to Khaneil (atlas.department_handoffs, 2026-12-04)",
              "Agent Factory proposal run 2026-11-30"],
    caps="- p p p v - - - - - - p v v p v v",
    why="Somebody has to keep the workforce honest: one registry, one plan per goal, one queue of what to build next.",
    for_you="Turns a goal you type into a governed mission across departments, files tasks for failed runs and keeps the Agent Registry sheet true.",
    skills=["Mission planning from fixed templates", "Department delegation and report consolidation", "Agent Registry upkeep", "Weekly new-agent proposal (Claude Opus, capped)", "Life Strategy daily brief (facts only)"],
    prompt="No prompt of its own. Model steps live in n8n: Agent Factory FTCanpGAYPIr3OGe (Opus, $2/30 days), Top 10 Agent Ideas bgebM33jnVhLPSTF (Opus, $3/30 days), Step Runner tGYMec2rp0twZFxv. Mission rules: src/missions/departments.ts, planner.ts.",
    limits=["Plans come from fixed templates; no model plans its missions yet (Director Planner is a draft)",
            "Compass reports workflow RLluDrinXfMnRiQ7 fails with 401 (bridge callback key mismatch) and is not in the catalog",
            "Registry, Business Structure and Data Inventory keep no success records in n8n, so they can't be proven running"],
    tasks=[("Run a mission: 'Compare three reporting tools for small agencies' and consolidate the report", False),
           ("List every failed n8n run this week and file one task per workflow", False),
           ("Draft next week's agent proposal from real gaps (Agent Factory)", False)],
)

A["atlas-executive"] = dict(
    status="partial",
    evidence=["170 control-plane runs recorded, 4 failed (Executive Schedule and Mission Reconciliation ticks, atlas.agent_runs)",
              "Mission Orchestrator succeeded 2026-12-04 07:59 UTC for ATLAS-002 (n8n exec 1590, $0.24)",
              "Held paused in the catalog by Khaneil since 2026-11-29; Director Planner aBSaGBj7FOq8oV5T unpublished"],
    caps="b c p p p - - - - - - - c - - p p",
    why="Goals need several agents in order, and nothing else ties a goal to the agents, runs, costs and checked results behind it.",
    for_you="Accepts a plain-language objective, builds a checked plan, assigns agents by capability and health, and only marks it done after Atlas verifies the result.",
    skills=["Goal-to-plan conversion (one template today: opportunity report)", "Agent selection by capability, health and workload", "Budgeted dispatch (max 8 tasks, 10 dispatches a day, $1 a goal)", "Result verification before completion"],
    prompt="server/executive/engine.ts (no model); Director Planner src/missions/modelPlan.ts (one Haiku call, 600 tokens, unpublished); research through n8n Executive Dispatch uNF4qBQDwVb37ygb (Sonnet).",
    limits=["Paused by Khaneil; Director model planning is off",
            "Anthropic 'atlas-agents' workspace spend limit was reached on 2026-12-04 (project memory); model-backed dispatch is blocked until it is raised or resets on Jan 1. Which keys use that workspace is not verified here.",
            "Only Business Operations runs live; other departments report 'not run'"],
    tasks=[("Run 'Find the best next Benjaire product' as a governed goal with a $1 budget", False),
           ("Plan a goal that spans Career and Engineering departments", True),
           ("Explain why yesterday's goal stalled, from its timeline", False)],
)

A["atlas-engineer"] = dict(
    status="configured",
    evidence=["Switched off: ATLAS_ENGINEERING_ENABLED off, migration 0004 not applied (catalog)",
              "Engineering Dispatch IAtPkKS8fhFFsRWP and PR Delivery 1k0B7tA9PACRgOMI published but idle; no executions found"],
    caps="- c - - c - c - - - - - c - - - c",
    why="A red check on main blocks every release until someone fixes it by hand.",
    for_you="Once switched on, repairs lint, type and unit-test failures on main in a throwaway job and hands the change to QA before any pull request.",
    skills=["Lint, type and unit-test repair (Claude Code headless)", "Bounded changes: 10 files, 400 lines, $1 an attempt", "Branch and change report for QA"],
    prompt=".github/workflows/atlas-engineer.yml (Claude Code, Sonnet for routine, Opus for tests); dispatch server/engineering/handlers.ts.",
    limits=["Off; never run in production", "One repository and three failure kinds only", "Never merges, deploys or edits signing, updater or policy files"],
    tasks=[("Repair the next lint failure on main and open a reviewed PR", True),
           ("Report which recent CI failures it would have been allowed to fix", True),
           ("Dry-run a repair against a known failing commit", True)],
)

A["atlas-qa"] = dict(
    status="configured",
    evidence=["Switched off with the Engineering Division; no QA report exists (atlas.eng_executions is empty)"],
    caps="- - - c c - c - c - - - c - - - c",
    why="An agent that checks its own work can't be trusted to say a fix works.",
    for_you="Independently checks every Atlas Engineer change from GitHub's own records and blocks silenced tests, protected files or oversized changes.",
    skills=["Run authenticity and check-result verification", "Diff size and protected-file guard", "Repair feedback (max 2 rounds)"],
    prompt="No model: deterministic checks in src/engineering/qa.ts, runner server/engineering/qaRunner.ts.",
    limits=["Off with the Engineering Division", "Covers lint, types and unit tests only"],
    tasks=[("Verify an Atlas Engineer change before a PR exists", True),
           ("Explain why a change was rejected", True),
           ("Audit last month's merged fixes against its rules", True)],
)

A["career-studio-lead"] = dict(
    status="partial",
    evidence=["Career Execution: 8 runs in 7 days, all succeeded (atlas.agent_runs), but it re-nudges about 6 duplicate drafts of one Nov 12 job (activation sprint, 2026-12-05)",
              "Career Studio qVPpxAMI6BvKuJEh: n8n keeps no success records; the 2026-12-05 hand run checked 0 job links"],
    caps="p p p p v - - - - - p p p p p - -",
    why="Job research, the master resume and tailored drafts need one owner so shortlists get reviewed and acted on.",
    for_you="Ranks roles you supply against your profile, keeps a master resume reference and drafts tailored resumes, cover notes and recruiter messages from confirmed facts only.",
    skills=["Fixed-weight job scoring", "Requirement extraction (Haiku)", "Fact-cited drafting (Opus, $3 a month cap)", "Master resume reference PDF"],
    prompt="n8n Career Execution Zd379gPsiCcBQfwo (Haiku extracts, Opus drafts, cites career_verified_facts); Career Studio qVPpxAMI6BvKuJEh (no model).",
    limits=["Never applies or messages anyone (by design)", "Needs job links you supply; no job-board feed", "Duplicate draft rows in the tracker (rows 1,3,4,5,7,8) keep the daily nudge noisy"],
    tasks=[("Score these five AI engineering job links against my profile", False),
           ("Draft a tailored resume and cover note for the top role", False),
           ("Watch three job boards and shortlist new AI solutions roles weekly", True)],
)

A["development-hub-lead"] = dict(
    status="inactive",
    evidence=["Owns no automation since 2026-12-01; no model, schedule or credentials; no run recorded anywhere"],
    caps="c c c c - - - - - - c - c - - - c",
    why="Someone should turn the skill gaps the career work finds into a learning plan.",
    for_you="On request: learning plans, certification paths and project ideas that close skill gaps for AI solutions engineering roles.",
    skills=["Learning plans (declared)", "Certification paths (declared)", "Gap-closing project ideas (declared)"],
    prompt="None. Mission department contract only (src/missions/departments.ts, ai_engineering).",
    limits=["No runtime: nothing can start it today", "Recommends only"],
    tasks=[("Draft a 6-week Claude/MCP certification and project plan", True),
           ("Turn Grace's top-role requirements into a skills gap list", True),
           ("Suggest one portfolio project per missing skill", True)],
)

A["github-profile-manager"] = dict(
    status="verified",
    evidence=["20 of 20 recent n8n Agent sessions succeeded, daily at 14:00 UTC, last 2026-12-05 (agent I4i0qQm5g0bfEID8)",
              "106k to 329k prompt tokens per run (n8n session usage)"],
    caps="v v - - v - p - - - v v v v p v -",
    why="The GitHub profile falls behind the work you ship, so recruiters see an old picture.",
    for_you="Keeps your GitHub profile README current with meaningful recent work, framed for Forward Deployed and AI solutions roles.",
    skills=["Change triage across public repos", "README rewriting (Haiku)", "Direct commit through GitHub MCP"],
    prompt="n8n Agent 'Development Hub – GitHub Profile Manager' I4i0qQm5g0bfEID8 (instructions stored in n8n), tools: GitHub MCP server.",
    limits=["Autonomy 3: commits straight to the default branch with no PR", "Large prompts every day (up to 329k tokens) even when nothing changed"],
    tasks=[("Refresh the profile README after this week's Atlas merges", False),
           ("Rewrite the headline for AI Solutions Engineer roles", False),
           ("Open a PR instead of committing, for your review", True)],
)

A["site-builder"] = dict(
    status="verified",
    evidence=["Website Reliability Monitor 70 runs in 7 days, all succeeded (last 2026-12-06 02:00 UTC)",
              "6 more Nina workflows ran 2026-12-04/05 (engineering ops, portfolio sync, career alignment, experience, brand, weekly report)",
              "Site CI, checks, CodeQL and security checks succeeded 2026-12-04 (GitHub)"],
    caps="p c - - v - v v v - v p v v p v c",
    why="The portfolio site is the front door for the job search and must stay fast, accurate and on-message.",
    for_you="Monitors khaneilcampbell.com every 30 minutes, checks pages, portfolio, brand and career fit weekly, and drafts site changes as PRs you merge.",
    skills=["Website reliability monitoring", "Portfolio and GitHub sync checks", "Accessibility and experience audit", "Career-alignment review of key pages", "PR drafting in Claude Code"],
    prompt="Claude Code sessions on request (no stored prompt); seven no-model n8n jobs in ops/nina-jobs/engine.cjs and ops/website-reliability/engine.cjs.",
    limits=["Her own drafting runs only when you start a Claude Code session", "Career-alignment requirement coverage waits for a requirements list", "LinkedIn only from an export you supply"],
    tasks=[("Fix the top three accessibility findings from this week's audit as one PR", False),
           ("Add Atlas as a featured project page", False),
           ("Tune the home page to the AI Solutions Engineer requirement list", True)],
)

A["commerce-operations-manager"] = dict(
    status="partial",
    evidence=["Commerce Design and Draft (commerce-loop) 2 runs to 2026-12-03; its Canva workflow Pu57gD8f9Dz9gIbq was unpublished 2026-12-05 (Canva credits out)",
              "Weekly sales email 1 run 2026-11-30; pipeline tests last ran 2026-11-11",
              "Approve and Publish has one run stuck 'running' since 2026-11-11"],
    caps="p p - p p p - - - p - p p p - p p",
    why="A product only earns once it goes idea, design, approval, listing, sale and delivery without a gap.",
    for_you="Runs the Benjaire template pipeline: drafts listings and designs, publishes after your approval, delivers orders and sends Monday sales.",
    skills=["Listing and design brief drafting (Sonnet)", "Approval-gated publishing to Stripe", "Order delivery", "Weekly sales reporting"],
    prompt="No prompt of its own; commerce-loop n8n (Sonnet + Canva brief), approval form nbjCeZ80noaGMzXr, sales feed mlS4G62If6tl4TGv.",
    limits=["Design step is off (Canva credits)", "Product Lab hand-off has waited since 2026-11-13", "Stripe write key setup was pending (project memory)"],
    tasks=[("Send me this week's sales and refunds summary", False),
           ("Queue Leila's latest product pick for design", True),
           ("Draft a listing for a client-reporting template", False)],
)

A["benjaire-ops-monitor"] = dict(
    status="inactive",
    evidence=["Owns no automation since 2026-12-01; no model or schedule; no run recorded"],
    caps="c c - c - c - - - c - - c - - - c",
    why="Benjaire needs someone watching revenue, process and risk across the business, not just single workflows.",
    for_you="On request: a business performance read on sales and inquiries, with process and revenue risks for Sofia.",
    skills=["Performance reporting (declared)", "Risk identification (declared)"],
    prompt="None. Business Operations department contract only.",
    limits=["No runtime", "Overlaps Sofia's weekly sales and Claire's digest"],
    tasks=[("Monthly Benjaire performance memo from sales and inquiry records", True),
           ("Flag the three biggest revenue risks this quarter", True),
           ("Compare inquiry-to-client conversion month over month", True)],
)

A["benjaire-inquiry-manager"] = dict(
    status="verified",
    evidence=["Reply reminders 15 runs in 7 days; Monday digest 2026-11-30 (atlas.agent_runs)",
              "Flow error alerts 11 runs cover its workflows",
              "Intake (Claude sorting) and status links keep no success records in n8n: not verified"],
    caps="- p - - v p - - - - - v v v - v -",
    why="Every inquiry passes through several steps and one owner must make sure none falls through.",
    for_you="Receives benjaire.com inquiries, sorts them with Claude, drafts replies for you in Atlas, reminds you about unanswered ones and sends the Monday digest.",
    skills=["Inquiry classification (Haiku)", "Reply drafting in Atlas", "Reply-target reminders", "Weekly inquiry digest", "Customer requirements drafts in missions"],
    prompt="n8n Flow · 1 Intake iQdSJGMQi6TBHlar (Claude Haiku sorting); drafts in src/inquiries/model.ts (no model).",
    limits=["You write every client reply", "Three of its automations are at autonomy 3 (send email to clients/owner)"],
    tasks=[("Show every inquiry still waiting past its reply target", False),
           ("Draft replies for this week's new inquiries for my review", False),
           ("Summarize common client requirements from the last 30 inquiries", True)],
)

A["benjaire-shop-manager"] = dict(
    status="verified",
    evidence=["Buyer follow-ups 44 runs, 41 in 7 days, all succeeded (last 2026-12-06 01:00 UTC)",
              "Starter kit delivery keeps no success records in n8n: not verified"],
    caps="- - - - v - - - - - - v - p - p -",
    why="A paying buyer must get the download and the follow-ups every time.",
    for_you="Verifies each Stripe checkout, delivers the download and sends day-2 and day-12 emails once per order.",
    skills=["Checkout verification against Stripe", "Expiring download delivery", "Lifecycle emails with caps"],
    prompt="No model. n8n pjj7ORgRjeGGTIFL (delivery) and 1QdoYrF1XVxT4Xyu (follow-ups).",
    limits=["Refunds and buyer questions go to you", "No sales analytics of its own"],
    tasks=[("Confirm every order this month got its download", False),
           ("List buyers who never downloaded", True),
           ("Pause follow-ups for one order", False)],
)

A["benjaire-product-lab"] = dict(
    status="verified",
    evidence=["Monthly scheduled session succeeded 2026-12-01 (n8n agent ruOvE7nfE713WDUL, 597k prompt tokens)",
              "Ran the ATLAS-002 competitor task 2026-12-04 and handed results back to Yusuf (atlas.department_handoffs)",
              "14 runs recorded, 4 failed (atlas.agent_runs); 9 memory items (atlas.memory_items)"],
    caps="v v v v v p - - - p - v v p v - v",
    why="Benjaire needs an evidence-backed pick for the next product before money is spent.",
    for_you="Researches market, competitors and customers, scores options and emails you a monthly next-product brief; also runs live mission research.",
    skills=["Market research (web search)", "Competitor analysis", "Customer insight", "Product scoring with real sales", "Brief writing"],
    prompt="n8n Agent 'Product Lab Lead' ruOvE7nfE713WDUL (Sonnet, high reasoning, memory) with five skills; tools Gmail, Notion MCP, Product Lab hand-off ABtXhTwIRF9FkNGv.",
    limits=["4 of 14 recorded runs failed", "Product Lab hand-off to Sofia has waited since 2026-11-13", "Highest token use per run in the workforce (597k prompt tokens on Dec 1)"],
    tasks=[("Research the best next template product for small agencies", False),
           ("Score three product ideas with real shop sales", False),
           ("Validate demand with a landing-page test", True)],
)

A["market-research"] = dict(
    status="partial",
    evidence=["Owns Tech Accessories Price Watch: 5 runs to 2026-12-05, switched on in n8n while the catalog says paused",
              "Owns Opportunity Scout: 100 GitHub runs, 37 in 7 days",
              "Her own research runtime is not built (catalog runtime: Not built)"],
    caps="p c c p v v - - - c - - v v - v p",
    why="Pricing and market facts should be gathered once, in one place, before anyone decides.",
    for_you="Weekly competitor price facts for tech accessories and scored earning ideas when the catalog changes; on-demand market research once built.",
    skills=["Public price collection (no model)", "Week-on-week change brief", "Revenue opportunity scoring (Opus, capped)"],
    prompt="No runtime of her own. Price Watch cXim3QOlgozbm4VW (no model); Opportunity Scout ops/opportunity-scout/scout.py (Opus).",
    limits=["Catalog status paused while her automations run", "Switching her on needs a 25th apartment (map change, asked 2026-12-05)", "Facts only; never recommends trades"],
    tasks=[("Send this week's accessory price movements", False),
           ("Size the market for agency reporting templates", True),
           ("Profile the top five competitors' pricing pages", True)],
)

A["atlas-release-manager"] = dict(
    status="verified",
    evidence=["Atlas CI 100 runs in 7 days, 3 failed (GitHub, atlas.agent_runs)",
              "Benjaire site CI last ran 2026-11-17 (no changes since)"],
    caps="- - - p v - v v p - - - v - - v p",
    why="Every merge is a production release to your Mac and the web page.",
    for_you="Tests every change, re-runs failed jobs and merges a ready PR only when you ask, then confirms the signed update published.",
    skills=["CI gatekeeping", "Signed release pipeline", "Re-run and merge actions behind approval"],
    prompt="No model. .github/workflows/ci.yml; actions src-tauri/src/actions/rerun.rs, merge.rs.",
    limits=["Every merge and signed release needs you", "Owns Atlas Engineer, which is off"],
    tasks=[("Tell me which open PRs are green and ready", False),
           ("Re-run the failed jobs on a PR", False),
           ("Repair a red main build automatically", True)],
)

A["repo-intelligence"] = dict(
    status="partial",
    evidence=["Owns Merge Flow: 89 runs in 7 days, none failed (GitHub)",
              "Its own repository health reports run inside the Mac app with no server run log: not verified"],
    caps="c c - c v - c - c - - - c c c v p",
    why="Repository health is spread across commits, CI, issues and alerts.",
    for_you="A cited health report for one repository, with facts kept apart from recommendations, and merge lanes for every open PR.",
    skills=["Read-only GitHub fact collection", "Cited structured assessment (Sonnet)", "PR lane sorting (Merge Flow)"],
    prompt="src-tauri/src/intel/mod.rs (fixed, cached instructions); Merge Flow ops/merge-flow/merge_flow.py (Opus brief).",
    limits=["One repository per run, Mac app only", "Merge Flow runs on every CI run (overlap noted 2026-12-01)"],
    tasks=[("Health report for khaneilcampbell.com", False),
           ("Which open PRs are blocked and why", False),
           ("Weekly cross-repo health digest to the Library", True)],
)

A["atlas-engineering-review"] = dict(
    status="partial",
    evidence=["Owns Design Token Check: 101 runs in 7 days, none failed",
              "Owns Atlas QA (off); her own ecosystem review runs in the Mac app with no server run log: not verified"],
    caps="- c c c - - v c c - - - c - c v c",
    why="Risks repeat across repositories; reviewing one at a time misses the pattern.",
    for_you="An ecosystem scorecard across every repository and agent: top risks, ranked recommendations, suggested tools.",
    skills=["Cross-repo review (Sonnet)", "Dependabot, CODEOWNERS and branch-rule checks", "Design token drift check"],
    prompt="src-tauri/src/intel/review.rs; Design Consistency ops/design-consistency/design.py (Opus for findings).",
    limits=["Recommends only", "At most 30 repositories, 6 workflow files each"],
    tasks=[("Run the engineering review and list the top five risks", False),
           ("Check every repo's branch protection", False),
           ("Turn the top risk into a tracked task automatically", True)],
)

A["atlas-release-coordinator"] = dict(
    status="configured",
    evidence=["Published n8n chat agent xwPwuboturejm9hz; last session 2026-11-05 (31 days ago)"],
    caps="- c - c - - c c - - - c c - - - c",
    why="Release questions need a careful, evidence-based answer without anyone bypassing a gate.",
    for_you="Answers 'what ships first, which check to re-run, what blocks the update' from evidence you paste into chat.",
    skills=["Release prioritization", "Bottleneck finding", "Version-bound approval walk-through"],
    prompt="n8n Agent 'Release Coordinator' xwPwuboturejm9hz (Sonnet, chat only, no tools, $1 a month).",
    limits=["Cannot read GitHub itself", "Stale: unused for a month"],
    tasks=[("Paste today's open PRs and ask for a ship order", False),
           ("Ask what blocks the next Mac update", False),
           ("Read CI and PRs directly instead of pasted text", True)],
)

A["atlas-production-coordinator"] = dict(
    status="inactive",
    evidence=["Owns no automation since 2026-12-01; runs only on explicit request; no run recorded"],
    caps="- c - c - - c c - - - - c - - - c",
    why="Merged changes only help once they reach the installed app and web page.",
    for_you="On request, verifies a deployment and the installed update and recommends the shortest safe path.",
    skills=["Deployment verification (declared)", "Production review reports (declared)"],
    prompt="ops/benjaire-production/team.py (deterministic runner); Claude Code on request.",
    limits=["No schedule or runtime", "Overlaps Daniel and Hana"],
    tasks=[("Verify the last main build reached the Mac and the web page", True),
           ("Review production issues and rank them", True),
           ("Explain the release path for a risky PR", False)],
)

A["documentation-lead"] = dict(
    status="partial",
    evidence=["Docs check (hub-ci) 100 runs, last 2026-12-01",
              "DOCX rendering is started by hand; Docs drift check kuVxMiuuUUZ5j5JG is a draft and not in the catalog"],
    caps="- - - - v - p - - - - - p p p p -",
    why="Documents drift from their sources unless rendering and checks run on every change.",
    for_you="Keeps project documentation rendering and, once the drift check is published, lists doc paths that no longer exist.",
    skills=["Markdown to DOCX rendering", "Render checks on every change", "Docs drift detection (draft)"],
    prompt="No model. build_docs.py in the intelligence hub; drift check n8n draft.",
    limits=["Rendering is manual", "Library files are only self-reports (activation sprint)"],
    tasks=[("List Atlas docs that reference missing files", True),
           ("Render the project docs to DOCX", False),
           ("Keep this report's evidence paths checked monthly", True)],
)

A["atlas-health-monitor"] = dict(
    status="verified",
    evidence=["System Health Check 11 runs in 7 days, all succeeded; Haiku explanation worked 2026-12-05 ($0.0007)",
              "Agent Self-Reports 143 runs, 11 failed (last failure 2026-12-02); Missed Run Check 7, Flow errors 11",
              "Run recorder put 1,015 runs into atlas.agent_runs on 2026-12-05"],
    caps="- p - p v - - v p - - - v v p v p",
    why="Atlas reports on everything else, so a broken signal or stale data would mislead every tab.",
    for_you="Daily health check of n8n, CI and the site; flags failed or missed runs; collects every agent's self-report and run history.",
    skills=["Health checks with capped Haiku explanations", "Missed-run detection", "Agent self-reports and run recording", "Incident grouping, read-only playbooks"],
    prompt="ops/health-check/engine.cjs (fixed rules, Haiku under $0.05); self-reports catalog/workspace/self-reports.yaml.",
    limits=["Reports; does not repair", "n8n retains about 1.6 days of executions, so weekly jobs look unverified"],
    tasks=[("Today's health findings, ranked", False),
           ("Which agents missed their expected run this week", False),
           ("Open an engineering task for each repeat failure", True)],
)

A["soc-detection-lead"] = dict(
    status="verified",
    evidence=["Security Data Sheet 9 runs in 7 days, all succeeded (last 2026-12-05 12:00 UTC)",
              "SOC lab CI last ran 2026-11-23; detection search and case notes run by hand"],
    caps="p - - - v - - p v - - - v v - v -",
    why="Security alerts and the detection lab need one owner so findings are seen and the lab keeps working.",
    for_you="Daily read-only sweep of GitHub security alerts, branch protection and CI into the Security Data sheet; brute-force detection lab on request.",
    skills=["GitHub alert and branch-rule sweep", "Splunk brute-force detection (SPL)", "Case notes"],
    prompt="No model. n8n ArdLbnah1KgzAh7B; queries/brute_force_detection.spl; soc_automation.py.",
    limits=["Detection and case notes are manual", "Findings don't flow into Priya's incidents yet"],
    tasks=[("List open Dependabot and code-scanning alerts across repos", False),
           ("Check branch protection on every repo", False),
           ("Correlate alerts into an incident with a fix PR", True)],
)

A["trade-desk"] = dict(
    status="configured",
    evidence=["Profile study runs in the Mac app after each sync; no server run log",
              "Trading is off: Robinhood order tools are denied in ~/.claude/settings.json (catalog)"],
    caps="c c - c b - - - - c - - c c - c -",
    why="Agent trades need one accountable seat held to fixed limits and recorded every time.",
    for_you="Read-only study of your investment profile after each sync; later, orders you direct within $80 a week in the Agentic account only.",
    skills=["Investment profile study (no advice)", "Risk and limits checks", "Trade journal"],
    prompt="Claude in your Claude Code session; rules in src/finance/tradingDesk.ts and investmentProfile.ts.",
    limits=["Trading blocked on purpose", "Never recommends buy, sell or hold; never moves money"],
    tasks=[("Summarize my portfolio's concentration after the latest sync", False),
           ("Check a proposed order against the risk limits", False),
           ("Place a directed order in the Agentic account", True)],
)

# Collaboration edges: (from, to, kind, verified, label).
# Verified = observed in production records; otherwise configured (solid thin) or proposed (dashed).
EDGES = [
    ("khaneil", "agent-operations-lead", "delegation", "verified", "mission ATLAS-002"),
    ("agent-operations-lead", "benjaire-product-lab", "delegation", "verified", "research.competitors"),
    ("benjaire-product-lab", "agent-operations-lead", "knowledge", "verified", "results handoff"),
    ("agent-operations-lead", "khaneil", "approval", "verified", "report approval"),
    ("atlas-executive", "benjaire-product-lab", "orchestration", "verified", "Orchestrator exec 1590"),
    ("atlas-health-monitor", "benjaire-inquiry-manager", "monitoring", "verified", "error + missed-run alerts"),
    ("atlas-health-monitor", "benjaire-shop-manager", "monitoring", "verified", "missed-run check"),
    ("atlas-release-manager", "repo-intelligence", "event", "verified", "CI → Merge Flow"),
    ("atlas-health-monitor", "agent-operations-lead", "knowledge", "verified", "self-reports, run history"),
    ("agent-operations-lead", "khaneil", "approval", "verified", "Agent Factory email"),
    ("market-research", "agent-operations-lead", "event", "configured", "Task desk tickets"),
    ("atlas-executive", "atlas-engineer", "delegation", "configured", "CI repair task"),
    ("atlas-engineer", "atlas-qa", "review", "configured", "change → QA"),
    ("atlas-qa", "khaneil", "approval", "configured", "risky change"),
    ("atlas-engineering-review", "repo-intelligence", "knowledge", "configured", "reuses repo reports"),
    ("atlas-production-coordinator", "atlas-release-coordinator", "knowledge", "configured", "release Q&A"),
    ("benjaire-product-lab", "commerce-operations-manager", "delegation", "configured", "hand-off waiting since Nov 13"),
    ("commerce-operations-manager", "khaneil", "approval", "verified", "publish approval"),
    ("career-studio-lead", "khaneil", "approval", "verified", "draft review email"),
    ("benjaire-ops-monitor", "commerce-operations-manager", "knowledge", "configured", "risk notes"),
    ("development-hub-lead", "career-studio-lead", "knowledge", "configured", "skill gaps"),
    ("atlas-release-manager", "khaneil", "approval", "verified", "merge + signing"),
    # Proposed
    ("atlas-health-monitor", "atlas-executive", "event", "proposed", "incident → repair goal"),
    ("soc-detection-lead", "atlas-health-monitor", "event", "proposed", "alerts → incidents"),
    ("market-research", "benjaire-product-lab", "knowledge", "proposed", "price facts"),
    ("commerce-operations-manager", "benjaire-inquiry-manager", "delegation", "proposed", "launch announcement"),
    ("career-studio-lead", "site-builder", "delegation", "proposed", "target-role requirements"),
    ("site-builder", "github-profile-manager", "knowledge", "proposed", "shared brand facts"),
    ("career-studio-lead", "development-hub-lead", "delegation", "proposed", "learning plan"),
    ("benjaire-ops-monitor", "trade-desk", "knowledge", "proposed", "business cash view"),
    ("documentation-lead", "agent-operations-lead", "knowledge", "proposed", "doc drift tasks"),
    ("atlas-engineering-review", "atlas-release-manager", "review", "proposed", "risk → task"),
]

OBJECTIVES = [
    ("Benjaire commerce operations", ["commerce-operations-manager", "benjaire-shop-manager", "benjaire-inquiry-manager"], "Stripe write path and Canva credits; one product launch end to end"),
    ("Product research & market intelligence", ["benjaire-product-lab", "market-research"], "Nadia's own research runtime; demand validation"),
    ("Business growth & revenue", ["benjaire-ops-monitor", "commerce-operations-manager"], "Performance analytics (Andre has no runtime)"),
    ("Professional brand", ["github-profile-manager", "site-builder"], "LinkedIn source; one shared brand fact base"),
    ("AI solutions engineering career", ["career-studio-lead", "development-hub-lead", "site-builder"], "Job-board intake; learning plans (Elijah idle)"),
    ("Portfolio & website management", ["site-builder"], "Requirements list for career alignment"),
    ("Personal strategy (Compass)", ["agent-operations-lead"], "Compass reports blocked by a 401; 10 active goals, 0 measurements"),
    ("Financial intelligence", ["trade-desk", "commerce-operations-manager"], "No cost data: agent_usage empty; trading off by design"),
    ("Infrastructure reliability", ["atlas-health-monitor", "soc-detection-lead", "atlas-release-manager", "repo-intelligence"], "Auto-repair (Engineer/QA) switched off"),
    ("Continuous learning & research", ["benjaire-product-lab", "development-hub-lead", "agent-operations-lead"], "run_feedback and decisions tables empty: no learning loop"),
]
