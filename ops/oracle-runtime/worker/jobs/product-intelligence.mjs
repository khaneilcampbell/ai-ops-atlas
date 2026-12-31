// research.product_intelligence (ATLAS-INTEL-001): runs Leila's CrewAI crew (ops/crew-runtime) as a child
// Python process and turns its result into the worker's report. The crew reaches a model only through the
// site (/api/hooks/runtime/infer, with this worker's own key) and gets no other secret. SIGTERM goes out
// 20 s before the job's time runs out so the crew can stop between model calls; SIGKILL at the limit.
import { spawn } from "node:child_process";

/** Where the crew runtime lives in the crew image (ops/oracle-runtime/worker/Dockerfile.crew). */
export const CREW_PYTHON = process.env.ATLAS_CREW_PYTHON || "/opt/crew/venv/bin/python";
export const CREW_DIR = process.env.ATLAS_CREW_DIR || "/opt/crew";
const MAX_STDOUT = 2_000_000;

/** Only these variables reach Python. */
export function crewEnv(env) {
  return {
    PATH: env.PATH ?? "/usr/bin:/bin",
    PYTHONPATH: CREW_DIR,
    // The container's root is read-only: CrewAI's own storage folder and caches go to the /tmp tmpfs.
    HOME: "/tmp",
    PYTHONDONTWRITEBYTECODE: "1",
    ATLAS_SITE_URL: env.ATLAS_SITE_URL ?? "",
    ATLAS_RUNTIME_TOKEN: env.ATLAS_RUNTIME_TOKEN ?? "",
    ATLAS_WORKER_ID: env.ATLAS_WORKER_ID ?? "",
    ATLAS_CREW_RUNTIME: env.ATLAS_CREW_RUNTIME ?? "",
  };
}

export function runCrew(input, { timeoutMs, spawner = spawn, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawner(CREW_PYTHON, ["-I", "-m", "atlas_crew.runner", "--worker"], { cwd: CREW_DIR, env: crewEnv(env), stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      reject(new Error(`The CrewAI runtime couldn't start (${e?.code ?? e?.message}). This worker image may not include it.`));
      return;
    }
    let out = "";
    let err = "";
    let failed = false;
    child.stdout.on("data", (d) => {
      out += d;
      if (out.length > MAX_STDOUT) child.kill("SIGKILL");
    });
    child.stderr.on("data", (d) => (err = (err + d).slice(-4_000)));
    const soft = setTimeout(() => child.kill("SIGTERM"), Math.max(1_000, timeoutMs - 20_000));
    const hard = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    const done = () => {
      clearTimeout(soft);
      clearTimeout(hard);
    };
    child.on("error", (e) => {
      failed = true;
      done();
      reject(new Error(`The CrewAI runtime couldn't start (${e?.code ?? e?.message}). This worker image may not include it.`));
    });
    child.on("close", () => {
      done();
      if (failed) return;
      try {
        resolve(JSON.parse(out));
      } catch {
        const tail = err.split("\n").filter(Boolean).slice(-2).join(" ");
        reject(new Error(`The CrewAI runtime gave no result. ${tail}`.trim().slice(0, 500)));
      }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

/** Report shape for the worker. A failed crew is a failed job, with the crew's own reason. */
export function toReport(r) {
  const x = r?.execution ?? {};
  const u = x.usage ?? {};
  const calls = Number(u.calls) || 0;
  if (r?.status !== "completed") {
    // Keep the crew's own reasons (which checks failed, and why) so the failure can be diagnosed. Before
    // ATLAS-RELIABILITY-001 only the one-line summary reached Atlas ("7 check(s) failed") and the list was lost.
    const error = String(r?.summary ?? "The crew didn't finish.").slice(0, 1_000);
    const reasons = (Array.isArray(r?.findings) ? r.findings : []).filter((f) => typeof f === "string" && f.trim() && f !== error).map((f) => f.slice(0, 500));
    return { error, ...(reasons.length ? { findings: [error, ...reasons].slice(0, 20) } : {}), model_calls: calls };
  }
  const record = [
    "",
    "## Execution record",
    "",
    `- Runtime: ${x.runtime ?? "?"}, CrewAI ${x.crewai ?? "?"}; correlation \`${x.correlation_id ?? "?"}\`; idempotency \`${x.idempotency_key ?? "?"}\``,
    `- Model calls: ${calls} (${(u.models ?? []).join(", ") || "none"}), tokens in ${u.input_tokens ?? 0} / out ${u.output_tokens ?? 0}, cost $${Number(u.cost_usd ?? 0).toFixed(4)}`,
    `- Duration: ${x.duration_s ?? "?"} s; stop: ${x.stop ?? "none"}`,
    `- Sources read: ${(x.sources ?? []).length}; refused: ${(x.refused_sources ?? []).length}`,
  ].join("\n");
  return { summary: r.summary, findings: r.findings ?? [], markdown: `${r.report_markdown ?? ""}\n${record}`, model_calls: calls };
}
