# Continuation of build.py (shares its globals): every page after the method page, then the HTML file.
# ruff: noqa: F821


def legend_status():
    return '<div class="legend">' + "".join(f'<span><i style="border-color:{c}"></i>{l}</span>' for l, c in I.STATUS.values() if l != "Blocked or failing") + '<span class="sep">Fill = team</span></div>'


def legend_edges():
    items = [("Verified in production", "solid", 2.4, "#0B1B33"), ("Configured, not yet exercised", "solid", 1, "#94A3B8"), ("Proposed", "dashed", 1.4, "#94A3B8")]
    s = '<div class="legend">'
    for l, sty, w, c in items:
        s += f'<span><svg width="34" height="8"><line x1="0" y1="4" x2="34" y2="4" stroke="{c}" stroke-width="{w}" {"stroke-dasharray=\"5 3\"" if sty == "dashed" else ""}/></svg>{l}</span>'
    s += "".join(f'<span><b style="color:{c}">■</b> {k}</span>' for k, c in KC.items()) + "</div>"
    return s



def org_html():
    def chip(i):
        r = REC[i]
        return f'<div class="chip" style="background:{lighten(TEAM_COLOR[r["team_id"]], .85)};border-color:{I.STATUS[r["operational_key"]][1]}"><b>{html.escape(r["name"])}</b><span>{html.escape(r["title"])}</span></div>'
    teams = [t for t in I.TEAMS if t[0] not in ("command", "executive")]
    cols = "".join(f'<div class="ocol" style="border-top-color:{c}"><div class="oteam" style="color:{c}">{html.escape(n.upper())}</div>{"".join(chip(i) for i in ids)}</div>' for tid, n, c, ids in teams)
    infra = ["Agent Registry · catalog + Registry sheet", "n8n Cloud · 44 workflows · 3 n8n Agents", "Atlas database · Supabase via Hyperdrive", "Output Library · D1 + R2", "GitHub Actions · CI and scouts", "Anthropic Claude · Haiku, Sonnet, Opus"]
    return f'''<div class="org">
<div class="otop"><div class="obox navy"><b>Khaneil</b><span>Owner · approves level-4 actions</span></div></div>
<div class="oline"></div>
<div class="otop"><div class="obox atlas"><b>ATLAS CONTROL PLANE</b><span>Catalog · Mission Control · Task Center · Governance</span></div></div>
<div class="oline"></div>
<div class="otop two"><div class="ogrp"><div class="oteam" style="color:#0E7490">COMMAND CENTER</div>{chip("agent-operations-lead")}<div class="onote">coordinates every team lead</div></div>
<div class="ogrp dashed"><div class="oteam" style="color:#0369A1">EXECUTIVE DIVISION · ORCHESTRATION</div><div class="orow">{chip("atlas-executive")}{chip("atlas-engineer")}{chip("atlas-qa")}</div><div class="onote">Executive dispatches missions; Engineer → QA repair loop is switched off</div></div></div>
<div class="oline"></div>
<div class="ocols">{cols}</div>
<div class="oinfra"><div class="oteam">SHARED INTELLIGENCE &amp; EXECUTION INFRASTRUCTURE</div><div class="orow">{"".join(f"<div class='oinf'>{html.escape(x)}</div>" for x in infra)}</div></div>
</div>'''


