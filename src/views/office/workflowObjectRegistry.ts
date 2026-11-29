import { BOH_KEY } from "../map3d/businessHqPlan";
import { ISC_KEY } from "../map3d/innovationCenterPlan";
import { BOC_WORKFLOW_OBJECTS, type BocObjectConfig } from "./bocWorkflowObjects";
import { K, WALL } from "./innovationInteriorPlan";

/**
 * Selectable workflow objects, per building (Nov 29). Kept apart from the meshes: each entry names an object, where
 * it stands (interior units), its purpose, risk, approval and the n8n workflows it may open. None of the Innovation &
 * Simulation Center's objects has a workflow yet, so each shows as unconfigured with what is missing; nothing here
 * adds a start allow-list entry or claims a workflow exists.
 */
const NONE = "None: no workflow is linked yet, so nothing can run from here.";
export const ISC_WORKFLOW_OBJECTS: readonly BocObjectConfig[] = [
  { id: "isc-desk", kind: "workstation", name: "Agent Workstation Lab desk", level: 0, at: [1.0 * K, -3.3 * K], agents: [], workflows: [], risk: "medium",
    purpose: "Opens one agent's configured workflows (research, analysis, reports) once an agent is assigned to this desk.",
    approval: "Touch ID on the Mac (or Access on the web) before any start; Khaneil approves anything that messages, publishes, spends or changes production.", effects: NONE },
  { id: "isc-wallboard", kind: "wallboard", name: "Workflow Simulation Studio wallboard", level: 0, at: [-3.9 * K, -2 * K], agents: [], workflows: [], risk: "low",
    purpose: "Workflow health and incident review from the verified n8n run summary.", approval: "Read only: the wallboard starts nothing.", effects: "None: it only reads verified run data." },
  { id: "isc-console", kind: "console", name: "n8n Orchestration Lab integration console", level: 1, at: [-3 * K, -2.4 * K], agents: [], workflows: [], risk: "low",
    purpose: "Connection status of the secure start path and n8n, and any configured diagnostic workflows.", approval: "Read only: the console starts nothing.", effects: "None: it only reads connection status." },
  { id: "isc-library", kind: "library", name: "Data & Research Library shelf", level: 1, at: [0, 4.0 * K], agents: [], workflows: [], risk: "low",
    purpose: "Opens Atlas knowledge and research workflows once one is configured.", approval: "Touch ID before any start.", effects: NONE },
  { id: "isc-boardroom", kind: "boardroom", name: "Boardroom mission table", level: 2, at: [0, -3.3 * K], agents: [], workflows: [], risk: "high",
    purpose: "Launches a configured multi-agent mission.",
    approval: "Each step that messages, publishes, spends or changes production needs Khaneil's approval in the Human Review & Approval Room before it runs.", effects: NONE,
    mission: { goal: "No mission is configured yet.", steps: ["Configure a mission workflow in n8n and add it to Atlas's start allow-list"], outputs: ["None yet"], checkpoints: ["Khaneil approves any external action"] } },
  { id: "isc-document", kind: "document", name: "Document & Output Studio", level: 2, at: [3 * K, 2.8 * K], agents: [], workflows: [], risk: "medium",
    purpose: "Opens configured report and artifact workflows (PDF, spreadsheet, report export).", approval: "Touch ID before any start; publishing needs Khaneil's approval.", effects: NONE },
];

/** Every building's workflow objects, by the building's stable map key. Interiors read their objects only from here. */
export const WORKFLOW_OBJECTS: Readonly<Record<string, readonly BocObjectConfig[]>> = { [BOH_KEY]: BOC_WORKFLOW_OBJECTS, [ISC_KEY]: ISC_WORKFLOW_OBJECTS };

/** A building's workflow objects (none for a building without any). */
export const objectsFor = (buildingKey: string): readonly BocObjectConfig[] => WORKFLOW_OBJECTS[buildingKey] ?? [];

/** The ring drawn on the floor under the selected object, in every interior. */
export const SELECTION_RING = "#d4a94c";

/** The height an object's hit target reaches (a desk or table is low, a wallboard or shelf tall). */
export const objectHeight = (o: BocObjectConfig) => (o.kind === "wallboard" || o.kind === "library" ? WALL - .4 : 1.6);
