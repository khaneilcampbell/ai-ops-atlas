import { planIntake, type IntakePlan } from "../intelligence/knowledgeIntake";
import type { OutputVersion } from "./model";

// Library report → knowledge review (RAG-001 Phase 3, step 5). The smallest bridge: one stored report
// version becomes a submission to the existing review queue (POST /api/data/memory/intake, Khaneil
// only, screened again on the server). Nothing new is stored and no agent reads anything until
// Khaneil approves a passage and names who may read it; from then on mission retrieval finds it like
// any approved knowledge (server/memory/center.ts). The source reference keeps the Library output id
// and version, so a newer version or an archive can be traced back to the memory it fed.

/** The reference stored on the candidate and, after approval, on the memory: library:<output id>@v<version>. */
export const libraryRef = (outputId: string, version: number) => `library:${outputId}@v${version}`;
const REF = /(?:^|:)library:([A-Za-z0-9_-]{1,80})@v(\d{1,6})$/;

/** The Library output and version a memory or candidate came from, or null when it came from elsewhere. */
export function parseLibraryRef(sourceRef: string): { outputId: string; version: number } | null {
  const m = sourceRef.match(REF);
  return m ? { outputId: m[1], version: Number(m[2]) } : null;
}

export interface LibraryIntakeRequest {
  body: { source: { kind: "agent_report"; ref: string; url: string | null; capturedAt: string }; candidates: { text: string; domain: string; epistemic: string; masked: number; note: string }[]; hold?: boolean };
  /** Idempotency key: the same version is sent once. */
  key: string;
  plan: IntakePlan;
}

/**
 * Builds the review submission for one report version, or says why it can't be sent. The report's
 * own words are an agent's output, so every passage arrives as an AI recommendation, never a fact or
 * a decision. Attribution (agent, workflow, run) rides in each passage's note.
 */
export function libraryIntakeRequest(outputId: string, v: OutputVersion): LibraryIntakeRequest | { error: string } {
  if (v.sample) return { error: "Sample outputs from the local preview are never knowledge." };
  if (v.archivedAt) return { error: "This version is archived; send the current one." };
  if (v.confidentiality === "restricted") return { error: "Restricted outputs never go to agents, so they are not sent for review." };
  const text = (v.executiveSummary || v.summary || "").trim();
  if (!text) return { error: "This version has no summary to review." };
  const url = [v.sourceUrl, v.runUrl].find((u) => !!u && u.startsWith("https://")) ?? null;
  const ref = libraryRef(outputId, v.version);
  const plan = planIntake({ kind: "agent_report", ref, url, capturedAt: v.producedAt, turns: [{ role: "assistant", text }] });
  if (!plan.candidates.length) return { error: plan.quarantined.length ? "The summary reads like an instruction, so it was set aside." : "Nothing in the summary is knowledge Atlas can keep." };
  const by = [v.agent, v.workflow, `run ${v.execution}`].filter(Boolean).join(" · ");
  return {
    body: {
      source: { kind: "agent_report", ref, url, capturedAt: v.producedAt },
      candidates: plan.candidates.map((c) => ({ text: c.text, domain: c.domain, epistemic: c.epistemic, masked: c.masked, note: [`From ${v.title} v${v.version} (${by})`, c.note].filter(Boolean).join(". ").slice(0, 300) })),
      // A confidential report waits for Khaneil instead of reaching every agent on arrival.
      ...(v.confidentiality === "confidential" ? { hold: true } : {}),
    },
    key: `library-intake-${outputId}-v${v.version}`,
    plan,
  };
}

export type LibraryKnowledgeState = "current" | "superseded" | "archived" | "missing";

/**
 * Whether the Library version an approved memory came from is still the one to trust: a newer version
 * or an archive means Khaneil should look at the memory again (revoke it, or approve the new version).
 * Never retires anything by itself.
 */
export function libraryKnowledgeState(sourceRef: string, versions: readonly Pick<OutputVersion, "version" | "archivedAt">[]): { state: LibraryKnowledgeState; latest: number | null } | null {
  const ref = parseLibraryRef(sourceRef);
  if (!ref) return null;
  const own = versions.find((x) => x.version === ref.version);
  const latest = versions.filter((x) => !x.archivedAt).reduce<number | null>((a, x) => (a === null || x.version > a ? x.version : a), null);
  if (!own) return { state: "missing", latest };
  if (own.archivedAt) return { state: "archived", latest };
  return { state: latest !== null && latest > ref.version ? "superseded" : "current", latest };
}
