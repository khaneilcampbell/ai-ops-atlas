import * as THREE from "three";
import type { FigureRig } from "./figureRig";

/**
 * A figure driven entirely by its own skeletal clips: a realistic model rigged in Mixamo with real walk, idle, sit
 * and stand-to-sit animations (public/models/office/<persona>.glb). It gives the same FigureRig the procedural rig
 * does, so the engine and the room don't change:
 * - standing still holds the idle clip's first frame;
 * - walking plays the in-place walk clip, its time locked to the stride (distance walked), weighted by gait;
 * - sitting down scrubs the stand-to-sit clip by the engine's sit blend (and back again when standing up);
 * - seated holds the sitting idle clip's first frame.
 * Frames are set by time, not played on a clock, so the room keeps drawing on demand.
 */
export const CLIP_NAMES = { walk: "walk", idle: "idle", sit: "sit", standToSit: "standToSit" } as const;

export const CLIP_RIG_NOTE = "This agent is a realistic rigged model (Mixamo): walking, sitting down and standing up play its own skeletal clips.";

/** True when a model carries the clips buildClipRig needs. */
export function hasClipSet(clips: readonly THREE.AnimationClip[]): boolean {
  const names = new Set(clips.map((c) => c.name));
  return [CLIP_NAMES.walk, CLIP_NAMES.idle, CLIP_NAMES.sit].every((n) => names.has(n));
}

/** Drops position tracks except the hips' height, so in-place clips never slide the figure off the engine's point. */
function inPlace(clip: THREE.AnimationClip): THREE.AnimationClip {
  const c = clip.clone();
  c.tracks = c.tracks.filter((t) => !t.name.endsWith(".position") || /hips/i.test(t.name));
  for (const t of c.tracks) {
    if (!/hips/i.test(t.name) || !t.name.endsWith(".position")) continue;
    const v = t.values, x0 = v[0], z0 = v[2];
    for (let i = 0; i < v.length; i += 3) {
      v[i] = x0;
      v[i + 2] = z0;
    }
  }
  return c;
}

export function buildClipRig(scene: THREE.Object3D, clips: readonly THREE.AnimationClip[]): FigureRig {
  const byName = new Map(clips.map((c) => [c.name, c]));
  const mixer = new THREE.AnimationMixer(scene);
  const action = (name: string, keepRoot = false) => {
    const clip = byName.get(name);
    if (!clip) return null;
    const a = mixer.clipAction(keepRoot ? clip : inPlace(clip));
    a.play();
    a.setEffectiveWeight(0);
    a.paused = true;
    return a;
  };
  const idle = action(CLIP_NAMES.idle)!;
  const walk = action(CLIP_NAMES.walk)!;
  const sit = action(CLIP_NAMES.sit, true)!;
  // Without a transition clip, sitting down blends idle into the seated frame.
  const down = action(CLIP_NAMES.standToSit, true);

  let bones = 0, hips: THREE.Object3D | null = null;
  scene.traverse((n) => {
    if ((n as THREE.Bone).isBone) {
      bones++;
      if (!hips && /hips/i.test(n.name)) hips = n;
    }
  });
  const set = (a: THREE.AnimationAction | null, w: number, t: number) => {
    if (!a) return;
    a.setEffectiveWeight(w);
    a.time = Math.max(0, Math.min(t, a.getClip().duration - 1e-3));
  };
  const apply = (s: number, swing: number, gait?: { phase: number; amp: number }) => {
    const amp = gait ? gait.amp : Math.min(1, Math.abs(swing));
    const phase = gait ? gait.phase : 0;
    const standW = 1 - s;
    if (down && s > 0 && s < 1) {
      // Mid-way: the transition clip carries the whole pose.
      for (const a of [idle, walk, sit]) set(a, 0, 0);
      set(down, 1, s * down.getClip().duration);
    } else {
      if (down) set(down, 0, 0);
      set(idle, standW * (1 - amp), 0);
      set(walk, standW * amp, (phase / (Math.PI * 2)) * walk.getClip().duration);
      set(sit, s, 0);
    }
    mixer.update(0);
  };

  const holder = new THREE.Group();
  holder.add(scene);
  const hipWorld = () => (hips ? (hips as THREE.Object3D).getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, 0.9, 0));

  apply(0, 0);
  scene.position.set(0, 0, 0);
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true);
  const standHip = hipWorld();
  scene.position.set(-standHip.x, -box.min.y, -standHip.z);
  scene.updateMatrixWorld(true);
  const standHipY = hipWorld().y;
  apply(1, 0);
  scene.updateMatrixWorld(true);
  const sitHip = hipWorld();
  apply(0, 0);
  return { object: holder, sitShift: { x: sitHip.x, z: sitHip.z, hipY: sitHip.y }, standHipY, pose: apply, bones };
}
