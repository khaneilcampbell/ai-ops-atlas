import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { crewEnv, runCrew, toReport } from "./product-intelligence.mjs";

function fakeSpawn(stdout, { fail = false } = {}) {
  const calls = [];
  const spawner = (cmd, args, opts) => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter();
    c.stderr = new EventEmitter();
    c.kill = () => {};
    c.stdin = {
      end: (s) => {
        calls.push({ cmd, args, opts, input: JSON.parse(s) });
        setTimeout(() => {
          if (fail) c.emit("error", Object.assign(new Error("spawn"), { code: "ENOENT" }));
          else {
            c.stdout.emit("data", stdout);
            c.emit("close", 0);
          }
        }, 1);
      },
    };
    return c;
  };
  return { spawner, calls };
}

describe("CrewAI product intelligence job", () => {
  it("passes only the runtime's own variables to Python", async () => {
    const f = fakeSpawn('{"status":"completed"}');
    const r = await runCrew({ job: { job_id: "j" } }, { timeoutMs: 60_000, spawner: f.spawner, env: { PATH: "/bin", ATLAS_RUNTIME_TOKEN: "t", OTHER_SECRET: "x" } });
    expect(r.status).toBe("completed");
    expect(Object.keys(f.calls[0].opts.env).sort()).toEqual(["ATLAS_CREW_RUNTIME", "ATLAS_RUNTIME_TOKEN", "ATLAS_SITE_URL", "ATLAS_WORKER_ID", "HOME", "PATH", "PYTHONDONTWRITEBYTECODE", "PYTHONPATH"]);
    expect(f.calls[0].args).toEqual(["-I", "-m", "atlas_crew.runner", "--worker"]);
    expect(f.calls[0].input.job.job_id).toBe("j");
    expect(crewEnv({}).ATLAS_CREW_RUNTIME).toBe("");
  });

  it("fails clearly when the image has no crew runtime or it gives no JSON", async () => {
    await expect(runCrew({}, { timeoutMs: 60_000, spawner: fakeSpawn("", { fail: true }).spawner, env: {} })).rejects.toThrow(/couldn't start/);
    await expect(runCrew({}, { timeoutMs: 60_000, spawner: fakeSpawn("not json").spawner, env: {} })).rejects.toThrow(/no result/);
  });

  it("reports a failed crew as a failed job, and keeps the execution record on success", () => {
    expect(toReport({ status: "failed", summary: "calls: limit", execution: { usage: { calls: 2 } } })).toEqual({ error: "calls: limit", model_calls: 2 });
    // ATLAS-RELIABILITY-001: the failed checks travel with the failure instead of only their count.
    const checks = toReport({
      status: "failed",
      summary: "The crew finished but 2 check(s) failed, so nothing is offered as a result.",
      findings: ["ops_review: no JSON answer", "action_plan: cites unknown finding F9", 7],
      execution: { usage: { calls: 3 } },
    });
    expect(checks).toEqual({
      error: "The crew finished but 2 check(s) failed, so nothing is offered as a result.",
      findings: ["The crew finished but 2 check(s) failed, so nothing is offered as a result.", "ops_review: no JSON answer", "action_plan: cites unknown finding F9"],
      model_calls: 3,
    });
    // A stopped crew whose findings only repeat its summary adds nothing.
    expect(toReport({ status: "failed", summary: "budget: stop", findings: ["budget: stop"] })).toEqual({ error: "budget: stop", model_calls: 0 });
    const ok = toReport({
      status: "completed",
      summary: "s",
      findings: ["f"],
      report_markdown: "# r",
      execution: { usage: { calls: 3, models: ["gemini-x"], input_tokens: 9, output_tokens: 4, cost_usd: 0 }, correlation_id: "c", idempotency_key: "k", sources: [{}], refused_sources: [] },
    });
    expect(ok.model_calls).toBe(3);
    expect(ok.markdown).toContain("Model calls: 3 (gemini-x)");
    expect(ok.markdown).toContain("correlation `c`");
  });
});

describe("the crew image can import what the worker runs (ATLAS-016, 2026-12-22)", () => {
  // The worker starts `python -I -m atlas_crew.runner`. -I ignores PYTHONPATH and the working folder, so the first
  // live crew job failed with "No module named 'atlas_crew'" although every scripted test passed. The image must put
  // the package on the venv's own path and prove the import while it builds.
  it("registers CREW_DIR with the venv and checks the import at build time", async () => {
    const { readFileSync } = await import("node:fs");
    const { CREW_DIR, CREW_PYTHON } = await import("./product-intelligence.mjs");
    const docker = readFileSync(new URL("../Dockerfile.crew", import.meta.url), "utf8");
    expect(docker).toContain(`COPY ops/crew-runtime/atlas_crew/ ${CREW_DIR}/atlas_crew/`);
    expect(docker).toMatch(new RegExp(`echo ${CREW_DIR} > .*purelib.*\\.pth`));
    expect(docker).toContain(`${CREW_PYTHON} -I -c "import atlas_crew.runner"`);
    // The import check runs from /, not from CREW_DIR, so it can't pass only because of the working folder.
    expect(docker).toMatch(/cd \/ && .*import atlas_crew\.runner/);
  });
});
