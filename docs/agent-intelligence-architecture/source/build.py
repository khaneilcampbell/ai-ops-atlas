#!/usr/bin/env python3
"""Builds the Agent Intelligence & Capability Architecture report from the catalog plus the evidence
snapshot. Read-only: it reads catalog/*.yaml, the snapshots in this folder and intel.py, and writes only
inside docs/agent-intelligence-architecture/.

  python3 docs/agent-intelligence-architecture/source/build.py      # data, diagrams, HTML
  node docs/agent-intelligence-architecture/source/render.mjs       # HTML -> PDF (two passes, TOC)
"""
import csv, glob, html, json, os, re, subprocess, sys
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE)
ROOT = os.path.abspath(os.path.join(OUT, "..", ".."))
sys.path.insert(0, HERE)
import yaml  # noqa: E402
import intel as I  # noqa: E402

E = json.load(open(os.path.join(HERE, "evidence.json")))
INV = json.load(open(os.path.join(HERE, "map-inventory-snapshot.json")))["agents"]
RUNS = E["agent_runs"]

# ---------------------------------------------------------------- catalog
CAT = {}
for f in sorted(glob.glob(os.path.join(ROOT, "catalog", "*.yaml"))):
    d = yaml.safe_load(open(f))
    for a in d.get("agents") or []:
        a["_file"] = os.path.relpath(f, ROOT)
        a["_project"] = d["project"]["id"]
        a["_project_name"] = d["project"]["name"]
        CAT[a["id"]] = a

TEAM_OF, TEAM_COLOR, TEAM_NAME = {}, {}, {}
for tid, name, color, ids in I.TEAMS:
    TEAM_NAME[tid], TEAM_COLOR[tid] = name, color
    for i in ids:
        TEAM_OF[i] = tid
AGENT_IDS = [i for _, _, _, ids in I.TEAMS for i in ids]
SKILL_IDS = ["benjaire-product-lab-research", "benjaire-product-lab-competitors", "benjaire-product-lab-customers", "benjaire-product-lab-scoring", "benjaire-product-lab-brief"]
RETIRED = [k for k, a in CAT.items() if a.get("status") == "retired"]
AUTOMATIONS = [k for k, a in CAT.items() if a.get("status") != "retired" and k not in AGENT_IDS and k not in SKILL_IDS]

N8N_RE = re.compile(r"/workflow/([A-Za-z0-9]{16})|/agents?/([A-Za-z0-9]{16})")


def reg(a):
    return a.get("registry") or {}


def name_of(i):
    if i == "khaneil":
        return "Khaneil"
    a = CAT[i]
    return reg(a).get("identity", {}).get("display_name") or I.NAMES.get(i) or reg(a).get("title") or a["name"]


def title_of(i):
    a = CAT[i]
    return reg(a).get("title") or a["name"]


def auto_state(i):
    r = RUNS.get(i)
    if not r:
        return "none"
    if r.get("last7", 0) > 0 and r.get("last_ok"):
        return "verified"
    if r.get("last_ok"):
        return "stale"
    return "none"


def n8n_ids(a):
    ids = []
    for l in a.get("links") or []:
        for m in N8N_RE.finditer(l.get("url", "")):
            ids.append(m.group(1) or m.group(2))
    return ids


def caps_of(i):
    codes = I.A[i]["caps"].split()
    assert len(codes) == len(I.CAPABILITIES), (i, len(codes))
    return dict(zip([c for c, _ in I.CAPABILITIES], codes))


# ---------------------------------------------------------------- registry records
records = []
for i in AGENT_IDS:
    a, x = CAT[i], I.A[i]
    r = reg(a)
    rs, gov = r.get("responsibilities", {}), r.get("governance", {})
    owned = [k for k in AUTOMATIONS + ["atlas-executive", "atlas-engineer", "atlas-qa"] if CAT[k].get("owned_by") == i]
    if i == "benjaire-product-lab":
        owned = SKILL_IDS + owned
    owned_auto = [k for k in owned if k not in SKILL_IDS]
    auto_levels = [reg(CAT[k]).get("governance", {}).get("autonomy") for k in owned_auto]
    auto_levels = [v for v in auto_levels if v is not None]
    records.append({
        "id": i,
        "name": name_of(i),
        "title": title_of(i),
        "team": TEAM_NAME[TEAM_OF[i]],
        "team_id": TEAM_OF[i],
        "catalog_type": r.get("classification", {}).get("type"),
        "category": r.get("category"),
        "building": INV.get(i, {}).get("building"),
        "project": a["_project_name"],
        "catalog_status": a.get("status"),
        "operational_status": I.STATUS[x["status"]][0],
        "operational_key": x["status"],
        "evidence": x["evidence"],
        "mission": a.get("purpose"),
        "problem": r.get("mission", {}).get("problem"),
        "why_it_exists": x["why"],
        "what_it_can_do_for_khaneil": x["for_you"],
        "skills": x["skills"],
        "responsibilities": rs.get("tasks") or [],
        "intelligence": {"model": a.get("model") or "None of its own", "prompt_and_config": x["prompt"], "framework": a.get("framework"), "runtime": a.get("runtime")},
        "tools": rs.get("tools") or [],
        "permissions": a.get("permissions") or [],
        "inputs": rs.get("inputs") or [],
        "outputs": rs.get("outputs") or [],
        "workflows": [{"id": k, "title": title_of(k), "runtime": CAT[k].get("runtime"), "catalog_status": CAT[k].get("status"), "evidence": auto_state(k), "runs_7d": RUNS.get(k, {}).get("last7"), "n8n": n8n_ids(CAT[k])} for k in owned],
        "n8n_links": [l.get("label") for l in a.get("links") or [] if "n8n" in (l.get("label") or "")],
        "memory_and_knowledge": None,
        "trigger": a.get("trigger"),
        "autonomy": {"agent_level": gov.get("autonomy"), "highest_owned_automation_level": max(auto_levels) if auto_levels else None, "approval": gov.get("approval"), "risk": gov.get("risk"), "kill_switch": gov.get("kill_switch")},
        "collaborates_with": sorted({(e[1] if e[0] == i else e[0]) for e in I.EDGES if i in (e[0], e[1]) and e[3] != "proposed"} - {"khaneil"}),
        "proposed_collaboration": sorted({(e[1] if e[0] == i else e[0]) for e in I.EDGES if i in (e[0], e[1]) and e[3] == "proposed"} - {"khaneil"}),
        "capabilities": caps_of(i),
        "limitations": (rs.get("limitations") or []) + x["limits"],
        "suggested_tasks": [{"task": t, "needs_capability_not_built": nb} for t, nb in x["tasks"]],
        "source_refs": [a["_file"] + "#" + i] + ([a["source"]] if a.get("source") else []) + ["src/catalog/essentialRoles.ts"],
    })
