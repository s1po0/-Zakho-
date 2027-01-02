/** Real-scale Zakho (1 unit = 1 m, no vertical exaggeration), streamed in 250 m chunks. */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { M2U, H_BASE, elevationAtM, riverDistM, getBuildings, getRoads, getRivers } from "../scene/core";
import { MODEL_B64 } from "../game/modelsData";

import { model } from "./models";
import { SOIL, GRASS } from "./groundTextures";
import { nearBridge, bridgeY, buildBridge, buildShops, BAZAAR, type Shop } from "./landmarks";

export const CHUNK = 250;
const RIVER_W = 16; // half width, metres
const ROAD_W = [14, 12, 10, 8, 6.5, 5, 3]; // by road class
const WALLS = ["#e6d8bc", "#d9c3a0", "#cfd0c8", "#e3c9b0", "#c9b18d", "#eee6d6", "#bfa98c"];

interface Box { x: number; z: number; hw: number; hd: number; rot: number; y: number; h: number; v: number }
export interface Seg { ax: number; az: number; bx: number; bz: number; w: number }
interface Cell { boxes: Box[]; segs: Seg[]; water: Seg[]; shops: Shop[]; shopsBuilt?: boolean }

const cells = new Map<string, Cell>();
const key = (cx: number, cz: number) => cx + "," + cz;
const ci = (v: number) => Math.floor(v / CHUNK);
function cell(cx: number, cz: number): Cell {
  let c = cells.get(key(cx, cz));
  if (!c) cells.set(key(cx, cz), (c = { boxes: [], segs: [], water: [], shops: [] }));
  return c;
}

/** Terrain without the river channel (also the bridge deck height). */
export const deckY = (x: number, z: number) => elevationAtM(x, -z) - H_BASE;
export function terrainY(x: number, z: number) {
  const d = riverDistM(x, -z);
  return deckY(x, z) - (d < RIVER_W + 6 ? 3 * Math.min(1, (RIVER_W + 6 - d) / 8) : 0);
}

function segDist(s: Seg, x: number, z: number) {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
  return { d: Math.hypot(x - s.ax - t * dx, z - s.az - t * dz), x: s.ax + t * dx, z: s.az + t * dz, ang: Math.atan2(dx, dz) };
}

function near<T>(x: number, z: number, pick: (c: Cell) => T[]): T[] {
  const out: T[] = [];
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) {
      const c = cells.get(key(ci(x) + i, ci(z) + j));
      if (c) out.push(...pick(c));
    }
  return out;
}

export function nearestRoad(x: number, z: number) {
  let best: ReturnType<typeof segDist> & { w: number } | null = null;
  for (const s of near(x, z, (c) => c.segs)) {
    const r = segDist(s, x, z);
    if (!best || r.d < best.d) best = { ...r, w: s.w };
  }
  return best;
}
export function nearestSeg(x: number, z: number) {
  let best: { seg: Seg; t: number } | null = null, d = Infinity;
  for (const s of near(x, z, (c) => c.segs)) {
    const r = segDist(s, x, z);
    if (r.d < d) { d = r.d; best = { seg: s, t: Math.hypot(r.x - s.ax, r.z - s.az) / (Math.hypot(s.bx - s.ax, s.bz - s.az) || 1) }; }
  }
  return best;
}
export const onRoad = (x: number, z: number) => near(x, z, (c) => c.segs).some((s) => segDist(s, x, z).d < s.w / 2 + 1);
export const groundAt = (x: number, z: number) => bridgeY(x, z) ?? (onRoad(x, z) ? deckY(x, z) + 0.15 : terrainY(x, z));
/** Deep water blocks movement unless a road (bridge) crosses it. */
export const inWater = (x: number, z: number) => riverDistM(x, -z) < RIVER_W - 2 && !onRoad(x, z) && bridgeY(x, z) === null;

/** Height of the river surface near a point, or null when no water is in range. */
export function waterLevel(x: number, z: number) {
  let best = 450, y: number | null = null;
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++)
      for (const s of cells.get(key(ci(x) + i, ci(z) + j))?.water ?? []) {
        const d = segDist(s, x, z).d;
        if (d < best) { best = d; y = deckY(s.ax, s.az) - 1.6; }
      }
  return y;
}

export const roadsAround = (x: number, z: number) => near(x, z, (c) => c.segs);