def arch_html():
    def blk(title, items, cls=""):
        return f'<div class="ablk {cls}"><div class="ah">{title}</div>' + "".join(f'<div class="ai"><b>{html.escape(a)}</b><span>{html.escape(b)}</span></div>' for a, b in items) + "</div>"
    def arrow(t):
        return f'<div class="aarrow"><span>{t}</span></div>'
    return '<div class="arch">' + blk("INTERFACES", [("Atlas Mac app", "Tauri, Keychain, Touch ID; GitHub reads in Rust; Samuel and Margaret run here"), ("Atlas web page", "Cloudflare Pages behind Access"), ("n8n chat · approval emails and forms", "Hana chat; Approve product; Agent Factory Approve/Reject")], "ui") \
        + arrow("site sync key · Access token · /api/*") \
        + blk("ATLAS CONTROL PLANE · Pages Functions (functions/api → server/)", [("Agent Registry", "catalog/*.yaml, essentialRoles.ts"), ("Mission Control · Executive", "src/missions, server/executive"), ("Task Center", "atlas.tasks"), ("Governance", "AGENT_GRANTS, autonomy, budgets, emergency stop"), ("Observability", "run recorder, health check, self-reports")], "core") \
        + arrow("bridge-key dispatch ↓ · hooks: runs, results, reports ↑ · Hyperdrive ↓") \
        + '<div class="a3">' \
        + blk("EXECUTION", [("n8n Cloud", "44 workflows, 41 published; 3 n8n Agents (Jordan, Leila, Hana)"), ("GitHub Actions", "CI, Merge Flow, scouts, design check"), ("Claude Code on the Mac", "Nina's site work; Marcus's study"), ("Cloudflare Worker", "benjaire contact form → Flow intake")], "ex") \
        + blk("MODELS &amp; MCP", [("Anthropic Claude", "Haiku 5.5, Sonnet 5.5, Opus 5.5; per-workflow caps"), ("GitHub MCP", "Jordan's profile commits"), ("Notion MCP", "Leila's briefs"), ("Robinhood MCP", "Mac only; order tools denied")], "ai") \
        + blk("DATA &amp; MEMORY", [("Supabase Postgres 'atlas'", "via Hyperdrive ATLAS_DB · agent_runs 1,071, goals 10, memory_items 9"), ("Cloudflare D1 (LIVE)", "feed, Library index, telemetry"), ("R2 (OUTPUTS)", "Output Library files"), ("Google Sheets", "Agent Registry, Security Data")], "dt") + "</div>" \
        + arrow("APIs and connectors") \
        + '<div class="a2">' + blk("EXTERNAL SYSTEMS", [("GitHub repositories", "7 catalog projects"), ("Stripe", "checkouts, sales feed (read key)"), ("Gmail", "alerts, digests, buyer emails"), ("Canva", "design step off: credits out"), ("Websites", "benjaire.com, khaneilcampbell.com"), ("Splunk lab", "manual detection")], "xt") \
        + blk("PLANNED · NOT LIVE", [("Director Planner", "n8n draft aBSaGBj7FOq8oV5T"), ("Engineering Division", "migration 0004 not applied"), ("Model cost tracking", "agent_usage empty"), ("Learning loop", "run_feedback, decisions empty"), ("Compass reports", "n8n RLluDrinXfMnRiQ7 fails 401")], "pl") + "</div></div>"


# 03 Master organization
parts.append(section("s-org", "Master organization", f'<p class="cap">Atlas is the control plane between Khaneil and seven teams (Agent Organization 2.0, <code>src/catalog/essentialRoles.ts</code>). Yusuf (Chief of Staff) coordinates the team leads; the Executive dispatches governed missions and owns the Engineering Division. Border colour = operational status, fill = team.</p>{org_html()}{legend_status()}', page="landscape", kicker="03"))

# 04 Departments
PAIRS = [["command", "executive"], ["career"], ["business", "product"], ["engineering"], ["reliability", "finance"]]
for n, pair in enumerate(PAIRS):
    body = '<div class="duo">' if len(pair) > 1 else "<div>"
    for tid in pair:
        ids = dict((t[0], t[3]) for t in I.TEAMS)[tid]
        cnt = sum(len([w for w in REC[i]["workflows"] if w["id"] not in SKILL_IDS]) for i in ids)
        body += f'<div class="dept"><h3 style="border-color:{TEAM_COLOR[tid]}">{html.escape(TEAM_NAME[tid])} <span class="muted">· {len(ids)} agent{"s" if len(ids) > 1 else ""} · {cnt} owned workflows</span></h3><div class="fig">{svg("02-team-" + tid)}</div></div>'
    body += '</div><div class="legend"><span><i style="border-color:#10B981"></i>Workflow verified in 7 days</span><span><i style="border-color:#F59E0B"></i>Older runs only</span><span><i style="border-color:#94A3B8"></i>No run record (n8n keeps none, manual, or never ran)</span></div>'
    title = "Departments: " + " and ".join(TEAM_NAME[t] for t in pair)
    parts.append(section(f"s-dept-{n}", title, body, page="landscape", kicker="04"))

# 05 Heatmap
hm = open(os.path.join(DIA, "10-capability-heatmap.svg")).read()
parts.append(section("s-heat", "Agent capability heatmap", f'<p class="cap">Every agent against seventeen capabilities. A cell is coloured only from evidence: verified runs, partial or limited operation, configured but unproven, blocked. Grey means no identified capability. The dot before each name is the agent\'s overall status. Full table: <code>Atlas-Agent-Capability-Matrix.csv</code>.</p><div class="fig heat">{hm}</div><div class="legend">' + "".join(f'<span><i class="sq" style="background:{CAPC[k]}"></i>{LEG[k]}</span>' for k in ["v", "p", "c", "b", "-"]) + f'</div><p class="small">Totals across {len(records)}×{len(I.CAPABILITIES)} cells: {M["capability_cells"]["verified"]} verified, {M["capability_cells"]["partial"]} partial, {M["capability_cells"]["configured"]} configured, {M["capability_cells"]["blocked"]} blocked, {M["capability_cells"]["none"]} none.</p>', page="landscape", kicker="05"))

