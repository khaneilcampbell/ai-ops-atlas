import { useEffect, useSyncExternalStore } from "react";
import { load, writeWithRoom } from "../lib/storage";
import { taskService, useTasks } from "../tasks/store";
import { KHANEIL, type StoredTask } from "../tasks/types";
import { InteractionEngine, type EngineSnapshot, type WorkBridge, type WorkStatus } from "./engine";

/**
 * The app's one interaction engine, saved on this device (like the Task Center's tasks), and its bridge to the Task
 * Center. Work at an object becomes a Task Center task assigned to the agent and filed under the building; the Task
 * Center's own approval, idempotency and secure n8n start decide if and when anything runs, and the task's status is
 * the only thing that moves the agent's work state on.
 */
const KEY = "interaction";

/** Files Work as a Task Center task. Exported for tests with a memory-backed service. */
export function taskBridge(svc = taskService()): WorkBridge {
  return {
    create(req) {
      const r = svc.create(
        {
          title: req.title,
          description: `Started from ${req.object.label} in the ${req.object.roomName} (${req.object.buildingName}, ${req.object.floorName}). Atlas shows the agent working there while this task runs.`,
          agentId: req.agentId,
          buildingId: req.object.buildingId,
          buildingName: req.object.buildingName,
          workflow: req.workflow ?? { kind: "manual", id: "", label: "Manual work" },
          requiresApproval: req.requiresApproval,
          source: "manual",
        },
        KHANEIL,
      );
      return r.ok ? { ok: true, taskId: r.task.id } : { ok: false, error: r.error };
    },
  };
}

/** What a task's status means for the agent, with the run's id or error when n8n or GitHub reported one. */
export function workStatusOf(t: StoredTask | undefined): WorkStatus | undefined {
  if (!t) return undefined;
  const last = t.attempts[t.attempts.length - 1];
  const detail = last?.externalId ? `${last.executor} run ${last.externalId}` : (last?.error ?? t.error);
  return { status: t.status, ...(detail ? { detail } : {}) };
}

let shared: InteractionEngine | null = null;
export function interactionEngine(): InteractionEngine {
  if (!shared) {
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    shared = new InteractionEngine({
      work: taskBridge(),
      load: load<EngineSnapshot | null>(KEY, null),
      // Saved at most twice a second: positions only matter at the end of a walk.
      save: () => {
        if (saveTimer) return;
        saveTimer = setTimeout(() => {
          saveTimer = null;
          writeWithRoom(`atlas:${KEY}`, JSON.stringify(shared!.snapshot()));
        }, 500);
      },
    });
  }
  return shared;
}

/** Re-renders on the engine's discrete changes (states, activities, occupancy), not on every step of a walk. */
export function useInteraction(): InteractionEngine {
  const e = interactionEngine();
  useSyncExternalStore(e.subscribe, e.getVersion, e.getVersion);
  return e;
}

/**
 * Keeps Work activities in step with their Task Center tasks. Mounted once at the app's root, so an agent's state
 * follows its task even while its room is closed.
 */
export function useWorkSync() {
  const tasks = useTasks();
  const e = interactionEngine();
  const version = useSyncExternalStore(e.subscribe, e.getVersion, e.getVersion);
  useEffect(() => {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    e.syncWork((id) => workStatusOf(byId.get(id)));
  }, [tasks, e, version]);
}

/** Ticks the engine once a second while no room is drawing it, so timed actions and autonomy carry on. */
export function useBackgroundTick() {
  useEffect(() => {
    const e = interactionEngine();
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      if (!e.driven && e.agents.size) e.tick((now - last) / 1000);
      last = now;
    }, 1000);
    return () => clearInterval(id);
  }, []);
}

/** Mounted once at the app's root: task sync and the background tick. */
export function InteractionRuntime() {
  useWorkSync();
  useBackgroundTick();
  return null;
}