REC = {r["id"]: r for r in records}
# Memory: only the grants in src/intelligence/capabilities.ts and rows in atlas.memory_items are evidence.
GRANTS = open(os.path.join(ROOT, "src/intelligence/capabilities.ts")).read()
for r in records:
    m = re.search(r'"%s":\s*\[([^\]]*)\]' % re.escape(r["id"]), GRANTS) or re.search(r'"%s":\s*([A-Z_]+),' % re.escape(r["id"]), GRANTS)
    grants = re.findall(r'"([a-z_.]+)"', m.group(1)) if m and "[" in m.group(0) else ([m.group(1)] if m else [])
    mem = [g for g in grants if g.startswith("memory.")]
    rows = "9 rows in atlas.memory_items" if r["id"] == "benjaire-product-lab" else "0 rows in atlas.memory_items"
    r["memory_and_knowledge"] = {"grants": grants, "memory_grants": mem, "stored": rows}

# ---------------------------------------------------------------- metrics
status_count = Counter(r["operational_key"] for r in records)
team_count = Counter(r["team"] for r in records)
autonomy_count = Counter(str(r["autonomy"]["agent_level"]) for r in records)
auto_states = Counter(auto_state(k) for k in AUTOMATIONS)
cap_cells = Counter(c for r in records for c in r["capabilities"].values())
with_workflow = sum(1 for r in records if r["workflows"] or r["intelligence"]["runtime"] not in (None, "Not built") and "on request" not in (r["intelligence"]["runtime"] or "").lower())
verified_workflow = sum(1 for r in records if any(w["evidence"] == "verified" for w in r["workflows"]) or r["operational_key"] == "verified")
needs_you = [r for r in records if r["operational_key"] in ("blocked", "configured", "inactive", "partial")]
METRICS = {
    "assessed": I.ASSESSED,
    "profiled_agents": len(records),
    "ai_agents_catalog_type_A": sum(1 for r in records if r["catalog_type"] == "A"),
    "orchestration_components": sum(1 for r in records if r["catalog_type"] != "A"),
    "product_lab_skills": len(SKILL_IDS),
    "automations_current": len(AUTOMATIONS),
    "retired_entries": len(RETIRED),
    "catalog_entries": len(CAT),
    "status": {I.STATUS[k][0]: status_count.get(k, 0) for k in I.STATUS},
    "by_team": dict(team_count),
    "by_autonomy": dict(sorted(autonomy_count.items())),
    "automation_evidence": {"verified in 7 days": auto_states["verified"], "older runs only": auto_states["stale"], "no run record": auto_states["none"]},
    "n8n_workflows": {"total": 44, "published": 41, "in_catalog": 42, "not_in_catalog": ["RLluDrinXfMnRiQ7 Atlas · Compass reports", "kuVxMiuuUUZ5j5JG Atlas · Docs drift check"]},
    "n8n_agents": 3,
    "agents_with_a_runnable_job": with_workflow,
    "agents_with_verified_execution_path": verified_workflow,
    "capability_cells": {"verified": cap_cells["v"], "partial": cap_cells["p"], "configured": cap_cells["c"], "blocked": cap_cells["b"], "none": cap_cells["-"]},
    "agents_requiring_intervention": [r["name"] for r in needs_you],
}

# ---------------------------------------------------------------- data files
json.dump({"title": "Atlas Agent Intelligence Registry", "assessed": I.ASSESSED, "evidence_snapshot": "source/evidence.json",
           "status_legend": {k: v[0] for k, v in I.STATUS.items()}, "capability_legend": {"-": "none", "c": "configured, not verified", "v": "verified", "p": "partial or limited", "b": "blocked or failing"},
           "metrics": METRICS, "agents": records,
           "automations": [{"id": k, "title": title_of(k), "owned_by": CAT[k].get("owned_by"), "catalog_status": CAT[k].get("status"), "type": reg(CAT[k]).get("classification", {}).get("type"), "runtime": CAT[k].get("runtime"), "evidence": auto_state(k), "runs_7d": RUNS.get(k, {}).get("last7")} for k in AUTOMATIONS]},
          open(os.path.join(OUT, "Atlas-Agent-Intelligence-Registry.json"), "w"), indent=2, ensure_ascii=False)

LEG = {"-": "None", "c": "Configured", "v": "Verified", "p": "Partial", "b": "Blocked"}
with open(os.path.join(OUT, "Atlas-Agent-Capability-Matrix.csv"), "w", newline="") as fh:
    w = csv.writer(fh)
    w.writerow(["agent_id", "name", "title", "team", "operational_status", "agent_autonomy"] + [lbl for _, lbl in I.CAPABILITIES])
    for r in records:
        w.writerow([r["id"], r["name"], r["title"], r["team"], r["operational_status"], r["autonomy"]["agent_level"]] + [LEG[r["capabilities"][c]] for c, _ in I.CAPABILITIES])

