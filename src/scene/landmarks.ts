/**
 * Interpretive 3D models of Zakho's landmarks. Each model is built once in a
 * local frame (metres of the real site, stylised in the scene's map units) and
 * placed on the terrain. Pira Delal is generated across the real Khabur channel
 * at the mapped bridge location.
 */
import * as THREE from "three";
import {
  M2U,
  surfaceY,
  groundY,
  getRivers,
  getSurfaces,
  pointInPoly,
  clamp,
  WATER_DROP,
} from "./core";
import {
  LANDMARKS,
  HERO_FOOTPRINTS,
  MINOR_CHURCHES,
  type Landmark,
} from "../data/landmarks";
import { BEDAR_META } from "../data/bedar";

// ------------------------------------------------------------------ materials
const mat = {
  limestone: new THREE.MeshStandardMaterial({ color: "#d9c7a6", roughness: 0.9 }),
  stone: new THREE.MeshStandardMaterial({ color: "#c3ad8a", roughness: 0.95 }),
  stoneDark: new THREE.MeshStandardMaterial({ color: "#9c8667", roughness: 0.95 }),
  paving: new THREE.MeshStandardMaterial({ color: "#d6cdbb", roughness: 0.92 }),
  roof: new THREE.MeshStandardMaterial({ color: "#a5674a", roughness: 0.82 }),
  roofDark: new THREE.MeshStandardMaterial({ color: "#6f5847", roughness: 0.86 }),
  dome: new THREE.MeshStandardMaterial({ color: "#4f8d87", roughness: 0.5, metalness: 0.25 }),
  gold: new THREE.MeshStandardMaterial({ color: "#d4af63", roughness: 0.35, metalness: 0.8 }),
  dark: new THREE.MeshStandardMaterial({ color: "#2b3038", roughness: 0.5, metalness: 0.1 }),
  concrete: new THREE.MeshStandardMaterial({ color: "#cbc3b4", roughness: 0.9 }),
  green: new THREE.MeshStandardMaterial({ color: "#7f9a6c", roughness: 0.95 }),
  greenDark: new THREE.MeshStandardMaterial({ color: "#5d7c62", roughness: 0.95 }),
  metal: new THREE.MeshStandardMaterial({ color: "#4b504e", roughness: 0.5, metalness: 0.55 }),
  flood: new THREE.MeshStandardMaterial({
    color: "#f6ecd6",
    emissive: new THREE.Color("#ffe6b8"),
    emissiveIntensity: 0.35,
    roughness: 0.4,
  }),
};

// ------------------------------------------------------------------ helpers
function mesh(geo: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);

function box(
  w: number, h: number, d: number, material: THREE.Material,
  x = 0, y = 0, z = 0, ry = 0
): THREE.Mesh {
  const m = new THREE.Mesh(unitBox, material);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function gableRoof(length: number, span: number, rise: number, material: THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-span / 2, 0);
  shape.lineTo(span / 2, 0);
  shape.lineTo(0, rise);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, -length / 2);
  geo.rotateY(Math.PI / 2);
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function latinCross(height = 0.1): THREE.Group {
  const g = new THREE.Group();
  const v = box(0.012, height, 0.012, mat.gold, 0, height / 2, 0);
  const h = box(height * 0.56, 0.012, 0.012, mat.gold, 0, height * 0.66, 0);
  g.add(v, h);
  return g;
}

function cypress(height = 0.3): THREE.Mesh {
  const geo = new THREE.ConeGeometry(0.04, height, 7);
  geo.translate(0, height / 2, 0);
  return mesh(geo, mat.greenDark, 0, 0, 0);
}

// ------------------------------------------------------------------ Pira Delal
interface RiverNear {
  px: number;
  py: number;
  ang: number;
}

function nearestRiver(mx: number, my: number): RiverNear {
  let best: RiverNear & { d: number } = { d: 1e9, px: mx, py: my, ang: 0 };
  for (const pts of getRivers()) {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3];
      const dx = bx - ax, dy = by - ay;
      const L2 = dx * dx + dy * dy || 1;
      let t = ((mx - ax) * dx + (my - ay) * dy) / L2;
      t = clamp(t, 0, 1);
      const px = ax + t * dx, py = ay + t * dy;
      const d = Math.hypot(mx - px, my - py);
      if (d < best.d) best = { d, px, py, ang: Math.atan2(dy, dx) };
    }
  }
  return best;
}

