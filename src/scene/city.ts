/**
 * Everything that sits on the terrain: land-use drapes, roads, the Khabur,
 * buildings, trees, traffic and corniche lamps. All of it is driven by the
 * real OpenStreetMap features unpacked in ./core.
 */
import * as THREE from "three";
import earcut from "earcut";
import {
  M2U,
  BUILD_V,
  WATER_DROP,
  WATER_HALF,
  getRivers,
  getRoads,
  getSurfaces,
  getBuildings,
  riverDistM,
  groundY,
  surfaceY,
  lonLatToM,
  pointInPoly,
  clamp,
} from "./core";
import { makeWaterTextures, makeGlowTexture, makeFacadeAtlas, makeAsphaltTexture, makeGroundDetailTexture } from "./textures";

type P2 = [number, number];

// ------------------------------------------------------------------ palettes
const SURFACE_COLORS: Record<number, string[]> = {
  0: ["#c9b092", "#cdb697", "#c4aa8c", "#d0b899"],
  1: ["#c3a98d", "#bc9f84"],
  2: ["#b6a693", "#ac9d8b"],
  3: ["#c8b078", "#bda66f", "#b39d6c", "#c9b383", "#a9a06d"],
  4: ["#96a068", "#8d9a63", "#9aa571"],
  5: ["#74875d", "#6d8158"],
  6: ["#93a173", "#8d9b6e"],
  7: ["#7f9a6c", "#89a073"],
  8: ["#86a17b", "#7c9872"],
  9: ["#a9a284", "#a39c7e"],
  10: ["#3d8c91"],
};
const ROAD_COLORS = ["#dad2c3", "#d7cdbc", "#d4cab9", "#d1c7b6", "#cfc5b4", "#d7cebd", "#ded6c6"];
const ROAD_WIDTH = [0.3, 0.26, 0.21, 0.17, 0.13, 0.095, 0.075];
const ROAD_OFFSET = [0.055, 0.052, 0.048, 0.044, 0.04, 0.036, 0.034];
const CAR_COLORS = ["#f2ede2", "#dad4c8", "#b9553f", "#455a5f", "#c9b37e", "#3d3f44", "#8c9a8e"];

const hashStr = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
};

// ------------------------------------------------------------------ segment index
interface SegIndex {
  dist(mx: number, my: number, search?: number): number;
}
function buildSegIndex(polys: Float32Array[], cell: number): SegIndex {
  const cells = new Map<number, number[]>();
  const segs: number[] = [];
  const key = (cx: number, cy: number) => (cx + 1024) * 8192 + (cy + 1024);
  for (const pts of polys) {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3];
      const idx = segs.length / 4;
      segs.push(ax, ay, bx, by);
      const x0 = Math.floor(Math.min(ax, bx) / cell), x1 = Math.floor(Math.max(ax, bx) / cell);
      const y0 = Math.floor(Math.min(ay, by) / cell), y1 = Math.floor(Math.max(ay, by) / cell);
      for (let cx = x0; cx <= x1; cx++)
        for (let cy = y0; cy <= y1; cy++) {
          const k = key(cx, cy);
          const arr = cells.get(k);
          if (arr) arr.push(idx);
          else cells.set(k, [idx]);
        }
    }
  }
  const segArr = new Float32Array(segs);
  return {
    dist(mx, my, search = 1) {
      const cx = Math.floor(mx / cell), cy = Math.floor(my / cell);
      let best = 1e9;
      for (let ix = cx - search; ix <= cx + search; ix++) {
        for (let iy = cy - search; iy <= cy + search; iy++) {
          const arr = cells.get(key(ix, iy));
          if (!arr) continue;
          for (let c = 0; c < arr.length; c++) {
            const s = arr[c] * 4;
            const ax = segArr[s], ay = segArr[s + 1], bx = segArr[s + 2], by = segArr[s + 3];
            const dx = bx - ax, dy = by - ay;
            const L2 = dx * dx + dy * dy || 1;
            let t = ((mx - ax) * dx + (my - ay) * dy) / L2;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const d = Math.hypot(mx - (ax + t * dx), my - (ay + t * dy));
            if (d < best) best = d;
          }
        }
      }
      return best;
    },
  };
}