# 06 Readiness
STC = [I.STATUS[k][1] for k in I.STATUS]
team_items = [(TEAM_NAME[t[0]], len(t[3])) for t in I.TEAMS]
aut_names = {"0": "0 · Observe", "1": "1 · Recommend", "2": "2 · Approval required", "3": "3 · Limited autonomous", "4": "4 · Orchestration"}
aut_items = [(aut_names[k], autonomy_count.get(k, 0)) for k in ["0", "1", "2", "3", "4"]]
TOOLRE = [("Anthropic Claude", r"claude|haiku|sonnet|opus|anthropic"), ("n8n", r"\bn8n\b"), ("GitHub", r"github"), ("MCP server", r"\bmcp\b"), ("Email (Gmail)", r"gmail|email"), ("Google Sheets", r"sheet"), ("Atlas database", r"postgres|atlas database|supabase|agent_runs"), ("Stripe", r"stripe"), ("Canva", r"canva"), ("Notion", r"notion"), ("Splunk", r"splunk")]
cov = []
for lbl, rx in TOOLRE:
    n = 0
    for r in records:
        blob = json.dumps(CAT[r["id"]], default=str) + json.dumps([CAT[w["id"]] for w in r["workflows"]], default=str) + r["intelligence"]["prompt_and_config"]
        n += bool(re.search(rx, blob, re.I))
    cov.append((lbl, n))
rows = ""
for r in records:
    ws = [w for w in r["workflows"] if w["id"] not in SKILL_IDS]
    vw = sum(1 for w in ws if w["evidence"] == "verified")
    rows += f'<tr><td><i class="dot" style="background:{TEAM_COLOR[r["team_id"]]}"></i>{html.escape(r["name"])}</td><td>{html.escape(r["team"].replace(" (orchestration)", "").replace("Atlas ", ""))}</td><td>{pill(r["operational_key"])}</td><td class="c">{r["autonomy"]["agent_level"]}</td><td class="c">{r["autonomy"]["highest_owned_automation_level"] if r["autonomy"]["highest_owned_automation_level"] is not None else "–"}</td><td class="c">{vw}/{len(ws)}</td><td class="small">{html.escape(r["evidence"][0])}</td></tr>'
readiness = f'''<p class="cap">Assessed {I.ASSESSED}. Autonomy is what an agent is <i>permitted</i> to do (catalog governance), reported apart from whether it is proven to work.</p>
<div class="grid2">
<div class="panel"><h3>Operational status · {len(records)} agents</h3>{bars_svg([(k, v) for k, v in M["status"].items()], STC)}</div>
<div class="panel"><h3>Agents by team</h3>{bars_svg(team_items, [t[2] for t in I.TEAMS])}</div>
<div class="panel"><h3>Agents by autonomy level (agent's own)</h3>{bars_svg(aut_items, ["#94A3B8", "#60A5FA", "#22D3EE", "#F59E0B", "#EF4444"])}</div>
<div class="panel"><h3>Workflow coverage · {M["automations_current"]} owned automations</h3>{bars_svg(list(M["automation_evidence"].items()), ["#10B981", "#F59E0B", "#94A3B8"])}<p class="small">n8n: 44 workflows, 41 published, 42 in the catalog (Compass reports and Docs drift check are not). 3 n8n Agents.</p></div>
<div class="panel"><h3>Tool &amp; integration coverage (agents using it)</h3>{bars_svg(cov, ["#0891B2"])}</div>
<div class="panel"><h3>Agents requiring intervention · {len(M["agents_requiring_intervention"])}</h3><p class="small">{", ".join(html.escape(x) for x in M["agents_requiring_intervention"])}</p><h3>Overlapping responsibilities</h3><ul class="tight small">
<li>Release path: Daniel, Tomás and Hana (three seats, one gate; only Daniel runs)</li>
<li>Business reporting: Andre, Sofia's Monday sales and Claire's digest</li>
<li>Market research: Nadia's Opportunity Scout and price watch vs Leila's research skills</li>
<li>Registry upkeep: Yusuf's Registry sync and Business Structure vs Priya's Data Inventory (same sheet)</li>
<li>Code review: Margaret's review and Design Token Check vs Samuel's Merge Flow on every CI run</li></ul></div>
</div>'''
parts.append(section("s-ready", "Autonomy and operational readiness", readiness, kicker="06"))
parts.append(section("s-ready-t", "Readiness by agent", f'<p class="cap small">Autonomy: 0 observe · 1 recommend · 2 approval required · 3 limited autonomous · 4 orchestration (catalog/README.md). Workflow evidence: atlas.agent_runs, last 7 days to {E["assessed_at"][:10]}.</p><table class="t dense rt"><tr><th>Agent</th><th>Team</th><th>Status</th><th>Own autonomy</th><th>Max automation autonomy</th><th>Workflows verified (7d)</th><th>Key evidence</th></tr>{rows}</table>', page="landscape", kicker="06"))