function buildDelal(lm: Landmark): THREE.Group {
  const g = new THREE.Group();
  g.name = "pira-delal";
  const near = nearestRiver(lm.mx, lm.my);
  const bx = near.px * M2U, bz = -near.py * M2U;
  const beta = near.ang + Math.PI / 2; // bridge crosses the river at a right angle
  g.position.set(bx, 0, bz);
  g.rotation.y = beta;

  const L = 1.72;
  const half = L / 2;
  const W = 0.16;
  const gx = (u: number) => bx + Math.cos(beta) * u;
  const gz = (u: number) => bz - Math.sin(beta) * u;
  const water = groundY(bx, bz) - WATER_DROP;
  const endL = groundY(gx(-half), gz(-half)) + 0.07;
  const endR = groundY(gx(half), gz(half)) + 0.07;
  const centre = Math.max(water + 0.44, Math.max(endL, endR) + 0.15);
  const hump = centre - (endL + endR) / 2;
  const deckTop = (u: number) => {
    const s = (u + half) / L;
    const k = 1 - Math.pow(u / half, 2);
    return endL + (endR - endL) * s + hump * Math.max(0, k);
  };
  const yDeep = Math.min(water - 0.34, endL - 0.5, endR - 0.5);

  // outer silhouette (deck curve over a solid body reaching below the river bed)
  const shape = new THREE.Shape();
  shape.moveTo(-half, yDeep);
  shape.lineTo(-half, deckTop(-half));
  const N = 56;
  for (let i = 1; i <= N; i++) {
    const u = -half + (L * i) / N;
    shape.lineTo(u, deckTop(u));
  }
  shape.lineTo(half, yDeep);
  shape.closePath();

  // five arches: a tall central span flanked by two pairs
  const springY = water + 0.055;
  const arches: Array<[number, number]> = [
    [0, 0.44],
    [-0.42, 0.23],
    [0.42, 0.23],
    [-0.705, 0.185],
    [0.705, 0.185],
  ];
  for (const [c, span] of arches) {
    const r = span / 2;
    const p = new THREE.Path();
    p.moveTo(c - r, yDeep);
    p.lineTo(c - r, springY);
    for (let k = 1; k <= 16; k++) {
      const a = Math.PI - (Math.PI * k) / 16;
      p.lineTo(c + Math.cos(a) * r, springY + Math.sin(a) * r);
    }
    p.lineTo(c + r, yDeep);
    p.closePath();
    shape.holes.push(p);
  }

  const body = new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: false, curveSegments: 1 });
  body.translate(0, 0, -W / 2);
  const bodyMesh = new THREE.Mesh(body, mat.limestone);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  g.add(bodyMesh);

  // paved deck
  const deckPos: number[] = [], deckIdx: number[] = [];
  const DW = 0.11;
  for (let i = 0; i <= N; i++) {
    const u = -half + (L * i) / N;
    const y = deckTop(u) + 0.014;
    deckPos.push(u, y, -DW / 2, u, y, DW / 2);
    if (i < N) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      deckIdx.push(a, b, c, b, d, c);
    }
  }
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute("position", new THREE.Float32BufferAttribute(deckPos, 3));
  deckGeo.setIndex(deckIdx);
  deckGeo.computeVertexNormals();
  const deckMat = new THREE.MeshStandardMaterial({ color: "#d8cfbf", roughness: 0.9, side: THREE.DoubleSide });
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.receiveShadow = true;
  deck.castShadow = false;
  g.add(deck);

  // stone parapets following the hump
  const SEG = 16;
  for (let i = 0; i < SEG; i++) {
    const u0 = -half + (L * i) / SEG, u1 = -half + (L * (i + 1)) / SEG;
    const y0 = deckTop(u0), y1 = deckTop(u1);
    const len = Math.hypot(u1 - u0, y1 - y0);
    const ang = Math.atan2(y1 - y0, u1 - u0);
    for (const side of [-1, 1]) {
      const m = box(len, 0.042, 0.02, mat.stone, (u0 + u1) / 2, (y0 + y1) / 2 + 0.03, side * (W / 2 - 0.012));
      m.rotation.z = ang;
      m.castShadow = false;
      g.add(m);
    }
  }
  return g;
}

// ------------------------------------------------------------------ Kalha Zakho
function buildCastle(): THREE.Group {
  const g = new THREE.Group();
  // mound
  g.add(mesh(new THREE.CylinderGeometry(0.44, 0.56, 0.24, 28), mat.stoneDark, 0, 0.09, 0));
  // round tower
  g.add(mesh(new THREE.CylinderGeometry(0.185, 0.225, 0.98, 22), mat.limestone, 0, 0.68, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.232, 0.222, 0.065, 22), mat.stone, 0, 1.19, 0));
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    g.add(box(0.078, 0.07, 0.052, mat.stone, Math.sin(a) * 0.203, 1.257, Math.cos(a) * 0.203, a));
  }
  // doorway + arrow slits
  g.add(box(0.085, 0.17, 0.03, mat.dark, 0, 0.32, 0.213));
  g.add(box(0.028, 0.085, 0.02, mat.dark, 0, 0.76, -0.208));
  g.add(box(0.028, 0.085, 0.02, mat.dark, 0.208, 0.76, 0));
  // ruins of the curtain wall around the tower
  const walls: Array<[number, number, number, number, number]> = [
    [0.9, 0.32, 0.095, 0.5, 0.52],
    [1.95, 0.26, 0.085, 0.42, 0.6],
    [3.15, 0.3, 0.095, 0.54, 0.44],
    [4.35, 0.23, 0.08, 0.36, 0.66],
  ];
  for (const [a, h, th, len, off] of walls) {
    const r = off + 0.34;
    g.add(box(len, h, th, mat.stone, Math.sin(a) * r, 0.21 + h / 2, Math.cos(a) * r, a));
  }
  return g;
}

