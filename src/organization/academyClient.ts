import { useCallback, useEffect, useState } from "react";
import { useRefreshOnChange } from "../entities/changes";
import type { AssessmentEvidence } from "../academy/maturity";
import { ACADEMY } from "../academy/registry";
import { isHostedWeb } from "../lib/env";
import { assessmentsFromAcademy } from "./academyGrades";
import type { Assessment } from "./grades";

// Grade evidence for the Company view: the Academy evidence of every enrolled agent, read by the
// signed-in web page (the route is Khaneil-only). It answers 503 until migration 0019 is applied, and
// the Mac app has no route for it yet, so both read as "off" with a plain reason, never as a grade.

export type GradeEvidenceState =
  | { state: "loading" }
  | { state: "off"; message: string }
  | { state: "error"; message: string }
  | { state: "ready"; assessments: Assessment[] };

const message = (e: unknown) => (e instanceof Error && e.name === "TimeoutError" ? "The site didn't answer within 15 seconds." : e instanceof Error ? e.message : String(e));

export async function fetchGradeEvidence(fetcher: typeof fetch = fetch, web: () => boolean = isHostedWeb): Promise<GradeEvidenceState> {
  if (!web()) return { state: "off", message: "Grades come from Academy assessments, read by the hosted Atlas page." };
  const agents = ACADEMY.enrollments.map((e) => e.agent);
  try {
    const all: Assessment[] = [];
    for (const agent of agents) {
      const r = await fetcher(`/api/data/academy/agents/${encodeURIComponent(agent)}/evidence`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
      const body = ((await r.json().catch(() => null)) ?? {}) as { assessments?: AssessmentEvidence[]; message?: string };
      if (r.status === 503) return { state: "off", message: body.message ?? "The Academy tables aren't in the database yet." };
      if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
      all.push(...assessmentsFromAcademy(body.assessments ?? []));
    }
    return { state: "ready", assessments: all };
  } catch (e) {
    return { state: "error", message: message(e) };
  }
}

export function useGradeEvidence(): GradeEvidenceState {
  const [s, setS] = useState<GradeEvidenceState>({ state: "loading" });
  const refresh = useCallback(() => void fetchGradeEvidence().then(setS), []);
  useEffect(refresh, [refresh]);
  useRefreshOnChange(["agent", "run"], refresh);
  return s;
}
