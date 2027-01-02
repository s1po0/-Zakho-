/** Real-scale Zakho (1 unit = 1 m, no vertical exaggeration), streamed in 250 m chunks. */
import * as THREE from "three";
import { M2U, H_BASE, elevationAtM, riverDistM, getBuildings, getRoads, getRivers } from "../scene/core";

import { model } from "./models";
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
function windowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = "#6b5a48";
  g.fillRect(18, 14, 28, 34);
  g.fillStyle = "#47606e";
  g.fillRect(21, 17, 22, 28);
  g.fillStyle = "#6b5a48";
  g.fillRect(31, 17, 2, 28);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3, 6).translate(0, 1.5, 0);
const crownGeo = new THREE.IcosahedronGeometry(2, 0).scale(1, 1.4, 1).translate(0, 4.6, 0);
const trunkMat = new THREE.MeshStandardMaterial({ color: "#6e533a" });
const crownMat = new THREE.MeshStandardMaterial({ color: "#5b7d3c", flatShading: true });

/** Street trees: beside roads and along the river, never on a road or inside a house. */
function trees(data: Cell | undefined) {
  const spots: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  const add = (x: number, z: number, k: number) => {
    if (onRoad(x, z) || insideBuilding(x, deckY(x, z) + 1, z) || riverDistM(x, -z) < RIVER_W + 2) return;
    dummy.position.set(x, terrainY(x, z), z);
    dummy.rotation.y = k;
    dummy.scale.setScalar(0.75 + (k % 7) / 14);
    dummy.updateMatrix();
    spots.push(dummy.matrix.clone());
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
  return [[trunkGeo, trunkMat], [crownGeo, crownMat]].map(([geo, mat]) => {
    const m = new THREE.InstancedMesh(geo as THREE.BufferGeometry, mat as THREE.Material, spots.length);
    spots.forEach((s, i) => m.setMatrixAt(i, s));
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

/** Noise texture so bare ground reads as earth and grass. */
function grainTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 128, 128);
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(${60 + (i % 50)},${50 + (i % 40)},20,${0.08 + (i % 5) * 0.04})`;
    g.fillRect(r() * 128, r() * 128, 1 + (i % 3), 1 + (i % 2));
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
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

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = "#c8a060";
  g.fillRect(21, 17, 22, 28);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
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
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.userData.own = true;
    return m;
  }
}

export class World {
  group = new THREE.Group();
  private loaded = new Map<string, THREE.Group>();
  private wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: windowTexture(), emissiveMap: glowTexture(), emissive: "#ffb45e", emissiveIntensity: 0, side: THREE.DoubleSide });
  private groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: grainTexture(), side: THREE.DoubleSide });
  private flatMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
  constructor(private radius: number, private waterMat: THREE.Material) {
    index();
    this.group.add(buildBridge());
  }

  private build(cx: number, cz: number) {
    const g = new THREE.Group();
    const ground = new Soup(), flat = new Soup(), water = new Soup(), walls = new Soup(), c = new THREE.Color();
    const N = 25, st = CHUNK / N;
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const x = cx * CHUNK + i * st, z = cz * CHUNK + j * st;
        const d = riverDistM(x + st / 2, -(z + st / 2));
        c.set(d < RIVER_W + 8 ? "#7c8a55" : (i * 7 + j * 13 + cx + cz) % 5 ? "#b3a078" : "#a89670");
        ground.quad([[x, terrainY(x, z), z], [x, terrainY(x, z + st), z + st], [x + st, terrainY(x + st, z + st), z + st], [x + st, terrainY(x + st, z), z]], c, 2, 2);
      }
    const data = cells.get(key(cx, cz));
    const ribbon = (s: Seg, y: (x: number, z: number) => number, color: string, into = flat) => {
      const dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz) || 1;
      const ox = (-dz / l) * s.w / 2, oz = (dx / l) * s.w / 2;
      const v = (x: number, z: number) => [x, y(x, z), z];
      into.quad([v(s.ax + ox, s.az + oz), v(s.bx + ox, s.bz + oz), v(s.bx - ox, s.bz - oz), v(s.ax - ox, s.az - oz)], c.set(color));
    };
    for (const s of data?.water ?? []) ribbon(s, (x, z) => deckY(x, z) - 1.6, "#2f7f8c", water);
    for (const s of data?.segs ?? []) ribbon(s, (x, z) => deckY(x, z) + 0.08 + s.w * 0.005, s.w >= 8 ? "#4a4a4d" : "#6a655f");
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
      flat.quad(k.map(([x, z]) => corner(x, z, top)), c.multiplyScalar(0.72));
    }
    // shops are created once per cell and reused when the chunk reloads
    if (data && !data.shopsBuilt) { data.shopsBuilt = true; shops(data); }
    if (data?.water.length) g.add(water.mesh(this.waterMat));
    g.add(ground.mesh(this.groundMat), flat.mesh(this.flatMat), ...trees(data), ...props(data), tanks(data), ...buildShops(data?.shops ?? []));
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
    for (const [k, g] of this.loaded) {
      const [cx, cz] = k.split(",").map(Number);
      if (Math.max(Math.abs(cx - px), Math.abs(cz - pz)) <= R + 1) continue;
      for (const o of g.children) {
        if (o.userData.own) (o as THREE.Mesh).geometry.dispose();
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); // free instance buffers
      }
      this.group.remove(g);
      this.loaded.delete(k);
    }
  }
}