# 07 Collaboration
parts.append(section("s-collab", "Collaboration and collective intelligence", f'<p class="cap">How information moves between agents. Solid thick lines were observed in production (mission handoffs, alerts, run records); thin solid lines are configured in code or the catalog but not yet exercised; dashed lines are proposed opportunities from this assessment.</p><div class="fig big">{svg("03-collaboration-network")}</div>{legend_edges()}', page="landscape", kicker="07"))
collab_txt = '''<div class="grid2">
<div class="panel"><h3>Mechanisms that exist</h3><ul class="tight small">
<li><b>Task delegation:</b> mission plans assign department tasks (atlas.mission_tasks); verified once (ATLAS-002).</li>
<li><b>Handoffs:</b> atlas.department_handoffs carries assign, result and approval messages (4 rows).</li>
<li><b>Shared memory:</b> AGENT_GRANTS give memory.retrieve/write to 9 agents and skills; only Leila has stored memory (9 items).</li>
<li><b>Event-driven coordination:</b> CI completion starts Merge Flow; n8n failures become Task desk tickets; self-reports and the run recorder feed every agent's history.</li>
<li><b>Knowledge sharing:</b> Output Library (D1 + R2) holds reports; Registry sheet shared by Yusuf and Priya's jobs.</li>
<li><b>Review and approval:</b> Atlas QA reviews Engineer changes (off); Khaneil approves merges, signing, product publishing, new agents and mission reports.</li></ul></div>
<div class="panel"><h3>Human-in-the-loop controls</h3><ul class="tight small">
<li>Level-4 actions (publish, spend, send, merge, delete) always wait for Khaneil (Executive policy).</li>
<li>Signed Mac releases need the protected <code>macos-signing</code> environment approval.</li>
<li>New products: Commerce · Approve product form; new agents: Agent Factory email.</li>
<li>Career drafts: never sent; Khaneil applies by hand.</li>
<li>Trading: Robinhood order tools denied; $80/week cap when switched on.</li>
<li>Emergency stop halts all Executive dispatch.</li></ul>
<h3>Weak links</h3><ul class="tight small"><li>Only Business Operations runs live mission tasks; other departments return "not run".</li><li>Security findings (Connor) never reach incidents (Priya).</li><li>Leila → Sofia product hand-off has waited since Nov 13.</li><li>Career, site and profile agents share no facts.</li></ul></div></div>'''
parts.append(section("s-collab-2", "Coordination mechanisms and controls", collab_txt, kicker="07"))

SCN_TXT = {
    "04-scenario-commerce-launch": "Today: steps 1, 3, 5 and 6 ran for ATLAS-002; Sofia's pipeline works but its design step is off (Canva credits) and the Leila hand-off is stalled. Missing: Nadia's facts flowing into Leila, and Claire knowing about launches.",
    "05-scenario-career": "Today: Jordan and the Career Execution drafts are proven; the shortlist depends on links you paste. Missing: requirement lists flowing to Nina and Elijah, and a job-board intake.",
    "06-scenario-incident": "Today: detection and ticketing are proven (Health Check, Missed Run Check, Task desk). Repair stops at you: the Engineer, QA and incident-to-goal link are not live.",
}
for key, (title, steps, outcome) in SCEN.items():
    leg = '<div class="legend">' + "".join(f'<span><svg width="30" height="8"><line x1="0" y1="4" x2="30" y2="4" stroke="{c}" stroke-width="{w}" {"stroke-dasharray=\"5 3\"" if s == "dashed" else ""}/></svg>{l.capitalize()}</span>' for c, s, w, l in SC.values()) + "</div>"
    parts.append(section("s-" + key, "Scenario: " + title, f'<p class="cap">{SCN_TXT[key]}</p><div class="fig big">{svg(key)}</div>{leg}', page="landscape", kicker="07"))