/** Push a circle out of nearby buildings. Returns true on contact. */
export function collide(p: { x: number; z: number }, r: number) {
  let hit = false;
  for (const o of near(p.x, p.z, (c) => c.boxes)) {
    const c = Math.cos(o.rot), s = Math.sin(o.rot);
    const dx = p.x - o.x, dz = p.z - o.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) >= o.hw + r || Math.abs(lz) >= o.hd + r) continue;
    const px = o.hw + r - Math.abs(lx), pz = o.hd + r - Math.abs(lz);
    const nx = px < pz ? Math.sign(lx || 1) * px : 0;
    const nz = px < pz ? 0 : Math.sign(lz || 1) * pz;
    p.x += nx * c + nz * s;
    p.z += -nx * s + nz * c;
    hit = true;
  }
  return hit;
}
export function insideBuilding(x: number, y: number, z: number) {
  return near(x, z, (c) => c.boxes).some((o) => {
    const c = Math.cos(o.rot), s = Math.sin(o.rot), dx = x - o.x, dz = z - o.z;
    return y < o.y + o.h && Math.abs(dx * c - dz * s) < o.hw + 0.4 && Math.abs(dx * s + dz * c) < o.hd + 0.4;
  });
}

function index() {
  const B = getBuildings();
  for (let i = 0; i < B.n; i++) {
    const x = B.x[i], z = -B.y[i];
    const hw = B.w[i] / M2U / 2, hd = B.d[i] / M2U / 2;
    if (riverDistM(x, -z) < RIVER_W + Math.min(hw, hd) || nearBridge(x, z)) continue;
    cell(ci(x), ci(z)).boxes.push({ x, z, hw, hd, rot: B.rot[i], y: deckY(x, z), h: Math.max(3, B.h[i]), v: B.variant[i] });
  }
  const lines = (pts: Float32Array, w: number, into: "segs" | "water") => {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], az = -pts[i + 1], bx = pts[i + 2], bz = -pts[i + 3];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 8));
      for (let k = 0; k < n; k++) {
        const s = { ax: ax + ((bx - ax) * k) / n, az: az + ((bz - az) * k) / n, bx: ax + ((bx - ax) * (k + 1)) / n, bz: az + ((bz - az) * (k + 1)) / n, w };
        cell(ci((s.ax + s.bx) / 2), ci((s.az + s.bz) / 2))[into].push(s);
      }
    }
  };
  for (const r of getRoads()) lines(r.pts, ROAD_W[r.cls] ?? 4, "segs");
  for (const r of getRivers()) lines(r, RIVER_W * 2, "water");
}

// ------------------------------------------------------------------ meshes
// The playable world uses real metres. These tileable, neutral textures are
// multiplied by the vertex colours so every chunk can share one material.
function facadeTextures() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const e = document.createElement("canvas");
  e.width = e.height = 256;
  const em = e.getContext("2d")!;
  let seed = 19;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // Pale plaster/stone base; WALLS supplies the actual colour per building.
  g.fillStyle = "#f4f1e9";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 850; i++) {
    const dark = rnd() > 0.48;
    g.fillStyle = dark ? `rgba(65,52,35,${0.025 + rnd() * 0.055})` : `rgba(255,255,255,${0.04 + rnd() * 0.08})`;
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  // Fine masonry joints and a floor ledge make the repeated tile read as a facade.
  g.strokeStyle = "rgba(72,58,42,0.14)";
  g.lineWidth = 1;
  for (let y = 32; y < 256; y += 64) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke();
    for (let x = 18 + (y % 128); x < 256; x += 74) {
      g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 64); g.stroke();
    }
  }
  g.fillStyle = "rgba(60,45,30,0.18)";
  g.fillRect(0, 0, 256, 8);
  g.fillStyle = "rgba(255,255,255,0.38)";
  g.fillRect(0, 8, 256, 3);

  // Recessed window, white frame, two panes and a stone sill.
  g.fillStyle = "rgba(35,27,20,0.30)";
  g.fillRect(56, 40, 144, 180);
  g.fillStyle = "#e8e2d5";
  g.fillRect(62, 46, 132, 168);
  g.fillStyle = "#fffaf0";
  g.fillRect(70, 54, 116, 152);
  const glass = g.createLinearGradient(0, 60, 0, 200);
  glass.addColorStop(0, "#314758");
  glass.addColorStop(0.48, "#1d303f");
  glass.addColorStop(1, "#263b49");
  g.fillStyle = glass;
  g.fillRect(76, 60, 104, 140);
  g.fillStyle = "rgba(190,216,232,0.18)";
  g.beginPath();
  g.moveTo(80, 154); g.lineTo(142, 64); g.lineTo(164, 64); g.lineTo(96, 154);
  g.closePath(); g.fill();
  g.fillStyle = "#fffaf0";
  g.fillRect(76, 126, 104, 5);
  g.fillRect(126, 60, 5, 140);
  g.fillStyle = "rgba(255,255,255,0.48)";
  g.fillRect(58, 214, 140, 9);
  g.fillStyle = "rgba(50,38,25,0.20)";
  g.fillRect(58, 223, 140, 4);

  // Only the glass emits at night; frames and walls remain dark.
  em.fillStyle = "#000";
  em.fillRect(0, 0, 256, 256);
  const glow = em.createLinearGradient(0, 60, 0, 200);
  glow.addColorStop(0, "#8a622c");
  glow.addColorStop(0.5, "#ffe0a0");
  glow.addColorStop(1, "#a87532");
  em.fillStyle = glow;
  em.fillRect(76, 60, 104, 140);
  em.fillStyle = "#000";
  em.fillRect(76, 126, 104, 5);
  em.fillRect(126, 60, 5, 140);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const emissive = new THREE.CanvasTexture(e);
  emissive.wrapS = emissive.wrapT = THREE.RepeatWrapping;
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.anisotropy = 4;
  return { map, emissive };
}
const FACADE = facadeTextures();

function asphaltTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  let seed = 77;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = "#c9c9c3";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    g.fillStyle = rnd() > 0.45 ? `rgba(35,35,32,${0.05 + rnd() * 0.16})` : `rgba(255,255,250,${0.04 + rnd() * 0.12})`;
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  g.strokeStyle = "rgba(35,35,32,0.38)";
  for (let i = 0; i < 5; i++) {
    let x = rnd() * 256, y = rnd() * 256;
    g.lineWidth = 0.7 + rnd();
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += (rnd() - 0.5) * 54; y += (rnd() - 0.5) * 54; g.lineTo(x, y); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const ASPHALT = asphaltTexture();

function roofTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  let seed = 313;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = "#d8d8d0";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = rnd() > 0.5 ? `rgba(45,43,37,${0.04 + rnd() * 0.13})` : `rgba(255,255,245,${0.04 + rnd() * 0.12})`;
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  for (let i = 0; i < 16; i++) {
    const x = rnd() * 256, y = rnd() * 256, r = 10 + rnd() * 34;
    const patch = g.createRadialGradient(x, y, 0, x, y, r);
    patch.addColorStop(0, "rgba(55,52,44,0.12)"); patch.addColorStop(1, "rgba(55,52,44,0)");
    g.fillStyle = patch; g.beginPath(); g.ellipse(x, y, r, r * 0.7, rnd() * Math.PI, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const ROOF = roofTexture();

interface PalmPart { geometry: THREE.BufferGeometry; material: THREE.Material }
interface PalmTemplate { parts: PalmPart[]; minY: number; height: number }
let palmPromise: Promise<PalmTemplate> | null = null;

function makePalmTemplate(root: THREE.Group): PalmTemplate {
  root.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    if (geometry.index) {
      const flat = geometry.toNonIndexed();
      geometry.dispose();
      geometry = flat;
    }
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const list = buckets.get(material) ?? [];
    list.push(geometry);
    buckets.set(material, list);
  });
  const parts: PalmPart[] = [];
  const box = new THREE.Box3();
  for (const [material, geometries] of buckets) {
    const geometry = mergeGeometries(geometries, false);
    geometries.forEach((g) => g.dispose());
    if (!geometry) throw new Error("Could not merge palm geometry");
    geometry.computeBoundingBox();
    box.union(geometry.boundingBox!);
    material.side = THREE.DoubleSide;
    parts.push({ geometry, material });
  }
  if (!parts.length) throw new Error("Palm GLB contains no meshes");
  return { parts, minY: box.min.y, height: Math.max(0.1, box.max.y - box.min.y) };
}

/** Parse the embedded GLB once; the single-file build works from file:// too. */
function loadPalmTemplate(): Promise<PalmTemplate> {
  if (palmPromise) return palmPromise;
  const b64 = MODEL_B64["palm-tree"];
  if (!b64) return Promise.reject(new Error("palm-tree.glb is not embedded"));
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  palmPromise = new Promise<THREE.Group>((resolve, reject) => {
    new GLTFLoader().parse(bytes.buffer, "", (gltf) => resolve(gltf.scene), reject);
  }).then(makePalmTemplate);
  return palmPromise;
}

const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3, 6).translate(0, 1.5, 0);
const crownGeo = new THREE.IcosahedronGeometry(2, 0).scale(1, 1.4, 1).translate(0, 4.6, 0);
const trunkMat = new THREE.MeshStandardMaterial({ color: "#6e533a" });
const crownMat = new THREE.MeshStandardMaterial({ color: "#5b7d3c", flatShading: true });