# ---------------------------------------------------------------- diagrams (Graphviz)
DIA = os.path.join(OUT, "diagrams")
os.makedirs(DIA, exist_ok=True)
FONT = 'fontname="Inter"'
NAVY, SLATE, CYAN = "#0B1B33", "#475569", "#0891B2"


def esc(s):
    return str(s).replace('"', '\\"')


def lighten(hexc, f=0.82):
    h = hexc.lstrip("#")
    r, g, b = (int(h[k:k + 2], 16) for k in (0, 2, 4))
    return "#%02X%02X%02X" % tuple(int(v + (255 - v) * f) for v in (r, g, b))


def agent_node(i, extra=""):
    r = REC[i]
    sc = I.STATUS[r["operational_key"]][1]
    lab = f'<<b>{html.escape(r["name"])}</b><br/><font point-size="9" color="{SLATE}">{html.escape(r["title"])}</font>>'
    return f'"{i}" [label={lab} shape=box style="rounded,filled" fillcolor="{lighten(TEAM_COLOR[r["team_id"]])}" color="{sc}" penwidth=2.6 {extra}];'


def write_dot(name, body):
    p = os.path.join(DIA, name + ".dot")
    open(p, "w").write(body)
    subprocess.run(["dot", "-Tsvg", p, "-o", os.path.join(DIA, name + ".svg")], check=True)


HEAD = f'graph [{FONT} fontsize=11 bgcolor="transparent" pad=0.2 nodesep=0.25 ranksep=0.45];\nnode [{FONT} fontsize=10 color="{SLATE}" fontcolor="{NAVY}"];\nedge [{FONT} fontsize=8 color="#94A3B8" fontcolor="{SLATE}" arrowsize=0.6];\n'

# 1. Master organization
lines = ["digraph org {", HEAD, 'rankdir=TB; newrank=true; compound=true;',
         f'"khaneil" [label=<<b>Khaneil</b><br/><font point-size="9">Owner · approves level-4 actions</font>> shape=box style="rounded,filled" fillcolor="{NAVY}" fontcolor="white" color="{NAVY}"];',
         f'"atlas" [label=<<b>ATLAS</b><br/><font point-size="9">Control plane · catalog · Mission Control · Task Center</font>> shape=box style="rounded,filled" fillcolor="#E0F7FB" color="{CYAN}" penwidth=2];',
         '"khaneil" -> "atlas" [penwidth=1.6 color="#0B1B33"];']
lines.append('subgraph cluster_cmd { label=<<b>COMMAND &amp; ORCHESTRATION</b>> fontsize=10 fontcolor="#0E7490" style="rounded,dashed" color="#67E8F9";')
for i in ["agent-operations-lead", "atlas-executive"]:
    lines.append(agent_node(i))
lines.append("}")
lines.append('"atlas" -> "agent-operations-lead" [penwidth=1.4]; "atlas" -> "atlas-executive" [penwidth=1.4];')
row1 = ["career", "business", "product", "finance"]
row2 = ["engineering", "reliability"]
for tid in row1 + row2:
    ids = [i for i in dict((t[0], t[3]) for t in I.TEAMS)[tid]]
    if tid == "executive":
        continue
    lines.append(f'subgraph cluster_{tid} {{ label=<<b>{html.escape(TEAM_NAME[tid].upper())}</b>> fontsize=9.5 fontcolor="{NAVY}" style="rounded,filled" fillcolor="{lighten(TEAM_COLOR[tid], 0.93)}" color="{TEAM_COLOR[tid]}";')
    for i in ids:
        lines.append(agent_node(i))
    for a, b in zip(ids, ids[1:]):
        lines.append(f'"{a}" -> "{b}" [style=invis];')
    lines.append("}")
# Engineer and QA sit in the Engineering cluster's neighbourhood, reporting to the Executive.
lines.append('subgraph cluster_div { label=<<b>ENGINEERING DIVISION · switched off</b>> fontsize=9 fontcolor="#1D4ED8" style="rounded,dashed" color="#93C5FD";')
lines += [agent_node("atlas-engineer"), agent_node("atlas-qa"), '"atlas-engineer" -> "atlas-qa" [label="change → QA" style=dashed];', "}"]
for tid in row1:
    lead = dict((t[0], t[3]) for t in I.TEAMS)[tid][0]
    lines.append(f'"agent-operations-lead" -> "{lead}" [color="{TEAM_COLOR[tid]}" penwidth=1.3];')
for tid in row2:
    lead = dict((t[0], t[3]) for t in I.TEAMS)[tid][0]
    lines.append(f'"agent-operations-lead" -> "{lead}" [color="{TEAM_COLOR[tid]}" penwidth=1.3];')
lines.append('"atlas-executive" -> "atlas-engineer" [style=dashed label="delegates"];')
lines.append('"atlas-executive" -> "benjaire-product-lab" [label="dispatch" color="#0891B2"];')
lines.append('{rank=same; "career-studio-lead"; "commerce-operations-manager"; "benjaire-product-lab"; "trade-desk"; "atlas-release-manager"; "atlas-health-monitor"; "atlas-engineer";}')
for a in ["development-hub-lead", "benjaire-ops-monitor", "market-research"]:
    pass
lines.append('subgraph cluster_infra { label=<<b>SHARED INTELLIGENCE &amp; EXECUTION INFRASTRUCTURE</b>> fontsize=9.5 fontcolor="#334155" style="rounded,filled" fillcolor="#F1F5F9" color="#CBD5E1";')
infra = [("i_cat", "Agent Registry\\ncatalog/*.yaml + Registry sheet"), ("i_n8n", "n8n Cloud\\n44 workflows · 3 n8n Agents"), ("i_db", "Atlas database\\nSupabase Postgres via Hyperdrive"), ("i_lib", "Output Library\\nD1 + R2"), ("i_gh", "GitHub Actions\\nCI, Merge Flow, scouts"), ("i_llm", "Anthropic Claude\\nHaiku · Sonnet · Opus")]
for k, l in infra:
    lines.append(f'"{k}" [label="{l}" shape=box style="rounded,filled" fillcolor="white" color="#94A3B8" fontsize=9];')
