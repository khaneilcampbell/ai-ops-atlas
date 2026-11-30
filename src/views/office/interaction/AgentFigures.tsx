import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, useGLTF } from "@react-three/drei";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { buildFigureRig } from "../../../interaction/figureRig";
import { buildClipRig, hasClipSet } from "../../../interaction/clipRig";
import { interactionEngine, useInteraction } from "../../../interaction/store";
import { STATE_LABEL } from "../../../interaction/types";
import { useAtlas } from "../../../state";
import { identityFor } from "../../../registry/identity";
import { tintFigure } from "../figureTint";
import { dressFigure } from "./figureDress";
import { cityFigureFor, type CityFigure } from "../../../registry/cityFigures";

/** The office's rigged figure: the same file and loader options as the desks (views/office/models.tsx), one cache. */
const AGENT_URL = `${import.meta.env.BASE_URL}models/office/agent.glb`;
/**
 * Agents with their own rigged 3D model, by persona id. Each GLB carries walk, idle, sit and standToSit clips on the
 * Mixamo skeleton (interaction/clipRig.ts). Andre Thompson: his icon-style figure (Tripo from his full-body design),
 * skinned in Blender to the Mixamo rig and clips of his first model, 1.83 m. Everyone else wears the office figure.
 */
export const REALISTIC_MODELS: Record<string, string> = { "benjaire-ops-monitor": "models/office/andre.glb" };
const modelUrl = (personaId: string) => (REALISTIC_MODELS[personaId] ? `${import.meta.env.BASE_URL}${REALISTIC_MODELS[personaId]}` : null);
/** Seated hips sit this far above the seat's top (the cushion gives a little). */
const HIP_ABOVE_SEAT = 0.06;
/** More figures than this in one room draw the closest ones only (animation pool). */
export const MAX_FIGURES = 24;

/**
 * Ticks the engine every drawn frame and keeps the frame loop awake while anyone walks, sits or stands, then lets the
 * room go back to drawing on demand. While mounted, the app's background timer stands down.
 */
export function InteractionDriver() {
  const e = useInteraction();
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    e.driven++;
    return () => void e.driven--;
  }, [e]);
  useEffect(() => invalidate(), [e.version, invalidate]);
  useFrame((_, dt) => {
    if (e.tick(dt) || e.busy()) invalidate();
  });
  return null;
}

function Figure({ agentId, accent, look, model, name, onPick, picked }: { agentId: string; accent: string; look: CityFigure | null; model: string | null; name: string; onPick: (id: string) => void; picked: boolean }) {
  const gltf = useGLTF(model ?? AGENT_URL, false, false);
  const rig = useMemo(() => {
    const o = cloneSkinned(gltf.scene);
    if (model && hasClipSet(gltf.animations)) {
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          m.frustumCulled = false;
        }
      });
      return buildClipRig(o, gltf.animations);
    }
    // A named agent wears its own look (the same record as its city character and avatar); others get the accent shirt.
    if (look) dressFigure(o, look);
    else tintFigure(o, accent);
    return buildFigureRig(o, gltf.animations[0]);
  }, [gltf, accent, look, model]);
  const group = useRef<THREE.Group>(null);
  const gait = useRef({ phase: 0, amp: 0, x: NaN, z: NaN, sit: -1, swing: 0 });
  const e = interactionEngine();
  useFrame((_, dt) => {
    const a = e.agents.get(agentId), g = group.current;
    if (!a || !g) return;
    const k = gait.current;
    const moved = Number.isFinite(k.x) ? Math.hypot(a.x - k.x, a.z - k.z) : 0;
    k.x = a.x;
    k.z = a.z;
    const walking = a.speed > 0 && moved < 0.5;
    k.amp += ((walking ? 1 : 0) - k.amp) * Math.min(1, dt * 8);
    if (walking) k.phase = (k.phase + (moved / 0.7) * Math.PI) % (Math.PI * 2);
    const swing = Math.sin(k.phase) * k.amp;
    if (Math.abs(swing - k.swing) > 1e-3 || Math.abs(a.sit - k.sit) > 1e-4) {
      rig.pose(a.sit, swing, k);
      k.swing = swing;
      k.sit = a.sit;
    }
    const h = a.heading, s = a.sit, c = Math.cos(h), sn = Math.sin(h);
    const { x: sx, z: sz, hipY } = rig.sitShift;
    const o = a.objectId ?? a.targetId;
    const seat = (o && e.objects.get(o)?.anchor.height) || 0.5;
    // The engine's point is where the hips go: when seated, move the feet so the hips land on the anchor.
    g.position.set(a.x - (sx * c + sz * sn) * s, (seat + HIP_ABOVE_SEAT - hipY) * s, a.z - (-sx * sn + sz * c) * s);
    g.rotation.y = h;
  });
  const state = e.agents.get(agentId)?.state ?? "idle";
  return (
    <group ref={group} onClick={(ev) => { ev.stopPropagation(); onPick(agentId); }}>
      <primitive object={rig.object} />
      <Html position={[0, 1.95, 0]} center zIndexRange={[25, 0]}>
        <button className={`sc-tag agent ix-figure-tag${picked ? " picked" : ""}`} aria-pressed={picked} onClick={() => onPick(agentId)}>
          {name}<em>{STATE_LABEL[state]}</em>
        </button>
      </Html>
    </group>
  );
}

/** Every agent the engine has in this room, drawn as the rigged figure (pooled to the nearest MAX_FIGURES). */
export function AgentFigures({ roomId, picked, onPick }: { roomId: string; picked: string | null; onPick: (id: string) => void }) {
  const e = useInteraction();
  const { catalog } = useAtlas();
  const camera = useThree((s) => s.camera);
  const here = [...e.agents.values()].filter((a) => a.roomId === roomId);
  const shown = here.length <= MAX_FIGURES ? here : here.sort((p, q) => Math.hypot(p.x - camera.position.x, p.z - camera.position.z) - Math.hypot(q.x - camera.position.x, q.z - camera.position.z)).slice(0, MAX_FIGURES);
  return (
    <>
      {shown.map((a) => {
        const who = identityFor(a.agentId, catalog.agents);
        return <Figure key={a.agentId} agentId={a.agentId} accent={who.accent} look={cityFigureFor(who.personaId)} model={modelUrl(who.personaId)} name={who.name} onPick={onPick} picked={picked === a.agentId} />;
      })}
    </>
  );
}

useGLTF.preload(AGENT_URL, false, false);