interface TreeSpot { x: number; z: number; rotation: number; scale: number }

/** Street trees: beside roads and along the river, never on a road or inside a house. */
function treeSpots(data: Cell | undefined): TreeSpot[] {
  const spots: TreeSpot[] = [];
  const add = (x: number, z: number, k: number) => {
    if (onRoad(x, z) || insideBuilding(x, deckY(x, z) + 1, z) || riverDistM(x, -z) < RIVER_W + 2) return;
    spots.push({ x, z, rotation: k, scale: 0.75 + (k % 7) / 14 });
  };
  (data?.segs ?? []).forEach((s, i) => {
    if (i % 3) return;
    const dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz) || 1, off = (i % 2 ? 1 : -1) * (s.w / 2 + 2);
    add(s.ax - (dz / l) * off, s.az + (dx / l) * off, i);
  });
  (data?.water ?? []).forEach((s, i) => {
    const dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz) || 1, off = (i % 2 ? 1 : -1) * (RIVER_W + 5 + (i % 5));
    add(s.ax - (dz / l) * off, s.az + (dx / l) * off, i);
  });
  return spots;
}

/** Three instanced draws per chunk: bark, fronds and dates from the Blender GLB. */
function palmTrees(spots: TreeSpot[], template: PalmTemplate) {
  if (!spots.length) return [];
  const dummy = new THREE.Object3D();
  return template.parts.map(({ geometry, material }) => {
    const m = new THREE.InstancedMesh(geometry, material, spots.length);
    spots.forEach((s, i) => {
      const scale = (5.6 / template.height) * s.scale;
      dummy.position.set(s.x, terrainY(s.x, s.z) - template.minY * scale, s.z);
      dummy.rotation.set(0, s.rotation, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.castShadow = true;
    m.receiveShadow = true;
    m.computeBoundingSphere();
    return m;
  });
}

/** Keep a lightweight procedural fallback until the embedded GLB has parsed. */
function trees(data: Cell | undefined, palm: PalmTemplate | null) {
  const spots = treeSpots(data);
  if (palm) {
    const real = spots.filter((_, i) => i % 3 === 0);
    const palms = spots.filter((_, i) => i % 3 !== 0);
    return [...palmTrees(palms, palm), ...instanceModel("real-tree", 8, real)];
  }
  const dummy = new THREE.Object3D();
  const matrices = spots.map((s) => {
    dummy.position.set(s.x, terrainY(s.x, s.z), s.z);
    dummy.rotation.set(0, s.rotation, 0);
    dummy.scale.setScalar(s.scale);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  });
  return [[trunkGeo, trunkMat], [crownGeo, crownMat]].map(([geo, mat]) => {
    const m = new THREE.InstancedMesh(geo as THREE.BufferGeometry, mat as THREE.Material, matrices.length);
    matrices.forEach((matrix, i) => m.setMatrixAt(i, matrix));
    m.castShadow = true;
    m.computeBoundingSphere();
    return m;
  });
}

/** Street lamps, riverside benches and bazaar stalls, instanced per chunk. */
function props(data: Cell | undefined) {
  const spots: Record<string, THREE.Matrix4[]> = { "modern-street-lamp": [], "city-bench": [], "green-market-stall": [] };
  const o = new THREE.Object3D();
  const beside = (name: string, s: Seg, off: number, side: number) => {
    const dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz) || 1;
    const x = s.ax - (dz / l) * off * side, z = s.az + (dx / l) * off * side;
    if (onRoad(x, z) || insideBuilding(x, deckY(x, z) + 1, z) || riverDistM(x, -z) < RIVER_W + 2) return;
    o.position.set(x, terrainY(x, z), z);
    o.rotation.y = Math.atan2((dz / l) * side, (-dx / l) * side);
    o.updateMatrix();
    spots[name].push(o.matrix.clone());
  };
  (data?.segs ?? []).forEach((s, i) => {
    if (i % 8 === 1) beside("modern-street-lamp", s, s.w / 2 + 0.8, i % 16 < 8 ? 1 : -1);
    if (i % 6 === 3 && s.w <= 10 && Math.hypot(s.ax - BAZAAR.x, s.az - BAZAAR.z) < 220) beside("green-market-stall", s, s.w / 2 + 2, 1);
  });
  (data?.water ?? []).forEach((s, i) => { if (i % 5 === 2) beside("city-bench", s, RIVER_W + 9, i % 2 ? 1 : -1); });
  const size: Record<string, number> = { "modern-street-lamp": 5, "city-bench": 1.1, "green-market-stall": 2.6 };
  const out: THREE.InstancedMesh[] = [];
  for (const [name, list] of Object.entries(spots)) {
    if (!list.length) continue;
    const { root } = model(name, size[name]);
    root.updateMatrixWorld(true);
    root.traverse((n) => {
      const part = n as THREE.Mesh;
      if (!part.isMesh) return;
      const m = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      const at = new THREE.Matrix4();
      list.forEach((spot, i) => m.setMatrixAt(i, at.multiplyMatrices(spot, part.matrixWorld)));
      m.castShadow = true;
      m.computeBoundingSphere();
      out.push(m);
    });
  }
  return out;
}

interface PlantSpot { x: number; z: number; rotation: number; scale: number }

function plantAllowed(x: number, z: number) {
  return !onRoad(x, z) && !insideBuilding(x, deckY(x, z) + 1, z) && riverDistM(x, -z) >= RIVER_W + 2;
}

/** A bounded number of roadside/riverside clumps per chunk; far clumps use LOD. */
function grassSpots(data: Cell | undefined): PlantSpot[] {
  const spots: PlantSpot[] = [];
  const add = (x: number, z: number, k: number) => {
    if (spots.length >= 100 || !plantAllowed(x, z)) return;
    spots.push({ x, z, rotation: k * 1.7, scale: 0.75 + (k % 5) * 0.12 });
  };
  (data?.segs ?? []).forEach((s, i) => {
    if (i % 2) return;
    const dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz) || 1;
    for (let k = 0; k < 5; k++) {
      const t = (k + 0.5) / 5, side = (k % 2 ? 1 : -1) * (s.w / 2 + 1.1 + (k % 3) * 0.7);
      add(s.ax + dx * t - (dz / l) * side, s.az + dz * t + (dx / l) * side, i * 5 + k);
    }
  });
  (data?.water ?? []).forEach((s, i) => {
    if (i % 3) return;
    const dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz) || 1;
    const side = (i % 2 ? 1 : -1) * (RIVER_W + 4 + (i % 4));
    add(s.ax - (dz / l) * side, s.az + (dx / l) * side, i + 300);
  });
  return spots;
}