lines.append("{rank=same; " + " ".join(f'"{k}";' for k, _ in infra) + "}")
lines.append("}")
lines.append('"site-builder" -> "i_cat" [style=invis]; "documentation-lead" -> "i_n8n" [style=invis]; "benjaire-shop-manager" -> "i_db" [style=invis];')
lines.append("}")
write_dot("01-master-organization", "\n".join(lines))

# 2. Department diagrams (agent -> owned workflows)
EVC = {"verified": "#10B981", "stale": "#F59E0B", "none": "#94A3B8"}
for tid, tname, color, ids in I.TEAMS:
    L = ["digraph d {", HEAD, "rankdir=LR; ranksep=0.35; nodesep=0.12;"]
    for i in ids:
        L.append(agent_node(i))
        for w in REC[i]["workflows"]:
            k = w["id"]
            if k in AGENT_IDS:
                continue
            ev = w["evidence"] if k not in SKILL_IDS else "skill"
            col = EVC.get(ev, "#34D399")
            lab = esc(title_of(k).replace("Portfolio · ", "").replace("Inquiries · ", "").replace("Commerce · ", "").replace("Benjaire Ops · ", "").replace("Agent Ops · ", "").replace("SOC · ", "").replace("Docs · ", ""))
            runs = RUNS.get(k, {}).get("last7")
            sub = "skill inside the agent" if k in SKILL_IDS else (f"{runs} runs / 7d" if runs else ("older runs only" if ev == "stale" else "no run record"))
            L.append(f'"{k}" [label=<{html.escape(lab)}<br/><font point-size="8" color="{SLATE}">{sub}</font>> shape=box style="rounded" color="{col}" penwidth=1.6 fontsize=9];')
            L.append(f'"{i}" -> "{k}";')
    L.append("}")
    write_dot(f"02-team-{tid}", "\n".join(L))

# 3. Collaboration network
KC = {"delegation": "#0891B2", "knowledge": "#10B981", "approval": "#0B1B33", "monitoring": "#F87171", "event": "#F59E0B", "review": "#8B5CF6", "orchestration": "#2563EB"}
L = ["digraph c {", HEAD, 'layout=dot; rankdir=LR; nodesep=0.22; ranksep=1.0; splines=true; compound=true;',
     f'"khaneil" [label=<<b>Khaneil</b><br/><font point-size="8">human-in-the-loop</font>> shape=box style="rounded,filled" fillcolor="{NAVY}" fontcolor="white"];']
used = {x for e in I.EDGES for x in e[:2]} - {"khaneil"}
for tid, tname, tcol, ids in I.TEAMS:
    mem = [i for i in ids if i in used]
    if not mem:
        continue
    L.append(f'subgraph cluster_c_{tid} {{ label=<<b>{html.escape(tname.upper())}</b>> fontsize=8.5 fontcolor="{SLATE}" style="rounded,filled" fillcolor="{lighten(tcol, 0.94)}" color="{tcol}";')
    L += [agent_node(i) for i in mem]
    L.append("}")
for a, b, kind, state, lab in I.EDGES:
    style = {"verified": "solid", "configured": "solid", "proposed": "dashed"}[state]
    pw = {"verified": 2.2, "configured": 1.0, "proposed": 1.2}[state]
    L.append(f'"{a}" -> "{b}" [color="{KC[kind]}" style={style} penwidth={pw} label="{esc(lab)}"];')
L.append("}")
write_dot("03-collaboration-network", "\n".join(L))