// ------------------------------------------------------------------ mosque
function buildMosque(wM: number, dM: number): THREE.Group {
  const g = new THREE.Group();
  const w = clamp(wM * M2U, 0.26, 0.42);
  const d = clamp(dM * M2U, 0.24, 0.4);
  // sahn / courtyard
  g.add(box(w * 2.0, 0.026, d * 1.8, mat.paving, 0, 0.016, 0));
  g.add(box(w * 2.0, 0.055, 0.022, mat.stone, 0, 0.04, d * 0.9));
  g.add(box(0.022, 0.055, d * 1.8, mat.stone, -w, 0.04, 0));
  // prayer hall
  const wallH = 0.34;
  g.add(box(w * 1.24, wallH, d * 1.24, mat.limestone, 0, 0.03 + wallH / 2, 0));
  g.add(box(w * 1.33, 0.036, d * 1.33, mat.stone, 0, 0.03 + wallH + 0.018, 0));
  const roofY = 0.03 + wallH + 0.036;
  // drum + dome
  g.add(mesh(new THREE.CylinderGeometry(0.128, 0.142, 0.11, 26), mat.stone, 0, roofY + 0.055, 0));
  const dome = mesh(
    new THREE.SphereGeometry(0.138, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    mat.dome, 0, roofY + 0.11, 0
  );
  g.add(dome);
  g.add(mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.075, 6), mat.gold, 0, roofY + 0.265, 0));
  g.add(mesh(new THREE.SphereGeometry(0.017, 10, 8), mat.gold, 0, roofY + 0.31, 0));
  // minaret at the north-east corner of the hall
  const mx = w * 0.98, mz = -d * 0.92;
  g.add(box(0.075, 0.95, 0.075, mat.limestone, mx, 0.03 + 0.475, mz));
  g.add(box(0.105, 0.028, 0.105, mat.stone, mx, 0.89, mz));
  g.add(box(0.052, 0.14, 0.052, mat.limestone, mx, 0.03 + 0.95 + 0.05, mz));
  const cap = mesh(new THREE.ConeGeometry(0.052, 0.14, 4), mat.roofDark, mx, 1.17, mz);
  cap.rotation.y = Math.PI / 4;
  g.add(cap);
  g.add(mesh(new THREE.SphereGeometry(0.016, 10, 8), mat.gold, mx, 1.26, mz));
  // entrance and windows
  const zf = (d * 1.24) / 2;
  g.add(box(0.07, 0.165, 0.02, mat.dark, 0, 0.135, zf + 0.006));
  g.add(box(0.055, 0.1, 0.018, mat.dark, -0.095, 0.235, zf + 0.005));
  g.add(box(0.055, 0.1, 0.018, mat.dark, 0.095, 0.235, zf + 0.005));
  g.add(box(0.018, 0.1, 0.055, mat.dark, (w * 1.24) / 2 + 0.005, 0.235, 0));
  g.add(box(0.018, 0.1, 0.055, mat.dark, (w * 1.24) / 2 + 0.005, 0.235, 0.09));
  // two cypresses in the courtyard
  const c1 = cypress(0.3);
  c1.position.set(-w * 0.8, 0.02, d * 0.72);
  const c2 = cypress(0.24);
  c2.position.set(-w * 0.86, 0.02, d * 0.4);
  g.add(c1, c2);
  return g;
}