# 08 Architecture
parts.append(section("s-arch", "Technical execution architecture", f'<p class="cap">Only components verified in the repository or live services are drawn solid. Planned infrastructure sits in the dashed group. Evidence: <code>docs/ARCHITECTURE.md</code>, <code>server/data/db.ts</code> (Hyperdrive), <code>server/outputs.ts</code> (D1 LIVE, R2 OUTPUTS), n8n workflow list.</p>{arch_html()}<p class="small muted">Detailed connection graph: <code>diagrams/07-technical-architecture.dot</code>.</p>', page="landscape", kicker="08"))
parts.append(section("s-life", "Task lifecycle: objective to report", f'<p class="cap">The path a natural-language objective takes today. Green steps ran for mission ATLAS-002; amber steps work only for some departments or wait on a person; dashed steps are planned.</p><div class="fig">{svg("08-task-lifecycle")}</div><div class="grid2"><div class="panel"><h3>Where it is enforced</h3><ul class="tight small"><li>Plans and departments: <code>src/missions/planner.ts</code>, <code>departments.ts</code>, <code>templates.ts</code></li><li>Grants and approvals: <code>src/intelligence/capabilities.ts</code> (authorize)</li><li>Executive engine: <code>server/executive/engine.ts</code></li><li>Dispatch: n8n rCZxvlIzXlXCSr1c, uNF4qBQDwVb37ygb</li><li>Runs: <code>server/data/runRecorder.ts</code> → atlas.agent_runs</li></ul></div><div class="panel"><h3>Bounds</h3><ul class="tight small"><li>Max 8 tasks a goal, 5 open goals, 10 dispatches a day, $1 default budget</li><li>Mission Reconciliation every 15 minutes (expired leases, approvals, emergency stop)</li><li>Engineer: 3 repairs a day, 10 files, 400 lines, $1 an attempt</li></ul></div></div>', page="landscape", kicker="08"))

# 09 Objectives
otab = "".join(f'<tr><td><b>{html.escape(o)}</b></td><td>{", ".join(html.escape(REC[i]["name"]) + " " + pill(REC[i]["operational_key"]).replace("pill", "pill xs") for i in ids)}</td><td class="small">{html.escape(g)}</td></tr>' for o, ids, g in I.OBJECTIVES)
parts.append(section("s-obj", "Objectives to capabilities", f'<p class="cap">Which agents serve each personal and business objective, and what is missing. Line colour is the agent\'s status; dashed red boxes are the missing capability.</p><div class="fig big">{svg("09-objectives-map")}</div>', page="portrait", kicker="09"))
parts.append(section("s-obj-t", "Objective coverage", f'<table class="t"><tr><th>Objective</th><th>Contributing agents</th><th>Missing capability</th></tr>{otab}</table>', kicker="09"))

# 10 Gaps
gaps = '''<table class="t gaps"><tr><th>Area</th><th>Finding (evidence)</th></tr>
<tr><td>Redundant agents</td><td>Three release seats (Daniel, Tomás, Hana) for one gate; only Daniel's automations run. Andre duplicates Sofia's sales email and Claire's digest.</td></tr>
<tr><td>Unclear responsibilities</td><td>Nadia owns live workflows while her catalog status is paused. Yusuf, Priya and the Registry sheet jobs overlap. The Executive is paused yet its schedule ran 170 times.</td></tr>
<tr><td>Underutilized agents</td><td>Elijah, Andre and Tomás have no runtime; Hana unused since Nov 5; Samuel and Margaret run only when opened on the Mac.</td></tr>
<tr><td>Missing intelligence</td><td>13 of 20 AI agents have no working model of their own (12 none, 1 planned). Planning is template-only; Director Planner unpublished.</td></tr>
<tr><td>Weak collaboration</td><td>One verified multi-agent chain (ATLAS-002). Security → incidents, research → commerce and career → site links don't exist.</td></tr>
<tr><td>Unverified workflows</td><td>n8n keeps no success records for 10 workflows (intake, delivery, Career Studio, Data Inventory, Business Structure, Sales feed, Step Runner, dispatches). Two workflows aren't in the catalog.</td></tr>
<tr><td>Missing tools</td><td>No job-board feed, no LinkedIn source, no model-cost feed (agent_usage empty), Canva credits out, Stripe write key pending.</td></tr>
<tr><td>Manual dependence</td><td>Detection lab, DOCX rendering, Career Studio links, repo and engineering reviews, release questions all wait for a person to start them.</td></tr>
<tr><td>Feedback &amp; learning</td><td>run_feedback, decisions, goal_measurements and memory_events are empty: nothing learns from outcomes.</td></tr>
<tr><td>Security &amp; governance</td><td>Jordan commits to a default branch at autonomy 3 with no PR. Bridge callback key mismatch breaks two callbacks. Anthropic spend limit reached Dec 4. Career tracker holds duplicate drafts.</td></tr></table>'''
parts.append(section("s-gaps", "Intelligence and capability gaps", gaps, kicker="10"))

