// Which node the Intelligence Explorer should open on, set by deep links from other tabs
// (Automations → Flows "Open in INTEL"). Session only, never stored: a catalog id or a graph node id.

type Listener = () => void;
let focus: string | null = null;
const listeners = new Set<Listener>();

export function setExplorerFocus(id: string | null): void {
  focus = id;
  listeners.forEach((l) => l());
}

export function explorerFocus(): string | null {
  return focus;
}

export function subscribeExplorerFocus(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