// ------------------------------------------------------------------ cathedral
function buildCathedral(wM: number, dM: number): THREE.Group {
  const g = new THREE.Group();
  const w = clamp(wM * M2U, 0.28, 0.42);
  const d = clamp(dM * M2U, 0.22, 0.36);
  g.add(box(w * 2.05, 0.024, d * 1.7, mat.paving, 0, 0.016, 0));
  const naveLen = w * 1.55;
  const naveDep = d * 0.95;
  const wallH = 0.38;
  const baseY = 0.03;
  g.add(box(naveLen, wallH, naveDep, mat.limestone, 0, baseY + wallH / 2, 0));
  const roof = gableRoof(naveLen + 0.05, naveDep * 1.1, 0.16, mat.roof);
  roof.position.set(0, baseY + wallH, 0);
  g.add(roof);
  // side aisle
  g.add(box(naveLen * 0.78, 0.24, naveDep * 0.42, mat.stone, 0.04, baseY + 0.12, naveDep * 0.62));
  const aisleRoof = gableRoof(naveLen * 0.8, naveDep * 0.46, 0.075, mat.roofDark);
  aisleRoof.position.set(0.04, baseY + 0.24, naveDep * 0.62);
  g.add(aisleRoof);
  // bell tower at the west end
  const tx = -naveLen / 2 - 0.035;
  g.add(box(0.088, 0.84, 0.088, mat.limestone, tx, baseY + 0.42, 0));
  g.add(box(0.105, 0.03, 0.105, mat.stone, tx, baseY + 0.84, 0));
  g.add(box(0.03, 0.085, 0.095, mat.dark, tx - 0.035, baseY + 0.71, 0));
  g.add(box(0.03, 0.085, 0.095, mat.dark, tx + 0.035, baseY + 0.71, 0));
  const spire = mesh(new THREE.ConeGeometry(0.075, 0.21, 4), mat.roofDark, tx, baseY + 0.84 + 0.12, 0);
  spire.rotation.y = Math.PI / 4;
  g.add(spire);
  const cross = latinCross(0.11);
  cross.position.set(tx, baseY + 0.84 + 0.225, 0);
  g.add(cross);
  // windows along the south wall and a rose window on the east gable
  const zf = naveDep / 2;
  for (const x of [-naveLen * 0.3, 0, naveLen * 0.3]) {
    g.add(box(0.035, 0.12, 0.016, mat.dark, x, baseY + 0.21, zf + 0.004));
    g.add(mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.018, 12), mat.dark, x, baseY + 0.295, zf + 0.004));
  }
  const rose = mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.016, 18), mat.dark, naveLen / 2 + 0.004, baseY + wallH * 0.56, 0);
  rose.rotation.z = Math.PI / 2;
  g.add(rose);
  g.add(box(0.02, 0.17, 0.075, mat.dark, naveLen / 2 + 0.006, baseY + 0.1, 0));
  return g;
}

// ------------------------------------------------------------------ small churches
function buildChapel(scale: number): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.4, 0.022, 0.32, mat.paving, 0, 0.015, 0));
  g.add(box(0.3, 0.23, 0.17, mat.limestone, 0, 0.14, 0));
  const roof = gableRoof(0.32, 0.195, 0.1, mat.roof);
  roof.position.set(0, 0.255, 0);
  g.add(roof);
  // bell gable
  g.add(box(0.05, 0.15, 0.035, mat.limestone, 0.15, 0.32, 0));
  g.add(box(0.024, 0.06, 0.04, mat.dark, 0.15, 0.335, 0));
  const cross = latinCross(0.07);
  cross.position.set(0.15, 0.4, 0);
  g.add(cross);
  // door and lancet windows
  g.add(box(0.045, 0.1, 0.016, mat.dark, -0.02, 0.12, 0.088));
  g.add(box(0.022, 0.075, 0.014, mat.dark, 0.085, 0.17, 0.088));
  g.add(box(0.022, 0.075, 0.014, mat.dark, -0.1, 0.17, 0.088));
  g.scale.setScalar(scale);
  return g;
}

