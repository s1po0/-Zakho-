import * as THREE from "three";
import { part } from "./instancer";

// shared by every person, so the whole crowd is a handful of draw calls
const box = (w: number, h: number, d: number, drop = 0) => new THREE.BoxGeometry(w, h, d).translate(0, -drop, 0);
const LEG = box(0.18, 0.85, 0.2, 0.42);
const ARM = box(0.12, 0.65, 0.14, 0.3);
const TORSO = box(0.48, 0.65, 0.26);
const HEAD = box(0.26, 0.28, 0.26);
const HAIR = box(0.28, 0.08, 0.28);

export function makePerson(shirt: number) {
  const root = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, c: number, x: number, y: number) => {
    const m = part(geo, c);
    m.position.set(x, y, 0);
    root.add(m);
    return m;
  };
  const legs = [add(LEG, 0x3a3a40, -0.12, 0.85), add(LEG, 0x3a3a40, 0.12, 0.85)];
  add(TORSO, shirt, 0, 1.18);
  const arms = [add(ARM, shirt, -0.31, 1.47), add(ARM, shirt, 0.31, 1.47)];
  add(HEAD, 0xc98e63, 0, 1.66);
  add(HAIR, 0x221c18, 0, 1.82);
  const walk = (phase: number, amp: number) => {
    const a = Math.sin(phase) * amp;
    legs[0].rotation.x = a; legs[1].rotation.x = -a;
    arms[0].rotation.x = -a; arms[1].rotation.x = a;
  };
  return { root, walk };
}
