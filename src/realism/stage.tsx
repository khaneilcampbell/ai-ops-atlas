import type { MeetingWall } from "../intelligenceCore/smartBuilding";
import { useMemo, useState, type ReactNode } from "react";
import * as THREE from "three";
import { Canvas } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { usePageVisible } from "../lib/power";
import { useReducedMotion } from "../lib/motion";
import { relative } from "../lib/time";
import { FramePacer } from "../views/map3d/pacer";
import { useAtlas } from "../state";
import { useIntel } from "../intel/state";
import { useN8nRuns } from "../n8n/runs";
import { useTasks } from "../tasks/store";
import { MISSION, MISSION_STATUS_LABEL, missionStatus } from "../commandCenter/mission";
import { agentStatuses, IDENTITY_STATUS_LABEL, type IdentityStatus } from "../registry/agentStatus";
import { buildRegistry } from "../registry/registry";
import { AgentAvatar, useAgentIdentity } from "../components/AgentIdentity";
import { GRAPHICS_PRESETS, setGraphicsPreset, type GraphicsPreset, type GraphicsSpec } from "./graphics";
import type { PowerProfile } from "../lib/power";
import { wallModel } from "./presentationWall";

/**
 * The Realism Engine's shared stage (extracted from the Strategy Center, Nov 30), so every realistic room renders the
 * same way: one canvas setup per graphics preset, one studio environment, one post-processing chain, one agent card
 * and one graphics picker. Rooms only bring their own architecture, lights and camera.
 */

/** The canvas every realistic room draws in: pixel ratio, shadows, tone mapping and post by preset, paced frames. */
export function RealismCanvas({ night, spec, preset, power, camera, children }: {
  night: boolean; spec: GraphicsSpec; preset: GraphicsPreset; power: PowerProfile;
  camera: { position: [number, number, number]; fov: number }; children: ReactNode;
}) {
  const visible = usePageVisible();
  const reduced = useReducedMotion();
  const dpr = Math.min(power.maxDpr, preset === "performance" ? 1 : preset === "balanced" ? 1.5 : 2);
  const sky = night ? "#0d1626" : "#cfdce6";
  return (
    <Canvas
      style={{ position: "absolute", inset: 0, zIndex: 0 }}
      frameloop={visible ? "demand" : "never"}
      dpr={[1, dpr]}
      shadows={spec.shadowMap > 0}
      camera={{ ...camera, near: 0.1, far: 900 }}
      gl={{ antialias: !spec.post, powerPreference: "high-performance" }}
      onCreated={({ gl }) => { gl.toneMapping = spec.post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping; gl.toneMappingExposure = night ? 1.0 : 1.15; }}
    >
      <FramePacer profile={power} running={!reduced} />
      <color attach="background" args={[sky]} />
      <fog attach="fog" args={[sky, 120, 700]} />
      {children}
      {spec.post && (
        // N8AO needs the composer's multisampled buffer: with multisampling 0 and halfRes it fails to set up its target.
        <EffectComposer multisampling={4}>
          <N8AO aoRadius={0.6} intensity={1.4} distanceFalloff={0.6} quality="medium" />
          <Bloom luminanceThreshold={0.92} intensity={0.35} mipmapBlur />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <SMAA />
        </EffectComposer>
      )}
    </Canvas>
  );
}

/** A soft box of light in the studio environment: where daylight or a light strip sits relative to the room. */
export interface Former { position: [number, number, number]; scale: [number, number, number]; rotation?: [number, number, number]; color: string; day: number; night: number }

/**
 * Image-based light for reflections and bounce, built from a few soft boxes placed where the room's windows and
 * lights are (no HDR file to download). Drawn once; only on presets with `environment`.
 */
