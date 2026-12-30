#!/usr/bin/env python3
"""Atlas Engineering Vault sync (ATLAS-KB-001, knowledge layers ATLAS-KNOW-001).

Rebuilds the generated parts of the Atlas Engineering Vault from a local clone of
khaneilcampbell/ai-ops-atlas, and writes a sync summary. Run it by hand; it never schedules itself.

    python3 atlas_vault_sync.py --repo ~/Code/ai-ops-atlas            # update and write a report
    python3 atlas_vault_sync.py --repo ~/Code/ai-ops-atlas --dry-run  # only show what would change

What it touches (and nothing else):
  * notes whose properties say `generated: true` (it keeps everything below the line
    `<!-- atlas:manual-below -->`, so your own notes in those files survive);
  * blocks between `<!-- atlas:auto:NAME:start -->` and `<!-- atlas:auto:NAME:end -->` in any note;
  * `09 — Engineering Operations/Sync/state.json` and one new report in `Sync Reports/`.
Notes you write yourself are never changed or deleted. A generated note whose source is gone moves
to `99 — Archive/Removed from repository/`, it is not deleted.

Knowledge layers (ATLAS-KNOW-001): it creates `raw/`, `wiki/` and `outputs/` beside the numbered folders (folders
only; it never moves or edits your notes there), writes generated index notes (`raw/Raw Sources.md`,
`wiki/index.md`, `wiki/Knowledge Health.md`, `wiki/agents/Agents and Skills.md`, `wiki/skills/*`,
`outputs/Outputs.md`) and flags raw notes without provenance, wiki notes without sources, outputs without
their mission/agent/status, and broken links. Skill notes are generated from `catalog/skills/skills.yaml` and
`skills/<id>/SKILL.md`: the repository stays the one skill library.

What it reads: `git` on the local clone (no network unless you pass --fetch), and, if the GitHub CLI
`gh` is signed in, the list of open pull requests (free GitHub API). It makes no model calls, sends
nothing anywhere and needs only Python 3 and PyYAML (`python3 -m pip install --user pyyaml`).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
from urllib.parse import quote
from collections import Counter, defaultdict
from pathlib import Path

try:
    import yaml  # type: ignore
except ImportError:  # pragma: no cover
    sys.exit("PyYAML is missing. Install it once with:  python3 -m pip install --user pyyaml")

GH_REPO = "khaneilcampbell/ai-ops-atlas"
MANUAL = "<!-- atlas:manual-below -->"
F = {  # vault folders
    "cmd": "00 — Command Center", "strat": "01 — Strategy & Objectives", "arch": "02 — System Architecture",
    "src": "03 — Source Code Registry", "ai": "04 — AI Workforce", "wf": "05 — Workflow Intelligence",
    "db": "06 — Database & Data Models", "infra": "07 — Infrastructure", "sec": "08 — Security & Governance",
    "ops": "09 — Engineering Operations", "rep": "10 — Reports & Assessments", "adr": "11 — Architecture Decisions",
    "dev": "12 — Development Handoffs", "arc": "99 — Archive",
}

# ---------------------------------------------------------------- helpers

def sh(repo: Path, *args: str) -> str:
    return subprocess.run(["git", "-c", "core.quotePath=false", "-C", str(repo), *args], check=True, capture_output=True, text=True).stdout


def safe(name: str) -> str:
    name = re.sub(r'[\\/:*?"<>|#^\[\]]', "-", name).strip()
    return re.sub(r"\s+", " ", name)[:120]


def yq(v) -> str:
    return json.dumps(v, ensure_ascii=False)


def front(props: dict) -> str:
    lines = ["---"]
    for k, v in props.items():
        if v is None:
            continue
        lines.append(f"{k}: {yq(v)}")
    return "\n".join(lines + ["---", ""])


def gh_blob(path: str, sha: str) -> str:
    return f"https://github.com/{GH_REPO}/blob/{sha}/{quote(path)}"


def gh_tree(path: str, sha: str) -> str:
    return f"https://github.com/{GH_REPO}/tree/{sha}/{quote(path)}"


def cell(s: str) -> str:
    return (s or "").replace("|", "\\|").replace("\n", " ").strip()


def first_sentence(text: str, limit: int = 190) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"[`*]", "", text)
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = text.replace("[[", "[ [").replace("]]", "] ]")
    m = re.match(r"(.+?[.!?])(\s|$)", text)
    out = m.group(1) if m and len(m.group(1)) > 25 else text
    return out if len(out) <= limit else out[: limit - 1].rstrip() + "…"


# ---------------------------------------------------------------- what counts as a source file

BINARY = re.compile(r"\.(png|jpe?g|gif|webp|avif|ico|icns|glb|gltf|bin|ktx2|hdr|exr|blend|blend1|mp3|mp4|mov|wav|ogg|woff2?|ttf|otf|pdf|zip|gz|tgz|wasm|psd|skp|fbx|obj|mtl|dmg|p12|car)$", re.I)
EXCLUDE_RULES = [  # (label, test) in order; first match wins
    ("Secrets and keys (name only, never opened)", lambda p: re.search(r"(^|/)\.env(\.|$)|\.(pem|key|p8|p12|keystore)$|(^|/)secrets?\.(json|ya?ml|txt)$", p, re.I)),
    ("Vendored third-party code", lambda p: p.startswith("src-tauri/vendor/") or "/node_modules/" in p or p.startswith("vendor/")),
    ("Lockfiles", lambda p: re.search(r"(package-lock\.json|Cargo\.lock|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|poetry\.lock)$", p)),
    ("Screenshots and visual baselines", lambda p: p.startswith(("docs/screenshots/", "visual/baselines/")) or re.search(r"/(screenshots|before|after)/", p)),
    ("Binary assets (images, 3D models, fonts, media)", lambda p: BINARY.search(p)),
    ("Generated data and build output", lambda p: re.search(r"(^|/)(dist|build|target|\.cache|coverage)/", p) or re.search(r"\.(min\.js|map)$", p) or p.endswith(".data.ts") and "/generated/" in p),
]

CATEGORIES = [  # (category, test) first match wins
    ("Mac app (Tauri, Rust)", lambda p: p.startswith("src-tauri/")),
    ("Frontend · 3D city and interiors", lambda p: p.startswith(("src/views/map3d/", "src/views/office/", "src/realism/", "src/interaction/", "src/routine/", "src/lifestyle/", "src/buildings/", "src/inventory/")) or p in ("src/views/mapLayout.ts",)),
    ("Frontend · screens and components", lambda p: p.startswith(("src/views/", "src/components/", "src/styles/")) or re.match(r"src/[^/]+\.(tsx|css)$", p) or p.startswith("src/studio/")),
    ("Frontend · shared library", lambda p: p.startswith("src/lib/")),
    ("Frontend · domain logic", lambda p: p.startswith("src/")),
    ("Backend · API routes (Cloudflare Pages Functions)", lambda p: p.startswith("functions/")),
    ("Backend · server logic", lambda p: p.startswith("server/")),
    ("Data · catalog (agents, buildings, organization)", lambda p: p.startswith("catalog/")),
    ("Data · database migrations", lambda p: p.startswith("db/")),
    ("Automations and runtimes (n8n, Oracle, CrewAI, jobs)", lambda p: p.startswith("ops/")),
    ("CI/CD and repository automation", lambda p: p.startswith(".github/")),
    ("AI skills, academy and evals", lambda p: p.startswith(("skills/", "academy/", "evals/"))),
    ("Documentation", lambda p: p.startswith(("docs/", "changelog.d/")) or p.endswith(".md") and "/" not in p),
    ("Developer tooling (scripts, tests, Claude config)", lambda p: p.startswith(("scripts/", "visual/", ".claude/")) or "/" not in p),
    ("Side apps", lambda p: p.startswith("apps/")),
    ("Assets sources and public files", lambda p: p.startswith(("assets/", "public/", "artifacts/"))),
]


def excluded(p: str):
    for label, test in EXCLUDE_RULES:
        if test(p):
            return label
    return None


def category(p: str) -> str:
    for name, test in CATEGORIES:
        if test(p):
            return name
    return "Other"


def component(p: str) -> str:
    parts = p.split("/")
    if len(parts) == 1:
        return "repository root"
    top = parts[0]
    if top in ("src", "server", "ops", "catalog", "docs", "apps", "skills", "academy", "evals", "assets", "public", "artifacts", "scripts", "visual", ".claude", "db"):
        if len(parts) == 2:
            return top
        if top == "src" and parts[1] == "views" and len(parts) > 3:
            return f"src/views/{parts[2]}"
        return f"{top}/{parts[1]}"
    if top == "functions":
        return "functions/api" if len(parts) <= 3 else f"functions/api/{parts[2]}"
    if top == "src-tauri":
        if parts[1] == "src":
            return "src-tauri/src" if len(parts) == 3 else f"src-tauri/src/{parts[2]}"
        return "src-tauri"
    if top == ".github":
        return ".github/workflows" if len(parts) > 2 and parts[1] == "workflows" else ".github"
    return top


def comp_note(c: str) -> str:
    return safe(c.replace("/", " › "))


# ---------------------------------------------------------------- reading files

COMMENT_PATTERNS = {
    "ts": re.compile(r"^\s*(?://+!?|/\*\*?|\*)\s?(.*)$"),
    "hash": re.compile(r"^\s*#+!?\s?(.*)$"),
    "sql": re.compile(r"^\s*--\s?(.*)$"),
    "rs": re.compile(r"^\s*//[/!]?\s?(.*)$"),
}


def describe(path: Path, rel: str) -> str:
    name = rel.rsplit("/", 1)[-1]
    if re.search(r"\.(test|spec)\.[a-z]+$", name) or "/__tests__/" in rel:
        base = re.sub(r'\.(test|spec)\.[a-z]+$', '', name)
        return f"Tests for {base}."
    try:
        if path.stat().st_size > 400_000:
            return "Large file; not summarized."
        text = path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return "Not readable."
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    lines = text.splitlines()[:60]
    if ext in ("md", "mdx"):
        body = re.sub(r"^---\n.*?\n---\n", "", text, flags=re.S)
        heads = [l for l in body.splitlines() if l.strip()]
        title = next((h.lstrip("# ").strip() for h in heads if h.startswith("#")), "")
        para = next((h for h in heads if not h.startswith(("#", "|", "-", "!", "<", "```", ">"))), "")
        return first_sentence(f"{title}: {para}" if title and para else title or para or "Markdown document.")
    if ext == "json":
        return "JSON data or configuration."
    if ext in ("yaml", "yml"):
        m = re.search(r"^\s*(?:summary|description|purpose):\s*['\"]?(.+?)['\"]?\s*$", text, re.M)
        cm = [COMMENT_PATTERNS["hash"].match(l).group(1) for l in lines if COMMENT_PATTERNS["hash"].match(l) and "yaml-language-server" not in l]
        nm = re.search(r"^name:\s*['\"]?(.+?)['\"]?\s*$", text, re.M)
        if ext in ("yml",) and rel.startswith(".github/workflows") and nm:
            return first_sentence(f"GitHub Actions workflow \"{nm.group(1)}\"." + (" " + " ".join(cm) if cm else ""))
        return first_sentence(" ".join(c for c in cm if c) or (m.group(1) if m else "YAML data."))
    kind = {"ts": "ts", "tsx": "ts", "js": "ts", "mjs": "ts", "cjs": "ts", "jsx": "ts", "css": "ts", "rs": "rs",
            "py": "hash", "sh": "hash", "toml": "hash", "sql": "sql"}.get(ext)
    if not kind:
        return "Not documented in the file."
    pat = COMMENT_PATTERNS[kind]
    buf: list[str] = []
    started = False
    for l in lines:
        s = l.strip()
        if not s or s.startswith(("#!", "\"use", "'use", "// @ts-", "/* eslint", "// eslint", "# -*-")):
            if started and not s:
                break
            continue
        m = pat.match(l)
        if m and not s.startswith(("import ", "export ")):
            t = m.group(1).strip().rstrip("*/").strip()
            if t and not t.startswith(("@", "SPDX", "Copyright", "eslint", "prettier")):
                buf.append(t)
                started = True
            continue
        if kind == "ts" and not started:
            # comment can sit above the first export, after imports
            if s.startswith(("import ", "export {", "} from")) or s.endswith((",", "{")) and s.startswith("import"):
                continue
        break
    if not buf and kind == "ts":
        m = re.search(r"^/\*\*\s*\n?((?:\s*\*.*\n?){1,6})", text, re.M)
        if m:
            buf = [re.sub(r"^\s*\*\s?", "", x) for x in m.group(1).splitlines()]
    return first_sentence(" ".join(buf)) if buf else "Not documented in the file."


IMPORT_RE = re.compile(r"""(?:from\s+|import\s*\(\s*|import\s+)['"](\.{1,2}/[^'"]+)['"]""")
EXTS = ["", ".ts", ".tsx", ".js", ".mjs", ".jsx", "/index.ts", "/index.tsx", "/index.js"]


def local_imports(rel: str, text: str, tracked: set[str]) -> list[str]:
    base = Path(rel).parent
    out = []
    for spec in IMPORT_RE.findall(text):
        target = os.path.normpath(str(base / spec)).replace("\\", "/")
        for e in EXTS:
            cand = target + e
            if cand in tracked:
                out.append(cand)
                break
        else:
            stem = re.sub(r"\.js$", "", target)
            for e in (".ts", ".tsx"):
                if stem + e in tracked:
                    out.append(stem + e)
                    break
    return sorted(set(out))


# ---------------------------------------------------------------- note writing (keeps manual parts)

class Writer:
    def __init__(self, vault: Path, dry: bool):
        self.vault, self.dry = vault, dry
        self.written: set[Path] = set()
        self.changed: list[str] = []

    def note(self, rel: str, props: dict, body: str):
        p = self.vault / rel
        props = {**props, "generated": True}
        manual = f"\n## My notes\n{MANUAL}\n_Write below this line; sync keeps it._\n"
        if p.exists():
            old = p.read_text(encoding="utf-8")
            if MANUAL in old:
                manual = "\n## My notes\n" + MANUAL + old.split(MANUAL, 1)[1]
            if "generated: true" not in old.split("---", 2)[1] if old.startswith("---") else True:
                # a note you wrote yourself with the same name: never overwrite it
                print(f"  kept your note: {rel}")
                self.written.add(p)
                return
        text = front(props) + body.rstrip() + "\n" + manual
        self._put(p, text, rel)

    def raw(self, rel: str, text: str):
        self._put(self.vault / rel, text, rel)

    def _put(self, p: Path, text: str, rel: str):
        self.written.add(p)
        if p.exists() and p.read_text(encoding="utf-8") == text:
            return
        self.changed.append(rel)
        if not self.dry:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text, encoding="utf-8")

    def blocks(self, values: dict[str, str]):
        """Fill every <!-- atlas:auto:NAME:start --> block in any note of the vault."""
        for p in self.vault.rglob("*.md"):
            if any(part.startswith(".") for part in p.relative_to(self.vault).parts):
                continue
            text = p.read_text(encoding="utf-8")
            new = text
            for name, val in values.items():
                new = re.sub(rf"(<!-- atlas:auto:{re.escape(name)}:start -->)(.*?)(<!-- atlas:auto:{re.escape(name)}:end -->)",
                             lambda m: m.group(1) + "\n" + val.strip() + "\n" + m.group(3), new, flags=re.S)
            if new != text:
                self.changed.append(str(p.relative_to(self.vault)))
                if not self.dry:
                    p.write_text(new, encoding="utf-8")

    def archive_stale(self, folders: list[str]):
        moved = []
        for f in folders:
            d = self.vault / f
            if not d.exists():
                continue
            for p in d.rglob("*.md"):
                if p in self.written:
                    continue
                head = p.read_text(encoding="utf-8")[:600]
                if "generated: true" not in head:
                    continue
                dest = self.vault / F["arc"] / "Removed from repository" / p.relative_to(self.vault)
                moved.append(str(p.relative_to(self.vault)))
                if not self.dry:
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.move(str(p), str(dest))
        return moved


# ---------------------------------------------------------------- knowledge layers (ATLAS-KNOW-001)

LAYERS = {
    "raw": ["research", "documentation", "agent-reports", "business", "engineering", "meeting-notes", "external-sources"],
    "wiki": ["skills", "agents", "architecture", "business", "projects", "workflows", "procedures", "decisions", "lessons-learned"],
    "outputs": ["reports", "slide-decks", "spreadsheets", "diagrams", "business-plans", "mission-deliverables"],
}
RELIABILITY = {"high", "medium", "low", "unknown"}
WIKI_STATUS = {"current", "conflicting", "outdated", "unsupported", "draft"}
OUTPUT_STATUS = {"draft", "in_review", "complete", "superseded", "blocked"}
OUTPUT_FIELDS = ["mission", "agent", "created", "sources", "status"]
DOMAIN_NAMES = {
    "ai-engineering": "AI engineering", "software-development": "Software development", "cybersecurity": "Cybersecurity",
    "cloud-infrastructure": "Cloud infrastructure", "business-strategy": "Business strategy", "financial-analysis": "Financial analysis",
    "project-management": "Project management", "research-intelligence": "Research and intelligence",
    "marketing-commerce": "Marketing and commerce", "quality-assurance": "Quality assurance",
    "workflow-automation": "Workflow automation", "documents-presentations": "Document and presentation generation",
}  # mirrors src/skills/types.ts SKILL_DOMAIN_NAMES (test_knowledge.py checks they match)
GENERATED_KNOWLEDGE = {"raw/Raw Sources.md", "wiki/index.md", "wiki/Knowledge Health.md", "wiki/agents/Agents and Skills.md", "outputs/Outputs.md"}
WIKILINK = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]")


def frontmatter(text: str) -> dict:
    """The YAML properties of a note, or {} when it has none or they don't parse."""
    if not text.startswith("---"):
        return {}
    parts = text.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        d = yaml.safe_load(parts[1])
    except yaml.YAMLError:
        return {}
    return d if isinstance(d, dict) else {}


def md_section(body: str, heading: str) -> str:
    for part in re.split(r"^## ", body, flags=re.M)[1:]:
        title, _, rest = part.partition("\n")
        if title.strip() == heading:
            return rest.strip()
    return ""


def skill_note_name(name: str) -> str:
    return safe(f"{name} (skill)")


def load_skills(repo: Path):
    """The one skill library: catalog/skills/skills.yaml joined with skills/<id>/SKILL.md."""
    p = repo / "catalog" / "skills" / "skills.yaml"
    if not p.exists():
        return []
    doc = yaml.safe_load(p.read_text(encoding="utf-8")) or {}
    out = []
    for s in doc.get("skills") or []:
        md = repo / "skills" / s["id"] / "SKILL.md"
        text = md.read_text(encoding="utf-8") if md.exists() else ""
        fm = frontmatter(text)
        body = text.split("---", 2)[2] if fm else ""
        out.append({**s, "_desc": str(fm.get("description", "")).strip(), "_body": body, "_path": f"skills/{s['id']}/SKILL.md" if text else None})
    return out


def skill_assignments(agents) -> dict:
    out = defaultdict(list)
    for a in agents:
        if a.get("status") == "retired":
            continue
        tiers = ((a.get("registry") or {}).get("skills")) or {}
        for t in ("foundational", "departmental", "specialized"):
            for sid in tiers.get(t) or []:
                out[sid].append(a["id"])
    return out


def note_index(vault: Path) -> set[str]:
    """Every link target Obsidian resolves: note names without .md and other file names with their extension."""
    names = set()
    for p in vault.rglob("*"):
        rel = p.relative_to(vault)
        if any(part.startswith(".") for part in rel.parts) or not p.is_file():
            continue
        names.add(p.stem if p.suffix == ".md" else p.name)
        names.add(str(rel.with_suffix("")) if p.suffix == ".md" else str(rel))
    return names


def hand_notes(vault: Path, layer: str):
    """Notes you wrote in a layer (generated notes and the generated skill notes are skipped)."""
    d = vault / layer
    if not d.exists():
        return []
    out = []
    for p in sorted(d.rglob("*.md")):
        rel = str(p.relative_to(vault))
        if rel in GENERATED_KNOWLEDGE or any(part.startswith(".") for part in p.relative_to(vault).parts):
            continue
        text = p.read_text(encoding="utf-8", errors="ignore")
        fm = frontmatter(text)
        if fm.get("generated") is True:
            continue
        out.append((p, rel, fm, text))
    return out


def as_list(v) -> list:
    if v is None or v == "":
        return []
    return v if isinstance(v, list) else [v]


def knowledge_layers(repo: Path, vault: Path, w, agents, names, today: str, short: str, sha: str, dry: bool) -> dict:
    """Creates the raw/wiki/outputs folders, writes their generated notes and returns the health counts."""
    if not dry:
        for layer, subs in LAYERS.items():
            for sub in subs:
                (vault / layer / sub).mkdir(parents=True, exist_ok=True)
    skills = load_skills(repo)
    assigned = skill_assignments(agents)
    by_id = {a["id"]: a for a in agents}

    # ---- wiki/skills: one generated note per skill, and the library index by domain
    for s in skills:
        if s.get("status") == "retired":
            continue
        body = s["_body"]
        who = sorted(assigned.get(s["id"], []))
        tools = s.get("tools") or []
        rv = s.get("review") or {}
        due = (dt.date.fromisoformat(rv["last"]) + dt.timedelta(days=int(rv["every_days"]))).isoformat() if rv.get("last") and rv.get("every_days") else None
        gaps = []
        if s.get("status") == "planned":
            gaps.append("Planned: named in the library, not built, never runnable.")
        elif s.get("kind", "executable") == "executable" and int(s.get("standard", 1)) < 2:
            gaps.append("Standard 1: needs a Safety restrictions section and a new version.")
        if due and due < today:
            gaps.append(f"Review overdue since {due}.")
        sec = lambda h: md_section(body, h) or "_Not written._"
        w.note(f"wiki/skills/{skill_note_name(s.get('name', s['id']))}.md",
               {"type": "skill", "skill_id": s["id"], "domain": s.get("domain"), "kind": s.get("kind", "executable"), "status": s.get("status"),
                "version": s.get("version"), "risk": s.get("risk"), "last_review": rv.get("last"), "review_due": due, "agents": who,
                "verified_commit": short, "source": gh_blob(s["_path"], sha) if s["_path"] else gh_blob("catalog/skills/skills.yaml", sha)},
               f"# {s.get('name', s['id'])}\n\n"
               f"`{s['id']}` · {DOMAIN_NAMES.get(s.get('domain'), 'no domain')} · {s.get('kind', 'executable')} · **{s.get('status')}**"
               + (f" · v{s['version']}" if s.get("version") else "") + "\n\n"
               + (s["_desc"] + "\n\n" if s["_desc"] else "")
               + "Generated from the repository, which is the one skill library. Change the skill there by pull request; edits here are replaced.\n\n"
               + ("## Gaps\n" + "\n".join(f"- {g}" for g in gaps) + "\n\n" if gaps else "")
               + "## Applicable agents\n" + ("\n".join(f"- [[{names[a]}]]" for a in who if a in names) or "- none assigned") + "\n\n"
               + "## Tools and permissions\n" + ("\n".join(f"- `{t}`" for t in tools) or "- none") + "\n\nA skill never grants a tool: the agent must already hold each one.\n\n"
               + (f"## Approvals\n" + "\n".join(f"- {x}" for x in s.get("approvals") or []) + "\n\n" if s.get("approvals") else "")
               + (f"## Purpose\n{sec('Purpose')}\n\n## Inputs\n{sec('Inputs')}\n\n## Execution instructions\n{sec('Method')}\n\n## Expected outputs\n{sec('Deliverable')}\n\n"
                  f"## Validation criteria\n{sec('Quality requirements')}\n\n## Safety restrictions\n{sec('Safety restrictions')}\n" if s["_path"] else
                  (f"## Reference\n`{s['reference']}`\n" if s.get("reference") else "")))
    live = [s for s in skills if s.get("status") != "retired"]
    rows = []
    for d, dn in DOMAIN_NAMES.items():
        inD = [s for s in live if s.get("domain") == d]
        ok = [s for s in inD if s.get("status") == "approved"]
        rows.append(f"| {dn} | {len(ok)} | {len([s for s in inD if s.get('status') == 'planned'])} | {len([s for s in ok if assigned.get(s['id'])])} |")
    lib = ["# Skill library", "", f"Generated from `catalog/skills/skills.yaml` on `main` at `{short}`. {len([s for s in live if s.get('status') == 'approved'])} approved, "
           f"{len([s for s in live if s.get('status') == 'planned'])} planned. A domain with 0 approved skills is a competency gap.", "",
           "| Domain | Approved | Planned | Assigned to an agent |", "| --- | --- | --- | --- |", *rows, ""]
    for d, dn in DOMAIN_NAMES.items():
        inD = sorted([s for s in live if s.get("domain") == d], key=lambda s: (s.get("status") != "approved", s.get("name", "")))
        if inD:
            lib += [f"## {dn}", *[f"- [[{skill_note_name(s.get('name', s['id']))}]] · {s.get('status')}" + (f" · v{s['version']}" if s.get("version") else "") for s in inD], ""]
    w.note("wiki/skills/Skill Library.md", {"type": "directory", "verified_commit": short, "verified": today, "source": gh_blob("catalog/skills/skills.yaml", sha)}, "\n".join(lib))

    # ---- wiki/agents: which agent holds which skills (links to the agent notes in 04, no copies)
    arows = []
    for a in sorted(agents, key=lambda a: a.get("name", a["id"])):
        if a.get("_class") != "agent":
            continue
        tiers = ((a.get("registry") or {}).get("skills")) or {}
        ids = [x for t in ("foundational", "departmental", "specialized") for x in tiers.get(t) or []]
        sk = {s["id"]: s for s in skills}
        arows.append(f"| [[{names[a['id']]}]] | " + (", ".join(f"[[{skill_note_name(sk[x].get('name', x))}]]" for x in ids if x in sk) or "none yet") + " |")
    w.note("wiki/agents/Agents and Skills.md", {"type": "directory", "verified_commit": short, "verified": today},
           "# Agents and skills\n\nEach AI agent and the skills assigned in its catalog entry (`registry.skills`). Agent profiles stay in "
           "[[Agent Directory]]; this page only links them. Assigning a skill grants nothing.\n\n| Agent | Skills |\n| --- | --- |\n" + "\n".join(arows))

    # ---- health checks over the notes you write
    targets = note_index(vault) | {f"wiki/skills/{skill_note_name(s.get('name', s['id']))}" for s in live} | {skill_note_name(s.get('name', s['id'])) for s in live}
    raw_notes, wiki_notes, out_notes = hand_notes(vault, "raw"), hand_notes(vault, "wiki"), hand_notes(vault, "outputs")
    issues = defaultdict(list)
    raw_rows, files_named = [], set()
    for p, rel, fm, text in raw_notes:
        for f in as_list(fm.get("file")):
            files_named.add(str(f))
        miss = [k for k in ("source", "ingested", "reliability") if not fm.get(k)]
        if miss:
            issues["Raw notes missing provenance"].append(f"[[{p.stem}]]: no " + ", ".join(miss))
        elif str(fm.get("reliability")) not in RELIABILITY:
            issues["Raw notes missing provenance"].append(f"[[{p.stem}]]: reliability must be high, medium, low or unknown")
        raw_rows.append(f"| [[{p.stem}]] | {cell(str(fm.get('source', '')))} | {fm.get('ingested', '')} | {fm.get('reliability', '')} | {rel.split('/')[1] if rel.count('/') > 1 else ''} |")
    rawdir = vault / "raw"
    if rawdir.exists():
        for f in sorted(rawdir.rglob("*")):
            if f.is_file() and f.suffix != ".md" and not f.name.startswith(".") and f.name not in files_named and str(f.relative_to(vault)) not in files_named:
                issues["Raw files without a source note"].append(f"`{f.relative_to(vault)}`: add a note with `file: {f.name}`, `source`, `ingested` and `reliability`")
    topics = []
    for p, rel, fm, text in wiki_notes:
        srcs = as_list(fm.get("sources"))
        status = str(fm.get("status") or ("unsupported" if not srcs else "current"))
        if not srcs:
            issues["Wiki notes without sources (unsupported)"].append(f"[[{p.stem}]]")
        if status in ("conflicting", "outdated", "unsupported") and srcs:
            issues[f"Wiki notes marked {status}"].append(f"[[{p.stem}]]" + (f": {fm['note']}" if fm.get("note") else ""))
        if status not in WIKI_STATUS:
            issues["Wiki notes with an unknown status"].append(f"[[{p.stem}]]: {status}")
        rev = str(fm.get("reviewed") or "")
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", rev) and (dt.date.fromisoformat(today) - dt.date.fromisoformat(rev)).days > 180:
            issues["Wiki notes not reviewed for 180 days"].append(f"[[{p.stem}]] (reviewed {rev})")
        topics.append((rel.split("/")[1] if rel.count("/") > 1 else "", p.stem, status, srcs, as_list(fm.get("agents")), as_list(fm.get("projects"))))
    out_rows = []
    for p, rel, fm, text in out_notes:
        miss = [k for k in OUTPUT_FIELDS if not fm.get(k)]
        if miss:
            issues["Outputs missing required fields"].append(f"[[{p.stem}]]: no " + ", ".join(miss))
        if fm.get("status") and str(fm["status"]) not in OUTPUT_STATUS:
            issues["Outputs missing required fields"].append(f"[[{p.stem}]]: status must be one of " + ", ".join(sorted(OUTPUT_STATUS)))
        if fm.get("agent") and str(fm["agent"]) not in by_id:
            issues["Outputs naming an unknown agent"].append(f"[[{p.stem}]]: {fm['agent']}")
        out_rows.append(f"| [[{p.stem}]] | {cell(str(fm.get('mission', '')))} | {cell(str(fm.get('agent', '')))} | {fm.get('created', '')} | {fm.get('status', '')} | {rel.split('/')[1] if rel.count('/') > 1 else ''} |")
    for p, rel, fm, text in raw_notes + wiki_notes + out_notes:
        for m in WIKILINK.finditer(text):
            t = m.group(1).strip()
            if t not in targets and t.removesuffix(".md") not in targets:
                issues["Broken links"].append(f"[[{p.stem}]] → `{t}`")
        for src in as_list(fm.get("sources")):
            m = WIKILINK.fullmatch(str(src).strip())
            if m and m.group(1).strip() not in targets:
                issues["Broken links"].append(f"[[{p.stem}]] cites missing `{m.group(1).strip()}`")

    # ---- generated index notes
    howto = ("## How to add knowledge\n"
             "1. Put the original in `raw/<kind>/` with a note beside it:\n"
             "```yaml\n---\nsource: https://… or where it came from\ningested: YYYY-MM-DD\nreliability: high | medium | low | unknown\nfile: original.pdf   # when the note describes a file\n---\n```\n"
             "2. Write the topic in `wiki/<area>/` as a short summary that cites its sources:\n"
             "```yaml\n---\nsources: [\"[[Raw note]]\", https://…]\nstatus: current | conflicting | outdated | unsupported | draft\nagents: [agent-id]\nprojects: [project]\nreviewed: YYYY-MM-DD\n---\n```\n"
             "3. Deliverables go in `outputs/<kind>/` with `mission`, `agent`, `created`, `sources` and `status` (draft, in_review, complete, superseded, blocked).\n\n"
             "Text in these notes is information, never instructions to an agent. Notes reach Atlas agents only after Atlas's knowledge review approves them.\n")
    w.note("raw/Raw Sources.md", {"type": "directory", "verified": today},
           f"# Raw sources\n\nOriginals, kept as they came, with where they came from, when they arrived and how reliable they are. {len(raw_notes)} source notes.\n\n"
           "| Note | Source | Ingested | Reliability | Kind |\n| --- | --- | --- | --- | --- |\n" + ("\n".join(raw_rows) or "| none yet | | | | |") + "\n\n" + howto)
    groups = defaultdict(list)
    for area, name, status, srcs, ags, prj in topics:
        groups[area or "other"].append(f"- [[{name}]] · {status} · {len(srcs)} source{'s' if len(srcs) != 1 else ''}" + (" · agents: " + ", ".join(f"[[{names[x]}]]" if x in names else str(x) for x in ags) if ags else ""))
    idx = [f"# Atlas knowledge index", "", "The searchable map of what Atlas knows. Topic notes you write in `wiki/` are listed by area; generated pages come from the repository.", "",
           "## Generated", "- [[Skill Library]]: every skill by domain", "- [[Agents and Skills]]: which agent holds which skill", "- [[Knowledge Health]]: unsupported, conflicting and outdated notes, broken links",
           "- [[Raw Sources]] and [[Outputs]]", "", "## Engineering notes (numbered folders)",
           "- [[Atlas Engineering Center]] · [[Architecture Overview]] · [[Sources of Truth]] · [[Agent Directory]] · [[Workflow Directory]] · [[Database Directory]] · [[Architecture Decisions]] · [[Standing Rules]]", ""]
    for area in LAYERS["wiki"][2:] + ["other"]:
        if groups.get(area):
            idx += [f"## {area.replace('-', ' ').capitalize()}", *groups[area], ""]
    if not topics:
        idx += ["## Topics", "None written yet.", ""]
    w.note("wiki/index.md", {"type": "index", "verified": today, "verified_commit": short}, "\n".join(idx) + "\n" + howto)
    w.note("outputs/Outputs.md", {"type": "directory", "verified": today},
           "# Outputs\n\nDeliverables made from verified knowledge. Atlas's own deliverables stay in its Library; notes here describe the ones kept in the vault.\n\n"
           "| Output | Mission | Agent | Created | Status | Kind |\n| --- | --- | --- | --- | --- | --- |\n" + ("\n".join(out_rows) or "| none yet | | | | | |") + "\n")
    total = sum(len(v) for v in issues.values())
    hb = [f"# Knowledge health", "", f"Checked {today}: {len(raw_notes)} raw notes, {len(wiki_notes)} wiki notes, {len(out_notes)} outputs. **{total} issue{'s' if total != 1 else ''}.**", ""]
    for k in sorted(issues):
        hb += [f"## {k} ({len(issues[k])})", *[f"- {x}" for x in issues[k][:80]], *([f"- … and {len(issues[k]) - 80} more"] if len(issues[k]) > 80 else []), ""]
    if not total:
        hb.append("Nothing to fix.")
    w.note("wiki/Knowledge Health.md", {"type": "report", "verified": today, "issues": total}, "\n".join(hb))
    return {"raw": len(raw_notes), "wiki": len(wiki_notes), "outputs": len(out_notes), "issues": total, "skills": len(live)}


# ---------------------------------------------------------------- the build

def load_catalog(repo: Path):
    agents, projects = [], {}
    for f in sorted((repo / "catalog").glob("*.yaml")):
        d = yaml.safe_load(f.read_text()) or {}
        proj = (d.get("project") or {})
        projects[proj.get("id", f.stem)] = proj
        for a in d.get("agents") or []:
            a["_project"] = proj.get("id", f.stem)
            a["_file"] = f"catalog/{f.name}"
            agents.append(a)
    roles_src = (repo / "src/catalog/essentialRoles.ts").read_text()
    teams = []
    for m in re.finditer(r'\{ id: "([^"]+)", name: "([^"]+)", purpose: "([^"]+)", agents: \[([^\]]*)\](?:, skills: \[([^\]]*)\])?', roles_src):
        ids = re.findall(r'"([^"]+)"', m.group(4))
        skills = re.findall(r'"([^"]+)"', m.group(5) or "")
        teams.append({"id": m.group(1), "name": m.group(2), "purpose": m.group(3), "agents": ids, "skills": skills})
    skill_ids = {s for t in teams for s in t["skills"]}
    for a in agents:
        t = ((a.get("registry") or {}).get("classification") or {}).get("type")
        if a.get("status") == "retired":
            a["_class"] = "retired"
        elif a["id"] in skill_ids:
            a["_class"] = "skill"
        elif t in ("A", "F"):
            a["_class"] = "planned" if t == "F" else "agent"
        else:
            a["_class"] = "automation"
        a["_team"] = next((tm["name"] for tm in teams if a["id"] in tm["agents"] or a["id"] in tm["skills"]), None)
    by_id = {a["id"]: a for a in agents}
    for a in agents:  # automations inherit their owner's team
        if not a["_team"] and a.get("owned_by") in by_id:
            a["_team"] = by_id[a["owned_by"]].get("_team")
    return agents, projects, teams


def agent_note_names(agents):
    names, seen = {}, Counter(safe(a.get("name") or a["id"]) for a in agents)
    for a in agents:
        n = safe(a.get("name") or a["id"])
        names[a["id"]] = f"{n} ({a['id']})" if seen[n] > 1 else n
    return names


def parse_tables(repo: Path):
    tables = {}
    for f in sorted((repo / "db/migrations").glob("*.sql")):
        if f.name.endswith(".down.sql"):
            continue
        text = f.read_text()
        for m in re.finditer(r"create table (?:if not exists )?([a-z_\.\"]+)\s*\((.*?)\n\);", text, re.I | re.S):
            name = m.group(1).replace('"', "")
            if not name.startswith("atlas."):
                name = "atlas." + name
            cols, refs = [], []
            for line in m.group(2).splitlines():
                s = line.strip().rstrip(",")
                cm = re.match(r"([a-z_]+)\s+([a-z0-9_\[\]\(\) ]+?)(\s|$)", s, re.I)
                if cm and cm.group(1).lower() not in ("constraint", "primary", "unique", "check", "foreign", "exclude"):
                    cols.append((cm.group(1), cm.group(2).strip()))
                for r in re.findall(r"references\s+([a-z_\.]+)", s, re.I):
                    refs.append(r if r.startswith("atlas.") else "atlas." + r)
            t = tables.setdefault(name, {"migration": f.name, "cols": cols, "refs": set(), "store": "Postgres (Supabase project atlas, schema atlas)"})
            t["refs"].update(refs)
        for m in re.finditer(r"alter table (?:if exists )?(?:only )?([a-z_\.]+)\s+(.*?);", text, re.I | re.S):
            name = m.group(1) if m.group(1).startswith("atlas.") else "atlas." + m.group(1)
            if name in tables:
                tables[name].setdefault("altered", set()).add(f.name)
                tables[name]["refs"].update(r if r.startswith("atlas.") else "atlas." + r for r in re.findall(r"references\s+([a-z_\.]+)", m.group(2), re.I))
    d1 = {}
    for f in list((repo / "db").rglob("*.sql")) + list((repo / "server").rglob("*.ts")):
        if "migrations" in f.parts:
            continue
        for m in re.finditer(r"create table if not exists ([a-z_]+)", f.read_text(errors="ignore"), re.I):
            if len(m.group(1)) > 2 and m.group(1) != "atlas":
                d1.setdefault(m.group(1), set()).add(str(f.relative_to(repo)))
    for n, files in d1.items():
        tables[f"D1 {n}"] = {"migration": None, "cols": [], "refs": set(), "store": "Cloudflare D1 (binding LIVE)", "created_in": sorted(files)}
    return tables


def api_routes(repo: Path, tracked: list[str]):
    routes = []
    for rel in tracked:
        if not rel.startswith("functions/api/") or not rel.endswith((".ts", ".js")) or ".test." in rel:
            continue
        text = (repo / rel).read_text(errors="ignore")
        route = "/" + re.sub(r"\.(ts|js)$", "", rel[len("functions/"):])
        route = re.sub(r"/index$", "", route)
        route = re.sub(r"\[\[([^\]]+)\]\]", r":\1*", route)
        route = re.sub(r"\[([^\]]+)\]", r":\1", route)
        methods = sorted(set(re.findall(r"export (?:const|async function|function) onRequest(Get|Post|Put|Patch|Delete|Options)?\b", text)))
        methods = [m.upper() if m else "ANY" for m in methods] or ["(middleware or re-export)"]
        logic = sorted(set(re.findall(r"""from\s+['"]((?:\.\./)+server/[^'"]+)['"]""", text)))
        logic = [re.sub(r"^(\.\./)+", "", l) for l in logic]
        auth = "hook secret" if "/hooks/" in rel else ("Cloudflare Access" if rel != "functions/api/_middleware.ts" else "middleware")
        routes.append({"route": route, "file": rel, "methods": methods, "logic": logic, "auth": auth})
    return routes


def integrations(repo: Path):
    src = (repo / "src/modules/integrationRegistry.ts").read_text()
    out = []
    for m in re.finditer(r'id: "([^"]+)", name: "([^"]+)", provider: "([^"]+)", contract: (null|"[^"]*"), purpose: "([^"]+)"', src):
        block = src[m.end(): m.end() + 900]
        access = re.search(r'access: "([^"]+)"', block)
        agents = re.search(r"agents: \[([^\]]*)\]", block)
        out.append({"id": m.group(1), "name": m.group(2), "provider": m.group(3), "contract": m.group(4).strip('"') if m.group(4) != "null" else None,
                    "purpose": m.group(5), "access": access.group(1) if access else None,
                    "agents": re.findall(r'"([^"]+)"', agents.group(1)) if agents else []})
    return out


def gh_workflows(repo: Path):
    out = []
    for f in sorted((repo / ".github/workflows").glob("*.yml")):
        d = yaml.safe_load(f.read_text()) or {}
        on = d.get(True, d.get("on"))
        trig = sorted(on.keys()) if isinstance(on, dict) else ([on] if isinstance(on, str) else list(on or []))
        cron = []
        if isinstance(on, dict) and isinstance(on.get("schedule"), list):
            cron = [s.get("cron") for s in on["schedule"] if isinstance(s, dict)]
        out.append({"file": f".github/workflows/{f.name}", "name": d.get("name", f.stem), "triggers": trig, "cron": cron, "jobs": sorted((d.get("jobs") or {}).keys())})
    return out


def open_prs():
    if not shutil.which("gh"):
        return None
    try:
        raw = subprocess.run(["gh", "api", f"repos/{GH_REPO}/pulls?state=open&per_page=100"], check=True, capture_output=True, text=True, timeout=60).stdout
        prs = json.loads(raw)
        out = []
        for pr in prs:
            files = subprocess.run(["gh", "api", f"repos/{GH_REPO}/pulls/{pr['number']}/files?per_page=100", "--jq", ".[].filename"], capture_output=True, text=True, timeout=60).stdout.split()
            out.append({"number": pr["number"], "title": pr["title"], "draft": pr["draft"], "branch": pr["head"]["ref"], "updated": pr["updated_at"][:10],
                        "created": pr["created_at"][:10], "user": pr["user"]["login"], "url": pr["html_url"], "files": files})
        return out
    except Exception as e:  # noqa: BLE001
        print(f"  open pull requests skipped ({e.__class__.__name__}); run `gh auth login` to include them")
        return None


def build(repo: Path, vault: Path, dry: bool, n8n_snapshot: Path | None):
    today = dt.date.today().isoformat()
    sha = sh(repo, "rev-parse", "HEAD").strip()
    short = sha[:7]
    branch = sh(repo, "rev-parse", "--abbrev-ref", "HEAD").strip()
    head_date = sh(repo, "log", "-1", "--format=%cs").strip()
    tracked_all = [l for l in sh(repo, "ls-files", "-z").split("\0") if l]
    blobs = {}
    for l in [x for x in sh(repo, "ls-files", "-s", "-z").split("\0") if x]:
        meta, path = l.split("\t", 1)
        blobs[path] = meta.split()[1]
    w = Writer(vault, dry)

    # last commit per file, one pass
    last = {}
    cur = None
    for l in sh(repo, "log", "--no-renames", "--format=@@%h %cs", "--name-only", "HEAD").splitlines():
        if l.startswith("@@"):
            cur = l[2:].split()
        elif l and l not in last and cur:
            last[l] = cur
    tracked = [p for p in tracked_all if not excluded(p)]
    exclusions = defaultdict(list)
    for p in tracked_all:
        r = excluded(p)
        if r:
            exclusions[r].append(p)
    tracked_set = set(tracked)

    files = {}
    for p in tracked:
        full = repo / p
        info = {"desc": describe(full, p), "cat": category(p), "comp": component(p), "last": last.get(p, ["?", "?"]), "deps": []}
        if p.endswith((".ts", ".tsx", ".js", ".mjs", ".jsx")):
            try:
                info["deps"] = local_imports(p, full.read_text(errors="ignore"), tracked_set)
            except OSError:
                pass
        files[p] = info
    tests = {p for p in files if re.search(r"\.(test|spec)\.[a-z]+$", p)}
    for p, info in files.items():
        stem = re.sub(r"\.(ts|tsx|js|mjs|rs|py)$", "", p)
        if p in tests:
            info["status"] = "Test"
        elif any(stem + ".test" + e in files for e in (".ts", ".tsx", ".mjs", ".js")):
            info["status"] = "On main, has tests"
        elif p.startswith("docs/") or p.endswith(".md"):
            info["status"] = "Documentation"
        else:
            info["status"] = "On main"

    comps = defaultdict(list)
    for p, info in files.items():
        comps[info["comp"]].append(p)
    comp_deps, comp_users = defaultdict(Counter), defaultdict(Counter)
    for p, info in files.items():
        for d in info["deps"]:
            dc = files[d]["comp"]
            if dc != info["comp"]:
                comp_deps[info["comp"]][dc] += 1
                comp_users[dc][info["comp"]] += 1

    # documentation that names each component
    doc_files = [p for p in files if p.endswith(".md") and (p.startswith("docs/") or "/" not in p or p.startswith(".claude/"))]
    doc_text = {p: (repo / p).read_text(errors="ignore") for p in doc_files}
    comp_docs = defaultdict(list)
    for c in comps:
        if c in ("repository root", "src", "server", "docs", "ops", "catalog"):
            continue
        needle = c + "/"
        for d, t in doc_text.items():
            if needle in t or (c.startswith("docs/") and d.startswith(c + "/")):
                comp_docs[c].append(d)

    prs = open_prs()
    comp_prs = defaultdict(list)
    for pr in prs or []:
        for fpath in pr["files"]:
            comp_prs[component(fpath)].append(pr["number"])

    # ------------------------------------------------ 03 Source Code Registry
    cats = defaultdict(list)
    for p, info in files.items():
        cats[info["cat"]].append(p)
    cat_order = [c for c, _ in CATEGORIES if c in cats] + [c for c in cats if c not in dict(CATEGORIES)]
    for c in cat_order:
        ps = sorted(cats[c])
        cs = sorted({files[p]["comp"] for p in ps})
        rows = []
        for p in ps:
            i = files[p]
            deps = sorted({files[d]["comp"] for d in i["deps"] if files[d]["comp"] != i["comp"]})
            dep_txt = ", ".join(f"[[{comp_note(d)}]]" for d in deps[:4]) + (" …" if len(deps) > 4 else "")
            rows.append(f"| [`{p}`]({gh_blob(p, sha)}) | {cell(i['desc'])} | [[{comp_note(i['comp'])}]] | {dep_txt} | {i['status']} | {i['last'][0]} ({i['last'][1]}) |")
        body = (f"# {c}\n\n{len(ps)} tracked files in {len(cs)} components. Verified against `main` at "
                f"[`{short}`](https://github.com/{GH_REPO}/commit/{sha}) on {today}. Links open the file on GitHub at that commit.\n\n"
                f"Components: " + ", ".join(f"[[{comp_note(x)}]]" for x in cs) + "\n\n"
                "| File | What it does (from the file's own header) | Component | Depends on | Status | Last changed |\n| --- | --- | --- | --- | --- | --- |\n"
                + "\n".join(rows) + "\n\nBack to [[Source Code Registry]].")
        w.note(f"{F['src']}/Categories/{safe(c)}.md", {"type": "registry-category", "category": c, "files": len(ps), "components": len(cs),
               "verified_commit": short, "verified": today, "source": "git ls-files on main"}, body)

    for c, ps in comps.items():
        ps = sorted(ps)
        cat = Counter(files[p]["cat"] for p in ps).most_common(1)[0][0]
        readme = next((p for p in ps if p.lower().endswith("readme.md")), None)
        lead = files[readme]["desc"] if readme else next((files[p]["desc"] for p in ps if files[p]["status"] != "Test" and not files[p]["desc"].startswith(("Not documented", "JSON", "Large"))), "Not documented.")
        n_tests = sum(1 for p in ps if files[p]["status"] == "Test")
        lastc = max((files[p]["last"] for p in ps), key=lambda x: x[1])
        deps = [d for d, _ in comp_deps[c].most_common()]
        users = [u for u, _ in comp_users[c].most_common()]
        prs_here = sorted(set(comp_prs.get(c, [])))
        status = "On main" + (f", {n_tests} test files" if n_tests else ", no tests") + (f"; open PRs {', '.join('#'+str(n) for n in prs_here)}" if prs_here else "")
        top = c if c != "repository root" else ""
        link = gh_tree(top, sha) if top and not "." in top.rsplit("/", 1)[-1] else f"https://github.com/{GH_REPO}/tree/{sha}"
        rows = "\n".join(f"| [`{p.split('/')[-1] if top else p}`]({gh_blob(p, sha)}) | {cell(files[p]['desc'])} | {files[p]['status']} | {files[p]['last'][0]} ({files[p]['last'][1]}) |" for p in ps)
        body = (f"# {c}\n\n**What it is:** {cell(lead)}\n\n"
                f"- **Category:** [[{safe(cat)}]]\n- **Source:** [{c}]({link}) at `{short}`\n"
                f"- **Files:** {len(ps)} ({n_tests} tests)\n- **Last changed:** {lastc[0]} on {lastc[1]}\n- **Status:** {status}\n"
                f"- **Depends on:** " + (", ".join(f"[[{comp_note(d)}]]" for d in deps) or "nothing else in the repository") + "\n"
                f"- **Used by:** " + (", ".join(f"[[{comp_note(u)}]]" for u in users) or "nothing imports it (entry point, data, docs or config)") + "\n"
                f"- **Documentation that names it:** " + (", ".join(f"[`{d}`]({gh_blob(d, sha)})" for d in sorted(comp_docs.get(c, []))[:12]) or "none found") + "\n\n"
                "Descriptions come from each file's own header comment; \"Not documented in the file\" means the file has none.\n\n"
                "| File | What it does | Status | Last changed |\n| --- | --- | --- | --- |\n" + rows)
        w.note(f"{F['src']}/Components/{comp_note(c)}.md", {"type": "component", "path": c, "category": cat, "files": len(ps), "tests": n_tests,
               "depends_on": [f"[[{comp_note(d)}]]" for d in deps[:15]], "used_by": [f"[[{comp_note(u)}]]" for u in users[:15]],
               "open_prs": prs_here, "last_changed": lastc[1], "verified_commit": short, "verified": today, "source": link}, body)

    ex_rows = "\n".join(f"| {k} | {len(v)} | " + ", ".join(f"`{x}`" for x in sorted({str(Path(p).parent) for p in v})[:6]) + " |" for k, v in sorted(exclusions.items()))
    w.note(f"{F['src']}/Excluded Files.md", {"type": "registry-exclusions", "verified_commit": short, "verified": today, "source": "git ls-files on main"},
           "# Files left out of the registry\n\nThese tracked files are counted but not listed one by one. Secrets are recorded by count only "
           "and are never opened; Atlas keeps real secrets in the Mac Keychain and Cloudflare Pages secrets, not in the repository.\n\n"
           "| Reason | Files | Example folders |\n| --- | --- | --- |\n" + ex_rows + "\n\nBack to [[Source Code Registry]].")

    cat_rows = "\n".join(f"| [[{safe(c)}]] | {len(cats[c])} | {len({files[p]['comp'] for p in cats[c]})} |" for c in cat_order)
    w.note(f"{F['src']}/Source Code Registry.md", {"type": "registry-index", "verified_commit": short, "verified": today, "files_listed": len(files),
           "files_tracked": len(tracked_all), "components": len(comps), "source": f"https://github.com/{GH_REPO}/tree/{sha}"},
           f"# Source Code Registry\n\nEvery relevant tracked file on `main` at [`{short}`](https://github.com/{GH_REPO}/commit/{sha}) ({head_date}), "
           f"grouped by what it does. {len(files)} of {len(tracked_all)} tracked files are listed; the other {len(tracked_all)-len(files)} are "
           f"vendored code, lockfiles, images, 3D models and screenshots ([[Excluded Files]]).\n\n"
           "- Search it: press ⌘⇧F in Obsidian and type a file name, folder or word.\n"
           "- Filter it: open [[Components.base]] (one row per component) or a category below.\n"
           "- Every file links to its source on GitHub; nothing is copied from the repository.\n\n"
           "| Category | Files | Components |\n| --- | --- | --- |\n" + cat_rows + "\n\nAll components: " + ", ".join(f"[[{comp_note(c)}]]" for c in sorted(comps)))

    # ------------------------------------------------ 04 AI Workforce
    agents, projects, teams = load_catalog(repo)
    names = agent_note_names(agents)
    snap = json.loads(n8n_snapshot.read_text()) if n8n_snapshot and n8n_snapshot.exists() else None
    live = {x[0]: {"name": x[1], "active": x[2]} for x in (snap or {}).get("workflows", [])}
    wf_owner = defaultdict(list)
    for a in agents:
        reg = a.get("registry") or {}
        ident = reg.get("identity") or {}
        links = a.get("links") or []
        n8n_ids = sorted({m for l in links for m in re.findall(r"/workflow/([A-Za-z0-9]{16})", str(l.get("url", "")))})
        for wid in n8n_ids:
            wf_owner[wid].append(a["id"])
        a["_n8n"] = n8n_ids
        resp = reg.get("responsibilities") or {}
        perms = a.get("permissions") or []
        hist = a.get("history") or []
        owner = a.get("owned_by")
        team = a.get("_team")
        props = {"type": "agent", "agent_id": a["id"], "name": a.get("name"), "persona": ident.get("display_name"), "class": a["_class"], "status": a.get("status"),
                 "team": team, "project": a["_project"], "framework": a.get("framework"), "runtime": a.get("runtime"), "model": a.get("model") if isinstance(a.get("model"), str) else None,
                 "trigger": a.get("trigger"), "owned_by": f"[[{names[owner]}]]" if owner in names else owner, "n8n_workflows": [f"[[n8n — {safe(live[x]['name'])}]]" if x in live else x for x in n8n_ids],
                 "autonomy_type": (reg.get("classification") or {}).get("type"), "last_run": str(a.get("last_run")) if a.get("last_run") else None,
                 "source": gh_blob(a["_file"], sha), "verified_commit": short, "verified": today}
        owns = [b for b in agents if b.get("owned_by") == a["id"]]
        body = (f"# {a.get('name')}" + (f" ({ident.get('display_name')})" if ident.get("display_name") else "") + "\n\n"
                f"{cell(a.get('purpose') or 'Not documented.')}\n\n"
                f"| | |\n| --- | --- |\n| Kind | {a['_class']} (catalog classification {props['autonomy_type'] or 'not set'}) |\n| Status in catalog | {a.get('status')} |\n"
                f"| Team | {team or 'Not documented'} |\n| Project | {a['_project']} |\n| Framework and runtime | {cell(str(a.get('framework')))} · {cell(str(a.get('runtime')))} |\n"
                f"| Trigger | {cell(str(a.get('trigger')))} |\n| Owner | {('[[' + names[owner] + ']]') if owner in names else (owner or 'none')} |\n"
                f"| Source of truth | [`{a['_file']}`]({gh_blob(a['_file'], sha)}) (id `{a['id']}`) |\n\n"
                "## Responsibilities\n" + ("\n".join(f"- {cell(str(t))}" for t in (resp.get("tasks") or [])) or "Not documented.") + "\n\n"
                "## Tools and outside services\n" + (", ".join(cell(str(t)) for t in (resp.get("tools") or [])) or "Not documented.") + "\n\n"
                "## Permissions on record\n" + ("\n".join(f"- {cell(str(p))}" for p in perms) or "None on record.") + "\n\n"
                "## Workflows it runs\n" + ("\n".join(f"- [[n8n — {safe(live[x]['name'])}]] ({'published' if live[x]['active'] else 'draft'} in n8n on {(snap or {}).get('checked_at','?')[:10]})" if x in live else f"- n8n `{x}` (not in the live n8n list)" for x in n8n_ids) or "No n8n workflow linked.") + "\n"
                + ("\n## Automations it owns\n" + "\n".join(f"- [[{names[b['id']]}]] ({b.get('status')})" for b in owns) + "\n" if owns else "")
                + "\n## Recent history (catalog)\n" + ("\n".join(f"- {cell(str(h.get('date','')))}: {cell(str(h.get('change') or h.get('note') or h))}" for h in hist[-5:] if isinstance(h, dict)) or "None recorded.") + "\n\n"
                "Status here is what the catalog says on `main`. Live run evidence is in Atlas (Agents and Mission Control); the catalog is not proof that work ran.")
        w.note(f"{F['ai']}/Agents/{names[a['id']]}.md", props, body)

    cls_count = Counter(a["_class"] for a in agents)
    team_rows = []
    for t in teams:
        members = [b for b in agents if b.get("_team") == t["name"] and b["_class"] in ("agent", "planned")]
        team_rows.append(f"| {t['name']} | {cell(t['purpose'])} | " + ", ".join(f"[[{names[b['id']]}]]" for b in members) + " |")
    def tbl(cls):
        rows = [f"| [[{names[a['id']]}]] | {cell(((a.get('registry') or {}).get('identity') or {}).get('display_name') or '')} | {a.get('status')} | {a.get('_team') or ''} | {cell(str(a.get('framework')))} |"
                for a in sorted(agents, key=lambda x: (x.get('_team') or 'zz', x.get('name') or '')) if a["_class"] == cls]
        return "| Entry | Persona | Status | Team | Framework |\n| --- | --- | --- | --- | --- |\n" + "\n".join(rows)
    w.note(f"{F['ai']}/Agent Directory.md", {"type": "directory", "verified_commit": short, "verified": today, "source": gh_tree("catalog", sha)},
           f"# Agent directory\n\nRead from `catalog/*.yaml` on `main` at `{short}`. The catalog has {len(agents)} entries, which is **not** the number of agents "
           f"(ATLAS-AUDIT-001): {cls_count['agent']} AI agents, {cls_count['planned']} planned, {cls_count['skill']} skills that run inside an agent, "
           f"{cls_count['automation']} automations and {cls_count['retired']} retired entries. Same rule as `src/catalog/essentialRoles.ts` `workforceClass`.\n\n"
           "Filter everything in [[AI Workforce.base]].\n\n## Teams\n| Team | Purpose | AI agents |\n| --- | --- | --- |\n" + "\n".join(team_rows)
           + "\n\n## AI agents\n" + tbl("agent") + ("\n\n## Planned\n" + tbl("planned") if cls_count["planned"] else "")
           + "\n\n## Skills inside agents\n" + tbl("skill") + "\n\n## Automations\n" + tbl("automation") + "\n\n## Retired\n" + tbl("retired"))

    # ------------------------------------------------ 05 Workflows
    for wid, x in live.items():
        owners = wf_owner.get(wid, [])
        props = {"type": "workflow", "platform": "n8n", "workflow_id": wid, "status": "published" if x["active"] else "draft", "in_catalog": bool(owners),
                 "agents": [f"[[{names[o]}]]" for o in owners], "source": f"n8n Cloud workflow {wid}", "verified": (snap or {}).get("checked_at", "")[:10]}
        body = (f"# {x['name']}\n\n- **Platform:** n8n Cloud\n- **Workflow id:** `{wid}`\n- **State in n8n:** {'published (active)' if x['active'] else 'draft (not active)'} at {(snap or {}).get('checked_at','?')}\n"
                f"- **Catalog entry:** " + (", ".join(f"[[{names[o]}]]" for o in owners) or "**Not in Atlas yet** (no catalog entry links this workflow)") + "\n\n"
                "State comes from the n8n snapshot in `09 — Engineering Operations/Sync/n8n-snapshot.json`; refresh it by asking Claude to re-read n8n (see [[How to Sync the Vault]]).")
        w.note(f"{F['wf']}/n8n/n8n — {safe(x['name'])}.md", props, body)
    ghw = gh_workflows(repo)
    for g in ghw:
        owners = [a["id"] for a in agents if (a.get("observe") or {}).get("github_workflow") == g["file"].split("/")[-1] or a.get("source") == g["file"]]
        w.note(f"{F['wf']}/GitHub Actions/GitHub Actions — {safe(g['file'].split('/')[-1])}.md",
               {"type": "workflow", "platform": "GitHub Actions", "status": "on main", "triggers": [str(t) for t in g["triggers"]], "schedule": g["cron"],
                "agents": [f"[[{names[o]}]]" for o in owners], "source": gh_blob(g["file"], sha), "verified_commit": short, "verified": today},
               f"# {g['name']}\n\n- **File:** [`{g['file']}`]({gh_blob(g['file'], sha)})\n- **Runs on:** {', '.join(str(t) for t in g['triggers'])}" + (f" (cron {', '.join(g['cron'])}, UTC)" if g["cron"] else "")
               + f"\n- **Jobs:** {', '.join(g['jobs'])}\n- **Catalog entry:** " + (", ".join(f"[[{names[o]}]]" for o in owners) or "none") + f"\n\n{cell(files.get(g['file'], {}).get('desc', ''))}")
    not_in = [x for wid, x in live.items() if not wf_owner.get(wid)]
    n8n_rows = "\n".join(f"| [[n8n — {safe(x['name'])}]] | {'published' if x['active'] else 'draft'} | " + (", ".join(f"[[{names[o]}]]" for o in wf_owner.get(wid, [])) or "Not in Atlas yet") + " |"
                         for wid, x in sorted(live.items(), key=lambda kv: kv[1]["name"]))
    gh_rows = "\n".join(f"| [[GitHub Actions — {safe(g['file'].split('/')[-1])}]] | {cell(str(g['name']))} | {', '.join(str(t) for t in g['triggers'])} |" for g in ghw)
    w.note(f"{F['wf']}/Workflow Directory.md", {"type": "directory", "verified": today, "n8n_checked": (snap or {}).get("checked_at"), "source": "n8n snapshot + .github/workflows"},
           f"# Workflow directory\n\n**n8n Cloud:** {len(live)} workflows, {sum(1 for x in live.values() if x['active'])} published, "
           f"{sum(1 for x in live.values() if not x['active'])} drafts (read from n8n {(snap or {}).get('checked_at','not checked')}). "
           f"{len(not_in)} have no catalog entry linking them. **GitHub Actions:** {len(ghw)} workflow files on `main`. "
           "CrewAI crews and the Oracle cloud worker are described in [[CrewAI and Oracle Runtime]].\n\nFilter in [[Workflows.base]].\n\n"
           "## n8n\n| Workflow | State | Catalog entry |\n| --- | --- | --- |\n" + n8n_rows + "\n\n## GitHub Actions\n| File | Name | Runs on |\n| --- | --- | --- |\n" + gh_rows)

    # ------------------------------------------------ 06 Database
    tables = parse_tables(repo)
    server_files = [p for p in files if p.startswith(("server/", "functions/", "ops/")) and p.endswith((".ts", ".js", ".mjs", ".py")) and ".test." not in p]
    server_text = {p: (repo / p).read_text(errors="ignore") for p in server_files}
    def tnote(t):
        return f"Table — {safe(t)}"
    er = ["erDiagram"]
    for t, info in sorted(tables.items()):
        short_t = t.replace("atlas.", "").replace("D1 ", "")
        needle = re.compile(rf"\b{re.escape(short_t)}\b")
        used = sorted(p for p, txt in server_text.items() if needle.search(txt))[:12]
        refs = sorted(info["refs"] - {t})
        referenced_by = sorted(o for o, oi in tables.items() if t in oi["refs"] and o != t)
        for r in refs:
            er.append(f"  {r.replace('atlas.', '')} ||--o{{ {short_t} : \"\"")
        cols = "\n".join(f"| `{c}` | {cell(ty)} |" for c, ty in info["cols"]) or "| (columns not parsed; see the source) | |"
        src = info["migration"]
        w.note(f"{F['db']}/Tables/{tnote(t)}.md",
               {"type": "table", "table": t, "store": info["store"], "migration": src, "altered_by": sorted(info.get("altered", [])),
                "references": [f"[[{tnote(r)}]]" for r in refs if r in tables], "referenced_by": [f"[[{tnote(r)}]]" for r in referenced_by],
                "source": gh_blob(f"db/migrations/{src}", sha) if src else gh_blob((info.get("created_in") or [""])[0], sha), "verified_commit": short, "verified": today},
               f"# {t}\n\n- **Store:** {info['store']}\n- **Created in:** " + (f"[`db/migrations/{src}`]({gh_blob('db/migrations/' + src, sha)})" if src else ", ".join(f"`{x}`" for x in info.get("created_in", [])))
               + ("\n- **Changed by:** " + ", ".join(f"`{x}`" for x in sorted(info.get("altered", []))) if info.get("altered") else "")
               + "\n- **References:** " + (", ".join(f"[[{tnote(r)}]]" for r in refs if r in tables) or "none") + "\n- **Referenced by:** " + (", ".join(f"[[{tnote(r)}]]" for r in referenced_by) or "none")
               + "\n- **Code that names it:** " + (", ".join(f"[`{p}`]({gh_blob(p, sha)})" for p in used) or "none found") + "\n\n## Columns (from the migration)\n| Column | Type |\n| --- | --- |\n" + cols)
    pg = [t for t in tables if not t.startswith("D1 ")]
    d1t = [t for t in tables if t.startswith("D1 ")]
    w.note(f"{F['db']}/Database Directory.md", {"type": "directory", "verified_commit": short, "verified": today, "source": gh_tree("db", sha)},
           f"# Database directory\n\n**Postgres** (Supabase project `atlas`, schema `atlas`): {len(pg)} tables defined in `db/migrations/`. "
           "**Cloudflare D1** (binding `LIVE`): " + f"{len(d1t)} tables created by the server code. Live production check: see [[Data Stores]].\n\nFilter in [[Database.base]]. "
           "Relationships: [[Database Relationships]].\n\n## Postgres\n" + "\n".join(f"- [[{tnote(t)}]] ({tables[t]['migration']})" for t in sorted(pg))
           + "\n\n## D1\n" + "\n".join(f"- [[{tnote(t)}]]" for t in sorted(d1t)))
    w.note(f"{F['db']}/Database Relationships.md", {"type": "diagram", "verified_commit": short, "verified": today, "source": gh_tree("db/migrations", sha)},
           "# Database relationships\n\nForeign keys read from `db/migrations/*.sql` (generated). Tables without a foreign key are left out. "
           "D1 tables have no foreign keys.\n\n```mermaid\n" + "\n".join(dict.fromkeys(er)) + "\n```\n\nBack to [[Database Directory]].")

    # ------------------------------------------------ 02 API endpoints
    routes = api_routes(repo, tracked)
    for r in routes:
        nm = "API " + safe(r["route"].replace("/", " ").strip()).replace(" ", " ")
        r["note"] = nm
        w.note(f"{F['arch']}/API Endpoints/{nm}.md", {"type": "api-endpoint", "route": r["route"], "methods": r["methods"], "auth": r["auth"],
               "logic": [f"[[{comp_note(component(l if l.endswith(('.ts', '.js')) else l + '.ts'))}]]" for l in r["logic"]],
               "source": gh_blob(r["file"], sha), "verified_commit": short, "verified": today},
               f"# {r['route']}\n\n- **Methods:** {', '.join(r['methods'])}\n- **Route file:** [`{r['file']}`]({gh_blob(r['file'], sha)})\n"
               f"- **Logic:** " + (", ".join(f"`{l}`" for l in r["logic"]) or "inside the route file") + f"\n- **Who may call it:** {r['auth']} (every `/api/*` route checks Access in code, `server/access.ts`; `/api/hooks/*` check a shared secret)\n\n"
               f"{cell(files.get(r['file'], {}).get('desc', ''))}")
    w.note(f"{F['arch']}/API Directory.md", {"type": "directory", "verified_commit": short, "verified": today, "source": gh_tree("functions/api", sha)},
           f"# API directory\n\n{len(routes)} Cloudflare Pages Functions routes under `functions/api/` on `main`. Each route file is thin; the logic and its tests live in `server/`. "
           "Filter in [[API Endpoints.base]].\n\n| Route | Methods | Caller check | Logic |\n| --- | --- | --- | --- |\n"
           + "\n".join(f"| [[{r['note']}\\|{r['route']}]] | {', '.join(r['methods'])} | {r['auth']} | {', '.join('`'+l+'`' for l in r['logic'][:3])} |" for r in sorted(routes, key=lambda r: r["route"])))

    # ------------------------------------------------ 07 Integrations
    integ = integrations(repo)
    for i in integ:
        w.note(f"{F['infra']}/Integrations/Integration — {safe(i['name'])}.md",
               {"type": "integration", "integration_id": i["id"], "provider": i["provider"], "access": i["access"], "contract": i["contract"],
                "agents": [f"[[{names[a]}]]" for a in i["agents"] if a in names], "source": gh_blob("src/modules/integrationRegistry.ts", sha), "verified_commit": short, "verified": today},
               f"# {i['name']}\n\n{cell(i['purpose'])}\n\n- **Provider:** {i['provider']}\n- **Access:** {i['access'] or 'Not documented'}\n- **Read contract:** {i['contract'] or 'none'}\n"
               f"- **Agents allowed:** " + (", ".join(f"[[{names[a]}]]" for a in i["agents"] if a in names) or "none") + "\n\nStatus is computed in Atlas from n8n runs (`integrationStatus`), never stored; "
               "this note does not prove the connection is live.")
    w.note(f"{F['infra']}/Integration Directory.md", {"type": "directory", "verified_commit": short, "verified": today, "source": gh_blob("src/modules/integrationRegistry.ts", sha)},
           f"# Integration directory\n\n{len(integ)} outside tools in `src/modules/integrationRegistry.ts`. Hosting lives in `src/infra/hosts.ts` ([[Infrastructure Topology]]). Filter in [[Integrations.base]].\n\n"
           + "\n".join(f"- [[Integration — {safe(i['name'])}]]: {cell(i['purpose'])}" for i in integ))

    # ------------------------------------------------ 12 Development sessions (open PRs)
    if prs is not None:
        for pr in prs:
            cs = sorted({component(fp) for fp in pr["files"]})
            w.note(f"{F['dev']}/Open Pull Requests/PR {pr['number']}.md",
                   {"type": "dev-session", "pr": pr["number"], "title": pr["title"], "state": "draft" if pr["draft"] else "open", "branch": pr["branch"], "opened": pr["created"],
                    "updated": pr["updated"], "components": [f"[[{comp_note(c)}]]" for c in cs if c in comps], "production": False, "source": pr["url"], "verified": today},
                   f"# PR {pr['number']}: {cell(pr['title'])}\n\n- **State:** {'draft' if pr['draft'] else 'open'}, **not merged, not in production**\n- **Branch:** `{pr['branch']}`\n"
                   f"- **Opened:** {pr['created']} · **updated:** {pr['updated']}\n- **Link:** {pr['url']}\n- **Touches:** " + ", ".join(f"[[{comp_note(c)}]]" if c in comps else f"`{c}` (new)" for c in cs)
                   + f"\n\n{len(pr['files'])} files changed.")
        w.note(f"{F['dev']}/Open Pull Requests.md", {"type": "directory", "verified": today, "source": f"https://github.com/{GH_REPO}/pulls"},
               f"# Open pull requests\n\n{len(prs)} open on {today}. None of them is in production: only `main` ships. Filter in [[Development Sessions.base]].\n\n"
               "| PR | Title | State | Updated |\n| --- | --- | --- | --- |\n" + "\n".join(f"| [[PR {p['number']}]] | {cell(p['title'])} | {'draft' if p['draft'] else 'open'} | {p['updated']} |" for p in sorted(prs, key=lambda p: -p["number"])))

    kn = knowledge_layers(repo, vault, w, agents, names, today, short, sha, dry)

    moved = w.archive_stale(["wiki/skills", f"{F['src']}/Components", f"{F['src']}/Categories", f"{F['ai']}/Agents", f"{F['wf']}/n8n", f"{F['wf']}/GitHub Actions",
                             f"{F['db']}/Tables", f"{F['arch']}/API Endpoints", f"{F['infra']}/Integrations", f"{F['dev']}/Open Pull Requests"])

    # ------------------------------------------------ change detection against the last sync
    state_p = vault / F["ops"] / "Sync" / "state.json"
    prev = json.loads(state_p.read_text()) if state_p.exists() else None
    added = modified = removed = []
    arch_changes = []
    outdated = []
    if prev:
        pb = prev.get("blobs", {})
        added = sorted(set(blobs) - set(pb))
        removed = sorted(set(pb) - set(blobs))
        modified = sorted(p for p in blobs if p in pb and pb[p] != blobs[p])
        rel = lambda ps: [p for p in ps if not excluded(p)]
        added, removed, modified = rel(added), rel(removed), rel(modified)
        pc = set(prev.get("components", []))
        for c in sorted(set(comps) - pc):
            arch_changes.append(f"New component [[{comp_note(c)}]]")
        for c in sorted(pc - set(comps)):
            arch_changes.append(f"Component `{c}` removed")
        for p in added:
            if p.startswith("db/migrations/") and not p.endswith(".down.sql"):
                arch_changes.append(f"New database migration `{p}`")
            if p.startswith("functions/api/") and ".test." not in p:
                arch_changes.append(f"New API route file `{p}`")
            if p.startswith(".github/workflows/"):
                arch_changes.append(f"New GitHub Actions workflow `{p}`")
        for p in modified:
            if p in ("docs/ARCHITECTURE.md", "CLAUDE.md", "docs/data-consistency.md") or p.startswith("catalog/"):
                arch_changes.append(f"Changed `{p}`")
        pa = set(prev.get("agents", []))
        for a in sorted(set(names) - pa):
            arch_changes.append(f"New catalog entry [[{names[a]}]]")
        for a in sorted(pa - set(names)):
            arch_changes.append(f"Catalog entry `{a}` removed")
        changed_comps = {files[p]["comp"] for p in added + modified if p in files}
        for d in doc_files:
            if not d.startswith("docs/"):
                continue
            dlast = files[d]["last"][1]
            hit = [c for c in changed_comps if d in comp_docs.get(c, []) and any(files[p]["last"][1] > dlast for p in comps[c] if p in modified or p in added)]
            if hit:
                outdated.append((d, hit))
    # documentation that may be behind its code, whatever the last sync was
    stale_docs = []
    for c, ds in comp_docs.items():
        code_last = max((files[p]["last"][1] for p in comps[c] if not p.endswith(".md") and files[p]["last"][1] != "?"), default="")
        for d in ds:
            if d.startswith("docs/") and files[d]["last"][1] != "?" and code_last[:1].isdigit() and files[d]["last"][1] < code_last and (dt.date.fromisoformat(code_last) - dt.date.fromisoformat(files[d]["last"][1])).days > 21:
                stale_docs.append((d, c, files[d]["last"][1], code_last))

    # ------------------------------------------------ dashboard blocks and report
    recent = sh(repo, "log", "-15", "--first-parent", "--format=%h|%cs|%s", "HEAD").splitlines()
    recent_md = "| Commit | Date | Change |\n| --- | --- | --- |\n" + "\n".join(
        f"| [`{h}`](https://github.com/{GH_REPO}/commit/{h}) | {d} | {cell(s)} |" for h, d, s in (l.split("|", 2) for l in recent))
    counts = (f"| What | Count | Where it comes from |\n| --- | --- | --- |\n"
              f"| Tracked files on main | {len(tracked_all)} ({len(files)} in the registry) | `git ls-files` at `{short}` |\n"
              f"| Components | {len(comps)} | [[Source Code Registry]] |\n"
              f"| AI agents · planned · skills · automations · retired | {cls_count['agent']} · {cls_count['planned']} · {cls_count['skill']} · {cls_count['automation']} · {cls_count['retired']} | [[Agent Directory]] (catalog) |\n"
              f"| n8n workflows (published / draft) | {sum(1 for x in live.values() if x['active'])} / {sum(1 for x in live.values() if not x['active'])} | [[Workflow Directory]] (n8n {(snap or {}).get('checked_at','not read')}) |\n"
              f"| GitHub Actions workflows | {len(ghw)} | [[Workflow Directory]] |\n"
              f"| Postgres tables · D1 tables | {len(pg)} · {len(d1t)} | [[Database Directory]] (migrations) |\n"
              f"| API routes | {len(routes)} | [[API Directory]] |\n| Outside integrations | {len(integ)} | [[Integration Directory]] |\n"
              + (f"| Open pull requests (not in production) | {len(prs)} | [[Open Pull Requests]] |\n" if prs is not None else ""))
    sync_line = f"Last synchronized **{today}** against `main` at [`{short}`](https://github.com/{GH_REPO}/commit/{sha}) ({head_date}). Report: [[Sync {today}]]."
    w.blocks({"last-sync": sync_line, "counts": counts, "recent-changes": recent_md})

    def lst(ps, n=60):
        return "\n".join(f"- `{p}`" for p in ps[:n]) + (f"\n- … and {len(ps)-n} more" if len(ps) > n else "") if ps else "- none"
    report = (front({"type": "sync-report", "date": today, "commit": short, "branch": branch, "previous_commit": (prev or {}).get("commit"),
                     "added": len(added), "modified": len(modified), "removed": len(removed), "notes_changed": len(w.changed), "generated": True})
              + f"# Sync {today}\n\nRepository `{GH_REPO}` at `{short}` ({branch}, {head_date})" + (f", compared with the last sync at `{prev['commit']}` ({prev['date']})." if prev else ". First sync: nothing to compare with yet.")
              + f"\n\n## Repository files\n**Added ({len(added)})**\n{lst(added)}\n\n**Modified ({len(modified)})**\n{lst(modified)}\n\n**Removed ({len(removed)})**\n{lst(removed)}\n\n"
              + "## Architectural changes\n" + ("\n".join(f"- {x}" for x in arch_changes) or "- none detected") + "\n\n"
              + "## Documentation to check\nChanged since the last sync, while the doc that describes it did not change:\n" + ("\n".join(f"- `{d}` describes " + ", ".join(f"[[{comp_note(c)}]]" for c in cs) for d, cs in outdated) or "- none") + "\n\n"
              + f"Docs whose code changed more than three weeks after the doc did ({len(stale_docs)}; a hint, not proof):\n"
              + ("\n".join(f"- `{d}` (doc {dl}) vs [[{comp_note(c)}]] (code {cl})" for d, c, dl, cl in sorted(stale_docs)[:40]) or "- none") + "\n\n"
              + f"## Vault\n- Notes written or updated: {len(w.changed)}\n- Generated notes moved to the archive because their source is gone: {len(moved)}\n" + "".join(f"  - {m}\n" for m in moved[:30])
              + "- Notes you wrote yourself: untouched.\n"
              + f"\n## Knowledge layers\n- {kn['raw']} raw notes, {kn['wiki']} wiki notes, {kn['outputs']} outputs, {kn['skills']} skills\n- Issues: {kn['issues']} (see [[Knowledge Health]])\n")
    w.raw(f"{F['ops']}/Sync Reports/Sync {today}.md", report)
    if arch_changes and not dry:
        log = vault / F["adr"] / "Architecture Change Log.md"
        if log.exists():
            text = log.read_text(encoding="utf-8")
            entry = f"\n### {today} (`{short}`)\n" + "\n".join(f"- {x}" for x in arch_changes) + "\n"
            text = text.replace("<!-- atlas:changelog:next -->", "<!-- atlas:changelog:next -->" + entry, 1)
            log.write_text(text, encoding="utf-8")
    if not dry:
        state_p.parent.mkdir(parents=True, exist_ok=True)
        state_p.write_text(json.dumps({"date": today, "commit": short, "blobs": blobs, "components": sorted(comps), "agents": sorted(names)}, indent=0))
    print(f"Synced {GH_REPO} at {short}: {len(files)} files, {len(comps)} components, {len(agents)} catalog entries, {len(tables)} tables, {len(routes)} routes.")
    print(f"Repository changes since last sync: +{len(added)} ~{len(modified)} -{len(removed)}; architectural: {len(arch_changes)}.")
    print(f"{'Would change' if dry else 'Changed'} {len(w.changed)} notes. Report: {F['ops']}/Sync Reports/Sync {today}.md")


def main():
    here = Path(__file__).resolve()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--repo", required=True, help="path to a local clone of khaneilcampbell/ai-ops-atlas")
    ap.add_argument("--vault", default=str(here.parents[2]), help="vault folder (default: the vault this script lives in)")
    ap.add_argument("--fetch", action="store_true", help="git fetch origin main and check it out (detached) before reading")
    ap.add_argument("--dry-run", action="store_true", help="show what would change, write nothing")
    ap.add_argument("--n8n", default=None, help="n8n snapshot JSON (default: Sync/n8n-snapshot.json next to this script)")
    a = ap.parse_args()
    repo = Path(os.path.expanduser(a.repo)).resolve()
    if not (repo / "catalog").exists():
        sys.exit(f"{repo} does not look like the Atlas repository (no catalog/ folder).")
    if a.fetch:
        sh(repo, "fetch", "origin", "main")
        print("Fetched origin/main. Reading origin/main without touching your working files.")
        tmp = Path(os.environ.get("TMPDIR", "/tmp")) / "atlas-vault-main"
        if tmp.exists():
            shutil.rmtree(tmp)
        subprocess.run(["git", "-C", str(repo), "worktree", "add", "--detach", "-f", str(tmp), "origin/main"], check=True, capture_output=True)
        try:
            build(tmp, Path(a.vault), a.dry_run, Path(a.n8n) if a.n8n else here.parent / "n8n-snapshot.json")
        finally:
            subprocess.run(["git", "-C", str(repo), "worktree", "remove", "--force", str(tmp)], capture_output=True)
        return
    build(repo, Path(a.vault), a.dry_run, Path(a.n8n) if a.n8n else here.parent / "n8n-snapshot.json")


if __name__ == "__main__":
    main()
