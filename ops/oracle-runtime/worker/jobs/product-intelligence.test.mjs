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
