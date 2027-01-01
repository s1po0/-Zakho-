/**
 * The diorama: terrain mesh built from real elevation data, with the river
 * channel carved in. Quads near the river are locally subdivided (6×6) so the
 * carved trench is crisply sampled; the cut-earth slab sides are sampled
 * densely along the edges so the channel reads as a real notch where the
 * Khabur leaves the block.
 */
import * as THREE from "three";
import {
  M2U,
  V_SCALE,
  HALF_X,
  HALF_Z,
  BASE_Y,
  RIVER_HALF,
  BANK,
  CARVE_DEPTH,
  H_BASE,
  elevationAtM,
  lerp,
  clamp,
  smoothstep,
} from "./core";
import { SATELLITE_B64 } from "../data/satellite";

const WHITE = new THREE.Color("#ffffff");

const NX = 173;
const NZ = 125;
const SUB = 6; // corridor refinement factor
const CORRIDOR_M = 62; // metres from the river centre line that get refined

export interface TerrainBuild {
  group: THREE.Group;
  mesh: THREE.Mesh;
}

const C = {
  plain: new THREE.Color("#b8a480"),
  hill: new THREE.Color("#a38765"),
  rock: new THREE.Color("#93775b"),
  ridge: new THREE.Color("#bfa98a"),
  bank: new THREE.Color("#c9b592"),
  valley: new THREE.Color("#ab9c7e"),
};

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function noise2(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

/** Terrain height with the river channel carved in (world units). */
export function carvedY(x: number, z: number, dMeters: number): number {
  const e = elevationAtM(x / M2U, -z / M2U);
  let y = (e - H_BASE) * V_SCALE;
  const d = dMeters * M2U;
  if (d < RIVER_HALF + BANK) {
    const t = clamp((d - RIVER_HALF) / BANK, 0, 1);
    y -= d >= RIVER_HALF ? CARVE_DEPTH * Math.pow(1 - t, 1.7) : CARVE_DEPTH;
  }
  return y;
}

export function buildTerrain(
  riverDistFn: (mx: number, my: number, s?: number) => number
): TerrainBuild {
  const group = new THREE.Group();
  group.name = "terrain";
  const distAt = (x: number, z: number) => riverDistFn(x / M2U, -z / M2U, 1);

  const colorAt = (x: number, z: number, dM: number, out: THREE.Color) => {
    const mx = x / M2U, my = -z / M2U;
    const elev = elevationAtM(mx, my);
    const sx = (elevationAtM(mx + 34, my) - elevationAtM(mx - 34, my)) / 68;
    const sy = (elevationAtM(mx, my + 34) - elevationAtM(mx, my - 34)) / 68;
    const slope = Math.hypot(sx, sy);
    const rnd = noise2(mx / 240, my / 240) * 0.6 + noise2(mx / 70, my / 70) * 0.4;
    out.copy(C.plain).lerp(C.hill, smoothstep(432, 470, elev) * 0.85);
    out.lerp(C.valley, smoothstep(0.1, 0.34, slope) * 0.55);
    out.lerp(C.rock, smoothstep(0.3, 0.62, slope) * 0.72);
    out.lerp(C.ridge, smoothstep(556, 640, elev) * 0.65);
    out.multiplyScalar(0.93 + rnd * 0.13);
    const dW = dM * M2U;
    const bankT = 1 - smoothstep(RIVER_HALF * 0.6, 0.6, dW);
    if (bankT > 0) out.lerp(C.bank, bankT * 0.85);
    // The satellite map carries the real ground colour; keep vertex tint faint.
    out.lerp(WHITE, 0.78);
  };

  // ---------------------------------------------------------------- coarse grid samples
  const gx = (i: number) => -HALF_X + (2 * HALF_X * i) / (NX - 1);
  const gz = (j: number) => -HALF_Z + (2 * HALF_Z * j) / (NZ - 1);
  const count = NX * NZ;
  const gridY = new Float32Array(count);
  const gridD = new Float32Array(count);

  const pos: number[] = [];
  const clr: number[] = [];
  const idx: number[] = [];
  const col = new THREE.Color();

  for (let j = 0; j < NZ; j++) {
    const z = gz(j);
    for (let i = 0; i < NX; i++) {
      const x = gx(i);
      const d = distAt(x, z);
      const k = j * NX + i;
      gridD[k] = d;
      gridY[k] = carvedY(x, z, d);
      pos.push(x, gridY[k], z);
      colorAt(x, z, d, col);
      clr.push(col.r, col.g, col.b);
    }
  }

  // coarse quads away from the river (shared vertices)
  for (let j = 0; j < NZ - 1; j++) {
    for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i;
      const b = a + 1;
      const c = a + NX;
      const d = c + 1;
      const dMin = Math.min(gridD[a], gridD[b], gridD[c], gridD[d]);
      if (dMin < CORRIDOR_M) continue; // refined below
      idx.push(a, c, b, b, c, d);
    }
  }

  // ---------------------------------------------------------------- refined river corridor
  for (let j = 0; j < NZ - 1; j++) {
    for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i;
      const b = a + 1;
      const c = a + NX;
      const d = c + 1;
      const dMin = Math.min(gridD[a], gridD[b], gridD[c], gridD[d]);
      if (dMin >= CORRIDOR_M) continue;
      const x0 = gx(i), x1 = gx(i + 1), z0 = gz(j), z1 = gz(j + 1);
      for (let sj = 0; sj < SUB; sj++) {
        for (let si = 0; si < SUB; si++) {
          const base = pos.length / 3;
          for (let vj = 0; vj <= 1; vj++) {
            for (let vi = 0; vi <= 1; vi++) {
              const x = lerp(x0, x1, (si + vi) / SUB);
              const z = lerp(z0, z1, (sj + vj) / SUB);
              const dd = distAt(x, z);
              pos.push(x, carvedY(x, z, dd), z);
              colorAt(x, z, dd, col);
              clr.push(col.r, col.g, col.b);
            }
          }
          // vertex order pushed: (si,sj), (si+1,sj), (si,sj+1), (si+1,sj+1)
          idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        }
      }
    }
  }

  // UVs map the exact slab bbox onto the embedded satellite image.
  const vcount = pos.length / 3;
  const uvs = new Float32Array(vcount * 2);
  for (let k = 0; k < vcount; k++) {
    uvs[k * 2] = (pos[k * 3] + HALF_X) / (2 * HALF_X);
    uvs[k * 2 + 1] = (pos[k * 3 + 2] + HALF_Z) / (2 * HALF_Z);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(clr, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const satTex = new THREE.TextureLoader().load("data:image/jpeg;base64," + SATELLITE_B64);
  satTex.colorSpace = THREE.SRGBColorSpace;
  satTex.anisotropy = 8;

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: satTex,
    roughness: 0.97,
    metalness: 0.0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = "terrain-mesh";
  group.add(mesh);

  // ---------------------------------------------------------------- cut-earth sides
  const soilTop = new THREE.Color("#a38a69");
  const soilMid = new THREE.Color("#8b6f52");
  const clay = new THREE.Color("#6f5742");
  const rock = new THREE.Color("#463a30");
  const rockDeep = new THREE.Color("#40352c");

  const strata = (y: number, sel: number, out: THREE.Color) => {
    if (y > -0.35) out.copy(soilTop).lerp(soilMid, 1 - smoothstep(-0.35, 0.6, y));
    else if (y > -1.35) out.copy(soilMid).lerp(clay, smoothstep(-0.35, -1.35, y));
    else if (y > -2.4) out.copy(clay).lerp(rock, smoothstep(-1.35, -2.4, y));
    else out.copy(rock);
    const grain = noise2(sel * 0.07, y * 6.5) * 0.09 - 0.045;
    const line = Math.sin(y * 34 + noise2(sel * 0.03, y) * 3) * 0.022;
    out.multiplyScalar(1 + grain + line);
  };

  const sidePos: number[] = [];
  const sideCol: number[] = [];
  const sideIdx: number[] = [];
  const STEP = 0.03;

  const addEdge = (at: (u: number, len: number) => [number, number], len: number) => {
    const n = Math.ceil(len / STEP);
    let prevTop = -1, prevBot = -1, prevY = 0, prevSel = 0;
    for (let k = 0; k <= n; k++) {
      const u = (len * k) / n;
      const [x, z] = at(u, len);
      const y = carvedY(x, z, distAt(x, z));
      const sel = x * 0.31 + z * 0.17;
      const top = sidePos.length / 3;
      sidePos.push(x, y, z);
      strata(y, sel, col); clrSafe(sideCol, col);
      const bot = sidePos.length / 3;
      sidePos.push(x, BASE_Y, z);
      clrSafe(sideCol, rockDeep.multiplyScalar(0.92));
      rockDeep.copy(C.rock).multiplyScalar(0.9);
      if (k > 0) {
        sideIdx.push(prevTop, top, bot, prevTop, bot, prevBot);
      }
      prevTop = top; prevBot = bot; prevY = y; prevSel = sel;
    }
    void prevY; void prevSel;
  };
  const clrSafe = (arr: number[], c: THREE.Color) => arr.push(c.r, c.g, c.b);

  addEdge((u) => [-HALF_X + u, HALF_Z], 2 * HALF_X); // south
  addEdge((u) => [-HALF_X + u, -HALF_Z], 2 * HALF_X); // north
  addEdge((u) => [-HALF_X, -HALF_Z + u], 2 * HALF_Z); // west
  addEdge((u) => [HALF_X, -HALF_Z + u], 2 * HALF_Z); // east

  const sideGeo = new THREE.BufferGeometry();
  sideGeo.setAttribute("position", new THREE.Float32BufferAttribute(sidePos, 3));
  sideGeo.setAttribute("color", new THREE.Float32BufferAttribute(sideCol, 3));
  sideGeo.setIndex(sideIdx);
  sideGeo.computeVertexNormals();
  const sideMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.97,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const sides = new THREE.Mesh(sideGeo, sideMat);
  sides.name = "slab-sides";
  sides.receiveShadow = true;
  sides.castShadow = true;
  group.add(sides);

  // ---------------------------------------------------------------- plinth + brass line
  const plinthMat = new THREE.MeshStandardMaterial({ color: "#1c2622", roughness: 0.82, metalness: 0.1 });
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(HALF_X * 2 + 0.55, 0.72, HALF_Z * 2 + 0.55), plinthMat);
  plinth.position.y = BASE_Y - 0.28;
  plinth.receiveShadow = true;
  group.add(plinth);

  const brassMat = new THREE.MeshStandardMaterial({ color: "#b08b52", roughness: 0.42, metalness: 0.75 });
  const rim = new THREE.Mesh(new THREE.BoxGeometry(HALF_X * 2 + 0.62, 0.035, HALF_Z * 2 + 0.62), brassMat);
  rim.position.y = BASE_Y - 0.33;
  group.add(rim);

  return { group, mesh };
}
