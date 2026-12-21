import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "../live";
import type { MissionEnvelope } from "../missions/engine";
import { askClaude } from "../intelligence/claude";
import { collectFacts, DEFAULT_REPO, prompt, repoHealthInfer, repoOf, runIdOf, validateAssessment, REPO_HEALTH_AGENT, REPO_HEALTH_WORK, type Facts, type RepoHealthEnv } from "./repoHealth";
import type { JobRow } from "./queue";
import { RUNTIME_ADAPTERS } from "../../src/missions/adapters";
import { TEMPLATES } from "../../src/missions/templates";
import { AGENT_GRANTS } from "../../src/intelligence/capabilities";

// Samuel's repository health report on the cloud worker (ENG-REPO-001, Khaneil's card 2026-12-21): the site reads
// GitHub read-only, makes one Claude call through the gateway on real in-memory SQLite, and keeps only cited claims.

function sqliteD1(): { d1: D1; db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => db.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { d1: { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) }, db };
}

const NOW = Date.parse("2026-12-21T12:00:00Z");
const KEY = "sk-ant-test-key";
const env = (over: Partial<RepoHealthEnv> = {}): RepoHealthEnv & { db: DatabaseSync } => {
  const { d1, db } = sqliteD1();
  return { LIVE: d1, INTELLIGENCE_ANTHROPIC: "on", ANTHROPIC_API_KEY: KEY, GITHUB_TOKEN: "ghp_read", db, ...over };
};
const job = (over: Partial<JobRow> = {}, objective = "Report on the health of khaneilcampbell/ai-ops-atlas."): JobRow => ({
  id: "job-1", state: "claimed", worker_id: "atlas-cloud-runtime-01", work: REPO_HEALTH_WORK, agent_id: REPO_HEALTH_AGENT,
  envelope: { idempotency_key: "ENG-REPO-001:task 2/a", objective, findings_to_address: [], deadline: "2026-12-22T00:00:00.000Z" } as unknown as MissionEnvelope,
  ...over,
});

/** A fake GitHub: a healthy public repo unless a path is overridden. */
function gh(over: Record<string, { status: number; body: unknown }> = {}) {
  const calls: string[] = [];
  const base = "/repos/khaneilcampbell/ai-ops-atlas";
  const routes: Record<string, { status: number; body: unknown }> = {
    [base]: { status: 200, body: { full_name: "khaneilcampbell/ai-ops-atlas", private: false, default_branch: "main", pushed_at: "2026-12-20T00:00:00Z", created_at: "2026-10-01T00:00:00Z", description: "Atlas", stargazers_count: 1, forks_count: 0, subscribers_count: 1, license: null } },
    [`${base}/languages`]: { status: 200, body: { TypeScript: 900, Rust: 100 } },
    [`${base}/contents/?ref=main`]: { status: 200, body: [{ name: "README.md" }, { name: ".github" }, { name: "package.json" }] },
    [`${base}/actions/runs?branch=main&per_page=20`]: { status: 200, body: { workflow_runs: [{ status: "completed", conclusion: "failure", name: "CI", updated_at: "2026-12-20T00:00:00Z" }, ...Array.from({ length: 4 }, () => ({ status: "completed", conclusion: "success", name: "CI", updated_at: "2026-12-19T00:00:00Z" }))] } },
    [`${base}/issues?state=open&per_page=100`]: { status: 200, body: [{ created_at: "2026-11-01T00:00:00Z" }, { pull_request: {}, created_at: "2026-12-01T00:00:00Z" }] },
    [`${base}/releases?per_page=5`]: { status: 200, body: [] },
    [`${base}/community/profile`]: { status: 200, body: { files: { readme: {}, contributing: null } } },
    [`${base}/dependabot/alerts?state=open&per_page=100`]: { status: 403, body: { message: "Resource not accessible" } },
    ...over,
  };
  const fn = async (path: string) => {
    calls.push(path);
    return routes[path] ?? { status: 404, body: null };
  };
  return { fn, calls };
}

const answer = (over: Record<string, unknown> = {}) => JSON.stringify({
  summary: "Active TypeScript app; the latest CI run failed.",
  maturity: "active_development",
  strengths: [{ text: "Recent pushes", cites: ["F-push"] }, { text: "Invented", cites: ["F-made-up"] }],
  risks: [{ text: "Latest CI run failed", severity: "high", cites: ["C-ci-red"] }],
  recommendations: [{ text: "Fix the failing CI run", effort: "small", cites: ["C-ci-red", "F-ci"] }, { text: "No citation" }],
  unknowns: ["Dependabot alerts weren't readable"],
  ...over,
});