export function StudioEnvironment({ spec, night, formers }: { spec: GraphicsSpec; night: boolean; formers: Former[] }) {
  if (!spec.environment) return null;
  return (
    <Environment resolution={256} frames={1} environmentIntensity={night ? 0.35 : 0.7}>
      {formers.map((f, i) => <Lightformer key={i} form="rect" intensity={night ? f.night : f.day} color={f.color} position={f.position} rotation={f.rotation} scale={f.scale} />)}
    </Environment>
  );
}

/** Live Atlas inputs shared by realistic rooms: every agent's status, the tasks, and the presentation wall model. */
export function useLiveAtlas(seated: number, meeting: MeetingWall | null = null) {
  const { catalog, repos } = useAtlas();
  const { telemetry } = useIntel();
  const n8n = useN8nRuns();
  const tasks = useTasks();
  const [now] = useState(() => Date.now());
  const statuses = useMemo(() => agentStatuses(catalog.agents, new Map(buildRegistry(catalog, repos, telemetry).map((e) => [e.profile.id, e.telemetry]))), [catalog, repos, telemetry]);
  const ms = missionStatus(n8n, now);
  const lastRun = ms.workflow?.runs.find((r) => r.stoppedAt)?.stoppedAt ?? null;
  const wall = useMemo(() => wallModel({
    mission: ms.status === "not-connected" || ms.status === "loading" ? null : { name: MISSION.name, status: ms.status, statusLabel: MISSION_STATUS_LABEL[ms.status], lastRun: lastRun ? relative(lastRun) : null },
    tasks: tasks.map((t) => ({ title: t.title, status: t.status, agentName: t.agentName, createdAt: t.createdAt })),
    statuses: catalog.agents.filter((a) => a.status !== "retired").map((a) => statuses.get(a.id)?.status ?? "unknown"),
    seated,
    meeting,
    asOf: new Date(now).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
  }), [ms.status, lastRun, tasks, catalog.agents, statuses, seated, meeting, now]);
  const statusOf = (id: string): IdentityStatus => statuses.get(id)?.status ?? "unknown";
  const openTasksOf = (id: string) => tasks.filter((t) => t.agentId === id && !["completed", "cancelled"].includes(t.status)).length;
  return { catalog, tasks, statuses, statusOf, openTasksOf, wall };
}

/** The card for an agent's seat or desk: portrait, role, live status, open tasks, and the ways into Atlas. */
export function AgentCard({ agentId, role, where, status, openTasks, onClose }: { agentId: string; role: string; where?: string; status: IdentityStatus; openTasks: number; onClose: () => void }) {
  const { setView, select } = useAtlas();
  const who = useAgentIdentity(agentId);
  return (
    <aside className="sc-card">
      <button className="sc-x" onClick={onClose} aria-label="Close">×</button>
      <div className="sc-who"><AgentAvatar identity={who} size={48} status={status} /><div><b className="selectable">{who.name}</b><span>{role}</span><small>{IDENTITY_STATUS_LABEL[status]} · {openTasks} open task{openTasks === 1 ? "" : "s"}{where ? ` · ${where}` : ""}</small></div></div>
      <div className="sc-actions">
        <button onClick={() => { select({ kind: "agent", id: agentId }); setView("agents"); }}>Open agent</button>
        <button onClick={() => setView("tasks")}>Open Task Center</button>
      </div>
    </aside>
  );
}

/** The graphics preset picker shown in every realistic room, with a note when Atlas is capping the choice. */
export function GraphicsPicker({ chosen, preset }: { chosen: GraphicsPreset; preset: GraphicsPreset }) {
  return (
    <label className="sc-preset">Graphics
      <select value={chosen} onChange={(e) => setGraphicsPreset(e.target.value as GraphicsPreset)} aria-label="Graphics preset">
        {GRAPHICS_PRESETS.map((g) => <option key={g.preset} value={g.preset}>{g.label}</option>)}
      </select>
      {preset !== chosen && <small>Drawing {GRAPHICS_PRESETS.find((g) => g.preset === preset)!.label} to keep Atlas smooth</small>}
    </label>
  );
}