// ------------------------------------------------------------------ stadium
function buildStadium(): THREE.Group {
  const g = new THREE.Group();
  const SQUASH = 0.8; // ellipse: wider than deep
  g.add(mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.01, 48), mat.paving, 0, 0.008, 0));
  g.children[0].scale.set(1, 1, SQUASH);

  // inner pitch and running track, seen through the open roof
  const pitch = mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.014, 44), mat.green, 0, 0.1, 0);
  pitch.scale.set(1, 1, 0.7);
  g.add(pitch);
  const track = mesh(
    new THREE.TorusGeometry(0.243, 0.015, 6, 48),
    new THREE.MeshStandardMaterial({ color: "#b98a6e", roughness: 0.9 }),
    0, 0.096, 0
  );
  track.rotation.x = Math.PI / 2;
  track.scale.set(1, 0.7, 1);
  g.add(track);
  // white halfway line & centre circle
  const lineMat = new THREE.MeshStandardMaterial({ color: "#e9e4d6", roughness: 0.9 });
  const halfway = box(0.008, 0.004, 0.3, lineMat, 0, 0.108, 0);
  halfway.castShadow = false;
  g.add(halfway);
  const centre = mesh(new THREE.TorusGeometry(0.045, 0.004, 4, 24), lineMat, 0, 0.108, 0);
  centre.rotation.x = Math.PI / 2;
  centre.castShadow = false;
  g.add(centre);

  // raked stands: an outer facade with a low roof canopy over it
  const standMat = new THREE.MeshStandardMaterial({ color: "#b8b0a0", roughness: 0.92, side: THREE.DoubleSide });
  const inner = mesh(new THREE.CylinderGeometry(0.285, 0.245, 0.105, 48, 1, true), standMat, 0, 0.148, 0);
  inner.scale.set(1, 1, SQUASH * 0.985);
  g.add(inner);
  const facadeMat = new THREE.MeshStandardMaterial({ color: "#d9d1c2", roughness: 0.88 });
  const facade = mesh(new THREE.CylinderGeometry(0.33, 0.35, 0.2, 48), facadeMat, 0, 0.1, 0);
  facade.scale.set(1, 1, SQUASH);
  g.add(facade);
  // vertical piers on the facade
  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * Math.PI * 2;
    const px = Math.sin(a) * 0.344, pz = Math.cos(a) * 0.344 * SQUASH;
    g.add(box(0.012, 0.2, 0.012, mat.stone, px, 0.1, pz, a));
  }
  const canopyMat = new THREE.MeshStandardMaterial({ color: "#c3bbab", roughness: 0.82 });
  const canopy = mesh(new THREE.CylinderGeometry(0.285, 0.352, 0.034, 48), canopyMat, 0, 0.217, 0);
  canopy.scale.set(1, 1, SQUASH);
  g.add(canopy);
  const lip = mesh(new THREE.TorusGeometry(0.352, 0.008, 6, 56), mat.roofDark, 0, 0.2, 0);
  lip.rotation.x = Math.PI / 2;
  lip.scale.set(1, SQUASH, 1);
  g.add(lip);

  // four modest floodlight masts
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as Array<[number, number]>) {
    const px = sx * 0.312, pz = sz * 0.312 * SQUASH;
    g.add(mesh(new THREE.CylinderGeometry(0.005, 0.007, 0.3, 5), mat.metal, px, 0.23, pz));
    const head = box(0.058, 0.024, 0.01, mat.flood, px, 0.385, pz);
    head.rotation.y = Math.atan2(px, pz) + Math.PI;
    g.add(head);
  }
  g.scale.setScalar(1.3);
  return g;
}

// ------------------------------------------------------------------ cemetery
function buildCemetery(): THREE.Group {
  const g = new THREE.Group();
  // Qubad Pasha's hexagonal pavilion
  g.add(mesh(new THREE.CylinderGeometry(0.135, 0.145, 0.035, 6), mat.stone, 0, 0.06, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.105, 0.112, 0.2, 6), mat.limestone, 0, 0.175, 0));
  g.add(mesh(new THREE.ConeGeometry(0.148, 0.1, 6), mat.roofDark, 0, 0.325, 0));
  g.add(mesh(new THREE.SphereGeometry(0.017, 10, 8), mat.gold, 0, 0.39, 0));
  for (let k = 0; k < 6; k++) {
    const a = ((k + 0.5) / 6) * Math.PI * 2;
    if (k === 1) continue;
    const r = 0.0985;
    g.add(box(0.04, 0.07, 0.012, mat.dark, Math.sin(a) * r, 0.185, Math.cos(a) * r, a));
  }
  const gate = 1.5 * Math.PI; // facing south-ish
  g.add(box(0.046, 0.115, 0.014, mat.dark, Math.sin(gate) * 0.099, 0.16, Math.cos(gate) * 0.099, gate));
  // a low stone enclosure
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    const r = 0.2;
    g.add(box(0.2, 0.035, 0.014, mat.stone, Math.sin(a) * r, 0.05, Math.cos(a) * r, a));
  }
  g.scale.setScalar(1.65);
  return g;
}

function buildStones(): THREE.InstancedMesh | null {
  const rnd = (() => {
    let a = 777;
    return () => {
      a = (a * 1664525 + 1013904223) >>> 0;
      return a / 4294967296;
    };
  })();
  const pts: Array<[number, number]> = [];
  for (const s of getSurfaces()) {
    if (s.cat !== 9) continue;
    const p = s.pts;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
      y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
    }
    const step = 12;
    for (let my = y0; my < y1; my += step) {
      for (let mx = x0; mx < x1; mx += step) {
        const px = mx + (rnd() - 0.5) * step, py = my + (rnd() - 0.5) * step;
        if (!pointInPoly(px, py, p)) continue;
        if (rnd() < 0.5) continue;
        pts.push([px, py]);
      }
    }
  }
  if (!pts.length) return null;
  const geo = new THREE.BoxGeometry(0.02, 0.032, 0.012);
  geo.translate(0, 0.016, 0);
  const material = new THREE.MeshStandardMaterial({ color: "#d5cdbb", roughness: 0.95 });
  const mesh_ = new THREE.InstancedMesh(geo, material, pts.length);
  mesh_.name = "gravestones";
  mesh_.receiveShadow = true;
  const dummy = new THREE.Object3D();
  pts.forEach((p, i) => {
    const x = p[0] * M2U, z = -p[1] * M2U;
    dummy.position.set(x, surfaceY(x, z) - 0.015, z);
    dummy.rotation.set(0, rnd() * Math.PI, (rnd() - 0.5) * 0.25);
    dummy.scale.set(1, 0.8 + rnd() * 0.5, 1);
    dummy.updateMatrix();
    mesh_.setMatrixAt(i, dummy.matrix);
  });
  mesh_.instanceMatrix.needsUpdate = true;
  return mesh_;
}