ROAD = [
    ("P1", "Fix the bridge callback key (one secret in Cloudflare and n8n)", "Yusuf, Executive", "Activate", "High", "Low", "Compass reports and Executive callbacks work"),
    ("P1", "Confirm the Anthropic 'atlas-agents' limit and record cost per run", "All model users", "Strengthen", "High", "Low", "Cost truth; no silent stops"),
    ("P1", "Clean the career tracker duplicates and make Career Studio check links", "Grace", "Strengthen", "High", "Low", "Daily nudges become useful"),
    ("P2", "Switch the Executive back on with the Director Planner; open Product, Career and Reliability departments to live missions", "Executive, Yusuf, leads", "Activate", "High", "Medium", "Any team can take a mission"),
    ("P2", "Record Khaneil's verdict per deliverable in run_feedback and feed it into planning", "Yusuf, Executive", "Strengthen", "High", "Medium", "A real learning loop"),
    ("P2", "Route Connor's security findings and Priya's repeat failures into incidents and repair goals", "Connor, Priya", "Strengthen", "Medium", "Low", "Detection reaches action"),
    ("P2", "Jordan: open a PR instead of committing; skip runs when no repo changed", "Jordan", "Strengthen", "Medium", "Low", "Lower risk, ~150k fewer tokens a day"),
    ("P3", "Consolidate Tomás into Daniel (production verification skill); give Hana read access or retire the chat", "Daniel, Tomás, Hana", "Consolidate", "Medium", "Low", "One accountable release seat"),
    ("P3", "Give Andre one job: monthly Benjaire performance memo from the sales feed and inquiries", "Andre", "Activate", "Medium", "Low", "Business view without a new agent"),
    ("P3", "Give Elijah one job: learning plan from Grace's top-role requirements", "Elijah, Grace", "Activate", "Medium", "Medium", "Career gaps get a plan"),
    ("P3", "Activate Nadia in the catalog and feed her price facts into Leila's research", "Nadia, Leila", "Activate", "Medium", "Low", "Research shares facts"),
    ("P3", "Unstick commerce: clear the stuck publish run, restore the design step, rerun pipeline tests", "Sofia", "Strengthen", "Medium", "Low", "Launch path works end to end"),
    ("P4", "Switch the Engineering Division on in dry-run (migration 0004), then live", "Executive, Engineer, QA, Daniel", "Activate", "High", "High", "Red main builds repaired under QA"),
    ("P4", "Keep success records (or rely on the run recorder) for the 10 unproven n8n workflows; catalog the two missing ones", "Priya, Yusuf", "Strengthen", "Medium", "Low", "Every workflow provable"),
]
rrows = "".join(f'<tr><td class="c"><b>{p}</b></td><td>{html.escape(a)}</td><td>{html.escape(w)}</td><td>{k}</td><td class="c">{i}</td><td class="c">{e}</td><td class="small">{html.escape(v)}</td></tr>' for p, a, w, k, i, e, v in ROAD)
parts.append(section("s-road", "Prioritized improvement roadmap", f'<p class="cap">Ordered by practical impact against effort. No new agents are proposed: every gap is closed by strengthening, consolidating or activating an existing one. P1 items need only a setting or clean-up; P4 is high-risk work that needs its own pull request and rollback plan.</p><table class="t dense"><tr><th>Priority</th><th>Action</th><th>Agents</th><th>Type</th><th>Impact</th><th>Effort</th><th>Value</th></tr>{rrows}</table>', kicker="11"))
with open(os.path.join(OUT, "improvement-roadmap.md"), "w") as fh:
    fh.write(f"# Atlas agent improvement roadmap\n\nAssessed {I.ASSESSED}. Generated by `source/build.py` with the PDF. No new agents: every item strengthens, consolidates or activates an existing one.\n\n| Priority | Action | Agents | Type | Impact | Effort | Value |\n|---|---|---|---|---|---|---|\n")
    for row in ROAD:
        fh.write("| " + " | ".join(row) + " |\n")

