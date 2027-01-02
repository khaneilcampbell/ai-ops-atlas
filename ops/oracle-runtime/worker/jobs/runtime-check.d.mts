// Types for the site's tests, which run the worker's Oracle infrastructure check in-process (server/runtime/runtime.e2e.test.ts).
export interface CheckResult {
  summary?: string;
  error?: string;
  findings: string[];
  markdown?: string;
  model_calls: number;
}
export const NEEDS: { memFreeMb: number; diskFreeGb: number };
export function checkReport(
  job: { job_id: string; work: string; agent_id: string },
  ctx: Record<string, unknown> | null,
  host: Record<string, number | undefined>,
  tools: { crew?: boolean; browser?: boolean },
  meta?: { workerId?: string; executionId?: string; startedAt?: string },
): CheckResult;
export function runtimeCheck(
  args: { job: { job_id: string; work?: string; agent_id?: string }; api: (path: string, body: Record<string, unknown>) => Promise<Record<string, unknown>>; meta: Record<string, unknown> },
  env?: Record<string, string | undefined>,
): Promise<CheckResult>;
