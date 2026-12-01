// Phase 1D: the seam for future environmental audio (building ambience, city sounds). It is kept
// apart from Apple Music on purpose: Atlas never mixes, crossfades, spatialises or syncs protected
// Apple Music audio with visuals. A soundscape only plays Atlas's own synthesised or licensed
// sounds (like the city soundscape in src/sound), and it may at most duck itself while Apple Music
// plays. Nothing implements this yet; docs/atlas-radio.md describes the plan.

export interface SoundscapeLayer {
  id: string;
  /** Map selection key of the building or area it belongs to. */
  area: string;
  start(): void;
  stop(): void;
  /** 0 to 1: Atlas's own sound only. Apple Music's volume is never changed by a soundscape. */
  setLevel(level: number): void;
}

export interface SoundscapeHost {
  /** True while Apple Music is playing, so a layer can lower itself. Read-only for soundscapes. */
  musicPlaying(): boolean;
}
