/**
 * Core data access for the Zakho atlas.
 * All geometry in the generated blobs is stored in local metres
 * (x = east, y = north) relative to the slab centre. The scene uses
 * 1 world unit = 100 m, so north is -Z.
 */
import {
  META,
  HEIGHTS_B64,
  ROADS_B64,
  SURFACES_B64,
  RIVERS_B64,
  BUILDINGS_B64,
} from "../data/zakho";
import { BEDAR_BUILDINGS_B64, BEDAR_ROADS_B64 } from "../data/bedar";
import { EAST_BUILDINGS_B64, EAST_ROADS_B64 } from "../data/east";
import { NW_BUILDINGS_B64, NW_ROADS_B64 } from "../data/nw";

export const M2U = 0.01; // metres -> world units
export const V_SCALE = 0.03; // world units per metre of elevation (vertical exaggeration)
export const BUILD_V = 0.045; // world units per metre of real building height
export const H_BASE = META.hBase;

export const HALF_X = META.halfX * M2U;
export const HALF_Z = META.halfY * M2U;
export const BASE_Y = -3.4;

/** River channel profile, in world units. */
export const RIVER_HALF = 0.17;
export const BANK = 0.24;
export const CARVE_DEPTH = 0.4;
export const WATER_DROP = 0.285;
export const WATER_HALF = 0.2;

function bytesFromB64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ------------------------------------------------------------------ elevation
const HEIGHTS: Uint16Array = (() => {
  const b = bytesFromB64(HEIGHTS_B64);
  return new Uint16Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 2));
})();

const DEM = META.demBbox;
const GNX = META.gridNx;
const GNY = META.gridNy;

/** Terrain elevation in metres at a local-metre position. */
export function elevationAtM(mx: number, my: number): number {
  const lon = META.center.lon + mx / META.metresPerDegLon;
  const lat = META.center.lat + my / META.metresPerDegLat;
  let fx = ((lon - DEM.lon0) / (DEM.lon1 - DEM.lon0)) * (GNX - 1);
  let fy = ((lat - DEM.lat0) / (DEM.lat1 - DEM.lat0)) * (GNY - 1);
  fx = fx < 0 ? 0 : fx > GNX - 1 ? GNX - 1 : fx;
  fy = fy < 0 ? 0 : fy > GNY - 1 ? GNY - 1 : fy;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(x0 + 1, GNX - 1);
  const y1 = Math.min(y0 + 1, GNY - 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const r0 = y0 * GNX;
  const r1 = y1 * GNX;
  const v =
    (HEIGHTS[r0 + x0] * (1 - tx) + HEIGHTS[r0 + x1] * tx) * (1 - ty) +
    (HEIGHTS[r1 + x0] * (1 - tx) + HEIGHTS[r1 + x1] * tx) * ty;
  return H_BASE + v / 10;
}

export function lonLatToM(lon: number, lat: number): [number, number] {
  return [
    (lon - META.center.lon) * META.metresPerDegLon,
    (lat - META.center.lat) * META.metresPerDegLat,
  ];
}

export function mToWorld(mx: number, my: number): { x: number; z: number } {
  return { x: mx * M2U, z: -my * M2U };
}

/** Uncarved terrain height in world units. */
export function groundY(x: number, z: number): number {
  return (elevationAtM(x / M2U, -z / M2U) - H_BASE) * V_SCALE;
}

// ------------------------------------------------------------------ rivers
export type Poly = Float32Array; // metres, interleaved x,y

export function unpackRivers(): Poly[] {
  const b = bytesFromB64(RIVERS_B64);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Poly[] = [];
  let o = 0;
  while (o < b.byteLength) {
    const n = dv.getUint16(o, true);
    o += 2;
    const pts = new Float32Array(n * 2);
    for (let i = 0; i < n * 2; i++) {
      pts[i] = dv.getInt16(o, true);
      o += 2;
    }
    out.push(pts);
  }
  return out;
}

const RCELL = 100;
const riverCells = new Map<number, number[]>();
let riverSegs: Float32Array | null = null;

function rkey(cx: number, cy: number): number {
  return (cx + 512) * 4096 + (cy + 512);
}

function ensureRiverIndex() {
  if (riverSegs) return;
  const polys = getRivers();
  const segs: number[] = [];
  for (const pts of polys) {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3];
      const idx = segs.length / 4;
      segs.push(ax, ay, bx, by);
      const x0 = Math.floor(Math.min(ax, bx) / RCELL), x1 = Math.floor(Math.max(ax, bx) / RCELL);
      const y0 = Math.floor(Math.min(ay, by) / RCELL), y1 = Math.floor(Math.max(ay, by) / RCELL);
      for (let cx = x0; cx <= x1; cx++)
        for (let cy = y0; cy <= y1; cy++) {
          const k = rkey(cx, cy);
          const arr = riverCells.get(k);
          if (arr) arr.push(idx);
          else riverCells.set(k, [idx]);
        }
    }
  }
  riverSegs = new Float32Array(segs);
}

let riversMemo: Poly[] | null = null;
export function getRivers(): Poly[] {
  if (!riversMemo) riversMemo = unpackRivers();
  return riversMemo;
}

