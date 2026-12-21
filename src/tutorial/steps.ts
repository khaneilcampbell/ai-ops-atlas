import type { View } from "../state";

// The Atlas tutorial (Khaneil, 2026-12-21: "a tutorial option to walk me through how to use Atlas").
// A short walkthrough over the real screens: each step opens its page, lights up the part it is about
// and says in plain words what it is for. It only shows things; it never creates, approves or changes
// anything. When a step's part isn't on screen (a phone, a hidden section), its card shows centred.

export interface TutorialStep {
  id: string;
  title: string;
  body: string;
  /** The page to open first, if the step is about one. */
  view?: View;
  /** CSS selectors for the part to light up, tried in order; the first visible one wins. */
  target?: string[];
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: "welcome",
    title: "Welcome to Atlas",
    body: "Atlas is your AI operations team. You say what you want done, agents plan it, you approve the plan, they do the work and you review the result. This walkthrough shows the few places you need. It takes about two minutes and changes nothing.",
  },
  {
    id: "ask",
    title: "1. Say what you want done",
    body: "Type an outcome in plain words, like \u201cGet 3 new Etsy listings live this week under $5\u201d, then press Plan mission. Or tap a ready-made mission under the box. Atlas writes a step-by-step plan; nothing starts until you approve it.",
    view: "overview",
    target: [".ask-box"],
  },
  {
    id: "needs",
    title: "2. Approve and decide in Needs you",
    body: "Every approval, decision and finished result waiting on you is in this one list. A number means something is waiting. Open it, read the plan, then say yes or no.",
    view: "overview",
    target: [".needs-open", ".phone-tabs [aria-label^='Needs you']"],
  },
  {
    id: "briefing",
    title: "3. Read today\u2019s briefing",
    body: "What matters, what needs you and what happened. The seven stages show where each mission is, from goal to plan, approve, run, review, deliver and learn. Every line opens the record it came from.",
    view: "overview",
    target: [".card.today"],
  },
  {
    id: "switch",
    title: "4. Map, Mission and Business",
    body: "These three buttons switch between the city map of your agents, Mission Control (where you start each day) and your business numbers.",
    target: [".view-switch", ".phone-tabs"],
  },
  {
    id: "sections",
    title: "5. Everything else is on the left",
    body: "Projects, Compass (your goals, and Career Studio), Agents, Auto (automations), Tasks, Intel, Grid and Settings. You don\u2019t need them to run a mission; they\u2019re where you look deeper. Settings \u2192 Atlas Studio lets you pick a simpler Executive, Operator or Engineer layout.",
    target: ["nav.sidebar:not(.phone-tabs)", ".phone-tabs"],
  },
  {
    id: "search",
    title: "6. Find anything",
    body: "Search agents, projects, repositories and buildings. \u2318K jumps here from anywhere, and \u2318\u21e7K opens Ask Atlas.",
    target: ["label.search"],
  },
  {
    id: "safety",
    title: "You stay in control",
    body: "Atlas never sends an email, spends money or deletes anything without your yes. Missions stay inside the budget you set, and the emergency stop at the bottom of Needs you pauses everything at once.",
  },
  {
    id: "finish",
    title: "Try it now",
    body: "Create your first mission: one sentence in the Ask box is enough. You can replay this walkthrough any time from Tutorial in the left pane (More on iPhone).",
    view: "overview",
    target: [".ask-box"],
  },
];

/** The step index to move to, kept inside the walkthrough. */
export const clampStep = (n: number): number => Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, n));

/** Window event that opens the tutorial from anywhere (the left pane, the iPhone More sheet, Start here). */
export const OPEN_TUTORIAL_EVENT = "atlas-open-tutorial";