# 4. Scenarios
SCEN = {
    "04-scenario-commerce-launch": ("Research, validate and launch a Benjaire product", [
        ("khaneil", "agent-operations-lead", "objective + budget", "v"),
        ("agent-operations-lead", "market-research", "price & competitor facts request", "n"),
        ("agent-operations-lead", "benjaire-product-lab", "research.market / competitors", "v"),
        ("market-research", "benjaire-product-lab", "weekly price brief", "n"),
        ("benjaire-product-lab", "agent-operations-lead", "scored brief + evidence", "v"),
        ("agent-operations-lead", "khaneil", "approve product pick", "v"),
        ("khaneil", "commerce-operations-manager", "approved pick", "p"),
        ("commerce-operations-manager", "khaneil", "listing + design for approval", "p"),
        ("commerce-operations-manager", "benjaire-shop-manager", "live product", "p"),
        ("commerce-operations-manager", "benjaire-inquiry-manager", "launch notes for replies", "n"),
        ("benjaire-shop-manager", "OUT", "orders delivered + follow-ups", "v"),
    ], "Outcome: a validated product listed, sold and delivered; Monday sales show the result"),
    "05-scenario-career": ("Identify, prepare for and pursue an AI engineering role", [
        ("khaneil", "career-studio-lead", "job links + profile", "p"),
        ("career-studio-lead", "khaneil", "ranked shortlist + resume reference", "p"),
        ("career-studio-lead", "development-hub-lead", "skill gaps of top role", "n"),
        ("development-hub-lead", "khaneil", "learning plan", "n"),
        ("career-studio-lead", "site-builder", "requirements list", "n"),
        ("site-builder", "khaneil", "site PR tuned to role", "p"),
        ("site-builder", "github-profile-manager", "featured projects", "n"),
        ("github-profile-manager", "OUT", "README refreshed daily", "v"),
        ("khaneil", "career-studio-lead", "pick role → draft", "v"),
        ("career-studio-lead", "OUT", "tailored resume, cover note, recruiter msg (you send)", "v"),
    ], "Outcome: a shortlisted role, an aligned site and profile, and fact-cited application drafts you send yourself"),
    "06-scenario-incident": ("Detect, investigate and resolve an Atlas infrastructure issue", [
        ("atlas-health-monitor", "agent-operations-lead", "failed/missed run finding", "v"),
        ("soc-detection-lead", "atlas-health-monitor", "security alert", "n"),
        ("agent-operations-lead", "OUT2", "Task desk ticket", "v"),
        ("atlas-health-monitor", "atlas-executive", "incident → repair goal", "n"),
        ("atlas-executive", "atlas-engineer", "bounded repair task", "c"),
        ("atlas-engineer", "atlas-qa", "change report", "c"),
        ("atlas-qa", "atlas-release-manager", "verified PR", "c"),
        ("atlas-release-manager", "khaneil", "merge approval", "v"),
        ("atlas-health-monitor", "OUT", "incident report in Library", "p"),
    ], "Outcome: issue detected and ticketed today; automatic repair waits for the Engineering Division to be switched on"),
}
SC = {"v": ("#10B981", "solid", 2.0, "verified"), "p": ("#F59E0B", "solid", 1.6, "partial"), "c": ("#3B82F6", "solid", 1.2, "configured"), "n": ("#94A3B8", "dashed", 1.2, "proposed")}
for key, (title, steps, outcome) in SCEN.items():
    L = ["digraph s {", HEAD, "rankdir=TB; nodesep=0.5; ranksep=0.42;",
         f'"khaneil" [label=<<b>Khaneil</b>> shape=box style="rounded,filled" fillcolor="{NAVY}" fontcolor="white"];',
         f'"OUT" [label="{esc(outcome)}" shape=note style=filled fillcolor="#ECFEFF" color="{CYAN}" fontsize=9 width=2.4];',
         f'"OUT2" [label="Atlas Task Center" shape=cylinder style=filled fillcolor="#F1F5F9" fontsize=9];']
    for i in {x for s in steps for x in s[:2]} - {"khaneil", "OUT", "OUT2"}:
        L.append(agent_node(i))
    for n, (a, b, lab, st) in enumerate(steps, 1):
        col, sty, pw, _ = SC[st]
        L.append(f'"{a}" -> "{b}" [label="{n}. {esc(lab)}" color="{col}" style={sty} penwidth={pw}];')
    L.append("}")
    write_dot(key, "\n".join(L))

# 5. Architecture
ARCH = r"""digraph a {
%s
rankdir=TB; nodesep=0.18; ranksep=0.5; compound=true; newrank=true;
node [shape=box style="rounded,filled" fillcolor="white" fontsize=9];
subgraph cluster_ui { label=<<b>INTERFACES</b>> style="rounded,filled" fillcolor="#ECFEFF" color="#67E8F9";
  mac [label="Atlas Mac app\nTauri · Keychain · Touch ID"]; web [label="Atlas web page\nCloudflare Pages + Access"]; chat [label="n8n chat · approval emails\nand forms"]; }
subgraph cluster_core { label=<<b>ATLAS CONTROL PLANE · Pages Functions (functions/api → server/)</b>> style="rounded,filled" fillcolor="#E0F2FE" color="#38BDF8";
  reg [label="Agent Registry\ncatalog/*.yaml · teams"]; mc [label="Mission Control · Executive\nsrc/missions · server/executive"]; tc [label="Task Center\natlas.tasks"]; gov [label="Governance\nAGENT_GRANTS · autonomy\nbudgets · emergency stop"]; obs [label="Observability\nrun recorder · health check\nself-reports"]; }
subgraph cluster_data { label=<<b>DATA &amp; MEMORY</b>> style="rounded,filled" fillcolor="#F0FDF4" color="#86EFAC";
  pg [label="Supabase Postgres 'atlas'\nvia Hyperdrive (ATLAS_DB)\nagent_runs 1,071 · goals 10\nmemory_items 9"]; d1 [label="Cloudflare D1 (LIVE)\nfeed · Library index"]; r2 [label="R2 (OUTPUTS)\nOutput Library files"]; sheet [label="Google Sheets\nRegistry · Security Data"]; }
subgraph cluster_exec { label=<<b>EXECUTION</b>> style="rounded,filled" fillcolor="#FFFBEB" color="#FCD34D";
  n8n [label="n8n Cloud\n44 workflows (41 published)\n3 n8n Agents"]; gha [label="GitHub Actions\nCI · Merge Flow · scouts"]; cc [label="Claude Code on the Mac\n(Nina, Marcus)"]; cfw [label="Cloudflare Worker\ncontact form"]; }
subgraph cluster_ai { label=<<b>MODELS &amp; MCP</b>> style="rounded,filled" fillcolor="#F5F3FF" color="#C4B5FD";
  llm [label="Anthropic Claude\nHaiku · Sonnet · Opus 5.5"]; mcp [label="MCP servers\nGitHub MCP (Jordan)\nNotion MCP (Leila)\nRobinhood MCP (orders denied)"]; }
subgraph cluster_ext { label=<<b>EXTERNAL SYSTEMS</b>> style="rounded,filled" fillcolor="#F8FAFC" color="#CBD5E1";
  gh [label="GitHub repositories"]; stripe [label="Stripe"]; gmail [label="Gmail"]; canva [label="Canva (credits out)"]; site [label="benjaire.com\nkhaneilcampbell.com"]; splunk [label="Splunk lab"]; }
subgraph cluster_plan { label=<<b>PLANNED · NOT LIVE</b>> style="rounded,dashed" color="#94A3B8" fontcolor="#64748B";
  p1 [label="Director Planner\n(draft)" style="rounded,dashed"]; p2 [label="Engineering Division\n(migration 0004 not applied)" style="rounded,dashed"]; p3 [label="Model cost tracking\n(agent_usage empty)" style="rounded,dashed"]; p4 [label="Learning loop\n(run_feedback empty)" style="rounded,dashed"]; }
{rank=same; mac; web; chat;}
{rank=same; reg; mc; tc; gov; obs;}
{rank=same; pg; n8n; llm;}
{rank=same; gh; stripe; gmail; canva; site; splunk; p1; p2; p3; p4;}
mac -> mc [label="site sync key" lhead=cluster_core]; web -> mc [lhead=cluster_core]; chat -> n8n;
mc -> pg [label="Hyperdrive" ltail=cluster_core]; tc -> d1 [ltail=cluster_core]; obs -> r2 [ltail=cluster_core];
mc -> n8n [label="bridge-key dispatch"]; n8n -> obs [label="hooks: runs, results" constraint=false];
n8n -> llm; gha -> llm [constraint=false]; mac -> llm [label="Samuel, Margaret" constraint=false]; n8n -> mcp; cc -> mcp;
n8n -> sheet; n8n -> gmail; n8n -> stripe; n8n -> canva [style=dashed]; gha -> gh; site -> cfw [dir=back]; cfw -> n8n [constraint=false]; cc -> splunk [style=dashed label="manual lab"];
obs -> gha [label="workflow_run events" dir=back constraint=false];
mcp -> p1 [style=invis]; llm -> p2 [style=invis]; mc -> p1 [style=dashed constraint=false]; obs -> p3 [style=dashed constraint=false]; obs -> p4 [style=dashed constraint=false];
}""" % HEAD
write_dot("07-technical-architecture", ARCH)

