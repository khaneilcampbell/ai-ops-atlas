import { describe, expect, it } from "vitest";
import { verifyReport } from "./engine";
import type { MissionMessage } from "../../src/missions/protocol";

// Agents that make things (Khaneil, 2026-12-17 "build on #742"): Leila's make step has to link the files it
// made. A "done" with only a run id is refused, so a missing render can't pass as a made file.
describe("make step: a live report must link a made file", () => {
  const m = { mode: "live" } as Parameters<typeof verifyReport>[0];
  const t = { work: "commercial.launch_assets", deliverables: JSON.stringify(["product-file-pdf", "listing-mockups"]) } as unknown as Parameters<typeof verifyReport>[1];
  const msg = (evidence: MissionMessage["evidence_refs"]) => ({ deliverable_ids: ["product-file-pdf", "listing-mockups"], evidence_refs: evidence }) as unknown as MissionMessage;

  it("refuses a report with only the n8n run", () => {
    expect(verifyReport(m, t, msg([{ kind: "n8n_execution", ref: "3457" }]))).toEqual(["No made file Atlas can open (a link to the file it rendered)."]);
  });
  it("accepts the rendered PDF and images", () => {
    expect(verifyReport(m, t, msg([
      { kind: "n8n_execution", ref: "3457" },
      { kind: "file", ref: "https://storage.orshot.com/cloud/w-51437/renders/images/x.pdf", title: "Product file (PDF, 6 pages)" },
      { kind: "file", ref: "https://storage.orshot.com/cloud/w-51437/renders/images/x-1.png", title: "Listing image 1 (PNG)" },
    ]))).toEqual([]);
  });
  it("leaves other steps alone", () => {
    expect(verifyReport(m, { ...t, work: "commercial.launch_materials", deliverables: "[]" } as typeof t, msg([{ kind: "n8n_execution", ref: "1" }]))).toEqual([]);
  });
});