// ------------------------------------------------------------------ campuses
function buildCampus(kind: "tech" | "military"): THREE.Group {
  const g = new THREE.Group();
  if (kind === "military") {
    g.add(box(1.35, 0.02, 0.95, mat.paving, 0, 0.012, 0));
    g.add(box(0.86, 0.022, 0.4, mat.green, 0, 0.03, 0));
    for (const z of [-0.32, 0.32]) {
      g.add(box(0.86, 0.28, 0.15, mat.limestone, 0, 0.19, z));
      g.add(box(0.9, 0.035, 0.18, mat.roofDark, 0, 0.35, z));
    }
    g.add(box(0.42, 0.34, 0.17, mat.limestone, 0, 0.22, -0.46));
    g.add(box(0.46, 0.04, 0.2, mat.roofDark, 0, 0.41, -0.46));
    g.add(box(0.3, 0.24, 0.15, mat.concrete, -0.5, 0.17, -0.42));
    g.add(box(0.24, 0.24, 0.14, mat.concrete, 0.52, 0.17, 0.45));
    const pole = mesh(new THREE.CylinderGeometry(0.007, 0.008, 0.55, 5), mat.metal, 0, 0.3, 0.02);
    g.add(pole);
    g.add(box(0.12, 0.07, 0.012, new THREE.MeshStandardMaterial({ color: "#b04a3a", roughness: 0.8 }), 0.065, 0.52, 0.02));
  } else {
    g.add(box(1.15, 0.02, 0.82, mat.paving, 0, 0.012, 0));
    g.add(box(0.5, 0.022, 0.3, mat.green, 0, 0.03, 0));
    const blocks: Array<[number, number, number, number, number]> = [
      [-0.32, 0.3, -0.29, 0.3, 0.3],
      [0.27, 0.25, -0.27, 0.26, 0.29],
      [-0.34, 0.24, 0.3, 0.26, 0.3],
      [0.26, 0.34, 0.28, 0.34, 0.32],
    ];
    for (const [x, h, z, w, d] of blocks) {
      g.add(box(w, h, d, mat.limestone, x, 0.02 + h / 2, z));
      g.add(box(w * 1.05, 0.03, d * 1.05, mat.roofDark, x, 0.02 + h + 0.015, z));
    }
    const pole = mesh(new THREE.CylinderGeometry(0.007, 0.008, 0.5, 5), mat.metal, 0.02, 0.27, 0);
    g.add(pole);
    g.add(box(0.11, 0.065, 0.012, new THREE.MeshStandardMaterial({ color: "#f0e8dc", roughness: 0.8 }), 0.08, 0.47, 0));
    g.add(box(0.11, 0.03, 0.014, new THREE.MeshStandardMaterial({ color: "#b04a3a", roughness: 0.8 }), 0.08, 0.435, 0));
  }
  g.scale.setScalar(kind === "military" ? 1.4 : 1.3);
  return g;
}