// ------------------------------------------------------------------ land-use drapes
interface Accum {
  pos: number[];
  col: number[];
  idx: number[];
  riverSkip: boolean;
}

function drapeTri(
  acc: Accum,
  a: P2, b: P2, c: P2,
  color: THREE.Color,
  depth: number,
  maxEdge: number,
  lift: number
) {
  const ab = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const bc = Math.hypot(b[0] - c[0], b[1] - c[1]);
  const ca = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const longest = Math.max(ab, bc, ca);
  if (longest * M2U > maxEdge && depth < 6) {
    let m: P2, t1: [P2, P2, P2], t2: [P2, P2, P2];
    if (ab >= bc && ab >= ca) {
      m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      t1 = [a, m, c]; t2 = [m, b, c];
    } else if (bc >= ca) {
      m = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
      t1 = [a, b, m]; t2 = [a, m, c];
    } else {
      m = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2];
      t1 = [a, b, m]; t2 = [m, b, c];
    }
    drapeTri(acc, t1[0], t1[1], t1[2], color, depth + 1, maxEdge, lift);
    drapeTri(acc, t2[0], t2[1], t2[2], color, depth + 1, maxEdge, lift);
    return;
  }
  const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3;
  if (acc.riverSkip && riverDistM(cx, cy, 1) * M2U < 0.4) return;
  const wa = [a[0] * M2U, -a[1] * M2U] as const;
  const wb = [b[0] * M2U, -b[1] * M2U] as const;
  const wc = [c[0] * M2U, -c[1] * M2U] as const;
  // up-facing winding
  const ny = (wb[1] - wa[1]) * (wc[0] - wa[0]) - (wb[0] - wa[0]) * (wc[1] - wa[1]);
  const tri = ny < 0 ? [wa, wc, wb] : [wa, wb, wc];
  const base = acc.pos.length / 3;
  for (const p of tri) {
    acc.pos.push(p[0], groundY(p[0], p[1]) + lift, p[1]);
    acc.col.push(color.r, color.g, color.b);
  }
  acc.idx.push(base, base + 1, base + 2);
}

function buildSurfaces(): { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial; count: number } {
  const acc: Accum = { pos: [], col: [], idx: [], riverSkip: true };
  let polyCount = 0;
  for (const s of getSurfaces()) {
    const n = s.pts.length / 2;
    if (n < 3) continue;
    const flat: number[] = new Array(n * 2);
    for (let i = 0; i < n * 2; i++) flat[i] = s.pts[i];
    const tris = earcut(flat, undefined, 2);
    if (!tris.length) continue;
    const palette = SURFACE_COLORS[s.cat] ?? SURFACE_COLORS[0];
    let cxm = 0, cym = 0;
    for (let i = 0; i < n; i++) { cxm += s.pts[i * 2]; cym += s.pts[i * 2 + 1]; }
    cxm /= n; cym /= n;
    const base = new THREE.Color(palette[Math.floor(hashStr(`${cxm.toFixed(0)}:${cym.toFixed(0)}:${s.cat}`) * palette.length) % palette.length]);
    const jitter = 0.95 + hashStr(`${Math.round(cxm)}:${Math.round(cym)}`) * 0.1;
    base.multiplyScalar(jitter);
    acc.riverSkip = s.cat !== 10;
    const maxEdge = s.cat === 3 || s.cat === 4 || s.cat === 5 ? 0.34 : 0.4;
    const lift = s.cat === 10 ? 0.014 : 0.02;
    for (let t = 0; t < tris.length; t += 3) {
      const a: P2 = [s.pts[tris[t] * 2], s.pts[tris[t] * 2 + 1]];
      const b: P2 = [s.pts[tris[t + 1] * 2], s.pts[tris[t + 1] * 2 + 1]];
      const c: P2 = [s.pts[tris[t + 2] * 2], s.pts[tris[t + 2] * 2 + 1]];
      drapeTri(acc, a, b, c, base, 0, maxEdge, lift);
    }
    polyCount++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(acc.pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(acc.col, 3));
  geo.setIndex(acc.idx);
  geo.computeVertexNormals();
  const groundMap = makeGroundDetailTexture();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, map: groundMap });
  material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vZwPos;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\n vZwPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vZwPos;")
      .replace("#include <map_fragment>", "diffuseColor *= texture2D(map, vZwPos.xz * 14.0);");
  };
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.name = "landuse";
  return { mesh, material, count: polyCount };
}

