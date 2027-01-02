/** Real-scale Delal bridge, bazaar shop fronts with Kurdish signs. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { META } from "../data/zakho";
import { getRivers, elevationAtM, H_BASE } from "../scene/core";
import { LANDMARKS } from "../data/landmarks";

// ---- Pira Delal: about 114 m long and 4.7 m wide, crossing the river at right angles
const LEN = 114, WIDE = 4.7;
const bridge = (() => {
  let best = { d: 1e9, x: META.delal.x as number, z: -META.delal.y, ang: 0 };
  for (const p of getRivers())
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x = (p[i] + p[i + 2]) / 2, y = (p[i + 1] + p[i + 3]) / 2;
      const d = Math.hypot(x - META.delal.x, y - META.delal.y);
      if (d < best.d) best = { d, x, z: -y, ang: Math.atan2(p[i + 2] - p[i], -(p[i + 3] - p[i + 1])) };
    }
  const across = best.ang + Math.PI / 2;
  return { x: best.x, z: best.z, ux: Math.sin(across), uz: Math.cos(across), base: elevationAtM(best.x, -best.z) - H_BASE };
})();

/** Deck height above the river-bank level: ramps up to a high point over the big arch. */
const rise = (s: number) => 9 * Math.max(0, 1 - Math.abs(s) / (LEN / 2)) ** 1.3;

export function bridgeY(x: number, z: number): number | null {
  const dx = x - bridge.x, dz = z - bridge.z;
  const s = dx * bridge.ux + dz * bridge.uz, t = -dx * bridge.uz + dz * bridge.ux;
  return Math.abs(s) <= LEN / 2 && Math.abs(t) <= WIDE / 2 ? bridge.base + rise(s) + 0.2 : null;
}

/** A spot on the bank from which the arches can be seen. */
export const BRIDGE_VIEW = {
  x: bridge.x + bridge.ux * 34 - bridge.uz * 48,
  z: bridge.z + bridge.uz * 34 + bridge.ux * 48,
  lookX: bridge.x,
  lookZ: bridge.z,
};

/** The riverside around the bridge stays open. */
export const nearBridge = (x: number, z: number) => Math.hypot(x - bridge.x, z - bridge.z) < 80;

export function buildBridge() {
  const shape = new THREE.Shape();
  shape.moveTo(-LEN / 2, -3);
  for (let s = -LEN / 2; s <= LEN / 2; s += 3) shape.lineTo(s, rise(s) + 0.2);
  shape.lineTo(LEN / 2, -3);
  // five arches, the central one largest
  for (const [c, r, h] of [[40, 5, 2], [22, 7, 3.5], [0, 12, 7.5], [-22, 7, 3.5], [-40, 5, 2]]) {
    const hole = new THREE.Path();
    hole.moveTo(c - r, -2.9);
    hole.lineTo(c + r, -2.9);
    hole.absellipse(c, -2.9, r, h + 2.9, 0, Math.PI, false);
    shape.holes.push(hole);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: WIDE, bevelEnabled: false }).translate(0, 0, -WIDE / 2);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: "#b9a27e" }));
  mesh.position.set(bridge.x, bridge.base, bridge.z);
  mesh.rotation.y = Math.atan2(-bridge.uz, bridge.ux);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// ---- bazaar shop fronts
const bazaar = LANDMARKS.find((l) => l.id === "bazaar")!;
export const BAZAAR = { x: bazaar.mx, z: -bazaar.my };
const NAMES = ["چایخانەی دەلال", "کەبابخانە", "بازاڕی زێڕ", "نانەواخانە", "کتێبخانە", "شیرینی زاخۆ", "مارکێت", "جلوبەرگی کوردی"];
const AWNING = ["#a8432f", "#2f6d7a", "#b9853f", "#4f7a46"];
const body = new THREE.BoxGeometry(5, 3.2, 3).translate(0, 1.6, 0);
const door = new THREE.PlaneGeometry(2.2, 2.3).translate(0, 1.15, 1.52);
const awning = new THREE.BoxGeometry(5.2, 0.15, 1.4).translate(0, 2.55, 2.1);
const board = new THREE.PlaneGeometry(4.6, 0.7).translate(0, 3.0, 1.55);
const wallMat = new THREE.MeshStandardMaterial({ color: "#e0cfae" });
const doorMat = new THREE.MeshStandardMaterial({ color: "#3b2c22" });
const awnMat = new THREE.MeshStandardMaterial();
let signs: THREE.Material | null = null;

/** All shop signs in one texture, one row per name. */
function signAtlas() {
  if (signs) return signs;
  const c = document.createElement("canvas");
  c.width = 512; c.height = 78 * NAMES.length;
  const g = c.getContext("2d")!;
  g.font = "bold 46px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.direction = "rtl";
  NAMES.forEach((name, i) => {
    g.fillStyle = AWNING[i % AWNING.length];
    g.fillRect(0, i * 78, 512, 78);
    g.fillStyle = "#fff6e0";
    g.fillText(name, 256, i * 78 + 42);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return (signs = new THREE.MeshBasicMaterial({ map: t }));
}

export interface Shop { x: number; y: number; z: number; rot: number; i: number }

/** All shops of one chunk in four draw calls; each front (+Z) faces its street. */
export function buildShops(list: Shop[]) {
  if (!list.length) return [];
  const o = new THREE.Object3D(), color = new THREE.Color();
  const [walls, doors, awnings] = [[body, wallMat], [door, doorMat], [awning, awnMat]].map(
    ([geo, mat]) => new THREE.InstancedMesh(geo as THREE.BufferGeometry, mat as THREE.Material, list.length)
  );
  const boards: THREE.BufferGeometry[] = [];
  list.forEach((s, n) => {
    o.position.set(s.x, s.y, s.z);
    o.rotation.y = s.rot;
    o.updateMatrix();
    for (const m of [walls, doors, awnings]) m.setMatrixAt(n, o.matrix);
    awnings.setColorAt(n, color.set(AWNING[s.i % AWNING.length]));
    const row = s.i % NAMES.length, b = board.clone().applyMatrix4(o.matrix);
    const uv = b.getAttribute("uv");
    for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (row + 1 - uv.getY(k)) / NAMES.length);
    boards.push(b);
  });
  walls.castShadow = awnings.castShadow = true;
  for (const m of [walls, doors, awnings]) m.computeBoundingSphere();
  const sign = new THREE.Mesh(mergeGeometries(boards)!, signAtlas());
  sign.userData.own = true;
  boards.forEach((b) => b.dispose());
  return [walls, doors, awnings, sign];
}
