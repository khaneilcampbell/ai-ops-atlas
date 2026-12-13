// A complete proposal for tests: the career slice's draft pull request.

export const sampleProposal = (over: Record<string, unknown> = {}) => ({
  title: "Publish the Atlas mission engine case study as a draft pull request",
  area: "career",
  objective: "Show verified AI engineering evidence for AI engineering roles.",
  proposingAgent: "agent-operations-lead",
  reviewers: ["atlas-health-monitor"],
  problem: "The portfolio has no case study of multi-agent orchestration work.",
  recommendation: "Open one draft pull request adding the reviewed case study page to the website.",
  alternatives: [{ label: "Keep it as a Library document", why_not: "Not visible to employers." }],
  evidence: [{ label: "Reviewed case study draft", ref: "case-study-draft", kind: "deliverable" }],
  assumptions: ["The draft describes only work that is on main."],
  benefits: "A public, reviewable piece of professional evidence.",
  costs: [{ label: "Model calls", value: 0.05, unit: "USD", basis: "estimate" }],
  risks: [{ risk: "Overstated claims", likelihood: "low", mitigation: "Priya checks every claim against merged PRs." }],
  dependencies: ["Khaneil merges the pull request himself."],
  actionPlan: [
    {
      key: "open-pr",
      tool: "github",
      operation: "open_draft_pr",
      params: {
        repo: "khaneilcampbell/khaneilcampbell.com",
        base: "main",
        branch: "atlas-decision/mission-engine-case-study",
        path: "case-studies/mission-engine.html",
        content_sha256: "a".repeat(64),
        title: "Add the Atlas mission engine case study",
        draft: true,
      },
    },
  ],
  successCriteria: ["A draft pull request exists with only the approved page."],
  verificationMethod: "Atlas reads the pull request and its checks from GitHub with its own read-only token.",
  reassessIf: ["The page content changes."],
  expiresInDays: 7,
  ...over,
});