# 12 Agent cards
CAPN = dict(I.CAPABILITIES)
for r in records:
    i = r["id"]
    col = TEAM_COLOR[r["team_id"]]
    wf = "".join(f'<li><i class="dot" style="background:{("#34D399" if w["id"] in SKILL_IDS else EVC[w["evidence"]])}"></i>{html.escape(w["title"])}<span class="muted"> · {("skill" if w["id"] in SKILL_IDS else (str(w["runs_7d"]) + " runs/7d" if w["runs_7d"] else ("older runs" if w["evidence"] == "stale" else "no record")))}</span></li>' for w in r["workflows"]) or '<li class="muted">None of its own</li>'
    strong = [CAPN[c] for c, v in r["capabilities"].items() if v == "v"]
    other = [f"{CAPN[c]} ({LEG[v].lower()})" for c, v in r["capabilities"].items() if v in "pcb"]
    collab = ", ".join(name_of(x) for x in r["collaborates_with"]) or "None recorded"
    prop = ", ".join(name_of(x) for x in r["proposed_collaboration"])
    tasks = "".join(f'<li>{html.escape(t["task"])}{" <span class=\"tag\">needs capability not built</span>" if t["needs_capability_not_built"] else " <span class=\"tag ok\">ready today</span>"}</li>' for t in r["suggested_tasks"])
    au = r["autonomy"]
    mem = r["memory_and_knowledge"]
    card = f'''<div class="card">
<div class="chead" style="border-color:{col}"><div><div class="cname">{html.escape(r["name"])}</div><div class="ctitle">{html.escape(r["title"])} · {html.escape(r["team"])}</div><div class="cmeta">{html.escape(r["building"] or "Unknown building")} · id <code>{i}</code> · catalog type {r["catalog_type"]} · catalog status {r["catalog_status"]}</div></div><div class="cright">{pill(r["operational_key"])}<div class="aut">Autonomy <b>{au["agent_level"]}</b>{f' · automations up to <b>{au["highest_owned_automation_level"]}</b>' if au["highest_owned_automation_level"] is not None else ""}</div></div></div>
<div class="cgrid">
<div><h4>Primary mission</h4><p>{html.escape(r["mission"])}</p>
<h4>Why it exists</h4><p>{html.escape(r["why_it_exists"])}</p>
<h4>What it can accomplish for you</h4><p>{html.escape(r["what_it_can_do_for_khaneil"])}</p>
<h4>Specialized capabilities</h4>{ul(r["skills"], "tight")}
<h4>Decision-making authority</h4><p>Autonomy {au["agent_level"]} ({aut_names[str(au["agent_level"])].split(" · ")[1]}). {html.escape(au["approval"] or "No per-run approval documented.")} Risk: {au["risk"] or "unknown"}.</p></div>
<div><h4>Assigned workflows</h4><ul class="tight wf">{wf}</ul>
<h4>Connected tools &amp; systems</h4><p>{html.escape(", ".join(r["tools"]) or "Not documented")}</p>
<h4>Intelligence</h4><p><b>Model:</b> {html.escape(r["intelligence"]["model"])}<br/><b>Configured in:</b> {html.escape(r["intelligence"]["prompt_and_config"])}</p>
<h4>Memory &amp; knowledge</h4><p>{html.escape(", ".join(mem["memory_grants"]) or "No memory grant")}; {mem["stored"]}.</p>
<h4>Inputs → deliverables</h4><p>{html.escape("; ".join(r["inputs"]) or "Not documented")} <b>→</b> {html.escape("; ".join(r["outputs"]) or "Not documented")}</p>
<h4>Collaborates with</h4><p>{html.escape(collab)}{("<br/><span class='muted'>Proposed: " + html.escape(prop) + "</span>") if prop else ""}</p></div>
</div>
<div class="cfoot">
<div><h4>Operational readiness</h4>{ul(r["evidence"], "tight small")}<p class="small"><b>Verified capabilities:</b> {html.escape(", ".join(strong) or "none")}.<br/><b>Unproven or limited:</b> {html.escape(", ".join(other) or "none")}.</p></div>
<div><h4>Current limitations</h4>{ul(r["limitations"][:5], "tight small")}</div>
</div>
<div class="ctasks"><h4>Three things you could assign today</h4><ol>{tasks}</ol></div>
<p class="src">Sources: {html.escape(" · ".join(r["source_refs"]))}</p>
</div>'''
    parts.append(section("c-" + i, f'{r["name"]}', card, kicker="12 · AGENT CARD"))

# Appendix: automations
arows = ""
for k in sorted(AUTOMATIONS, key=lambda x: (CAT[x].get("owned_by") or "", x)):
    a = CAT[k]
    ev = auto_state(k)
    arows += f'<tr><td>{html.escape(title_of(k))}</td><td><code>{k}</code></td><td>{html.escape(name_of(a["owned_by"]) if a.get("owned_by") in CAT else "–")}</td><td>{reg(a).get("classification", {}).get("type", "?")}</td><td>{a.get("status")}</td><td><i class="dot" style="background:{EVC[ev]}"></i>{ {"verified": "verified", "stale": "older runs", "none": "no record"}[ev]}{(" · " + str(RUNS[k]["last7"]) + "/7d") if k in RUNS and RUNS[k].get("last7") else ""}</td></tr>'
