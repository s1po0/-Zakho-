import * as THREE from "three";
import { model } from "./models";

const LOOKS = ["man-with-a-beard", "blonde-woman", "boy-with-a-cap"];

/** An animated person; `walk` poses it from the stride phase, so it needs no clock of its own. */
export function makePerson(seed: number, look = LOOKS[seed % LOOKS.length]) {
  const { root, animations } = model(look, look === "boy-with-a-cap" ? 1.55 : 1.75);
  root.userData.skinned = true; // skinned meshes cannot be instanced
  root.traverse((o) => { o.castShadow = true; o.frustumCulled = false; });
  const mixer = new THREE.AnimationMixer(root);
  const clips = new Map(animations.map((a) => [a.name, mixer.clipAction(a)]));
  let current: THREE.AnimationAction | undefined;
  const walk = (phase: number, amp: number) => {
    const next = clips.get(amp === 0 ? "idle" : amp > 0.6 ? "sprint" : "walk")!;
    if (next !== current) { current?.stop(); (current = next).play(); }
    const t = amp === 0 ? performance.now() / 1000 : phase / (Math.PI * 2);
    next.time = (amp === 0 ? t : t * next.getClip().duration) % next.getClip().duration;
    mixer.update(0);
  };
  walk(0, 0);
  return { root, walk };
}
