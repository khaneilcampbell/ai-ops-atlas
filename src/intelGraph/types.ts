// The Intelligence Explorer graph: one typed, directional model of how Atlas fits together, built
// from the sources of truth Atlas already has (catalog manifests and mission contracts, department
// contracts, capability grants, the hosting list) and overlaid with live evidence (n8n runs, agent
// telemetry, database health, memory records) when that evidence has been read.
//
// It is a derived view, never a second registry: nothing here is stored, and every node and edge
// names the source it came from. Unknown stays unknown: a node with no evidence is never shown as
// working, and an edge is "verified" only when a recorded run or record proves it.

/** Node categories (brief §4). */
export const NODE_KINDS = [
  "control-plane",
  "department",
  "agent",
  "skill",
  "memory-store",
  "knowledge-source",
  "automation",
  "n8n-workflow",
  "github-action",
  "repository",
  "infrastructure",
  "database",
  "integration",
  "objective",
  "mission",
  "task",
  "approval",
  "result",
  "artifact",
] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export const NODE_KIND_LABEL: Record<NodeKind, string> = {
  "control-plane": "Atlas control plane",
  department: "Department",
  agent: "Agent",
  skill: "Agent skill",
  "memory-store": "Memory store",
  "knowledge-source": "Knowledge source",
  automation: "Automation",
  "n8n-workflow": "n8n workflow",
  "github-action": "GitHub Action",
  repository: "Repository",
  infrastructure: "Infrastructure service",
  database: "Database service",
  integration: "External integration",
  objective: "Objective",
  mission: "Mission",
  task: "Task",
  approval: "Approval",
  result: "Execution result",
  artifact: "Report or artifact",
};

/** Typed, directional relationships (brief §4). Read "from <kind> to". */
export const EDGE_KINDS = [
  "orchestrates",
  "delegates-to",
  "reports-to",
  "reads-from",
  "writes-to",
  "retrieves-context-from",
  "produces-knowledge-for",
  "triggers",
  "executes",
  "depends-on",
  "validates",
  "approves",
  "maintains",
  "contributes-to",
  "hands-off-to",
] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

export const EDGE_KIND_LABEL: Record<EdgeKind, string> = {
  orchestrates: "Orchestrates",
  "delegates-to": "Delegates to",
  "reports-to": "Reports to",
  "reads-from": "Reads from",
  "writes-to": "Writes to",
  "retrieves-context-from": "Retrieves context from",
  "produces-knowledge-for": "Produces knowledge for",
  triggers: "Triggers",
  executes: "Executes",
  "depends-on": "Depends on",
  validates: "Validates",
  approves: "Approves",
  maintains: "Maintains",
  "contributes-to": "Contributes to",
  "hands-off-to": "Hands off to",
};

/**
 * Architectural truth (brief §14). Every node and edge carries one.
 * - verified: a recorded run or record proves it worked.
 * - executing: a recorded run is in progress now.
 * - configured: built, declared or published, not yet proven by a record.
 * - failed: the latest recorded run failed, or the source reports it degraded.
 * - awaiting-approval: a recorded item is waiting on Khaneil.
 * - proposed: designed or planned, not built.
 * - unknown: no source has been read, or the source has no answer.
 */
export const TRUTH_STATES = ["verified", "executing", "configured", "failed", "awaiting-approval", "proposed", "unknown"] as const;
export type Truth = (typeof TRUTH_STATES)[number];

export const TRUTH_LABEL: Record<Truth, string> = {
  verified: "Verified operational",
  executing: "Currently executing",
  configured: "Configured, not verified",
  failed: "Failed or degraded",
  "awaiting-approval": "Awaiting approval",
  proposed: "Proposed",
  unknown: "Unknown",
};

/** The eight architecture domains the Architecture view arranges around Atlas (brief §5). */
export const DOMAINS = ["mission-control", "agents", "memory", "automations", "infrastructure", "business", "compass", "engineering"] as const;
export type Domain = (typeof DOMAINS)[number];

export const DOMAIN_LABEL: Record<Domain, string> = {
  "mission-control": "Mission Control",
  agents: "AI Agent Network",
  memory: "Memory & Knowledge",
  automations: "Automations & Workflows",
  infrastructure: "Infrastructure & Data",
  business: "Business Operations",
  compass: "Compass",
  engineering: "Engineering & Projects",
};

/** Where a fact came from. `ref` is a file path, a catalog id or a record id; never a secret or a URL with a query. */
export type SourceId = "catalog" | "contracts" | "departments" | "capabilities" | "hosts" | "architecture" | "n8n" | "telemetry" | "data-health" | "memory" | "missions";

export interface Provenance {
  source: SourceId;
  ref: string;
  /** When the source was read. Null for facts written in the code or manifests. */
  observedAt: string | null;
}

/** Somewhere in Atlas that shows this node in full. Views resolve it; the graph never navigates. */
export type NodeTarget =
  | { kind: "agent"; id: string }
  | { kind: "project"; id: string }
  | { kind: "view"; view: string }
  | { kind: "url"; url: string };

export interface GraphNode {
  /** Stable: `<kind>:<key>`. */
  id: string;
  kind: NodeKind;
  label: string;
  /** One plain sentence. */
  purpose: string | null;
  domain: Domain;
  truth: Truth;
  /** Why it has that truth state, in plain words. */
  truthReason: string;
  /** Owning agent's node id, when one is accountable for it. */
  owner: string | null;
  /** Latest recorded activity that proves something (ISO time), or null. */
  lastEvidenceAt: string | null;
  provenance: Provenance[];
  target: NodeTarget | null;
  /** Catalog id, n8n workflow id, goal code… whatever the source calls it. */
  ref: string;
  /** Portrait path for agents with an identity. */
  portrait?: string;
}

export interface GraphEdge {
  /** Stable: `<from>|<kind>|<to>`. */
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  truth: Truth;
  truthReason: string;
  provenance: Provenance[];
  /** When the relationship was last proven by a record, or null. */
  at: string | null;
  /** Extra meaning on top of the kind: `owner` on contributes-to when the agent is the goal's accountable owner. */
  role?: "owner";
  /** Short note from the source (the play title, the approval category…). */
  note?: string;
}

export type SourceState = "connected" | "loading" | "not-connected" | "error";

/** One data source the graph read, or would read once it is connected. Shown so gaps stay visible. */
export interface SourceStatus {
  id: SourceId;
  label: string;
  state: SourceState;
  observedAt: string | null;
  note: string;
}

export interface IntelGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  sources: SourceStatus[];
  builtAt: string;
}