/** Distance in metres from (mx,my) to the nearest river centre line (capped). */
export function riverDistM(mx: number, my: number, search = 1): number {
  ensureRiverIndex();
  const segs = riverSegs!;
  const cx = Math.floor(mx / RCELL), cy = Math.floor(my / RCELL);
  let best = 1e9;
  for (let ix = cx - search; ix <= cx + search; ix++) {
    for (let iy = cy - search; iy <= cy + search; iy++) {
      const cell = riverCells.get(rkey(ix, iy));
      if (!cell) continue;
      for (let c = 0; c < cell.length; c++) {
        const s = cell[c] * 4;
        const ax = segs[s], ay = segs[s + 1], bx = segs[s + 2], by = segs[s + 3];
        const dx = bx - ax, dy = by - ay;
        const L2 = dx * dx + dy * dy || 1;
        let t = ((mx - ax) * dx + (my - ay) * dy) / L2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = ax + t * dx, py = ay + t * dy;
        const d = Math.hypot(mx - px, my - py);
        if (d < best) best = d;
      }
    }
  }
  return best;
}

/** River carve depth at a world position (positive downwards, units). */
export function carveAt(x: number, z: number): number {
  const d = riverDistM(x / M2U, -z / M2U, 1) * M2U;
  const reach = RIVER_HALF + BANK;
  if (d >= reach) return 0;
  if (d <= RIVER_HALF) return CARVE_DEPTH;
  const t = (d - RIVER_HALF) / BANK;
  return CARVE_DEPTH * Math.pow(1 - t, 1.7);
}

/** Terrain height including the carved river channel. */
export function surfaceY(x: number, z: number): number {
  return groundY(x, z) - carveAt(x, z);
}

// ------------------------------------------------------------------ roads
export interface Road {
  cls: number;
  pts: Float32Array; // metres
}

let roadsMemo: Road[] | null = null;
export function getRoads(): Road[] {
  if (roadsMemo) return roadsMemo;
  const out: Road[] = [];
  // main network + the Bêdar and eastern-city supplements (stretches missing from the main extract)
  for (const b64 of [ROADS_B64, BEDAR_ROADS_B64, EAST_ROADS_B64, NW_ROADS_B64]) {
    const b = bytesFromB64(b64);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let o = 0;
    while (o + 3 <= b.byteLength) {
      const cls = dv.getUint8(o);
      const n = dv.getUint16(o + 1, true);
      o += 3;
      if (n === 0) continue;
      const pts = new Float32Array(n * 2);
      for (let i = 0; i < n * 2; i++) {
        pts[i] = dv.getInt16(o, true);
        o += 2;
      }
      out.push({ cls, pts });
    }
  }
  roadsMemo = out;
  return out;
}

// ------------------------------------------------------------------ surfaces
export interface Surface {
  cat: number;
  pts: Float32Array; // metres
}

let surfacesMemo: Surface[] | null = null;
export function getSurfaces(): Surface[] {
  if (surfacesMemo) return surfacesMemo;
  const b = bytesFromB64(SURFACES_B64);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Surface[] = [];
  let o = 0;
  while (o < b.byteLength) {
    const cat = dv.getUint8(o);
    const n = dv.getUint16(o + 1, true);
    o += 3;
    const pts = new Float32Array(n * 2);
    for (let i = 0; i < n * 2; i++) {
      pts[i] = dv.getInt16(o, true);
      o += 2;
    }
    out.push({ cat, pts });
  }
  surfacesMemo = out;
  return out;
}

// ------------------------------------------------------------------ buildings
export interface Buildings {
  n: number;
  x: Float32Array;
  y: Float32Array;
  w: Float32Array;
  d: Float32Array;
  h: Float32Array;
  rot: Float32Array;
  variant: Uint8Array;
}

let buildingsMemo: Buildings | null = null;
export function getBuildings(): Buildings {
  if (buildingsMemo) return buildingsMemo;
  // main dataset + the Bêdar and eastern-city supplements (houses along the mapped lanes)
  const parts = [BUILDINGS_B64, BEDAR_BUILDINGS_B64, EAST_BUILDINGS_B64, NW_BUILDINGS_B64].map((b64) => {
    const bytes = bytesFromB64(b64);
    return {
      dv: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      n: Math.floor(bytes.byteLength / 11),
    };
  });
  const n = parts.reduce((a, p) => a + p.n, 0);
  const out: Buildings = {
    n,
    x: new Float32Array(n),
    y: new Float32Array(n),
    w: new Float32Array(n),
    d: new Float32Array(n),
    h: new Float32Array(n),
    rot: new Float32Array(n),
    variant: new Uint8Array(n),
  };
  let k = 0;
  for (const part of parts) {
    let o = 0;
    for (let i = 0; i < part.n; i++, k++) {
      out.x[k] = part.dv.getInt16(o, true);
      out.y[k] = part.dv.getInt16(o + 2, true);
      out.w[k] = part.dv.getUint16(o + 4, true) * M2U;
      out.d[k] = part.dv.getUint16(o + 6, true) * M2U;
      out.h[k] = part.dv.getUint8(o + 8) / 10;
      out.rot[k] = (part.dv.getUint8(o + 9) / 256) * Math.PI * 2;
      out.variant[k] = part.dv.getUint8(o + 10);
      o += 11;
    }
  }
  buildingsMemo = out;
  return out;
}

// ------------------------------------------------------------------ misc
export function pointInPoly(px: number, py: number, pts: ArrayLike<number>): boolean {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2], yi = pts[i * 2 + 1];
    const xj = pts[j * 2], yj = pts[j * 2 + 1];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-18) + xi) inside = !inside;
  }
  return inside;
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