// ------------------------------------------------------------------ Bêdar neighbourhood centre
function buildBedarCentre(): THREE.Group {
  const g = new THREE.Group();
  // paved neighbourhood square
  g.add(box(0.9, 0.02, 0.72, mat.paving, 0, 0.012, 0));
  // garden bed with cypresses
  g.add(box(0.3, 0.024, 0.15, mat.green, -0.27, 0.028, 0.26));
  // a smaller kin of the Grand Mosque: prayer hall, drum, dome and minaret
  const mosque = buildMosque(25, 20);
  mosque.scale.setScalar(0.68);
  mosque.position.set(0.17, 0.02, 0.02);
  mosque.rotation.y = 0.1;
  g.add(mosque);
  // boys' school: a long low hall, a return wing and a row of windows
  g.add(box(0.3, 0.12, 0.1, mat.limestone, -0.25, 0.082, -0.27));
  const schoolRoof = gableRoof(0.32, 0.115, 0.05, mat.roof);
  schoolRoof.position.set(-0.25, 0.142, -0.27);
  g.add(schoolRoof);
  g.add(box(0.1, 0.1, 0.18, mat.stone, -0.35, 0.072, -0.13));
  g.add(box(0.112, 0.03, 0.192, mat.roofDark, -0.35, 0.137, -0.13));
  for (let k = 0; k < 4; k++) {
    g.add(box(0.03, 0.05, 0.012, mat.dark, -0.35 + k * 0.066, 0.085, -0.222));
  }
  // water tower at the eastern corner
  g.add(mesh(new THREE.CylinderGeometry(0.02, 0.034, 0.44, 10), mat.concrete, 0.32, 0.242, 0.25));
  g.add(mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.1, 20), mat.limestone, 0.32, 0.52, 0.25));
  g.add(mesh(new THREE.CylinderGeometry(0.086, 0.086, 0.012, 20), mat.dome, 0.32, 0.576, 0.25));
  g.add(mesh(new THREE.ConeGeometry(0.09, 0.05, 20), mat.roofDark, 0.32, 0.607, 0.25));
  // cypresses along the garden bed
  for (const tx of [-0.4, -0.3, -0.2, -0.115]) {
    const tree = cypress(0.24 + ((tx * 7) % 0.05 + 0.05));
    tree.position.set(tx, 0.03, 0.26);
    g.add(tree);
  }
  // low enclosure wall with a gate on the south side
  g.add(box(0.9, 0.03, 0.016, mat.stone, 0, 0.048, -0.365));
  g.add(box(0.33, 0.03, 0.016, mat.stone, -0.285, 0.048, 0.365));
  g.add(box(0.33, 0.03, 0.016, mat.stone, 0.285, 0.048, 0.365));
  g.add(box(0.016, 0.03, 0.72, mat.stone, -0.45, 0.048, 0));
  g.add(box(0.016, 0.03, 0.72, mat.stone, 0.45, 0.048, 0));
  g.add(box(0.032, 0.07, 0.032, mat.stone, -0.118, 0.06, 0.365));
  g.add(box(0.032, 0.07, 0.032, mat.stone, 0.118, 0.06, 0.365));
  g.scale.setScalar(1.3);
  return g;
}

// ------------------------------------------------------------------ Bêdar Hospital
function buildHospital(): THREE.Group {
  const g = new THREE.Group();
  // forecourt and ambulance apron
  g.add(box(0.86, 0.02, 0.62, mat.paving, 0, 0.012, 0));
  g.add(box(0.34, 0.022, 0.14, mat.stoneDark, 0.2, 0.026, 0.3));
  // main four-storey block and its two lower wings
  g.add(box(0.5, 0.4, 0.2, mat.limestone, 0, 0.03 + 0.2, 0));
  for (let k = 0; k < 3; k++) g.add(box(0.51, 0.012, 0.21, mat.stone, 0, 0.15 + k * 0.1, 0));
  g.add(box(0.24, 0.3, 0.2, mat.limestone, -0.37, 0.03 + 0.15, 0));
  g.add(box(0.2, 0.26, 0.2, mat.limestone, 0.35, 0.03 + 0.13, 0));
  g.add(box(0.26, 0.03, 0.22, mat.roofDark, -0.37, 0.03 + 0.3 + 0.015, 0));
  g.add(box(0.22, 0.03, 0.22, mat.roofDark, 0.35, 0.03 + 0.26 + 0.015, 0));
  g.add(box(0.54, 0.034, 0.24, mat.roofDark, 0, 0.03 + 0.4 + 0.017, 0));
  // entrance canopy on the south face
  g.add(box(0.2, 0.026, 0.08, mat.concrete, 0, 0.15, 0.14));
  g.add(box(0.016, 0.12, 0.016, mat.concrete, -0.08, 0.09, 0.13));
  g.add(box(0.016, 0.12, 0.016, mat.concrete, 0.08, 0.09, 0.13));
  g.add(box(0.12, 0.09, 0.012, mat.dark, 0, 0.085, 0.101));
  // rows of windows
  for (let k = 0; k < 6; k++) {
    const wx = -0.2 + k * 0.08;
    for (const wy of [0.16, 0.26, 0.36]) {
      g.add(box(0.05, 0.055, 0.012, mat.dark, wx, wy, 0.101));
    }
  }
  for (const wx of [-0.42, -0.34]) {
    g.add(box(0.045, 0.055, 0.012, mat.dark, wx, 0.2, 0.101));
    g.add(box(0.045, 0.055, 0.012, mat.dark, wx, 0.12, 0.101));
  }
  for (const wx of [0.3, 0.39]) {
    g.add(box(0.04, 0.12, 0.012, mat.dark, wx, 0.16, 0.101));
  }
  // roof plant
  g.add(box(0.12, 0.035, 0.09, mat.concrete, 0.12, 0.03 + 0.4 + 0.052, -0.03));
  // signpost with a red crescent by the road
  g.add(mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.34, 5), mat.metal, -0.36, 0.2, 0.3));
  const sign = new THREE.MeshStandardMaterial({ color: "#b23a30", roughness: 0.7 });
  const board = box(0.15, 0.1, 0.012, new THREE.MeshStandardMaterial({ color: "#f2ece0", roughness: 0.8 }), -0.36, 0.4, 0.3);
  g.add(board);
  const mark = mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.016, 16, 1, false, 0.6, Math.PI * 1.35), sign, -0.36, 0.4, 0.3);
  mark.rotation.x = Math.PI / 2;
  g.add(mark);
  g.add(box(0.032, 0.052, 0.014, sign, -0.345, 0.4, 0.297));
  // a few cypresses along the forecourt
  for (const tx of [-0.3, -0.2, 0.1, 0.24]) {
    const tree = cypress(0.2);
    tree.position.set(tx, 0.02, -0.26);
    g.add(tree);
  }
  return g;
}