function windMaterial(source: THREE.Material, list: THREE.MeshStandardMaterial[]) {
  const material = source.clone() as THREE.MeshStandardMaterial;
  material.side = THREE.DoubleSide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uWindTime;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 windBase = instanceMatrix[3].xz;
        #else
          vec2 windBase = vec2(0.0);
        #endif
        float windHeight = max(position.y, 0.0);
        transformed.x += sin(uWindTime * 1.8 + windBase.x * 0.32 + windBase.y * 0.27) * windHeight * 0.10;
        transformed.z += cos(uWindTime * 1.3 + windBase.x * 0.21) * windHeight * 0.045;`);
    material.userData.windShader = shader;
  };
  material.customProgramCacheKey = () => "zakho-grass-wind";
  list.push(material);
  return material;
}

/** Bake node transforms, merge by material, then instance each material once. */
function instanceModel(name: string, size: number, spots: PlantSpot[], axis: "height" | "length" = "height", wind?: THREE.MeshStandardMaterial[]) {
  if (!spots.length) return [];
  const useWind = wind !== undefined;
  const { root } = model(name, size, axis);
  root.updateMatrixWorld(true);
  const buckets = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[] }>();
  root.traverse((n) => {
    const part = n as THREE.Mesh;
    if (!part.isMesh) return;
    let geometry = part.geometry.clone();
    geometry.applyMatrix4(part.matrixWorld);
    if (geometry.index) {
      const flat = geometry.toNonIndexed();
      geometry.dispose();
      geometry = flat;
    }
    const source = Array.isArray(part.material) ? part.material[0] : part.material;
    const attributes = Object.keys(geometry.attributes).sort().join(",");
    const id = `${source.uuid}:${attributes}`;
    const bucket = buckets.get(id) ?? { material: source, geometries: [] };
    bucket.geometries.push(geometry);
    buckets.set(id, bucket);
  });
  const out: THREE.InstancedMesh[] = [];
  const base = new THREE.Matrix4();
  const position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), scale = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (const { material: source, geometries } of buckets.values()) {
    const geometry = mergeGeometries(geometries, false);
    geometries.forEach((g) => g.dispose());
    if (!geometry) throw new Error(`Could not merge ${name} geometry`);
    const material = useWind ? windMaterial(source, wind!) : source;
    const m = new THREE.InstancedMesh(geometry, material, spots.length);
    spots.forEach((s, i) => {
      position.set(s.x, terrainY(s.x, s.z), s.z);
      quaternion.setFromAxisAngle(up, s.rotation);
      scale.setScalar(s.scale);
      base.compose(position, quaternion, scale);
      m.setMatrixAt(i, base);
    });
    m.castShadow = name !== "grass-clump" && name !== "grass-lod";
    m.receiveShadow = true;
    m.computeBoundingSphere();
    m.userData.own = true; // merged geometry is private to this chunk
    if (useWind) m.userData.ownMaterial = true;
    out.push(m);
  }
  return out;
}

function bushSpots(data: Cell | undefined): PlantSpot[] {
  return treeSpots(data).filter((_, i) => i % 4 === 1).flatMap((s, i) => {
    const x = s.x + 1.7, z = s.z - 1.1;
    return plantAllowed(x, z) ? [{ ...s, x, z, rotation: s.rotation + 0.8, scale: 0.75 + (i % 3) * 0.15 }] : [];
  });
}

function plants(data: Cell | undefined, focusX: number, focusZ: number, wind: THREE.MeshStandardMaterial[]) {
  const near: PlantSpot[] = [], far: PlantSpot[] = [];
  for (const s of grassSpots(data)) {
    const distance = Math.hypot(s.x - focusX, s.z - focusZ);
    if (distance > 220) continue;
    (distance < 85 ? near : far).push(s);
  }
  return [
    ...instanceModel("grass-clump", 0.55, near, "height", wind),
    ...instanceModel("grass-lod", 0.45, far, "height", wind),
    ...instanceModel("bush", 1.25, bushSpots(data)),
  ];
}

const tankGeo = new THREE.CylinderGeometry(0.7, 0.7, 1.3, 8).translate(0, 0.65, 0);
const tankMat = new THREE.MeshStandardMaterial({ color: "#d9dde0" });

/** Water tanks on the flat roofs. */
function tanks(data: Cell | undefined) {
  const list = (data?.boxes ?? []).filter((b, i) => i % 3 === 0 && b.hw > 2 && b.hd > 2);
  const m = new THREE.InstancedMesh(tankGeo, tankMat, list.length);
  const o = new THREE.Matrix4();
  list.forEach((b, i) => m.setMatrixAt(i, o.makeTranslation(b.x + (b.v % 3) - 1, b.y + b.h, b.z)));
  m.computeBoundingSphere();
  return m;
}

/** Shop fronts beside the bazaar streets; they are solid like other buildings. */
function shops(data: Cell | undefined) {
  (data?.segs ?? []).forEach((s, i) => {
    if (i % 2 || Math.hypot(s.ax - BAZAAR.x, s.az - BAZAAR.z) > 220 || s.w > 10) return;
    const dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz) || 1;
    const side = i % 4 ? 1 : -1, off = s.w / 2 + 2.4;
    const x = s.ax - (dz / l) * off * side, z = s.az + (dx / l) * off * side;
    const rot = Math.atan2((dz / l) * side, (-dx / l) * side); // front towards the road
    if (onRoad(x, z) || insideBuilding(x, deckY(x, z) + 1, z) || riverDistM(x, -z) < RIVER_W + 3) return;
    data!.boxes.push({ x, z, hw: 2.5, hd: 1.5, rot, y: deckY(x, z), h: 3.2, v: 0 });
    data!.shops.push({ x, y: terrainY(x, z), z, rot, i: i + data!.shops.length });
  });
}

class Soup {
  pos: number[] = []; col: number[] = []; uv: number[] = [];
  quad(p: number[][], c: THREE.Color, u = 0, v = 0) {
    const uvs = [[0, 0], [u, 0], [u, v], [0, v]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(...p[i]);
      this.col.push(c.r, c.g, c.b);
      this.uv.push(...uvs[i]);
    }
  }
  mesh(mat: THREE.Material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    const uv = g.getAttribute("uv");
    if (uv) g.setAttribute("uv1", uv); // AO uses the second UV channel in Three.js
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.userData.own = true;
    return m;
  }
}

export class World {
  group = new THREE.Group();
  /** Set after the embedded palm GLB has been parsed and chunk trees rebuilt. */
  palmLoaded = false;
  private loaded = new Map<string, THREE.Group>();
  private palm: PalmTemplate | null = null;
  private palmRequested = false;
  private alive = true;
  private focusX = 0;
  private focusZ = 0;
  private windMaterials: THREE.MeshStandardMaterial[] = [];
  private wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: FACADE.map, emissiveMap: FACADE.emissive, emissive: "#ffb45e", emissiveIntensity: 0, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
  private groundMat = new THREE.MeshStandardMaterial({
    vertexColors: true, map: SOIL.map, normalMap: SOIL.normalMap, normalScale: new THREE.Vector2(0.7, 0.7),
    aoMap: SOIL.arm, roughnessMap: SOIL.arm, metalnessMap: SOIL.arm, aoMapIntensity: 0.65,
    roughness: 1, metalness: 0, side: THREE.DoubleSide,
  });
  private grassMat = new THREE.MeshStandardMaterial({
    vertexColors: true, map: GRASS.map, normalMap: GRASS.normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
    aoMap: GRASS.arm, roughnessMap: GRASS.arm, metalnessMap: GRASS.arm, aoMapIntensity: 0.55,
    roughness: 1, metalness: 0, side: THREE.DoubleSide,
  });
  private roadMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: ASPHALT, bumpMap: ASPHALT, bumpScale: 0.06, roughness: 0.96, metalness: 0, side: THREE.DoubleSide });
  private roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: ROOF, roughness: 0.96, metalness: 0, side: THREE.DoubleSide });
  private flatMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
  constructor(private radius: number, private waterMat: THREE.Material) {
    index();
    this.group.add(buildBridge());
    void this.loadPalm();
  }

  private async loadPalm() {
    if (this.palmRequested) return;
    this.palmRequested = true;
    try {
      this.palm = await loadPalmTemplate();
      if (!this.alive) return;
      // The first chunks may have used the fallback; rebuild just those chunks
      // once so the actual Blender asset is used everywhere.
      for (const [k, old] of [...this.loaded]) {
        const [cx, cz] = k.split(",").map(Number);
        this.removeChunk(k, old);
        const rebuilt = this.build(cx, cz);
        this.loaded.set(k, rebuilt);
        this.group.add(rebuilt);
      }
      this.palmLoaded = true;
    } catch (error) {
      console.error("Could not load palm-tree.glb", error);
    }
  }

  private removeChunk(k: string, g: THREE.Group) {
    for (const o of g.children) {
      if (o.userData.own) (o as THREE.Mesh).geometry.dispose();
      if (o.userData.ownMaterial) {
        const material = (o as THREE.Mesh).material;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material.dispose();
      }
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    }
    this.group.remove(g);
    this.loaded.delete(k);
  }

  dispose() {
    this.alive = false;
    for (const [k, g] of [...this.loaded]) this.removeChunk(k, g);
  }

  private build(cx: number, cz: number) {
    const g = new THREE.Group();
    const ground = new Soup(), grass = new Soup(), flat = new Soup(), roads = new Soup(), roofs = new Soup(), water = new Soup(), walls = new Soup(), c = new THREE.Color();
    const N = 25, st = CHUNK / N;
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const x = cx * CHUNK + i * st, z = cz * CHUNK + j * st;
        const d = riverDistM(x + st / 2, -(z + st / 2));
        const patch = ((i * 13 + j * 7 + cx * 3 + cz * 5) % 19 + 19) % 19;
        const isGrass = d < RIVER_W + 10 || patch === 0;
        c.set(isGrass ? "#e8eee0" : "#eee5d7");
        (isGrass ? grass : ground).quad([[x, terrainY(x, z), z], [x, terrainY(x, z + st), z + st], [x + st, terrainY(x + st, z + st), z + st], [x + st, terrainY(x + st, z), z]], c, 5, 5);
      }
    const data = cells.get(key(cx, cz));
    const ribbon = (s: Seg, y: (x: number, z: number) => number, color: string, soup: Soup) => {
      const dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz) || 1;
      const ox = (-dz / l) * s.w / 2, oz = (dx / l) * s.w / 2;
      const v = (x: number, z: number) => [x, y(x, z), z];
      soup.quad([v(s.ax + ox, s.az + oz), v(s.bx + ox, s.bz + oz), v(s.bx - ox, s.bz - oz), v(s.ax - ox, s.az - oz)], c.set(color), l / 4, s.w / 4);
    };
    for (const s of data?.water ?? []) ribbon(s, (x, z) => deckY(x, z) - 1.6, "#2f7f8c", water);
    for (const s of data?.segs ?? []) ribbon(s, (x, z) => deckY(x, z) + 0.08 + s.w * 0.005, s.w >= 8 ? "#4a4a4d" : "#6a655f", roads);
    for (const b of data?.boxes ?? []) {
      const co = Math.cos(b.rot), si = Math.sin(b.rot);
      const corner = (lx: number, lz: number, y: number) => [b.x + lx * co + lz * si, y, b.z - lx * si + lz * co];
      const k = [[-b.hw, b.hd], [b.hw, b.hd], [b.hw, -b.hd], [-b.hw, -b.hd]];
      const y0 = b.y - 2, top = b.y + b.h;
      c.set(WALLS[b.v % WALLS.length]);
      for (let i = 0; i < 4; i++) {
        const [ax, az] = k[i], [bx, bz] = k[(i + 1) % 4];
        const len = Math.hypot(bx - ax, bz - az);
        walls.quad([corner(ax, az, y0), corner(bx, bz, y0), corner(bx, bz, top), corner(ax, az, top)], c, Math.max(1, Math.round(len / 3)), (top - y0) / 3);
      }
      roofs.quad(k.map(([x, z]) => corner(x, z, top)), c.multiplyScalar(0.72), 2, 2);
    }
    // shops are created once per cell and reused when the chunk reloads
    if (data && !data.shopsBuilt) { data.shopsBuilt = true; shops(data); }
    if (data?.water.length) g.add(water.mesh(this.waterMat));
    g.add(ground.mesh(this.groundMat), grass.mesh(this.grassMat), flat.mesh(this.flatMat), roads.mesh(this.roadMat), roofs.mesh(this.roofMat), ...trees(data, this.palm), ...plants(data, this.focusX, this.focusZ, this.windMaterials), ...props(data), tanks(data), ...buildShops(data?.shops ?? []));
    const w = walls.mesh(this.wallMat);
    w.castShadow = true;
    g.add(w);
    return g;
  }

  /** Warm windows after dark. */
  night(k: number) {
    this.wallMat.emissiveIntensity = k;
  }

  /** Load at most `budget` missing chunks (nearest first) and drop far ones. */
  update(x: number, z: number, budget = 1) {
    this.focusX = x;
    this.focusZ = z;
    const windTime = performance.now() / 1000;
    for (const material of this.windMaterials) {
      const shader = material.userData.windShader as { uniforms: { uWindTime: { value: number } } } | undefined;
      if (shader) shader.uniforms.uWindTime.value = windTime;
    }
    const px = ci(x), pz = ci(z), R = this.radius;
    const want: [number, number, number][] = [];
    for (let i = -R; i <= R; i++)
      for (let j = -R; j <= R; j++)
        if (!this.loaded.has(key(px + i, pz + j))) want.push([px + i, pz + j, i * i + j * j]);
    want.sort((a, b) => a[2] - b[2]);
    for (const [cx, cz] of want.slice(0, budget)) {
      const g = this.build(cx, cz);
      this.loaded.set(key(cx, cz), g);
      this.group.add(g);
    }
    for (const [k, g] of [...this.loaded]) {
      const [cx, cz] = k.split(",").map(Number);
      if (Math.max(Math.abs(cx - px), Math.abs(cz - pz)) <= R + 1) continue;
      this.removeChunk(k, g); // free instance buffers and owned chunk geometry
    }
  }
}