LIFE = r"""digraph l {
%s
rankdir=TB; nodesep=0.35; ranksep=0.7; newrank=true;
node [shape=box style="rounded,filled" fontsize=10 width=1.6 height=0.8];
s1 [label="1 · Objective\nKhaneil writes a goal\nin Mission Control" fillcolor="#D1FAE5" color="#10B981"];
s2 [label="2 · Plan\nfixed template\n(planner.ts)" fillcolor="#D1FAE5" color="#10B981"];
s3 [label="3 · Govern\nautonomy · budget\ngrants · approvals" fillcolor="#D1FAE5" color="#10B981"];
s4 [label="4 · Select agents\ndepartments +\ncapabilities" fillcolor="#D1FAE5" color="#10B981"];
s5 [label="5 · Dispatch\nn8n Orchestrator\n(bridge key)" fillcolor="#D1FAE5" color="#10B981"];
s6 [label="6 · Execute\nagent + Claude\n(Business Ops only live)" fillcolor="#FEF3C7" color="#F59E0B"];
s7 [label="7 · Report back\nhandoffs · run recorder" fillcolor="#D1FAE5" color="#10B981"];
s8 [label="8 · Verify\nAtlas checks result;\nQA for code (off)" fillcolor="#FEF3C7" color="#F59E0B"];
s9 [label="9 · Approve\nKhaneil decides" fillcolor="#FEF3C7" color="#F59E0B"];
s10 [label="10 · Report\nmission report ·\nOutput Library" fillcolor="#D1FAE5" color="#10B981"];
s11 [label="11 · Learn\nrun_feedback ·\ndecisions (empty)" fillcolor="white" color="#94A3B8" style="rounded,dashed"];
s2b [label="Model plan\nDirector Planner (draft)" fillcolor="white" color="#94A3B8" style="rounded,dashed"];
{rank=same; s1; s2; s3; s4; s5; s6;}
{rank=same; s11; s10; s9; s8; s7;}
s1 -> s2 -> s3 -> s4 -> s5 -> s6; s6 -> s7; s10 -> s9 -> s8 -> s7 [dir=back]; 
s2b -> s2 [style=dashed dir=both]; {rank=min; s2b;}
s11 -> s10 [style=dashed dir=back]; s11 -> s2 [style=dashed label="planned feedback" constraint=false];
}""" % HEAD
write_dot("08-task-lifecycle", LIFE)

# 6. Objectives
L = ["digraph o {", HEAD, "rankdir=LR; nodesep=0.12; ranksep=1.1;"]
for n, (obj, ids, gap) in enumerate(I.OBJECTIVES):
    L.append(f'"o{n}" [label=<<b>{html.escape(obj)}</b>> shape=box style="rounded,filled" fillcolor="{NAVY}" fontcolor="white" fontsize=9.5 width=2.3];')
    L.append(f'"g{n}" [label=<<font color="#B91C1C">Missing: {html.escape(gap)}</font>> shape=box style="rounded,dashed" color="#FCA5A5" fontsize=8 width=2.6];')
    L.append(f'"o{n}" -> "g{n}" [style=dashed color="#FCA5A5" arrowhead=none];')
for i in AGENT_IDS:
    if any(i in ids for _, ids, _ in I.OBJECTIVES):
        L.append(agent_node(i))
for n, (obj, ids, gap) in enumerate(I.OBJECTIVES):
    for i in ids:
        st = REC[i]["operational_key"]
        L.append(f'"{i}" -> "o{n}" [color="{I.STATUS[st][1]}" penwidth={2 if st == "verified" else 1.1} style={"solid" if st in ("verified", "partial") else "dashed"}];')
L.append("}")
write_dot("09-objectives-map", "\n".join(L))

# ---------------------------------------------------------------- SVG charts
CAPC = {"-": "#E2E8F0", "c": "#3B82F6", "v": "#10B981", "p": "#F59E0B", "b": "#EF4444"}