function anthropic(text: string, status = 200) {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ content: [{ type: "text", text }], model: "claude-sonnet-5-5", usage: { input_tokens: 2_000, output_tokens: 600 }, stop_reason: "end_turn" }), { status });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

describe("repository health: wiring", () => {
  it("is an Oracle-only work kind with one model call, a template, a worker job and Samuel's grant", () => {
    expect(RUNTIME_ADAPTERS.find((a) => a.work === REPO_HEALTH_WORK)).toMatchObject({ provider: "oracle", job: "repo-health", modelCallsPerAttempt: 1 });
    expect(TEMPLATES["ENG-REPO-001"].budgetUsd).toBeLessThanOrEqual(0.25);
    expect(TEMPLATES["ENG-REPO-001"].build().tasks.find((t) => t.work === REPO_HEALTH_WORK)?.agentId).toBe(REPO_HEALTH_AGENT);
    expect(AGENT_GRANTS[REPO_HEALTH_AGENT]).toContain("intelligence.reason");
    // Still read-only: no repository change, no web, no outside write.
    expect(AGENT_GRANTS[REPO_HEALTH_AGENT].filter((c) => /engineering\.|research\.web|deliver|send/.test(c))).toEqual([]);
  });
});

describe("repository health: facts in code", () => {
  it("takes the repository from the mission, only on Khaneil's account", () => {
    expect(repoOf("look at https://github.com/khaneilcampbell/khaneilcampbell.com please")).toBe("khaneilcampbell/khaneilcampbell.com");
    expect(repoOf("khaneilcampbell/ai-ops-atlas.git")).toBe("khaneilcampbell/ai-ops-atlas");
    expect(repoOf("someone-else/repo")).toBeNull();
    expect(repoOf("nothing here")).toBeNull();
  });

  it("reads GitHub with GET only and computes findings with the facts they rest on", async () => {
    const g = gh();
    const f = (await collectFacts("khaneilcampbell/ai-ops-atlas", g.fn, NOW)) as Facts;
    expect(g.calls).toHaveLength(8);
    expect(f.requests).toBe(8);
    expect(f.facts.map((x) => x.id)).toEqual(expect.arrayContaining(["F-meta", "F-push", "F-lang", "F-files", "F-ci", "F-issues", "F-releases", "F-docs"]));
    expect(f.findings.map((x) => x.id).sort()).toEqual(["C-ci-red", "C-no-license"]);
    expect(f.unavailable).toEqual([expect.stringMatching(/Dependabot/)]);
    expect(prompt(f)).toMatch(/^<facts repository="khaneilcampbell\/ai-ops-atlas"/);
  });

  it("refuses private and missing repositories", async () => {
    const priv = gh({ "/repos/khaneilcampbell/ai-ops-atlas": { status: 200, body: { private: true } } });
    expect(await collectFacts("khaneilcampbell/ai-ops-atlas", priv.fn, NOW)).toEqual({ error: expect.stringMatching(/private/) });
    expect(priv.calls).toHaveLength(1);
    expect(await collectFacts("khaneilcampbell/nope", gh().fn, NOW)).toEqual({ error: expect.stringMatching(/wasn't found/) });
  });

  it("flags stale, flaky and alert-heavy repositories", async () => {
    const runs = Array.from({ length: 10 }, (_, i) => ({ status: "completed", conclusion: i % 2 && i > 1 ? "failure" : "success", name: "CI", updated_at: "2026-08-01T00:00:00Z" }));
    const g = gh({
      "/repos/khaneilcampbell/ai-ops-atlas": { status: 200, body: { private: false, default_branch: "main", pushed_at: "2026-08-01T00:00:00Z", license: { spdx_id: "MIT" } } },
      "/repos/khaneilcampbell/ai-ops-atlas/actions/runs?branch=main&per_page=20": { status: 200, body: { workflow_runs: runs } },
      "/repos/khaneilcampbell/ai-ops-atlas/dependabot/alerts?state=open&per_page=100": { status: 200, body: Array.from({ length: 5 }, () => ({ security_advisory: { severity: "high" } })) },
    });
    const f = (await collectFacts("khaneilcampbell/ai-ops-atlas", g.fn, NOW)) as Facts;
    expect(f.findings.map((x) => [x.id, x.severity])).toEqual([["C-stale", "medium"], ["C-ci-flaky", "medium"], ["C-alerts", "high"]]);
  });
});

describe("repository health: Claude's answer is checked", () => {
  it("keeps cited claims and drops the rest", async () => {
    const f = (await collectFacts("khaneilcampbell/ai-ops-atlas", gh().fn, NOW)) as Facts;
    const v = validateAssessment("```json\n" + answer() + "\n```", f);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.value.strengths).toEqual([{ text: "Recent pushes", cites: ["F-push"] }]);
    expect(v.value.recommendations).toEqual([{ text: "Fix the failing CI run", effort: "small", cites: ["C-ci-red", "F-ci"] }]);
    expect(v.value.dropped).toBe(2);
    expect(validateAssessment(answer({ maturity: "legendary" }), f)).toMatchObject({ ok: true, value: { maturity: "unknown" } });
    expect(validateAssessment("not json", f)).toEqual({ ok: false, reason: expect.stringMatching(/JSON/) });
  });
});

describe("repository health: the infer call", () => {
  it("answers live with one Claude call and records the cost", async () => {
    const e = env();
    const a = anthropic(answer());
    const r = await repoHealthInfer(e, job(), true, { gh: gh().fn, fetcher: a.fetcher }, NOW);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ state: "answered", repo: DEFAULT_REPO, model: "claude-sonnet-5-5", usage: { input_tokens: 2_000, output_tokens: 600 } });
    expect(a.calls).toHaveLength(1);
    expect(a.calls[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(a.calls[0].headers["x-api-key"]).toBe(KEY);
    expect(String((a.calls[0].body.messages as { content: string }[])[0].content)).toContain("C-ci-red");
    const rows = e.db.prepare("SELECT agent, run_id, state, cost_usd, live FROM intelligence_log").all() as { agent: string; run_id: string; state: string; cost_usd: number; live: number }[];
    expect(rows).toEqual([expect.objectContaining({ agent: REPO_HEALTH_AGENT, run_id: runIdOf(job()), state: "done", live: 1 })]);
    expect(rows[0].cost_usd).toBeGreaterThan(0);
    expect(rows[0].cost_usd).toBeLessThan(0.1);

  });

  it("dry runs spend nothing and send nothing to Anthropic", async () => {
    const a = anthropic(answer());
    const r = await repoHealthInfer(env(), job(), false, { gh: gh().fn, fetcher: a.fetcher }, NOW);
    expect(r.body).toMatchObject({ state: "dry_run" });
    expect(a.calls).toHaveLength(0);
  });

  it("fails closed: no key, switch off, wrong agent, missing live flag", async () => {
    const a = anthropic(answer());
    expect((await repoHealthInfer(env({ ANTHROPIC_API_KEY: "" }), job(), true, { gh: gh().fn, fetcher: a.fetcher }, NOW)).body).toMatchObject({ state: "refused", reason: expect.stringMatching(/ANTHROPIC_API_KEY/) });
    expect((await repoHealthInfer(env({ INTELLIGENCE_ANTHROPIC: undefined }), job(), true, { gh: gh().fn, fetcher: a.fetcher }, NOW)).body).toMatchObject({ state: "refused" });
    expect((await repoHealthInfer(env(), job({ agent_id: "benjaire-ops-monitor" }), true, { gh: gh().fn, fetcher: a.fetcher }, NOW)).status).toBe(409);
    expect((await repoHealthInfer(env(), job(), "yes", { gh: gh().fn, fetcher: a.fetcher }, NOW)).status).toBe(400);
    expect(a.calls).toHaveLength(0);
  });

  it("only Samuel may ask, and only within his runs a day", async () => {
    const e = env();
    const a = anthropic(answer());
    expect(await askClaude(e, { agent: "atlas-ci", runId: "r-1", call: 1, taskType: "architecture", complexity: "medium", system: "s", user: "u", maxOutputTokens: 500, live: true }, a.fetcher, NOW)).toMatchObject({ ok: false, state: "refused" });
    for (const id of ["a", "b"]) expect((await repoHealthInfer(e, job({ envelope: { ...job().envelope, idempotency_key: `ENG-REPO-001:${id}` } }), true, { gh: gh().fn, fetcher: a.fetcher }, NOW)).body).toMatchObject({ state: "answered" });
    expect((await repoHealthInfer(e, job({ envelope: { ...job().envelope, idempotency_key: "ENG-REPO-001:c" } }), true, { gh: gh().fn, fetcher: a.fetcher }, NOW)).body).toMatchObject({ state: "refused" });
    expect(a.calls).toHaveLength(2);
  });

  it("a truncated or unparseable answer fails the report", async () => {
    const r = await repoHealthInfer(env(), job(), true, { gh: gh().fn, fetcher: anthropic("not json").fetcher }, NOW);
    expect(r.body).toMatchObject({ state: "failed", reason: expect.stringMatching(/JSON/), model: "claude-sonnet-5-5" });
  });
});
