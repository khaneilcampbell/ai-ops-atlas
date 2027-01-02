import { load, save } from "../lib/storage";
import type { TutorialStep } from "./steps";

// Quick tutorials for Atlas tools (Khaneil, 2027-01-02: "Add quick tutorial when using tools in Atlas
// like the knowledge reviewer so I can understand how to leverage the technology feature better").
// Layout A "How it works" tour: a small button beside each tool's title runs a short spotlight tour
// over the real screen, on the same card as the Atlas walkthrough (src/tutorial/steps.ts). Each tour
// opens by itself once, the first time the tool is opened on this device, and then only from the
// button. A tour only shows things: it never approves, sends, starts or changes anything.
// Steps never name a page (`view`): a tool's tour stays on the tool. A part that isn't on screen
// (nothing waiting yet, a phone) shows its card centred, so every step still reads on its own.

export type ToolId = "knowledge-review" | "add-knowledge" | "library" | "compass" | "explorer" | "workflows" | "tasks";

export interface ToolTour {
  id: ToolId;
  /** The tool's name as its screen shows it; the card's tag. */
  name: string;
  steps: readonly TutorialStep[];
}

export const TOOL_TOURS: Record<ToolId, ToolTour> = {
  "knowledge-review": {
    id: "knowledge-review",
    name: "Knowledge review",
    steps: [
      {
        id: "what",
        title: "What Knowledge review is for",
        body: "This is where you decide what your agents know. Books, exports, notes and reports you add are screened into short passages, and each one waits here until you approve or reject it. Agents in its area can read a waiting passage at once, marked unreviewed.",
      },
      {
        id: "answers",
        title: "Three answers at a glance",
        body: "How many passages are waiting for you, how many you've approved, and how many agents can read something. Start with the first number: that's your to-do list.",
        target: [".kr-answers"],
      },
      {
        id: "add",
        title: "Add knowledge",
        body: "Drop or choose files, paste text, or pick a book to study. Everything is read and screened on this device, every passage is pre-ticked, and only what you leave ticked is sent.",
        target: [".kr-import", ".kr-import-btn"],
      },
      {
        id: "tabs",
        title: "Waiting, Approved, Rejected",
        body: "Waiting is what still needs you. Approved shows who can read each passage, where you can change readers or revoke it. Rejected keeps a record of what you turned down.",
        target: [".kr-bar .kr-tabs"],
      },
      {
        id: "decide",
        title: "Approve or reject each passage",
        body: "Approve marks it trusted. Approve as my decision keeps it as your own verified decision. Tick agent chips to keep it to just them; with none ticked, every agent in its area reads it. Reject takes it back from every agent.",
        target: [".kr-card"],
      },
      {
        id: "more",
        title: "Get more from it",
        body: "Link a batch to a mission or objective when you add it, so its agents see why it matters. Use More on a card to set how sure you are, its privacy and when to review it again. A whole batch can be approved at once with the same readers.",
      },
    ],
  },
  "add-knowledge": {
    id: "add-knowledge",
    name: "Add knowledge",
    steps: [
      {
        id: "modes",
        title: "Files or a book",
        body: "Files or paste takes exports, notes, documents and links. A book or long document is studied part by part into principle cards. Pick the one that fits what you have.",
        target: [".kr-modes"],
      },
      {
        id: "drop",
        title: "Drop, choose or paste",
        body: "Drop files here or choose them. They're read on this device; the file itself never leaves it. For a web page or a note, paste the text with the https link it came from.",
        target: [".kr-import .kr-drop"],
      },
      {
        id: "tick",
        title: "Untick what shouldn't go",
        body: "Every source shows what was kept, left out or set aside. Passages start ticked; untick any you don't want. Private topics (health, family, personal money, legal) stay out unless you tick the box.",
        target: [".kr-convs", ".kr-import .kr-fmt"],
      },
      {
        id: "readers",
        title: "Link it and choose readers",
        body: "Optionally link the batch to a mission or objective, and tick the agents it's for. The cards still wait for your approval in Waiting before any ticked agent reads them.",
        target: [".kr-import .kr-agents", ".kr-import .kr-link"],
      },
      {
        id: "book",
        title: "Studying a book",
        body: "Study with Yusuf reads the book on his Claude share and shows the cost and a cap before you say yes; Atlas stops before any part that would pass the cap. Plan only, no model costs nothing. Studying runs in the Mac app.",
      },
    ],
  },
  library: {
    id: "library",
    name: "Intelligence Library",
    steps: [
      {
        id: "what",
        title: "Everything your agents produced",
        body: "Every report, file and result an agent or run saved, in one place. Nothing here is made up: each output links to the agent, task and run it came from.",
      },
      {
        id: "search",
        title: "Search first",
        body: "Search titles, agents, tasks, runs and the text inside outputs. It's the quickest way to find something you half remember.",
        target: [".ilib-search"],
      },
      {
        id: "nav",
        title: "Browse by category, collection or agent",
        body: "Recent and Favorites keep what you use. Smart collections group outputs by purpose, and By agent shows one agent's work. Save a search as your own collection to come back to it.",
        target: [".ilib-nav"],
      },
      {
        id: "views",
        title: "Change the view",
        body: "List for reading, Grid and Table for scanning, Timeline for when things happened, Collections for groups, and By run to see every file one run produced together.",
        target: [".ilib-views"],
      },
      {
        id: "knowledge",
        title: "Turn outputs into knowledge",
        body: "Knowledge review, on the left, is where outputs and your own files become something agents can learn from. Open an output and send its summary there, then approve it.",
        target: [".ilib-nav"],
      },
    ],
  },
  compass: {
    id: "compass",
    name: "Atlas Compass",
    steps: [
      {
        id: "what",
        title: "Your direction in one place",
        body: "Compass holds your life vision, the objectives that serve it and the missions that move them. Agents plan against these, so the clearer they are, the better the work.",
      },
      {
        id: "answers",
        title: "Start with the answers",
        body: "The cards on top answer where you stand and what to do next. The last one opens the page you need.",
        target: [".ls-answers"],
      },
      {
        id: "tabs",
        title: "The Compass pages",
        body: "Life Vision is the why. Objectives are measurable goals in each area of life. Decisions, Agent Operations, Reports and Timeline show what's been decided, who's working on it and how it's going.",
        target: [".ls-tabs"],
      },
      {
        id: "new",
        title: "Add an objective",
        body: "New objective starts one in an area of your life. Drafts wait until you confirm them, and a confirmed objective is ready for a mission.",
        target: [".ls-head-actions"],
      },
      {
        id: "more",
        title: "Get more from it",
        body: "Link knowledge and missions to an objective so agents know why the work matters, and check Reports each week to see which objectives are moving and which need a decision.",
      },
    ],
  },
  explorer: {
    id: "explorer",
    name: "Intelligence Explorer",
    steps: [
      {
        id: "what",
        title: "A map of how Atlas connects",
        body: "Every agent, automation, store of memory, data source and goal, and the links between them. It's read from the catalog and live records; anything without evidence says so.",
      },
      {
        id: "modes",
        title: "Pick a view",
        body: "Architecture shows the whole system. Agents, Memory, Flows and Missions follow one kind of thing through it. System Health lists what's failing or has no proof yet. Switch to 3D to see it all at once.",
        target: [".ix-bar"],
      },
      {
        id: "dir",
        title: "Search and filter",
        body: "Search by name, or tap a state to show only what's proven, running, configured or failing. The sources at the bottom show where each fact comes from and when it was last read.",
        target: [".ix-dir"],
      },
      {
        id: "inspect",
        title: "Tap a part to inspect it",
        body: "The inspector shows what the part is, what it links to and its evidence, with a way to open its real record.",
        target: [".ix-inspect"],
      },
      {
        id: "colors",
        title: "Read the colors",
        body: "Green is proven, gold is running, grey is configured, red is failing, and faint parts have no evidence yet. Faint and red are where to look first.",
        target: [".ix-legend"],
      },
    ],
  },
  workflows: {
    id: "workflows",
    name: "Workflow Intelligence",
    steps: [
      {
        id: "what",
        title: "See how a goal gets done",
        body: "Pick a goal to see each step, who does it and what it depends on. You can preview it safely or follow a real run.",
      },
      {
        id: "screens",
        title: "Run or Design",
        body: "Run follows goals and missions. Design lets you lay out or change a workflow's steps before it's used.",
        target: [".wf-screen"],
      },
      {
        id: "goal",
        title: "Choose a goal",
        body: "The goal card shows its objective, expected outcome and template. Use the picker to switch goals or open a mission's result.",
        target: [".wf-goal-main"],
      },
      {
        id: "mode",
        title: "Simulation or Live",
        body: "Simulation steps through the plan with mock data: no workflow is called and nothing changes. Live shows a real run from the Task Center, step by step.",
        target: [".wf-goal-side"],
      },
      {
        id: "canvas",
        title: "Follow the canvas",
        body: "Each box is a step. Tap one to see its owner, inputs and state in the inspector; the timeline below shows what happened when.",
        target: [".wf-canvas-card"],
      },
    ],
  },
  tasks: {
    id: "tasks",
    name: "Task Center",
    steps: [
      {
        id: "what",
        title: "Work, owners and runs",
        body: "Every task you or Atlas created, who owns it, and each run, approval and result. Status changes follow fixed rules; no model is called to manage them.",
      },
      {
        id: "new",
        title: "Create a task",
        body: "New task gives work to an agent or a building. Say what done looks like, so the result is easy to check.",
        target: [".task-center .page-head .btn.primary"],
      },
      {
        id: "tiles",
        title: "Tap a number to filter",
        body: "Running, Queued, Awaiting approval and Failed are filters. Awaiting approval is the one that needs you.",
        target: [".task-kpis"],
      },
      {
        id: "filters",
        title: "Find a task",
        body: "Search, or narrow by status, priority, agent, building and date.",
        target: [".task-filters"],
      },
      {
        id: "table",
        title: "Open a task",
        body: "Open any row to see its runs, approve or retry it, attach results and read the agent's memory of it. Finished work feeds the Library.",
        target: [".task-table-card", ".task-empty"],
      },
    ],
  },
};

const SEEN_KEY = "toolTutorials.seen";

/** The tools whose tour has opened on this device. */
export function seenTours(): ToolId[] {
  const v = load<unknown>(SEEN_KEY, []);
  return Array.isArray(v) ? v.filter((x): x is ToolId => typeof x === "string" && x in TOOL_TOURS) : [];
}

/** Whether a tool's tour should open by itself: only the first time, and never under test automation. */
export function shouldAutoOpen(id: ToolId, seen: readonly ToolId[] = seenTours(), automated = isAutomated()): boolean {
  return !automated && !seen.includes(id);
}

export function markSeen(id: ToolId): void {
  const seen = seenTours();
  if (!seen.includes(id)) save(SEEN_KEY, [...seen, id]);
}

// Playwright and other drivers set navigator.webdriver; screenshots and e2e runs see the page as it is.
const isAutomated = () => typeof navigator !== "undefined" && navigator.webdriver === true;