def heatmap_svg():
    cw, ch, left, top = 46, 22, 320, 150
    W, H = left + cw * len(I.CAPABILITIES) + 10, top + ch * len(records) + 10
    s = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="100%" font-family="Inter, sans-serif">']
    for j, (_, lbl) in enumerate(I.CAPABILITIES):
        x = left + j * cw + cw / 2
        s.append(f'<text transform="translate({x - 2},{top - 6}) rotate(-55)" font-size="10.5" fill="{NAVY}">{html.escape(lbl)}</text>')
    prev = None
    for k, r in enumerate(records):
        y = top + k * ch
        if r["team_id"] != prev:
            s.append(f'<line x1="0" x2="{W}" y1="{y}" y2="{y}" stroke="#94A3B8" stroke-width="0.8"/>')
            prev = r["team_id"]
        s.append(f'<rect x="0" y="{y + 3}" width="5" height="{ch - 6}" fill="{TEAM_COLOR[r["team_id"]]}"/>')
        s.append(f'<circle cx="16" cy="{y + ch / 2}" r="4.5" fill="{I.STATUS[r["operational_key"]][1]}"/>')
        s.append(f'<text x="26" y="{y + ch / 2 + 4}" font-size="11" fill="{NAVY}"><tspan font-weight="600">{html.escape(r["name"])}</tspan><tspan fill="{SLATE}" font-size="9.5"> · {html.escape(r["title"])}</tspan></text>')
        for j, (c, _) in enumerate(I.CAPABILITIES):
            v = r["capabilities"][c]
            s.append(f'<rect x="{left + j * cw + 2}" y="{y + 2}" width="{cw - 4}" height="{ch - 4}" rx="3" fill="{CAPC[v]}"><title>{html.escape(r["name"])} · {html.escape(I.CAPABILITIES[j][1])}: {LEG[v]}</title></rect>')
            if v != "-":
                s.append(f'<text x="{left + j * cw + cw / 2}" y="{y + ch / 2 + 3.5}" font-size="9" text-anchor="middle" fill="white" font-weight="600">{v.upper()}</text>')
    s.append("</svg>")
    return "\n".join(s)


def bars_svg(items, colors, width=420, unit=""):
    bh, gap, lw = 22, 7, 175
    mx = max(v for _, v in items) or 1
    H = len(items) * (bh + gap)
    s = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {H}" width="100%" font-family="Inter, sans-serif">']
    for k, (lbl, v) in enumerate(items):
        y = k * (bh + gap)
        w = (width - lw - 40) * v / mx
        s.append(f'<text x="{lw - 8}" y="{y + bh / 2 + 4}" font-size="11" text-anchor="end" fill="{NAVY}">{html.escape(lbl)}</text>')
        s.append(f'<rect x="{lw}" y="{y}" width="{max(w, 2):.1f}" height="{bh}" rx="4" fill="{colors[k % len(colors)]}"/>')
        s.append(f'<text x="{lw + max(w, 2) + 6:.1f}" y="{y + bh / 2 + 4}" font-size="11" font-weight="700" fill="{NAVY}">{v}{unit}</text>')
    s.append("</svg>")
    return "\n".join(s)


open(os.path.join(DIA, "10-capability-heatmap.svg"), "w").write(heatmap_svg())

# ---------------------------------------------------------------- HTML
def svg(name):
    t = open(os.path.join(DIA, name + ".svg")).read()
    t = re.sub(r"<\?xml[^>]*>|<!DOCTYPE[^>]*>|<!--.*?-->", "", t, flags=re.S)
    t = re.sub(r'<svg width="[^"]*" height="[^"]*"', '<svg', t, count=1)
    return t


def ul(xs, cls=""):
    return f'<ul class="{cls}">' + "".join(f"<li>{html.escape(str(x))}</li>" for x in xs) + "</ul>" if xs else '<p class="muted">Not documented</p>'


def pill(key):
    lbl, col = I.STATUS[key]
    return f'<span class="pill" style="background:{col}">{lbl}</span>'


SECTIONS = []


def section(sid, title, body, page="portrait", kicker=""):
    SECTIONS.append((sid, title))
    mk = "" if os.environ.get("FINAL") else f'<span class="mk">[[{sid}]]</span>'
    return f'<section class="pg {page}" id="{sid}">{mk}<div class="kicker">{kicker}</div><h1>{html.escape(title)}</h1>{body}</section>'