// ------------------------------------------------------------------ roads
function buildRoads(): { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial } {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const color = new THREE.Color();
  for (const road of getRoads()) {
    const pts = road.pts;
    const n = pts.length / 2;
    if (n < 2) continue;
    const cls = clamp(road.cls, 0, 6);
    const hw = ROAD_WIDTH[cls] / 2 / M2U; // half width in metres
    color.set(ROAD_COLORS[cls]);
    const j = 0.96 + hashStr(`${Math.round(pts[0])}:${Math.round(pts[1])}`) * 0.07;
    const r = color.r * j, g = color.g * j, b = color.b * j;
    const L: P2[] = [], R: P2[] = [];
    for (let i = 0; i < n; i++) {
      const px = pts[i * 2], py = pts[i * 2 + 1];
      const prevx = i > 0 ? pts[(i - 1) * 2] : px, prevy = i > 0 ? pts[(i - 1) * 2 + 1] : py;
      const nextx = i < n - 1 ? pts[(i + 1) * 2] : px, nexty = i < n - 1 ? pts[(i + 1) * 2 + 1] : py;
      let t1x = px - prevx, t1y = py - prevy, t2x = nextx - px, t2y = nexty - py;
      let l1 = Math.hypot(t1x, t1y), l2 = Math.hypot(t2x, t2y);
      if (l1 === 0) { t1x = t2x; t1y = t2y; l1 = l2 || 1; }
      if (l2 === 0) { t2x = t1x; t2y = t1y; l2 = l1 || 1; }
      t1x /= l1; t1y /= l1; t2x /= l2; t2y /= l2;
      const n1x = -t1y, n1y = t1x, n2x = -t2y, n2y = t2x;
      let mx = n1x + n2x, my = n1y + n2y;
      const ml = Math.hypot(mx, my);
      if (ml < 1e-3) { mx = n1x; my = n1y; } else { mx /= ml; my /= ml; }
      const cos = Math.max(0.35, mx * n1x + my * n1y);
      const scale = Math.min(1.9, 1 / cos) * hw;
      L.push([px + mx * scale, py + my * scale]);
      R.push([px - mx * scale, py - my * scale]);
    }
    const base = pos.length / 3;
    const off = ROAD_OFFSET[cls];
    for (let i = 0; i < n; i++) {
      for (const P of [L[i], R[i]]) {
        const x = P[0] * M2U, z = -P[1] * M2U;
        pos.push(x, groundY(x, z) + off, z);
        col.push(r, g, b);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const asphalt = makeAsphaltTexture();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.94, metalness: 0, map: asphalt, bumpMap: asphalt, bumpScale: 0.4,
  });
  material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vZwPos;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\n vZwPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vZwPos;")
      .replace("#include <map_fragment>", "diffuseColor *= texture2D(map, vZwPos.xz * 20.0);");
  };
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.name = "roads";
  return { mesh, material };
}