parts.append(section("s-app-auto", "Appendix A · Automation inventory", f'<p class="cap">All {len(AUTOMATIONS)} current automations, by owning agent. Type: B AI-assisted, C deterministic, D CI/CD, E utility.</p><table class="t dense xs">{"<tr><th>Automation</th><th>Id</th><th>Owner</th><th>Type</th><th>Catalog</th><th>Evidence</th></tr>"}{arows}</table>', kicker="APPENDIX"))
refs = '''<table class="t small"><tr><th>Finding</th><th>Evidence path</th></tr>
<tr><td>Teams and membership</td><td><code>src/catalog/essentialRoles.ts</code> ESSENTIAL_ROLES</td></tr>
<tr><td>Agent definitions, autonomy, owned automations</td><td><code>catalog/*.yaml</code> registry blocks; <code>catalog/README.md</code> (types, autonomy levels)</td></tr>
<tr><td>Buildings</td><td><code>npm run inventory</code> → <code>source/map-inventory-snapshot.json</code></td></tr>
<tr><td>Tool and memory grants</td><td><code>src/intelligence/capabilities.ts</code> AGENT_GRANTS</td></tr>
<tr><td>Departments and mission work</td><td><code>src/missions/departments.ts</code>, <code>planner.ts</code>, <code>templates.ts</code></td></tr>
<tr><td>Run history</td><td>Supabase <code>atlas.agent_runs</code> via <code>server/data/runRecorder.ts</code></td></tr>
<tr><td>Mission ATLAS-002</td><td><code>atlas.missions</code>, <code>atlas.mission_tasks</code>, <code>atlas.department_handoffs</code>; n8n exec 1590</td></tr>
<tr><td>n8n Agents</td><td>I4i0qQm5g0bfEID8 (Jordan), ruOvE7nfE713WDUL (Leila), xwPwuboturejm9hz (Hana)</td></tr>
<tr><td>Failures and stalls</td><td>n8n exec 1868 (Compass 401), 1593 (Reconciliation), 672 (hand-off waiting)</td></tr>
<tr><td>Architecture</td><td><code>docs/ARCHITECTURE.md</code>, <code>server/data/db.ts</code>, <code>server/outputs.ts</code></td></tr>
<tr><td>Executive, Engineer, QA</td><td><code>server/executive/engine.ts</code>, <code>server/engineering/</code>, <code>src/engineering/qa.ts</code></td></tr>
<tr><td>Facts from earlier Atlas threads (Dec 4-5) not re-measured</td><td>Anthropic spend limit, Canva credits, career tracker duplicates, Career Studio 0 links: labelled in the cards</td></tr></table>
<p class="small">Rebuild: <code>python3 docs/agent-intelligence-architecture/source/build.py</code> then <code>node docs/agent-intelligence-architecture/source/render.mjs</code>. Diagram sources: <code>diagrams/*.dot</code>; the heatmap SVG is generated by build.py.</p>'''
parts.append(section("s-app-refs", "Appendix B · Source references", refs, kicker="APPENDIX"))

# ---------------------------------------------------------------- assemble
CSS = open(os.path.join(HERE, "report.css")).read()
toc_pages = json.load(open(os.path.join(HERE, ".toc.json"))) if os.path.exists(os.path.join(HERE, ".toc.json")) else {}
toc = ""
for sid, t in SECTIONS:
    if sid.startswith("c-") and sid != "c-" + records[0]["id"]:
        continue
    label = "Agent intelligence cards (23)" if sid.startswith("c-") else t
    toc += f'<div class="toc-row"><span>{html.escape(label)}</span><span class="dots"></span><span>{toc_pages.get(sid, "00")}</span></div>'
cards_idx = "".join(f'<span>{html.escape(r["name"])} <b>{toc_pages.get("c-" + r["id"], "00")}</b></span>' for r in records)
cover = f'''<section class="pg cover"><div class="cv-top">AI OPS ATLAS · INTELLIGENCE ARCHITECTURE BLUEPRINT</div>
<div class="cv-mid"><div class="cv-title">ATLAS — Agent Intelligence &amp; Capability Architecture</div><div class="cv-sub">Organizational Intelligence, Operational Capabilities &amp; Autonomous Execution</div>
<div class="cv-q">What can the Atlas workforce actually accomplish today, and how can it become significantly more capable tomorrow?</div></div>
<div class="cv-stats"><div><b>{M["profiled_agents"]}</b>agents</div><div><b>{len(I.TEAMS) - 1}</b>teams</div><div><b>{M["automations_current"]}</b>automations</div><div><b>{ver}</b>verified operational</div></div>
<div class="cv-foot">Prepared for Khaneil · Assessed {I.ASSESSED} · Evidence: catalog on main, n8n Cloud, Supabase “atlas” (read-only)</div></section>'''
tocpage = f'<section class="pg portrait"><div class="kicker">CONTENTS</div><h1>Contents</h1><div class="toc">{toc}</div><h3 style="margin-top:14px">Agent cards</h3><div class="cardidx">{cards_idx}</div></section>'
doc = f'<!DOCTYPE html><html><head><meta charset="utf-8"><title>ATLAS — Agent Intelligence &amp; Capability Architecture</title><style>{CSS}</style></head><body>{cover}{tocpage}{"".join(parts)}</body></html>'
open(os.path.join(HERE, "report.html"), "w").write(doc)
json.dump([s for s, _ in SECTIONS], open(os.path.join(HERE, ".sections.json"), "w"))
print("built", len(records), "agents,", len(AUTOMATIONS), "automations,", len(SECTIONS), "sections")
print(json.dumps(METRICS["status"]))
