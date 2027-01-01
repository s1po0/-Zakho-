import * as THREE from "three";

export function makePerson(shirt: number) {
  const root = new THREE.Group();
  const mat = (c: number) => new THREE.MeshLambertMaterial({ color: c });
  const part = (w: number, h: number, d: number, c: number, x: number, y: number, drop = 0) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(0, -drop, 0);
    const m = new THREE.Mesh(geo, mat(c));
    m.position.set(x, y, 0);
    m.castShadow = true;
    root.add(m);
    return m;
  };
  const legs = [part(0.18, 0.85, 0.2, 0x3a3a40, -0.12, 0.85, 0.42), part(0.18, 0.85, 0.2, 0x3a3a40, 0.12, 0.85, 0.42)];
  part(0.48, 0.65, 0.26, shirt, 0, 1.18);
  const arms = [part(0.12, 0.65, 0.14, shirt, -0.31, 1.47, 0.3), part(0.12, 0.65, 0.14, shirt, 0.31, 1.47, 0.3)];
  part(0.26, 0.28, 0.26, 0xc98e63, 0, 1.66);
  part(0.28, 0.08, 0.28, 0x221c18, 0, 1.82);
  const walk = (phase: number, amp: number) => {
    const a = Math.sin(phase) * amp;
    legs[0].rotation.x = a; legs[1].rotation.x = -a;
    arms[0].rotation.x = -a; arms[1].rotation.x = a;
  };
  return { root, walk };
}