// ------------------------------------------------------------------ the Khabur
function buildWater(): { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial; flow: (t: number) => void } {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const pts of getRivers()) {
    const n = pts.length / 2;
    if (n < 2) continue;
    const L: P2[] = [], R: P2[] = [], Y: number[] = [], V: number[] = [];
    let vAcc = 0;
    for (let i = 0; i < n; i++) {
      const px = pts[i * 2], py = pts[i * 2 + 1];
      const prevx = i > 0 ? pts[(i - 1) * 2] : px, prevy = i > 0 ? pts[(i - 1) * 2 + 1] : py;
      const nextx = i < n - 1 ? pts[(i + 1) * 2] : px, nexty = i < n - 1 ? pts[(i + 1) * 2 + 1] : py;
      let t1x = px - prevx, t1y = py - prevy, t2x = nextx - px, t2y = nexty - py;
      let l1 = Math.hypot(t1x, t1y), l2 = Math.hypot(t2x, t2y);
      if (l1 === 0) { t1x = t2x; t1y = t2y; l1 = l2 || 1; }
      if (l2 === 0) { t2x = t1x; t2y = t1y; l2 = l1 || 1; }
      t1x /= l1; t1y /= l1; t2x /= l2; t2y /= l2;
      let nx = -t1y + -t2y, ny = t1x + t2x;
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl; ny /= nl;
      const half = WATER_HALF / M2U;
      L.push([px + nx * half, py + ny * half]);
      R.push([px - nx * half, py - ny * half]);
      const wx = px * M2U, wz = -py * M2U;
      Y.push(groundY(wx, wz) - WATER_DROP);
      if (i > 0) vAcc += Math.hypot(px - prevx, py - prevy) * M2U;
      V.push(vAcc);
    }
    const base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      for (const [k, P] of [[0, L[i]], [1, R[i]]] as Array<[number, P2]>) {
        pos.push(P[0] * M2U, Y[i], -P[1] * M2U);
        uv.push(k, V[i] / 2.4);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const { map, bump } = makeWaterTextures();
  const material = new THREE.MeshStandardMaterial({
    map,
    bumpMap: bump,
    bumpScale: 0.6,
    color: "#2c8088",
    roughness: 0.16,
    metalness: 0.2,
    transparent: true,
    opacity: 0.95,
    emissive: "#07282d",
    emissiveIntensity: 0.35,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.name = "khabur";
  const flow = (t: number) => {
    map.offset.y = -t * 0.035;
    map.offset.x = Math.sin(t * 0.12) * 0.015;
    bump.offset.y = -t * 0.055;
    bump.offset.x = Math.cos(t * 0.09) * 0.02;
  };
  return { mesh, material, flow };
}

// ------------------------------------------------------------------ buildings
function buildBuildings(): { mesh: THREE.InstancedMesh; material: THREE.MeshStandardMaterial } {
  const B = getBuildings();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  // darken roofs and bottoms a little so blocks read as buildings
  const posAttr = geo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    const x = posAttr.getX(i), z = posAttr.getZ(i);
    let v = 1.0;
    if (y > 0.49) v = 0.84;
    else if (y < -0.49) v = 0.6;
    else if (Math.abs(z) > 0.49) v = 0.93;
    colors[i * 3] = v;
    colors[i * 3 + 1] = v * 0.99;
    colors[i * 3 + 2] = v * 0.96;
    void x;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  // per-instance facade style for the atlas
  const tiles = new Float32Array(B.n);
  for (let i = 0; i < B.n; i++) tiles[i] = (B.variant[i] * 3 + i * 5) % 8;
  geo.setAttribute("aTile", new THREE.InstancedBufferAttribute(tiles, 1));

  const { map: facadeMap, emissive: facadeEmissive } = makeFacadeAtlas();
  const material = new THREE.MeshStandardMaterial({
    map: facadeMap,
    emissiveMap: facadeEmissive,
    emissive: new THREE.Color("#ffc389"),
    emissiveIntensity: 0,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.0,
  });
  material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        attribute float aTile;
        varying float vTile;
        varying vec3 vScl;
        varying vec3 vONrm;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vScl = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #else
          vScl = vec3(1.0);
        #endif
        vTile = aTile;
        vONrm = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying float vTile;
        varying vec3 vScl;
        varying vec3 vONrm;
        vec2 zakhoCell(vec2 uv, vec2 rep, vec2 base, vec2 span) { return base + fract(uv * rep) * span; }`)
      .replace("#include <map_fragment>", `
        vec3 nA = normalize(vONrm);
        vec2 zFuv;
        if (abs(nA.y) > 0.5) {
          zFuv = zakhoCell(vMapUv, vec2(vScl.x, vScl.z) * 0.30, vec2(0.0, 0.6667), vec2(1.0, 0.3333));
        } else {
          float wfac = abs(nA.x) > 0.5 ? vScl.z : vScl.x;
          float bays = max(wfac / 0.38, 1.0);
          float floors = max(vScl.y / 0.135, 1.0);
          float zcol = mod(vTile, 4.0);
          float zrow = floor(vTile / 4.0);
          zFuv = zakhoCell(vMapUv, vec2(bays, floors), vec2(zcol * 0.25, zrow * 0.3333), vec2(0.25, 0.3333));
        }
        diffuseColor *= texture2D(map, zFuv);`)
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance *= texture2D(emissiveMap, zFuv).rgb;");
  };
  const mesh = new THREE.InstancedMesh(geo, material, B.n);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = "buildings";
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const SINK = 0.2;
  for (let i = 0; i < B.n; i++) {
    const x = B.x[i] * M2U;
    const z = -B.y[i] * M2U;
    const base = surfaceY(x, z);
    const hU = B.h[i] * BUILD_V;
    dummy.position.set(x, base + (hU - SINK) / 2, z);
    dummy.rotation.set(0, B.rot[i], 0);
    dummy.scale.set(B.w[i] * 0.985, hU + SINK, B.d[i] * 0.985);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    // subtle near-white tint jitter so the atlas stays in charge of colour
    const j = 0.93 + ((i * 2654435761) % 1000) / 1000 * 0.11;
    col.setRGB(j, j * (0.985 + ((i * 97) % 30) / 1000), j * 0.985);
    mesh.setColorAt(i, col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return { mesh, material };
}

// ------------------------------------------------------------------ trees
function buildTrees(roadIndex: SegIndex): { group: THREE.Group; total: number } {
  const group = new THREE.Group();
  group.name = "trees";
  const poplars: number[] = []; // x, z, s, variant
  const broad: number[] = [];
  const rnd = (() => {
    let a = 91357;
    return () => {
      a = (a * 1664525 + 1013904223) >>> 0;
      return a / 4294967296;
    };
  })();

  const riverClear = (mx: number, my: number) => riverDistM(mx, my, 1) > 44;
  const roadClear = (mx: number, my: number, d: number) => roadIndex.dist(mx, my, 1) > d;

  // 1) poplars and willows along the Khabur
  for (const pts of getRivers()) {
    const n = pts.length / 2;
    let acc = 0;
    for (let i = 0; i < n - 1; i++) {
      const ax = pts[i * 2], ay = pts[i * 2 + 1], bx = pts[i * 2 + 2], by = pts[i * 2 + 3];
      const L = Math.hypot(bx - ax, by - ay);
      const tx = (bx - ax) / (L || 1), ty = (by - ay) / (L || 1);
      const step = 20;
      let t = rnd() * step;
      while (t < L) {
        for (const side of [-1, 1]) {
          if (rnd() < 0.22) continue;
          const off = (50 + rnd() * 22) * side;
          const mx = ax + tx * t - ty * off;
          const my = ay + ty * t + tx * off;
          if (Math.abs(mx) > 4180 || Math.abs(my) > 2960) continue;
          if (!riverClear(mx, my) || !roadClear(mx, my, 14)) continue;
          const x = mx * M2U, z = -my * M2U;
          const s = 0.8 + rnd() * 0.55;
          if (rnd() < 0.66) poplars.push(x, z, s, Math.floor(rnd() * 4));
          else broad.push(x, z, s * 0.95, Math.floor(rnd() * 4));
        }
        t += step;
      }
      acc += L;
    }
    void acc;
  }

  // 2) orchards, parks, gardens and cemeteries from the real land-use patches
  for (const s of getSurfaces()) {
    const cat = s.cat;
    if (cat !== 4 && cat !== 7 && cat !== 9) continue;
    const pts = s.pts;
    const n = pts.length / 2;
    if (n < 3) continue;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < n; i++) {
      const px = pts[i * 2], py = pts[i * 2 + 1];
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (py < y0) y0 = py;
      if (py > y1) y1 = py;
    }
    if ((x1 - x0) * (y1 - y0) > 2600 * 2600) continue; // skip the huge forest patch
    const spacing = cat === 9 ? 44 : cat === 7 ? 38 : 31;
    for (let my = y0 + spacing * 0.5; my < y1; my += spacing) {
      for (let mx = x0 + spacing * 0.5; mx < x1; mx += spacing) {
        const px = mx + (rnd() - 0.5) * spacing * 0.7;
        const py = my + (rnd() - 0.5) * spacing * 0.7;
        if (!pointInPoly(px, py, pts)) continue;
        if (rnd() < (cat === 4 ? 0.14 : 0.42)) continue;
        if (!riverClear(px, py) || !roadClear(px, py, 11)) continue;
        const x = px * M2U, z = -py * M2U;
        const sc = cat === 9 ? 0.85 + rnd() * 0.4 : 0.75 + rnd() * 0.5;
        if (cat === 9) poplars.push(x, z, sc, Math.floor(rnd() * 4));
        else if (cat === 7 && rnd() < 0.35) poplars.push(x, z, sc, Math.floor(rnd() * 4));
        else broad.push(x, z, sc, Math.floor(rnd() * 4));
      }
    }
  }

  const makeSet = (
    arr: number[],
    geometry: THREE.BufferGeometry,
    palette: string[],
    name: string
  ): THREE.InstancedMesh | null => {
    const count = arr.length / 4;
    if (!count) return null;
    const material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, vertexColors: false });
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = name;
    mesh.castShadow = true;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const x = arr[i * 4], z = arr[i * 4 + 1], s = arr[i * 4 + 2], v = arr[i * 4 + 3];
      dummy.position.set(x, surfaceY(x, z) - 0.03, z);
      dummy.rotation.set(0, (i * 1.71) % 6.28, 0);
      dummy.scale.set(s, s * (0.9 + ((i * 37) % 10) / 40), s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.set(palette[v % palette.length]);
      color.multiplyScalar(0.9 + ((i * 53) % 10) / 55);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  };

  const popGeo = new THREE.ConeGeometry(0.05, 0.27, 6, 1);
  popGeo.translate(0, 0.135, 0);
  const broadGeo = new THREE.IcosahedronGeometry(0.078, 0);
  broadGeo.scale(1, 0.82, 1);
  broadGeo.translate(0, 0.095, 0);

  const popMesh = makeSet(poplars, popGeo, ["#5c7a60", "#668568", "#587359", "#6d8b69"], "poplars");
  const broadMesh = makeSet(broad, broadGeo, ["#7b8f5c", "#86975f", "#738854", "#8d9c6a"], "broadleaf");
  if (popMesh) group.add(popMesh);
  if (broadMesh) group.add(broadMesh);
  return { group, total: poplars.length / 4 + broad.length / 4 };
}

// ------------------------------------------------------------------ traffic
interface Car { pts: Float32Array; lens: number[]; total: number; s: number; dir: number; speed: number; lane: number; i: number }

function buildTraffic(roadIndex: SegIndex): { mesh: THREE.InstancedMesh; material: THREE.MeshStandardMaterial; update: (dt: number) => void } {
  const pools: Array<{ pts: Float32Array; cum: number[]; total: number; cls: number }> = [];
  for (const road of getRoads()) {
    if (road.cls > 2) continue;
    const pts = road.pts;
    const n = pts.length / 2;
    if (n < 2) continue;
    const cum = [0];
    for (let i = 0; i < n - 1; i++) {
      cum.push(cum[i] + Math.hypot(pts[i * 4 + 2] - pts[i * 4], pts[i * 4 + 3] - pts[i * 4 + 1]));
    }
    const total = cum[cum.length - 1];
    if (total < 260) continue;
    pools.push({ pts, cum, total, cls: road.cls });
  }
  const N = 54;
  const geo = new THREE.BoxGeometry(0.052, 0.046, 0.12);
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.45,
    metalness: 0.3,
    emissive: new THREE.Color("#ffd8a2"),
    emissiveIntensity: 0.02,
  });
  const mesh = new THREE.InstancedMesh(geo, material, N);
  mesh.name = "traffic";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  const cars: Car[] = [];
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const rand = (() => {
    let a = 4242;
    return () => {
      a = (a * 1664525 + 1013904223) >>> 0;
      return a / 4294967296;
    };
  })();
  void roadIndex;
  for (let i = 0; i < N; i++) {
    if (!pools.length) break;
    const pool = pools[Math.floor(rand() * pools.length)];
    const dir = rand() < 0.5 ? 1 : -1;
    const car: Car = {
      pts: pool.pts,
      lens: pool.cum,
      total: pool.total,
      s: rand() * pool.total,
      dir,
      speed: (pool.cls === 0 ? 15 : pool.cls === 1 ? 12 : 10) + rand() * 3,
      lane: 3.4 * dir,
      i,
    };
    cars.push(car);
    color.set(CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)]);
    mesh.setColorAt(i, color);
  }
  // park any unused instances far below the slab
  for (let i = cars.length; i < N; i++) {
    dummy.position.set(0, -50, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.0001, 0.0001, 0.0001);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  const update = (dt: number) => {
    for (const car of cars) {
      car.s += car.speed * dt * car.dir * 3;
      if (car.s > car.total) car.s -= car.total;
      if (car.s < 0) car.s += car.total;
      const cum = car.lens;
      let lo = 0, hi = cum.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= car.s) lo = mid; else hi = mid;
      }
      const t0 = cum[lo], t1 = cum[hi] || t0 + 1;
      const f = (car.s - t0) / (t1 - t0 || 1);
      const pts = car.pts;
      const ax = pts[lo * 4], ay = pts[lo * 4 + 1], bx = pts[lo * 4 + 2], by = pts[lo * 4 + 3];
      const mx = ax + (bx - ax) * f, my = ay + (by - ay) * f;
      const L = Math.hypot(bx - ax, by - ay) || 1;
      const nx = -(by - ay) / L, ny = (bx - ax) / L;
      const px = mx + nx * car.lane, py = my + ny * car.lane;
      const x = px * M2U, z = -py * M2U;
      dummy.position.set(x, groundY(x, z) + 0.085, z);
      dummy.rotation.set(0, Math.atan2((bx - ax) * car.dir, -(by - ay) * car.dir), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(car.i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return { mesh, material, update };
}

// ------------------------------------------------------------------ corniche lamps
function buildLamps(): { group: THREE.Group; material: THREE.MeshStandardMaterial; sprites: THREE.SpriteMaterial } {
  const group = new THREE.Group();
  group.name = "lamps";
  const anchor = lonLatToM(42.6924, 37.13666);
  const pts: P2[] = [];
  for (const river of getRivers()) {
    const n = river.length / 2;
    for (let i = 0; i < n - 1; i++) {
      const ax = river[i * 2], ay = river[i * 2 + 1], bx = river[i * 2 + 2], by = river[i * 2 + 3];
      if (Math.hypot(ax - anchor[0], ay - anchor[1]) > 520) continue;
      const L = Math.hypot(bx - ax, by - ay);
      const tx = (bx - ax) / (L || 1), ty = (by - ay) / (L || 1);
      const steps = Math.max(1, Math.round(L / 46));
      for (let k = 0; k < steps; k++) {
        const t = ((k + 0.5) / steps) * L;
        const mx = ax + tx * t, my = ay + ty * t;
        if (Math.hypot(mx - anchor[0], my - anchor[1]) > 520) continue;
        for (const side of [-1, 1]) {
          if ((k + (side > 0 ? 1 : 0)) % 2 === 0) continue;
          pts.push([mx - ty * 44 * side, my + tx * 44 * side]);
        }
      }
    }
  }
  const postGeo = new THREE.CylinderGeometry(0.008, 0.013, 0.3, 5);
  postGeo.translate(0, 0.15, 0);
  const postMat = new THREE.MeshStandardMaterial({ color: "#3a3a36", roughness: 0.6, metalness: 0.4 });
  const posts = new THREE.InstancedMesh(postGeo, postMat, Math.max(1, pts.length));
  const globeGeo = new THREE.SphereGeometry(0.032, 10, 8);
  const material = new THREE.MeshStandardMaterial({
    color: "#f4e6cd",
    emissive: new THREE.Color("#ffbe77"),
    emissiveIntensity: 0.15,
    roughness: 0.4,
  });
  const globes = new THREE.InstancedMesh(globeGeo, material, Math.max(1, pts.length));
  const glowTex = makeGlowTexture();
  const sprites = new THREE.SpriteMaterial({
    map: glowTex,
    color: "#ffc27a",
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const dummy = new THREE.Object3D();
  pts.forEach((p, i) => {
    const x = p[0] * M2U, z = -p[1] * M2U;
    const y = surfaceY(x, z) - 0.02;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    posts.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, y + 0.33, z);
    dummy.updateMatrix();
    globes.setMatrixAt(i, dummy.matrix);
    const sp = new THREE.Sprite(sprites);
    sp.position.set(x, y + 0.33, z);
    sp.scale.set(0.6, 0.6, 1);
    group.add(sp);
  });
  posts.instanceMatrix.needsUpdate = true;
  globes.instanceMatrix.needsUpdate = true;
  posts.castShadow = true;
  group.add(posts, globes);
  return { group, material, sprites };
}

// ------------------------------------------------------------------ public API
export interface CityParts {
  group: THREE.Group;
  update(dt: number, t: number): void;
  materials: {
    buildings: THREE.MeshStandardMaterial;
    water: THREE.MeshStandardMaterial;
    surfaces: THREE.MeshStandardMaterial;
    roads: THREE.MeshStandardMaterial;
    cars: THREE.MeshStandardMaterial;
    lampGlobes: THREE.MeshStandardMaterial;
    lampGlow: THREE.SpriteMaterial;
  };
  counts: { buildings: number; roads: number; rivers: number; surfaces: number; trees: number };
}

export function buildCity(): CityParts {
  const group = new THREE.Group();
  group.name = "city";

  const roads = getRoads();
  const roadIndex = buildSegIndex(
    roads.filter((r) => r.cls <= 5).map((r) => r.pts),
    50
  );

  const surfaces = buildSurfaces();
  group.add(surfaces.mesh);

  const roadMesh = buildRoads();
  group.add(roadMesh.mesh);

  const water = buildWater();
  group.add(water.mesh);

  const buildings = buildBuildings();
  group.add(buildings.mesh);

  const trees = buildTrees(roadIndex);
  group.add(trees.group);

  const traffic = buildTraffic(roadIndex);
  group.add(traffic.mesh);

  const lamps = buildLamps();
  group.add(lamps.group);

  return {
    group,
    update(dt: number, t: number) {
      water.flow(t);
      traffic.update(dt);
    },
    materials: {
      buildings: buildings.material,
      water: water.material,
      surfaces: surfaces.material,
      roads: roadMesh.material,
      cars: traffic.material,
      lampGlobes: lamps.material,
      lampGlow: lamps.sprites,
    },
    counts: {
      buildings: getBuildings().n,
      roads: roads.length,
      rivers: getRivers().length,
      surfaces: surfaces.count,
      trees: trees.total,
    },
  };
}
