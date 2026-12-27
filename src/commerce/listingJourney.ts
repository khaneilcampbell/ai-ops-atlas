// The listing dry run as a Journey card (Workflow Intelligence, design A, Khaneil picked 2026-12-27):
// three plain answers, numbered steps, details folded. Pure: built from one package and its plan.

import type { DryRunPlan, PlannedCall } from "./listingDryRun";
import type { ListingPackage } from "./listingPackage";

export interface JourneyAnswer {
  label: string;
  big: string;
  why: string;
  tone: "good" | "warn" | "bad";
}

export interface JourneyStep {
  label: string;
  who: "Atlas, not sent" | "Khaneil";
}

export interface ListingJourney {
  heading: string;
  answers: JourneyAnswer[];
  steps: JourneyStep[];
  calls: PlannedCall[];
  refusals: string[];
}

const MB = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

function callLabel(c: PlannedCall, pkg: ListingPackage): string {
  if (c.endpoint === "uploadListingFile") {
    const f = pkg.files.find((x) => x.name === c.body.file);
    return `Upload ${String(c.body.file)}${f ? ` (${MB(f.bytes)})` : ""} to the draft`;
  }
  if (c.endpoint === "uploadListingImage") return `Upload photo ${String(c.body.image)}`;
  if (c.endpoint === "createDraftListing") return "Create the Etsy draft";
  return `Update the draft: ${Object.keys(c.body).join(", ")}`;
}

// Blockers that an Atlas call clears are already shown as that call; the rest are Khaneil's.
const PERSON_STEP: Record<string, string> = {
  "No listing photo confirmed attached": "Check the photos on the listing",
  "No unedited photo taken by the seller": "Add your own unedited photo",
  "Creator classification not chosen in the listing editor": "Pick the creator classification in Etsy",
  "Khaneil has not approved this revision": "Approve this revision, then publish yourself",
};

export function listingJourney(pkg: ListingPackage, plan: DryRunPlan): ListingJourney {
  const live = pkg.status === "published";
  const draft: JourneyAnswer = live
    ? { label: "On Etsy", big: "Live", why: `Listing ${pkg.listingId}, published by ${pkg.ownerApproval?.by ?? "a person"}`, tone: "good" }
    : plan.outcome === "refused"
      ? { label: "Etsy draft", big: "Refused", why: plan.refusals[0] ?? "", tone: "bad" }
      : plan.outcome === "create_draft"
        ? { label: "Etsy draft", big: "New draft", why: "None exists for this product yet", tone: "warn" }
        : { label: "Etsy draft", big: `Reused ${plan.listingId}`, why: "No second listing is made", tone: "good" };
  const n = plan.calls.length;
  const would: JourneyAnswer = live ? { label: "Atlas would do", big: "Nothing", why: "Published; Atlas never edits a live listing", tone: "good" } : { label: "Atlas would do", big: n === 0 ? "Nothing" : `${n} step${n === 1 ? "" : "s"}, not sent`, why: "A dry run: nothing goes to Etsy", tone: "good" };
  const left = plan.publishBlockers.length;
  const before: JourneyAnswer = live
    ? { label: "Still open", big: left === 0 ? "Nothing" : `${left} left`, why: "Fixes after publishing", tone: left === 0 ? "good" : "warn" }
    : { label: "Before publishing", big: left === 0 ? "Ready for you" : `${left} left`, why: "You publish in Etsy, never Atlas", tone: left === 0 ? "good" : "warn" };

  const steps: JourneyStep[] = (live ? [] : plan.calls).map((c) => ({ label: callLabel(c, pkg), who: "Atlas, not sent" as const }));
  for (const b of plan.publishBlockers) {
    if (b.startsWith("Buyer files not attached") && plan.calls.some((c) => c.endpoint === "uploadListingFile")) continue;
    if (b === "No marketplace draft yet" && plan.calls.some((c) => c.endpoint === "createDraftListing")) continue;
    const code = /^Code (\S+) is promised/.exec(b);
    steps.push({ label: code ? `Create ${code[1]} in Etsy` : (PERSON_STEP[b] ?? b), who: "Khaneil" });
  }
  return {
    heading: `${pkg.brand} · ${pkg.sku} · revision ${pkg.revision}`,
    answers: [draft, would, before],
    steps,
    calls: live ? [] : plan.calls,
    refusals: live ? [] : plan.refusals,
  };
}