parts = []
M = METRICS
st = M["status"]
ver = st["Verified operational"]
# Executive summary
summary = f'''
<p class="lead">Atlas today runs a real but uneven workforce. Of the <b>{M["profiled_agents"]}</b> agents profiled here ({M["ai_agents_catalog_type_A"]} AI agents in the catalog and {M["orchestration_components"]} orchestration components), <b>{ver}</b> have verified production execution in the last seven days, {st["Partially operational"]} are partially operational, {st["Configured, not verified"]} are configured but unproven and {st["Inactive or undefined"]} have no runtime at all. Most of the real work is done by <b>{M["automations_current"]} automations</b> the agents own: {M["automation_evidence"]["verified in 7 days"]} of them have a verified run this week.</p>
<div class="kpis">
 <div><b>{M["profiled_agents"]}</b><span>agents profiled</span></div>
 <div class="g"><b>{ver}</b><span>verified operational</span></div>
 <div class="a"><b>{st["Partially operational"]}</b><span>partially operational</span></div>
 <div class="bl"><b>{st["Configured, not verified"]}</b><span>configured, unproven</span></div>
 <div class="s"><b>{st["Inactive or undefined"]}</b><span>no runtime</span></div>
 <div><b>{M["automation_evidence"]["verified in 7 days"]}/{M["automations_current"]}</b><span>automations verified (7d)</span></div>
</div>
<h2>What the workforce can actually do today</h2>
<ul class="tight">
<li><b>Run a governed research mission end to end.</b> Mission ATLAS-002 (Dec 4) went Khaneil → Yusuf (plan) → Leila (competitor research, $0.24) → Yusuf (report) → waiting for your approval. This is the only multi-agent chain proven in production.</li>
<li><b>Keep Benjaire's customer loop running unattended.</b> Inquiry reminders, digests, buyer delivery checks and follow-ups ran all week with zero failures.</li>
<li><b>Watch Atlas, the sites and GitHub every day.</b> Health checks, missed-run checks, 30-minute site monitoring, security sweeps and CI produced over 1,000 recorded runs.</li>
<li><b>Maintain your professional presence.</b> Jordan refreshed your GitHub profile daily (20/20 sessions succeeded); Nina's seven website jobs all ran.</li>
<li><b>Recommend the next product.</b> Leila's monthly Sonnet brief ran Dec 1 with web research, scoring and real shop sales.</li>
</ul>
<h2>What holds it back</h2>
<ul class="tight">
<li><b>Most agents are coordinators without a brain of their own.</b> 13 of 20 AI agents have no working model of their own and act only through fixed automations; reasoning lives in a handful of n8n steps.</li>
<li><b>Collaboration is mostly declared, not exercised.</b> Of {sum(1 for e in I.EDGES if e[3] != "proposed")} existing links, {sum(1 for e in I.EDGES if e[3] == "verified")} are verified; only Business Operations executes live mission tasks.</li>
<li><b>No learning loop and no cost truth.</b> run_feedback, decisions and goal_measurements are empty; model cost per agent isn't recorded.</li>
<li><b>Key switches are off or broken:</b> the Executive is paused, the Engineering Division is off, Compass reports fail with a 401, Canva credits ran out, and the Anthropic 'atlas-agents' spend limit was reached on Dec 4.</li>
</ul>
<h2>Five moves that make it significantly more capable</h2>
<ol class="tight">
<li>Fix the bridge callback key (one secret, two places) so Compass reports and the Executive's callbacks work.</li>
<li>Switch the Executive back on with the Director Planner, so any department can take a mission, not only Business Operations.</li>
<li>Give the four idle seats (Elijah, Andre, Tomás, Nadia) one real job each through existing workflows instead of adding agents.</li>
<li>Close the loop: record cost per run and Khaneil's verdict per deliverable, then feed both into planning.</li>
<li>Switch on the Engineering Division in dry-run first, then let Priya's incidents become repair goals.</li>
</ol>
<p class="small muted">Assessed {I.ASSESSED} from main at {INV and 'commit ' + json.load(open(os.path.join(HERE, 'map-inventory-snapshot.json')))['commit'][:7]}, n8n Cloud and Supabase 'atlas' (read-only). Evidence: source/evidence.json.</p>
'''
parts.append(section("s-summary", "Executive summary", summary, kicker="01"))

# Method
method = f'''
<p>This report answers one question: <i>what can the Atlas workforce actually accomplish today, and how can it do more tomorrow?</i> Every status comes from production records, never from the map's animation or catalog labels alone.</p>
<h2>Scope</h2>
<table class="t dense"><tr><th>Population</th><th>Count</th><th>Treatment</th></tr>
<tr><td>AI agents (catalog type A, the seven teams)</td><td>{M["ai_agents_catalog_type_A"]}</td><td>Full intelligence card</td></tr>
<tr><td>Orchestration components (Executive, Engineer, QA; type B/C)</td><td>{M["orchestration_components"]}</td><td>Full card, shown as the orchestration layer</td></tr>
<tr><td>Product Lab skills (run inside Leila)</td><td>{M["product_lab_skills"]}</td><td>Part of Leila's card, not counted as agents</td></tr>
<tr><td>Automations owned by agents</td><td>{M["automations_current"]}</td><td>Listed under their owning agent with run evidence</td></tr>
<tr><td>Retired catalog entries</td><td>{M["retired_entries"]}</td><td>Excluded</td></tr></table>
<h2>Evidence sources (read-only)</h2>
<table class="t dense"><tr><th>Source</th><th>What it proves</th></tr>
<tr><td>catalog/*.yaml, src/catalog/essentialRoles.ts</td><td>Identity, team, purpose, tools, inputs, outputs, autonomy, owned automations</td></tr>
<tr><td>Map inventory (npm run inventory, snapshot in source/)</td><td>Building of every agent</td></tr>
<tr><td>Supabase atlas.agent_runs (1,071 rows)</td><td>Runs per catalog entry, success and failure, last 7 days</td></tr>
<tr><td>atlas.missions, mission_tasks, department_handoffs</td><td>Real delegation and handoffs (ATLAS-002)</td></tr>
<tr><td>n8n workflows, executions and Agent sessions</td><td>Published state, failures, n8n Agent runs and token use</td></tr>
<tr><td>src/intelligence/capabilities.ts (AGENT_GRANTS)</td><td>Tool and memory permissions Atlas enforces</td></tr></table>
<h2>Classification rules</h2>
<table class="t dense"><tr><th>Operational status</th><th>Rule</th></tr>
<tr><td>{pill("verified")}</td><td>The agent's own runtime, or the automations that are its core job, succeeded in the last 7 days.</td></tr>
<tr><td>{pill("partial")}</td><td>Some of its mission is proven; another core part is off, manual, stale or unproven.</td></tr>
<tr><td>{pill("configured")}</td><td>Built and configured, but no production run in the last 30 days.</td></tr>
<tr><td>{pill("simulated")}</td><td>Exists only as a map character or animation. None found: every agent has at least a catalog job; map routines are simulation for all.</td></tr>
<tr><td>{pill("blocked")}</td><td>Its core job is failing or blocked. None at agent level; individual capabilities are marked red.</td></tr>
<tr><td>{pill("inactive")}</td><td>No model, schedule, automation or run: nothing can start it today.</td></tr></table>
<p class="small">Capability cells use the same evidence: <b style="color:#10B981">V</b> verified, <b style="color:#F59E0B">P</b> partial or limited, <b style="color:#3B82F6">C</b> configured but unverified, <b style="color:#EF4444">B</b> blocked or failing, grey none. No numeric intelligence scores are used. Autonomy (0 observe to 4 orchestrate) is reported separately from status. Unknowns are labelled unknown.</p>
'''
parts.append(section("s-method", "Method, scope and evidence", method, kicker="02"))

exec(open(os.path.join(HERE, "build_pages.py")).read())
