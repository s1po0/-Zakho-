import * as THREE from "three";

/** Image based lighting: a small painted sky (gradient, sun glow, warm ground) prefiltered with PMREM. */
export function skyEnvironment(renderer: THREE.WebGLRenderer) {
  const geo = new THREE.SphereGeometry(10, 32, 16);
  const pos = geo.getAttribute("position");
  const zenith = new THREE.Color("#4f86c6"), horizon = new THREE.Color("#dcebf2"), ground = new THREE.Color("#8a7455");
  const sun = new THREE.Vector3(-0.5, 0.7, 0.5).normalize(), v = new THREE.Vector3(), c = new THREE.Color();
  const colors: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    if (v.y > 0) c.copy(horizon).lerp(zenith, Math.sqrt(v.y));
    else c.copy(horizon).lerp(ground, Math.min(1, -v.y * 4));
    const glow = Math.max(0, v.dot(sun)) ** 24 * 4; // brighter than white: the map is HDR
    colors.push(c.r + glow, c.g + glow * 0.9, c.b + glow * 0.7);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  const scene = new THREE.Scene().add(new THREE.Mesh(geo, mat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene);
  pmrem.dispose();
  geo.dispose();
  mat.dispose();
  return target;
}
