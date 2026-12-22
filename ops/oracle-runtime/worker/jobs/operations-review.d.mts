// Types for the site, which reruns these rules to recheck a worker's report (server/runtime/recheck.ts).
export function review(
  ctx: unknown,
  host: Record<string, number | undefined>,
  meta: { workerId: string; executionId: string; missionCode: string; startedAt?: string; finishedAt?: string },
): { summary: string; findings: string[]; markdown: string };