// ------------------------------------------------------------------ assembly
export interface LandmarkBuild {
  group: THREE.Group;
  anchors: Map<string, THREE.Vector3>;
  ground: Map<string, THREE.Vector3>;
}

export function buildLandmarks(): LandmarkBuild {
  const root = new THREE.Group();
  root.name = "landmarks";
  const anchors = new Map<string, THREE.Vector3>();
  const groundPts = new Map<string, THREE.Vector3>();

  const place = (obj: THREE.Object3D, x: number, z: number, rotRad = 0) => {
    obj.position.set(x, surfaceY(x, z), z);
    obj.rotation.y = rotRad;
    root.add(obj);
  };

  for (const lm of LANDMARKS) {
    const x = lm.mx * M2U;
    const z = -lm.my * M2U;
    const y = surfaceY(x, z);
    let built: THREE.Group | null = null;

    switch (lm.model) {
      case "delal":
        built = buildDelal(lm);
        root.add(built);
        built = null;
        break;
      case "castle":
        built = buildCastle();
        place(built, x, z, 0.4);
        break;
      case "mosque":
        built = buildMosque(HERO_FOOTPRINTS.mosque.w, HERO_FOOTPRINTS.mosque.d);
        place(built, x, z, (HERO_FOOTPRINTS.mosque.rot * Math.PI) / 180);
        break;
      case "cathedral":
        built = buildCathedral(HERO_FOOTPRINTS.cathedral.w, HERO_FOOTPRINTS.cathedral.d);
        place(built, x, z, (HERO_FOOTPRINTS.cathedral.rot * Math.PI) / 180);
        break;
      case "stadium":
        built = buildStadium();
        place(built, x, z, -0.55);
        break;
      case "cemetery":
        built = buildCemetery();
        place(built, x, z, 0.3);
        break;
      case "campus":
        if (lm.id === "technical") {
          built = buildCampus("tech");
          place(built, x, z, 0.15);
        } else if (lm.id === "military") {
          built = buildCampus("military");
          place(built, x, z, (HERO_FOOTPRINTS.castle.rot * Math.PI) / 180);
        }
        break;
      case "bedar":
        built = buildBedarCentre();
        place(built, x, z, 0.2);
        break;
      default:
        break;
    }
    anchors.set(lm.id, new THREE.Vector3(x, y + lm.height, z));
    groundPts.set(lm.id, new THREE.Vector3(x, y, z));
  }

  // two smaller churches that are modelled but not in the tour
  const mary = buildChapel(clamp((MINOR_CHURCHES.mary.w * M2U) / 0.2, 0.7, 1.2));
  place(mary, MINOR_CHURCHES.mary.mx * M2U, -MINOR_CHURCHES.mary.my * M2U, (MINOR_CHURCHES.mary.rot * Math.PI) / 180);
  const armenian = buildChapel(clamp((MINOR_CHURCHES.armenian.w * M2U) / 0.26, 0.8, 1.35));
  place(armenian, MINOR_CHURCHES.armenian.mx * M2U, -MINOR_CHURCHES.armenian.my * M2U, (MINOR_CHURCHES.armenian.rot * Math.PI) / 180);

  // Bêdar Hospital stands at the centroid of its mapped footprint (four storeys)
  if (BEDAR_META.hospital) {
    const hosp = buildHospital();
    place(hosp, BEDAR_META.hospital.x * M2U, -BEDAR_META.hospital.y * M2U, 0.12);
  }

  const stones = buildStones();
  if (stones) root.add(stones);

  return { group: root, anchors, ground: groundPts };
}
