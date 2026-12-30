import { ingestProblem, type IngestBody } from "../../src/library/model";
import { FILED_EVENT, PRODUCT_STATUS_LABEL } from "../../src/missions/outcome";
import { missionReceipt, type MissionReceipt, type ReceiptReview } from "../../src/missions/receipt";
import type { MissionDetail } from "../../src/missions/types";
import type { Db } from "../data/db";
import { ingestOutputs, type OutputsEnv } from "../outputs";
import { missionDeliverables, missionEvents, missionHandoffs, missionReviews, missionView } from "./engine";

// Mission report in the Intelligence Library (ATLAS-UX-DEL-001 follow-up, Khaneil 2026-12-26: "all three").
// When Khaneil accepts a LIVE mission, Atlas files one Markdown report of what the mission delivered into the
// existing Library (D1 metadata + R2 bytes, server/outputs.ts), tagged with the mission and goal codes. It is
// a copy of nothing new: every line comes from the mission's stored deliverables and its receipt. Dry runs are
// never filed (their outputs are placeholders), and nothing is filed for missions accepted before this, unless
// Khaneil asks. The filed output id is recorded in the mission history (event "mission.filed"), so Mission
// Control and Workflow Intelligence open the same Library document, and only one that really was stored.

export const missionReportKey = (code: string) => `atlas-missions:${code}:report`;

const verdict = (d: MissionDetail["deliverables"][number]) =>
  d.dryRun ? PRODUCT_STATUS_LABEL.simulated : d.verified ? PRODUCT_STATUS_LABEL.verified : "Not verified by Atlas";

/** The report Markdown and the Library ingest body for an accepted live mission; null when nothing should be filed. */
export function missionReportFile(detail: MissionDetail, receipt: MissionReceipt): IngestBody | null {
  const m = detail.mission;
  if (m.mode !== "live" || m.state !== "COMPLETED") return null;
  const real = detail.deliverables.filter((d) => !d.dryRun);
  if (!real.length) return null;
  const lines = [
    `# ${m.code} · ${m.title}`,
    "",
    `**Objective:** ${m.objective}`,
    m.desiredOutcome ? `**Desired outcome:** ${m.desiredOutcome}` : "",
    `**Outcome (Atlas's check):** ${receipt.outcomeLabel}. Accepted by Khaneil${m.completedAt ? ` ${m.completedAt.slice(0, 10)}` : ""}.`,
    `**Cost:** $${receipt.resources.spentUsd.toFixed(2)} of $${receipt.resources.budgetUsd.toFixed(2)}.`,
    "",
    "## Why this outcome",
    ...receipt.reasons.map((r, i) => `${i + 1}. ${r}`),
    "",
    "## Deliverables",
  ];
  for (const d of real) {
    lines.push("", `### ${d.title} (version ${d.version}) · ${verdict(d)}`, "", d.summary?.trim() || "_No summary was filed._");
    const sources = d.evidence.filter((e) => /^https:\/\//i.test(e.ref));
    if (sources.length) lines.push("", "Sources:", ...sources.map((e) => `- ${e.title ? `${e.title}: ` : ""}${e.ref}`));
    const runs = d.evidence.filter((e) => e.kind === "n8n_execution" || e.kind === "run");
    if (runs.length) lines.push("", `Runs: ${runs.map((e) => e.ref).join(", ")}`);
  }
  lines.push("", "---", `Filed by Atlas from mission ${m.code}'s stored records (mission ${m.id}). Unverified work is labelled as such.`);
  const text = lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
  return {
    source: {
      agent: m.coordinator,
      execution: `mission-${m.id}`,
      producedAt: m.completedAt ?? m.updatedAt,
      via: "mission",
      mission: m.code,
      goal: m.goalCode ?? null,
    },
    artifacts: [
      {
        id: `${m.code}-report.md`,
        title: `${m.code}: ${m.title} · mission report`,
        mime: "text/markdown",
        category: "reports",
        tags: ["mission-report", m.code.toLowerCase()],
        text,
        summary: `${receipt.outcomeLabel}. ${real.length} deliverable${real.length === 1 ? "" : "s"}, ${real.filter((d) => d.verified).length} verified by Atlas.`.slice(0, 300),
        outputKey: missionReportKey(m.code),
      },
    ],
  };
}

export interface FilingSeams {
  ingest?: typeof ingestOutputs;
}

/**
 * Files an accepted live mission's report and records the output id in its history. Never throws: the
 * acceptance already happened, and a filing problem is recorded in the history instead.
 */
export async function fileMissionReport(
  env: OutputsEnv,
  db: Db,
  missionId: string,
  names: Map<string, string>,
  seams: FilingSeams = {},
): Promise<{ outputId: string } | { skipped: string }> {
  try {
    if (!env.LIVE) return { skipped: "The Library isn't bound on the site (LIVE)." };
    const detail: MissionDetail = {
      mission: await missionView(db, missionId, names),
      events: await missionEvents(db, missionId, 1000),
      handoffs: await missionHandoffs(db, missionId),
      deliverables: await missionDeliverables(db, missionId),
    };
    const reviews: ReceiptReview[] = await missionReviews(db, missionId);
    const body = missionReportFile(detail, missionReceipt(detail, reviews));
    if (!body) return { skipped: "Not a live mission with real deliverables." };
    const problem = ingestProblem(body);
    if (problem) return { skipped: problem };
    const [r] = await (seams.ingest ?? ingestOutputs)(env, body);
    const stored = r && r.outputId && r.storage === "saved";
    await db.query(
      "INSERT INTO atlas.mission_events (mission_id, kind, actor, detail, event_key) VALUES ($1, $2, 'Atlas', $3, $4) ON CONFLICT (event_key) DO NOTHING",
      stored
        ? [missionId, FILED_EVENT, r.outputId, `filed:${missionId}:${r.outputId}:${r.version ?? 0}`]
        : [missionId, "mission.file_failed", (r?.message ?? `The report wasn't stored (${r?.storage ?? "no answer"}).`).slice(0, 500), null],
    );
    return stored ? { outputId: r.outputId! } : { skipped: r?.message ?? "not stored" };
  } catch (e) {
    return { skipped: e instanceof Error ? e.message : String(e) };
  }
}
