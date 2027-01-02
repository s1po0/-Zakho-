/**
 * Zakho Free Roam — a small GTA-inspired playable layer on top of the real 3D
 * Zakho atlas. Third-person walking, enterable cars with arcade driving,
 * wandering NPCs, a playful police / wanted system, landmark checkpoints,
 * collectible cameras, shop visits and a delivery mini-job.
 *
 * Everything lives in the same world coordinates as the atlas (1 unit = 100 m,
 * north = -Z). The controller is driven by ZakhoScene's render loop via
 * update(dt, t) and owns a single THREE.Group added to the scene.
 */
import * as THREE from "three";
import { getBuildings, getRoads, surfaceY } from "../scene/core";
import { LANDMARKS } from "../data/landmarks";
import { ModelLibrary, U, type ModelInstance } from "./models";

export type GameAction = "interact" | "car" | "horn";

export interface GameHudState {
  prompt: string | null;
  toast: string | null;
  objective: string;
  speed: number;
  inCar: boolean;
  stars: number;
  cameras: number;
  totalCameras: number;
  visited: number;
  totalLandmarks: number;
  shops: number;
  totalShops: number;
  deliveries: number;
}

interface Opts {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  onHud: (h: GameHudState) => void;
}

// ------------------------------------------------------------------ utilities
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
const lerpAngle = (a: number, b: number, t: number) => a + wrapAngle(b - a) * t;

// ------------------------------------------------------------------ world data
interface OBB {
  x: number;
  z: number;
  hw: number;
  hd: number;
  rot: number;
}
interface RoadSeg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  cls: number;
}

const OBB_CELL = 0.5;
const obbGrid = new Map<string, number[]>();
const obbs: OBB[] = [];
(function buildObbs() {
  const B = getBuildings();
  for (let i = 0; i < B.n; i++) {
    const o: OBB = {
      x: B.x[i] * 0.01,
      z: -B.y[i] * 0.01,
      hw: B.w[i] / 2,
      hd: B.d[i] / 2,
      rot: B.rot[i],
    };
    const idx = obbs.length;
    obbs.push(o);
    const cx = Math.floor(o.x / OBB_CELL);
    const cz = Math.floor(o.z / OBB_CELL);
    for (let gx = cx - 1; gx <= cx + 1; gx++)
      for (let gz = cz - 1; gz <= cz + 1; gz++) {
        const k = gx + "," + gz;
        const arr = obbGrid.get(k);
        if (arr) arr.push(idx);
        else obbGrid.set(k, [idx]);
      }
  }
})();

/** Is a point inside any building footprint (XZ), with an optional margin? */
function pointInBuilding(x: number, z: number, margin = 0.008): boolean {
  const cx = Math.floor(x / OBB_CELL);
  const cz = Math.floor(z / OBB_CELL);
  for (let gx = cx - 1; gx <= cx + 1; gx++) {
    for (let gz = cz - 1; gz <= cz + 1; gz++) {
      const arr = obbGrid.get(gx + "," + gz);
      if (!arr) continue;
      for (const idx of arr) {
        const o = obbs[idx];
        const dx = x - o.x;
        const dz = z - o.z;
        const cr = Math.cos(o.rot);
        const sr = Math.sin(o.rot);
        const lx = dx * cr - dz * sr;
        const lz = dx * sr + dz * cr;
        if (Math.abs(lx) <= o.hw + margin && Math.abs(lz) <= o.hd + margin) return true;
      }
    }
  }
  return false;
}

/** Push a circle (x,z,r) out of nearby oriented building boxes. */
function resolveCircle(p: { x: number; z: number }, r: number) {
  const cx = Math.floor(p.x / OBB_CELL);
  const cz = Math.floor(p.z / OBB_CELL);
  const seen = new Set<number>();
  for (let gx = cx - 1; gx <= cx + 1; gx++) {
    for (let gz = cz - 1; gz <= cz + 1; gz++) {
      const arr = obbGrid.get(gx + "," + gz);
      if (!arr) continue;
      for (const idx of arr) {
        if (seen.has(idx)) continue;
        seen.add(idx);
        const o = obbs[idx];
        const dx = p.x - o.x;
        const dz = p.z - o.z;
        const cr = Math.cos(o.rot);
        const sr = Math.sin(o.rot);
        // world -> box local (rotation Y by rot)
        const lx = dx * cr - dz * sr;
        const lz = dx * sr + dz * cr;
        const qx = Math.max(-o.hw, Math.min(o.hw, lx));
        const qz = Math.max(-o.hd, Math.min(o.hd, lz));
        let nx = lx - qx;
        let nz = lz - qz;
        const d2 = nx * nx + nz * nz;
        if (d2 >= r * r) continue;
        let dist = Math.sqrt(d2);
        if (dist > 1e-6) {
          nx /= dist;
          nz /= dist;
        } else {
          // centre inside the box: push along the smallest penetration axis
          const px = o.hw - Math.abs(lx);
          const pz = o.hd - Math.abs(lz);
          if (px < pz) {
            nx = lx >= 0 ? 1 : -1;
            nz = 0;
            dist = 0;
          } else {
            nx = 0;
            nz = lz >= 0 ? 1 : -1;
            dist = 0;
          }
        }
        const push = r - dist + 0.002;
        // local normal -> world
        const wnx = nx * cr + nz * sr;
        const wnz = -nx * sr + nz * cr;
        p.x += wnx * push;
        p.z += wnz * push;
      }
    }
  }
}

const R_CELL = 0.8;
const roadSegs: RoadSeg[] = [];
const roadGrid = new Map<string, number[]>();
(function buildRoads() {
  for (const road of getRoads()) {
    const p = road.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const seg: RoadSeg = {
        ax: p[i] * 0.01,
        az: -p[i + 1] * 0.01,
        bx: p[i + 2] * 0.01,
        bz: -p[i + 3] * 0.01,
        cls: road.cls,
      };
      const idx = roadSegs.length;
      roadSegs.push(seg);
      const x0 = Math.floor(Math.min(seg.ax, seg.bx) / R_CELL);
      const x1 = Math.floor(Math.max(seg.ax, seg.bx) / R_CELL);
      const z0 = Math.floor(Math.min(seg.az, seg.bz) / R_CELL);
      const z1 = Math.floor(Math.max(seg.az, seg.bz) / R_CELL);
      for (let gx = x0; gx <= x1; gx++)
        for (let gz = z0; gz <= z1; gz++) {
          const k = gx + "," + gz;
          const arr = roadGrid.get(k);
          if (arr) arr.push(idx);
          else roadGrid.set(k, [idx]);
        }
    }
  }
})();

function nearestRoad(x: number, z: number, maxR = 0.6): { x: number; z: number; ang: number; seg: RoadSeg } | null {
  const cx = Math.floor(x / R_CELL);
  const cz = Math.floor(z / R_CELL);
  let best: { d: number; x: number; z: number; ang: number; seg: RoadSeg } | null = null;
  const span = Math.ceil(maxR / R_CELL) + 1;
  for (let gx = cx - span; gx <= cx + span; gx++) {
    for (let gz = cz - span; gz <= cz + span; gz++) {
      const arr = roadGrid.get(gx + "," + gz);
      if (!arr) continue;
      for (const idx of arr) {
        const s = roadSegs[idx];
        const dx = s.bx - s.ax;
        const dz = s.bz - s.az;
        const L2 = dx * dx + dz * dz || 1;
        let t = ((x - s.ax) * dx + (z - s.az) * dz) / L2;
        t = Math.max(0, Math.min(1, t));
        const px = s.ax + t * dx;
        const pz = s.az + t * dz;
        const d = Math.hypot(x - px, z - pz);
        if (d < maxR && (!best || d < best.d)) {
          best = { d, x: px, z: pz, ang: Math.atan2(dx, dz), seg: s };
        }
      }
    }
  }
  return best;
}

// ------------------------------------------------------------------ factories
interface PersonRig {
  root: THREE.Group;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  armL: THREE.Mesh;
  armR: THREE.Mesh;
  model?: ModelInstance;
}

function makePerson(shirt: number, pants: number, seed: number, scale = 1): PersonRig {
  const r = rng(seed);
  const root = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc98e63, roughness: 0.8 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.85 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pants, roughness: 0.9 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2c2620, roughness: 0.9 });

  const legGeo = new THREE.BoxGeometry(0.011, 0.026, 0.012);
  legGeo.translate(0, -0.013, 0);
  const legL = new THREE.Mesh(legGeo, pantsMat);
  legL.position.set(-0.007, 0.028, 0);
  const legR = new THREE.Mesh(legGeo, pantsMat);
  legR.position.set(0.007, 0.028, 0);
  legL.castShadow = legR.castShadow = true;
  root.add(legL, legR);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.02, 3, 8), shirtMat);
  torso.position.y = 0.052;
  torso.castShadow = true;
  root.add(torso);

  const armGeo = new THREE.BoxGeometry(0.008, 0.024, 0.009);
  armGeo.translate(0, -0.011, 0);
  const armL = new THREE.Mesh(armGeo, shirtMat);
  armL.position.set(-0.017, 0.062, 0);
  const armR = new THREE.Mesh(armGeo, shirtMat);
  armR.position.set(0.017, 0.062, 0);
  armL.castShadow = armR.castShadow = true;
  root.add(armL, armR);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 12, 10), skinMat);
  head.position.y = 0.082;
  head.castShadow = true;
  root.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.0118, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), darkMat);
  hair.position.y = 0.084;
  root.add(hair);
  if (r() > 0.55) {
    // little cap / keffiyeh hint
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.MeshStandardMaterial({ color: 0xe8e0cd, roughness: 0.9 }));
    cap.position.y = 0.085;
    root.add(cap);
  }
  root.scale.setScalar(scale);
  return { root, legL, legR, armL, armR };
}

interface CarRig {
  root: THREE.Group;
  wheels: THREE.Mesh[];
  steers: THREE.Mesh[];
  siren?: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
}

function makeCar(color: number, police = false): CarRig {
  const root = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x22323a, roughness: 0.15, metalness: 0.6 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1c1b19, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.014, 0.058), bodyMat);
  body.position.y = 0.017;
  body.castShadow = true;
  root.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.012, 0.028), glassMat);
  cabin.position.set(0, 0.028, -0.003);
  cabin.castShadow = true;
  root.add(cabin);
  // lights
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff2cf, emissive: 0xffdf9e, emissiveIntensity: 0.9 });
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.004, 0.003), headMat);
    hl.position.set(sx * 0.008, 0.018, 0.03);
    root.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.004, 0.003), new THREE.MeshStandardMaterial({ color: 0xb23a2e, emissive: 0x7a1410, emissiveIntensity: 0.6 }));
    tl.position.set(sx * 0.008, 0.018, -0.03);
    root.add(tl);
  }
  const wheelGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.007, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheels: THREE.Mesh[] = [];
  const steers: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(sx * 0.0135, 0.009, sz * 0.019);
      w.castShadow = true;
      root.add(w);
      wheels.push(w);
      if (sz > 0) steers.push(w);
    }
  }
  let siren: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] | undefined;
  if (police) {
    const blue = new THREE.MeshStandardMaterial({ color: 0x1d3f8f, emissive: 0x2f6bff, emissiveIntensity: 1.4 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.005, 0.008), blue);
    bar.position.set(0, 0.037, -0.002);
    root.add(bar);
    const red = new THREE.MeshStandardMaterial({ color: 0x8f1d1d, emissive: 0xff3b30, emissiveIntensity: 1.4 });
    const bar2 = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.005, 0.008), red);
    bar2.position.set(0, 0.037, 0.004);
    root.add(bar2);
    siren = [blue, red];
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.027, 0.006, 0.04), new THREE.MeshStandardMaterial({ color: 0xf2f0e8, roughness: 0.5 }));
    stripe.position.y = 0.017;
    root.add(stripe);
    body.renderOrder = 1;
  }
  return { root, wheels, steers, siren };
}

// ------------------------------------------------------------------ runtime types
interface HeroCar {
  rig: CarRig;
  model?: ModelInstance;
  sirenBar?: THREE.Group;
  x: number;
  z: number;
  heading: number;
  speed: number;
  name: string;
  police: boolean;
  seg?: RoadSeg;
  t?: number;
  dir?: number;
  stuck?: number;
  reverse?: number;
  flank?: number;
}
interface Npc {
  rig: PersonRig;
  x: number;
  z: number;
  heading: number;
  phase: number;
  seg: RoadSeg;
  t: number;
  dir: number;
  speed: number;
  knocked: number;
  seed: number;
}
interface Checkpoint {
  id: string;
  group: THREE.Group;
  ring: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  gem: THREE.Mesh;
  pos: THREE.Vector3;
  done: boolean;
}
interface Coin {
  group: THREE.Group;
  gem: THREE.Mesh;
  pos: THREE.Vector3;
  taken: boolean;
  phase: number;
}
interface Shop {
  group: THREE.Group;
  pos: THREE.Vector3;
  name: string;
  done: boolean;
}
interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  max: number;
}

const SHOP_NAMES = [
  "Çayxana Delal",
  "Kebab Xanê",
  "Bazara Zêran",
  "Firoşgeha Gul",
  "Nanxaneya Bêdar",
  "Market Şkeft Mara",
  "Kawayî Zaxo",
  "Pirtûkxane",
];

const TALK_LINES = [
  "سلاو! بەخێربێیت بۆ زاخۆ",
  "ئەمڕۆ بازاڕ زۆر قەرەباڵغە…",
  "تەکسییەکەت زۆر جوانە!",
  "لە پەرا دەلالەوە ڕووبار خۆشە",
  "چایەک لە چایخانەی دەلال بدۆزەوە",
  "ڕێگای بێدار لەم لاوەیە",
];

// ------------------------------------------------------------------ controller
export class GameMode {
  private opts: Opts;
  private group = new THREE.Group();
  private keys = new Set<string>();
  private touch = { x: 0, y: 0 };
  private camYaw = 0.6;
  private camPitch = 0.1;
  private dragId = -1;
  private lastPX = 0;
  private lastPY = 0;

  private player!: PersonRig;
  private px = 0;
  private pz = 0;
  private pHeading = 0;
  private walkPhase = 0;
  private footRing!: THREE.Mesh;
  private heroMarker!: THREE.Group;

  private cars: HeroCar[] = [];
  private activeCar: HeroCar | null = null;
  private npcs: Npc[] = [];
  private checkpoints: Checkpoint[] = [];
  private coins: Coin[] = [];
  private shops: Shop[] = [];
  private particles: Particle[] = [];
  private beacon!: THREE.Group;
  private beaconMat!: THREE.MeshStandardMaterial;
  private board!: THREE.Group;

  private stats = { cameras: 0, visited: 0, shops: 0, deliveries: 0, stars: 0 };
  private starTimer = 0;
  private decayTimer = 0;
  private toastText: string | null = null;
  private toastUntil = 0;
  private hudTimer = 0;
  private ac: AudioContext | null = null;
  private disposed = false;
  private rnd = rng(99173);
  private models = new ModelLibrary();
  /** True once the real CC0 GLB models have replaced the placeholder boxes. */
  modelsReady = false;
  private closeCamera = true;
  private radioOn = false;
  private radioTimer = 0;
  private radioStep = 0;
  private objective = "Explore Zakho — follow the brass rings";
  private deliveryTarget: THREE.Vector3 | null = null;
  private boardPos = new THREE.Vector3();

  constructor(opts: Opts) {
    this.opts = opts;
    this.baseFov = opts.camera.fov;
    this.group.name = "zakho-game";
    opts.scene.add(this.group);
    this.buildWorld();
    void this.loadRealModels();
    this.bindInput();
    this.updateCamera(1); // snap straight into the elevated chase framing
    this.pushHud(true);
    this.toast("به خێربێی بۆ زاخۆ — Welcome to Zakho Free Roam", 4.2);
  }

  // ------------------------------------------------------------ world building
  private buildWorld() {
    const rnd = this.rnd;
    const LM = (id: string) => LANDMARKS.find((l) => l.id === id)!;
    const lmPos = (id: string) => {
      const l = LM(id);
      return new THREE.Vector3(l.mx * 0.01, 0, -l.my * 0.01);
    };

    // ---- player spawns on a real central street; the camera starts in the lane
    const spawnTarget = new THREE.Vector3(-6.3, 0, -0.6); // old bazaar / Grand Mosque quarter
    const spawnRoad = nearestRoad(spawnTarget.x, spawnTarget.z, 0.8);
    this.px = spawnRoad ? spawnRoad.x : spawnTarget.x;
    this.pz = spawnRoad ? spawnRoad.z : spawnTarget.z;
    this.pHeading = spawnRoad ? spawnRoad.ang : 0.4;
    this.camYaw = spawnRoad ? spawnRoad.ang + Math.PI : 0.4;
    this.player = makePerson(0x2f7d7a, 0xe6dcc6, 7, 0.72);
    this.player.root.position.set(this.px, surfaceY(this.px, this.pz), this.pz);
    this.player.root.rotation.y = this.pHeading;
    this.group.add(this.player.root);
    this.footRing = new THREE.Mesh(
      new THREE.RingGeometry(0.03, 0.04, 28),
      new THREE.MeshBasicMaterial({ color: 0xf0d19a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
    );
    this.footRing.rotation.x = -Math.PI / 2;
    this.group.add(this.footRing);

    // always-visible "you are here" beacon so the tiny actor is easy to track
    this.heroMarker = new THREE.Group();
    const hmRing = new THREE.Mesh(
      new THREE.RingGeometry(0.052, 0.068, 32),
      new THREE.MeshBasicMaterial({ color: 0xffe6b0, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
    );
    hmRing.rotation.x = -Math.PI / 2;
    hmRing.position.y = 0.02;
    const hmGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.03),
      new THREE.MeshStandardMaterial({ color: 0xffd36b, emissive: 0xd99a2b, emissiveIntensity: 1.5, roughness: 0.2 })
    );
    hmGem.position.y = 0.24;
    hmGem.name = "gem";
    this.heroMarker.add(hmRing, hmGem);
    this.group.add(this.heroMarker);

    // ---- enterable hero cars at landmark plazas
    const carSpots: Array<{ id: string; color: number; name: string; police?: boolean }> = [
      { id: "bazaar", color: 0xe8b53a, name: "Bazaar Taxi" },
      { id: "mosque", color: 0x9c5040, name: "Mosque Car" },
      { id: "bedar", color: 0x3f6f8f, name: "Bêdar Car" },
      { id: "stadium", color: 0x7a8f5a, name: "Stadium Car" },
      { id: "technical", color: 0xd8d2c2, name: "Campus Car" },
    ];
    for (const spot of carSpots) {
      const p = lmPos(spot.id);
      const near = nearestRoad(p.x, p.z, 0.9);
      const x = near ? near.x : p.x;
      const z = near ? near.z : p.z;
      const rig = makeCar(spot.color);
      const y = surfaceY(x, z);
      rig.root.position.set(x, y, z);
      rig.root.rotation.y = near ? near.ang : 0;
      this.group.add(rig.root);
      this.cars.push({ rig, x, z, heading: near ? near.ang : 0, speed: 0, name: spot.name, police: false });
      // small parking marker
      const mk = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.062, 24), new THREE.MeshBasicMaterial({ color: 0xf0d19a, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
      mk.rotation.x = -Math.PI / 2;
      mk.position.set(x, y + 0.012, z);
      this.group.add(mk);
    }
    // two patrol police cars driving the road network
    for (let i = 0; i < 2; i++) {
      const seg = roadSegs[Math.floor(rnd() * roadSegs.length)];
      const rig = makeCar(0xf2f0e8, true);
      const t = rnd();
      const x = seg.ax + (seg.bx - seg.ax) * t;
      const z = seg.az + (seg.bz - seg.az) * t;
      rig.root.position.set(x, surfaceY(x, z), z);
      this.group.add(rig.root);
      this.cars.push({ rig, x, z, heading: Math.atan2(seg.bx - seg.ax, seg.bz - seg.az), speed: 0, name: "Police", police: true, seg, t, dir: rnd() > 0.5 ? 1 : -1 });
    }

    // ---- NPCs wandering the real streets
    const shirts = [0xb5573f, 0x3f6f8f, 0x6f8f4f, 0xc9a24b, 0x7a5f8f, 0xd8d2c2, 0x2f7d7a, 0x9c6b4a];
    const pants = [0x3a3f4a, 0x4a4038, 0x2f3a44, 0x5a5347];
    let guard = 0;
    while (this.npcs.length < 30 && guard++ < 400) {
      const seg = roadSegs[Math.floor(rnd() * roadSegs.length)];
      const mx = (seg.ax + seg.bx) / 2;
      const mz = (seg.az + seg.bz) / 2;
      if (Math.abs(mx) > 41 || Math.abs(mz) > 29) continue;
      if (surfaceY(mx, mz) > 3.6) continue;
      const rig = makePerson(shirts[Math.floor(rnd() * shirts.length)], pants[Math.floor(rnd() * pants.length)], Math.floor(rnd() * 1e9), 0.62);
      const t = rnd();
      const x = seg.ax + (seg.bx - seg.ax) * t;
      const z = seg.az + (seg.bz - seg.az) * t;
      rig.root.position.set(x, surfaceY(x, z), z);
      this.group.add(rig.root);
      this.npcs.push({
        rig, x, z, heading: Math.atan2(seg.bx - seg.ax, seg.bz - seg.az),
        phase: rnd() * 6, seg, t, dir: rnd() > 0.5 ? 1 : -1, speed: 0.05 + rnd() * 0.028, knocked: 0, seed: rnd() * 100,
      });
    }

    // ---- landmark checkpoint rings
    const ringGeo = new THREE.TorusGeometry(0.095, 0.007, 10, 40);
    const gemGeo = new THREE.OctahedronGeometry(0.022);
    for (const lm of LANDMARKS) {
      const p = lmPos(lm.id);
      p.y = surfaceY(p.x, p.z);
      const g = new THREE.Group();
      g.position.copy(p);
      const mat = new THREE.MeshStandardMaterial({ color: 0xe3c189, emissive: 0xb98a3e, emissiveIntensity: 0.8, roughness: 0.35, metalness: 0.4 });
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.05;
      const gem = new THREE.Mesh(gemGeo, new THREE.MeshStandardMaterial({ color: 0xffe6b0, emissive: 0xe0a94e, emissiveIntensity: 1.2, roughness: 0.2 }));
      gem.position.y = 0.22;
      g.add(ring, gem);
      this.group.add(g);
      this.checkpoints.push({ id: lm.id, group: g, ring, mat, gem, pos: p.clone(), done: false });
    }

    // ---- collectible cameras along real streets
    const coinGeo = new THREE.OctahedronGeometry(0.02);
    const coinMat = new THREE.MeshStandardMaterial({ color: 0xffd36b, emissive: 0xd99a2b, emissiveIntensity: 1.1, roughness: 0.25, metalness: 0.6 });
    const picked: Array<[number, number]> = [];
    guard = 0;
    while (this.coins.length < 24 && guard++ < 600) {
      const seg = roadSegs[Math.floor(rnd() * roadSegs.length)];
      if (seg.cls > 6) continue;
      const t = 0.2 + rnd() * 0.6;
      const x = seg.ax + (seg.bx - seg.ax) * t;
      const z = seg.az + (seg.bz - seg.az) * t;
      if (surfaceY(x, z) > 3.8) continue;
      if (picked.some(([px, pz]) => Math.hypot(px - x, pz - z) < 1.1)) continue;
      picked.push([x, z]);
      const g = new THREE.Group();
      const gem = new THREE.Mesh(coinGeo, coinMat);
      g.add(gem);
      g.position.set(x, surfaceY(x, z) + 0.055, z);
      this.group.add(g);
      this.coins.push({ group: g, gem, pos: new THREE.Vector3(x, g.position.y, z), taken: false, phase: rnd() * 6 });
    }

    // ---- shop markers on central streets
    guard = 0;
    while (this.shops.length < SHOP_NAMES.length && guard++ < 500) {
      const seg = roadSegs[Math.floor(rnd() * roadSegs.length)];
      if (seg.cls > 5) continue;
      const mx = (seg.ax + seg.bx) / 2;
      const mz = (seg.az + seg.bz) / 2;
      if (Math.abs(mx) > 15 || Math.abs(mz) > 12) continue;
      if (this.shops.some((s) => Math.hypot(s.pos.x - mx, s.pos.z - mz) < 0.9)) continue;
      const g = new THREE.Group();
      const bag = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.03, 0.02), new THREE.MeshStandardMaterial({ color: 0xd98a5a, roughness: 0.7 }));
      bag.position.y = 0.05;
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.003, 6, 14, Math.PI), new THREE.MeshStandardMaterial({ color: 0x7a4a2c, roughness: 0.7 }));
      handle.position.y = 0.068;
      g.add(bag, handle);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.045, 0.055, 22), new THREE.MeshBasicMaterial({ color: 0x7fd6cf, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.012;
      g.add(ring);
      const y = surfaceY(mx, mz);
      g.position.set(mx, y, mz);
      g.scale.setScalar(0.85);
      this.group.add(g);
      this.shops.push({ group: g, pos: new THREE.Vector3(mx, y, mz), name: SHOP_NAMES[this.shops.length], done: false });
    }

    // ---- delivery job board near the spawn plaza
    this.boardPos.set(-0.15, surfaceY(-0.15, 5.5), 5.5);
    this.board = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 8), new THREE.MeshStandardMaterial({ color: 0x4a4038 }));
    pole.position.y = 0.06;
    const boardBox = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.01), new THREE.MeshStandardMaterial({ color: 0x8a6a3c, roughness: 0.7 }));
    boardBox.position.y = 0.13;
    const exclaim = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.026, 0.004), new THREE.MeshStandardMaterial({ color: 0xffd36b, emissive: 0xd99a2b, emissiveIntensity: 1.2 }));
    exclaim.position.set(0, 0.132, 0.007);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 8), new THREE.MeshStandardMaterial({ color: 0xffd36b, emissive: 0xd99a2b, emissiveIntensity: 1.2 }));
    dot.position.set(0, 0.112, 0.007);
    this.board.add(pole, boardBox, exclaim, dot);
    this.board.position.copy(this.boardPos);
    this.group.add(this.board);

    // ---- delivery beacon (hidden until a job is taken)
    this.beaconMat = new THREE.MeshStandardMaterial({ color: 0x7fe08a, emissive: 0x3fae54, emissiveIntensity: 1.1, transparent: true, opacity: 0.9 });
    this.beacon = new THREE.Group();
    const bRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.012, 10, 44), this.beaconMat);
    bRing.rotation.x = Math.PI / 2;
    bRing.position.y = 0.06;
    const bBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.05, 0.26, 18, 1, true), new THREE.MeshBasicMaterial({ color: 0x8ff09a, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    bBeam.position.y = 0.15;
    const bGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.04), new THREE.MeshStandardMaterial({ color: 0xb6ffc2, emissive: 0x4fd06a, emissiveIntensity: 1.4 }));
    bGem.position.y = 0.32;
    this.beacon.add(bRing, bBeam, bGem);
    this.beacon.visible = false;
    this.beacon.scale.setScalar(0.72);
    this.group.add(this.beacon);
  }

  // ------------------------------------------------------------ real GLB models
  private async loadRealModels() {
    try {
      await this.models.loadAll();
      if (this.disposed) return;
      // Match the atlas' stylised rig sizes (see makePerson/makeCar) so camera,
      // checkpoints and interactions keep working; meshes/anims are the real GLBs.
      this.swapPerson(this.player, "man-with-a-beard", 0.092);
      const people: Array<[string, number]> = [
        ["blonde-woman", 0.088],
        ["boy-with-a-cap", 0.072],
        ["man-with-a-beard", 0.092],
        ["police-officer", 0.09],
      ];
      this.npcs.forEach((n, i) => this.swapPerson(n.rig, people[i % people.length][0], people[i % people.length][1]));
      const cars = ["city-taxi", "family-car", "hatchback", "luxury-suv"];
      let ci = 0;
      for (const c of this.cars) {
        this.swapCar(c, c.police ? "police-car-with-lights" : cars[ci++ % cars.length]);
      }
      this.addStreetProps();
      this.modelsReady = true;
      this.pushHud(true);
    } catch (e) {
      console.warn("Zakho GLB models unavailable, keeping procedural actors", e);
    }
  }

  private swapPerson(rig: PersonRig, name: string, fit = 0.09) {
    const inst = this.models.create(name, { fit });
    for (const child of [...rig.root.children]) rig.root.remove(child);
    rig.root.add(inst.root);
    rig.model = inst;
  }

  private swapCar(c: HeroCar, name: string) {
    const inst = this.models.create(name, { fit: name === "hatchback" ? 0.05 : 0.058, fitAxis: "length" });
    for (const child of [...c.rig.root.children]) c.rig.root.remove(child);
    c.rig.root.add(inst.root);
    c.model = inst;
    if (name === "city-taxi") {
      // roof taxi sign, warm brass glow
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(0.005, 0.0025, 0.002),
        new THREE.MeshStandardMaterial({ color: 0xffe2a6, emissive: 0xffc46b, emissiveIntensity: 1.1 })
      );
      sign.position.set(0, 0.028, 0);
      c.rig.root.add(sign);
    }
    if (c.police) {
      // alternating red/blue light bar above the real police car
      const bar = new THREE.Group();
      const blue = new THREE.MeshStandardMaterial({ color: 0x2050b0, emissive: 0x3068ff, emissiveIntensity: 2 });
      const red = new THREE.MeshStandardMaterial({ color: 0xb02020, emissive: 0xff3b30, emissiveIntensity: 2 });
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.0025, 0.003), blue);
      b1.position.x = -0.003;
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.0025, 0.003), red);
      b2.position.x = 0.003;
      bar.add(b1, b2, new THREE.Mesh(
        new THREE.BoxGeometry(0.011, 0.001, 0.004),
        new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.5 })
      ));
      bar.position.set(0, 0.027, 0);
      c.rig.root.add(bar);
      c.sirenBar = bar;
    }
  }

  private spinWheels(c: HeroCar, speed: number, dt: number, steer = 0) {
    if (c.model) {
      for (const w of c.model.wheels) w.rotation.x += (speed * dt) / (U * 0.35);
      for (const w of c.model.frontWheels) w.rotation.y = (w.userData.baseRotY as number ?? 0) + steer * 0.35;
    } else {
      for (const w of c.rig.wheels) w.rotation.x += speed * dt * 6;
      if (steer) for (const w of c.rig.steers) w.rotation.y = steer * 0.4;
    }
  }

  /** A few real CC0 market stalls and street benches around the bazaar. */
  private addStreetProps() {
    const places: Array<{ x: number; z: number; name: string; fit: number }> = [];
    for (const s of this.shops.slice(0, 6)) {
      places.push({ x: s.pos.x + 0.045, z: s.pos.z + 0.03, name: "green-market-stall", fit: 0.12 });
    }
    for (let i = 0; i < 6; i++) {
      const s = this.shops[(i * 2 + 1) % Math.max(1, this.shops.length)];
      if (!s) break;
      places.push({ x: s.pos.x - 0.055, z: s.pos.z - 0.02, name: "city-bench", fit: 0.045 });
    }
    for (const p of places) {
      const prop = this.models.create(p.name, { fit: p.fit });
      prop.root.position.set(p.x, surfaceY(p.x, p.z), p.z);
      prop.root.rotation.y = this.rnd() * Math.PI * 2;
      this.group.add(prop.root);
    }
  }

  // ------------------------------------------------------------ input
  private onKeyDown = (e: KeyboardEvent) => {
    if (this.disposed) return;
    const code = e.code;
    if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyC", "KeyT"].includes(code)) {
      e.preventDefault();
    }
    if (!e.repeat) {
      if (code === "KeyE") this.action("interact");
      if (code === "KeyF") this.action("car");
      if (code === "KeyH") this.action("horn");
      if (code === "KeyC") this.closeCamera = !this.closeCamera;
      if (code === "KeyT") {
        this.radioOn = !this.radioOn;
        this.toast(this.radioOn ? "📻 ڕادیۆ کرایەوە — Radio on" : "📻 ڕادیۆ وەستا — Radio off", 1.8);
      }
    }
    this.keys.add(code);
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private onBlur = () => {
    this.keys.clear();
    this.touch.x = 0;
    this.touch.y = 0;
    this.dragId = -1;
  };
  private onPointerDown = (e: PointerEvent) => {
    if (this.dragId !== -1) return;
    this.dragId = e.pointerId;
    this.lastPX = e.clientX;
    this.lastPY = e.clientY;
  };
  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.dragId) return;
    const dx = e.clientX - this.lastPX;
    const dy = e.clientY - this.lastPY;
    this.lastPX = e.clientX;
    this.lastPY = e.clientY;
    this.camYaw -= dx * 0.0052;
    this.camPitch = Math.max(-0.28, Math.min(0.62, this.camPitch + dy * 0.0038));
  };
  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerId === this.dragId) this.dragId = -1;
  };

  private bindInput() {
    window.addEventListener("keydown", this.onKeyDown, { passive: false });
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    const c = this.opts.canvas;
    c.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointercancel", this.onPointerUp);
  }

  setTouchMove(x: number, y: number) {
    this.touch.x = x;
    this.touch.y = y;
  }

  /** Debug / demo helper: raise a wanted level and pursue in a car. */
  startPursuit() {
    if (!this.activeCar) {
      const car = this.cars.find((c) => !c.police);
      if (car) this.enterCar(car);
    }
    this.stats.stars = 2;
    this.starTimer = 0;
    this.decayTimer = 0;
    this.pushHud(true);
  }

  /** React action buttons / keyboard edge actions. */
  action(a: GameAction) {
    if (this.disposed) return;
    this.unlockAudio();
    if (a === "horn") {
      if (this.activeCar) this.beep(190, 0.22, "square", 0.045, 150);
      else this.beep(520, 0.08, "sine", 0.03);
      return;
    }
    if (a === "car") {
      if (this.activeCar) {
        this.exitCar();
        return;
      }
      let best: HeroCar | null = null;
      let bd = 0.09;
      for (const c of this.cars) {
        if (c.police) continue;
        const d = Math.hypot(c.x - this.px, c.z - this.pz);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      if (best) this.enterCar(best);
      else this.toast("نزیک ئۆتۆمبێلێک بە — Walk to a car first", 2.2);
      return;
    }
    if (a === "interact") {
      // talk to a nearby person (inspired by ڕاست هەڕە)
      let nearest: Npc | null = null;
      let nd = 0.16;
      for (const n of this.npcs) {
        if (n.knocked > 0) continue;
        const d = Math.hypot(n.x - this.px, n.z - this.pz);
        if (d < nd) { nd = d; nearest = n; }
      }
      if (nearest) {
        const line = TALK_LINES[Math.floor(this.rnd() * TALK_LINES.length)];
        this.toast(`💬 ${line}`, 3.2);
        this.beep(420, 0.07, "sine", 0.035, 600);
        return;
      }
      // shops first
      let shop: Shop | null = null;
      let sd = 0.13;
      for (const s of this.shops) {
        if (s.done) continue;
        const d = Math.hypot(s.pos.x - this.px, s.pos.z - this.pz);
        if (d < sd) {
          sd = d;
          shop = s;
        }
      }
      if (shop) {
        shop.done = true;
        shop.group.scale.setScalar(1.25);
        this.stats.shops++;
        this.beep(740, 0.1, "triangle", 0.05, 990);
        this.burst(shop.pos.clone().add(new THREE.Vector3(0, 0.1, 0)), 0x7fd6cf, 14);
        this.toast(`🛍️ ${shop.name} — spawned a little local joy`, 2.6);
        this.pushHud(true);
        return;
      }
      // delivery board
      if (!this.deliveryTarget && Math.hypot(this.boardPos.x - this.px, this.boardPos.z - this.pz) < 0.15) {
        const targets = ["bedar", "technical", "stadium", "corniche", "castle"];
        const id = targets[Math.floor(this.rnd() * targets.length)];
        const l = LANDMARKS.find((x) => x.id === id)!;
        this.deliveryTarget = new THREE.Vector3(l.mx * 0.01, 0, -l.my * 0.01);
        this.deliveryTarget.y = surfaceY(this.deliveryTarget.x, this.deliveryTarget.z);
        this.beacon.position.copy(this.deliveryTarget);
        this.beacon.visible = true;
        this.objective = `Delivery → ${l.name}`;
        this.beep(520, 0.12, "triangle", 0.05, 780);
        this.toast("📦 Deliver the package to the green beacon!", 2.8);
        this.pushHud(true);
      }
    }
  }

  private enterCar(c: HeroCar) {
    this.activeCar = c;
    c.speed = 0;
    this.player.root.visible = false;
    this.footRing.visible = false;
    this.camYaw = c.heading + Math.PI;
    this.beep(330, 0.08, "square", 0.03, 440);
    this.pushHud(true);
  }
  private exitCar() {
    const c = this.activeCar;
    if (!c) return;
    const rx = Math.cos(c.heading);
    const rz = -Math.sin(c.heading);
    this.px = c.x + rx * 0.05;
    this.pz = c.z + rz * 0.05;
    resolveCircle({ x: this.px, z: this.pz }, 0.035);
    this.pHeading = c.heading;
    this.player.root.position.set(this.px, surfaceY(this.px, this.pz), this.pz);
    this.player.root.visible = true;
    this.footRing.visible = true;
    this.activeCar = null;
    this.keys.delete("Space");
    this.beep(440, 0.07, "square", 0.025, 300);
    this.pushHud(true);
  }

  // ------------------------------------------------------------ audio / fx
  private unlockAudio() {
    try {
      if (!this.ac) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ac = new AC();
      }
      if (this.ac.state === "suspended") void this.ac.resume();
    } catch {
      /* audio optional */
    }
  }
  private beep(freq = 660, dur = 0.09, type: OscillatorType = "sine", gain = 0.04, slideTo?: number) {
    try {
      this.unlockAudio();
      const ac = this.ac!;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, ac.currentTime);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), ac.currentTime + dur);
      g.gain.setValueAtTime(gain, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      o.connect(g);
      g.connect(ac.destination);
      o.start();
      o.stop(ac.currentTime + dur + 0.03);
    } catch {
      /* ignore */
    }
  }
  private toast(msg: string, seconds = 2.8) {
    this.toastText = msg;
    this.toastUntil = performance.now() / 1000 + seconds;
    this.pushHud(true);
  }
  private burst(pos: THREE.Vector3, color: number, count = 22) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(
        new THREE.TetrahedronGeometry(0.012 + this.rnd() * 0.012),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, toneMapped: false })
      );
      m.position.copy(pos);
      const a = this.rnd() * Math.PI * 2;
      const sp = 0.1 + this.rnd() * 0.2;
      this.group.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3(Math.cos(a) * sp, 0.22 + this.rnd() * 0.32, Math.sin(a) * sp),
        life: 0,
        max: 1.1 + this.rnd() * 0.7,
      });
    }
  }

  // ------------------------------------------------------------ per-frame update
  update(dt: number, t: number) {
    if (this.disposed) return;
    const now = performance.now() / 1000;

    // ---- input vector (camera relative)
    let mx = 0;
    let mz = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) mz += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) mz -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) mx += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) mx -= 1;
    mx += this.touch.x;
    mz += -this.touch.y;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) {
      mx /= ml;
      mz /= ml;
    }

    // skeletal animation for real CC0 characters
    this.player.model?.mixer?.update(dt);
    for (const n of this.npcs) n.rig.model?.mixer?.update(dt);

    if (this.radioOn) {
      this.radioTimer += dt;
      if (this.radioTimer > 0.36) {
        this.radioTimer = 0;
        const melody = [392, 440, 523, 587, 523, 440, 392, 330, 392, 523, 659, 587];
        const f = melody[this.radioStep++ % melody.length];
        this.beep(f, 0.26, "triangle", 0.016);
      }
    }

    if (this.activeCar) this.updateActiveCar(dt, mx, mz);
    else this.updateOnFoot(dt, mx, mz);

    this.updateTraffic(dt, t);
    if (this.stats.stars > 0 && Math.floor(t * 2.5) !== Math.floor((t - dt) * 2.5)) {
      this.beep(720, 0.08, "square", 0.012, 980);
    }
    this.updateNpcs(dt, t);
    this.updateCollectibles(dt, t);
    this.updateParticles(dt);
    this.updateCamera(dt);

    // ---- wanted decay
    if (this.stats.stars > 0) {
      this.starTimer += dt;
      if (this.starTimer > 11) {
        this.decayTimer += dt;
        if (this.decayTimer > 3.2) {
          this.decayTimer = 0;
          this.stats.stars = Math.max(0, this.stats.stars - 1);
          this.pushHud(true);
        }
      }
    }

    // ---- toast expiry
    if (this.toastText && now > this.toastUntil) {
      this.toastText = null;
      this.pushHud(true);
    }

    this.hudTimer += dt;
    if (this.hudTimer > 0.14) {
      this.hudTimer = 0;
      this.pushHud(false);
    }
  }

  private updateOnFoot(dt: number, mx: number, mz: number) {
    const running = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
    const speed = running ? 0.11 : 0.055;
    // camera-relative basis (yaw 0 => camera south looking north)
    const fx = -Math.sin(this.camYaw);
    const fz = -Math.cos(this.camYaw);
    const rx = Math.cos(this.camYaw);
    const rz = -Math.sin(this.camYaw);
    const vx = (fx * mz + rx * mx) * speed;
    const vz = (fz * mz + rz * mx) * speed;
    this.px += vx * dt;
    this.pz += vz * dt;
    const p = { x: this.px, z: this.pz };
    resolveCircle(p, 0.032);
    this.px = p.x;
    this.pz = p.z;
    this.px = Math.max(-42.6, Math.min(42.6, this.px));
    this.pz = Math.max(-30.4, Math.min(30.4, this.pz));

    const moving = Math.hypot(vx, vz) > 0.05;
    if (moving) {
      const target = Math.atan2(vx, vz);
      this.pHeading = lerpAngle(this.pHeading, target, 1 - Math.exp(-12 * dt));
      this.walkPhase += dt * (running ? 13 : 8.5);
    }
    const rig = this.player;
    const bob = rig.model ? 0 : (moving ? Math.abs(Math.sin(this.walkPhase)) * 0.004 : 0);
    rig.root.position.set(this.px, surfaceY(this.px, this.pz) + bob, this.pz);
    rig.root.rotation.y = this.pHeading;
    if (rig.model) {
      this.models.play(rig.model, moving ? (running ? "sprint" : "walk") : "idle", running ? 1.15 : 1);
    } else {
      const sw = moving ? Math.sin(this.walkPhase) * 0.55 : 0;
      rig.legL.rotation.x = sw;
      rig.legR.rotation.x = -sw;
      rig.armL.rotation.x = -sw * 0.7;
      rig.armR.rotation.x = sw * 0.7;
    }
    this.footRing.position.set(this.px, surfaceY(this.px, this.pz) + 0.014, this.pz);
    this.footRing.scale.setScalar(1 + Math.sin(performance.now() / 300) * 0.08);

    // camera yaw trails behind movement when the player drives the direction
    if (moving && this.dragId === -1 && Math.hypot(mx, mz) > 0.2) {
      const behind = Math.atan2(-vx, -vz);
      this.camYaw = lerpAngle(this.camYaw, behind, 1 - Math.exp(-3.2 * dt));
    }
  }

  private updateActiveCar(dt: number, mx: number, mz: number) {
    const c = this.activeCar!;
    const throttle = mz; // +1 W
    const steer = mx; // +1 D
    const handbrake = this.keys.has("Space");
    if (throttle > 0.1) c.speed += 0.5 * dt;
    else if (throttle < -0.1) {
      if (c.speed > 0.05) c.speed -= 0.9 * dt;
      else c.speed -= 0.32 * dt;
    } else {
      c.speed *= Math.exp(-1.9 * dt);
      if (Math.abs(c.speed) < 0.004) c.speed = 0;
    }
    if (handbrake) c.speed *= Math.exp(-2.6 * dt);
    c.speed = Math.max(-0.26, Math.min(0.6, c.speed));
    const steerPower = Math.max(0.18, Math.min(1, Math.abs(c.speed) / 0.16)) * (handbrake ? 1.55 : 1);
    c.heading += steer * 2.0 * steerPower * dt * (c.speed >= 0 ? 1 : -1);
    c.x += Math.sin(c.heading) * c.speed * dt;
    c.z += Math.cos(c.heading) * c.speed * dt;
    const p = { x: c.x, z: c.z };
    resolveCircle(p, 0.052);
    c.x = Math.max(-42.6, Math.min(42.6, p.x));
    c.z = Math.max(-30.4, Math.min(30.4, p.z));
    // collide with NPCs
    for (const n of this.npcs) {
      if (n.knocked > 0) continue;
      if (Math.hypot(n.x - c.x, n.z - c.z) < 0.05 && Math.abs(c.speed) > 0.09) {
        n.knocked = 1.4;
        n.speed = 0;
        this.burst(new THREE.Vector3(n.x, surfaceY(n.x, n.z) + 0.08, n.z), 0xd98a5a, 12);
        c.speed *= 0.55;
        this.addStar("ئاگادار — Easy there!");
      }
    }
    // collide with police cars
    for (const pc of this.cars) {
      if (!pc.police) continue;
      if (Math.hypot(pc.x - c.x, pc.z - c.z) < 0.07) {
        this.stats.stars = 0;
        this.starTimer = 0;
        this.decayTimer = 0;
        c.speed = 0;
        this.beep(140, 0.5, "sawtooth", 0.06, 70);
        this.toast("🚔 پۆلیس: جەریمەیت — Police pulled you over. Wanted cleared", 3.4);
        this.pushHud(true);
      }
    }
    const y = surfaceY(c.x, c.z);
    c.rig.root.position.set(c.x, y, c.z);
    c.rig.root.rotation.y = c.heading;
    this.spinWheels(c, c.speed, dt, steer);
    this.camYaw = lerpAngle(this.camYaw, c.heading + Math.PI, 1 - Math.exp(-4.5 * dt));
  }

  private addStar(msg: string) {
    if (this.stats.stars < 3) this.stats.stars++;
    this.starTimer = 0;
    this.decayTimer = 0;
    this.toast(msg, 2.2);
    this.beep(220, 0.18, "sawtooth", 0.04, 160);
    this.pushHud(true);
  }

  /**
   * Police pursuit: predictive intercept, road-assisted steering, two-car
   * flanking, obstacle-aware acceleration and stuck recovery.
   */
  private updatePursuit(c: HeroCar, player: HeroCar, idx: number, dt: number) {
    const dist = Math.hypot(player.x - c.x, player.z - c.z);
    const maxSpeed = Math.min(0.56, 0.34 + this.stats.stars * 0.075);
    const speed = dist > 3.2 ? maxSpeed : Math.max(0.14, maxSpeed * (dist / 3.2));

    // lead the target by estimated time to intercept
    const lead = Math.min(1.6, dist / Math.max(maxSpeed, 0.1));
    let tx = player.x + Math.sin(player.heading) * player.speed * lead;
    let tz = player.z + Math.cos(player.heading) * player.speed * lead;
    // second cruiser swings wide to cut off the escape lane
    if (idx === 1 && dist > 1.2) {
      const side = c.flank ?? 1;
      tx += Math.cos(player.heading) * 0.85 * side;
      tz -= Math.sin(player.heading) * 0.85 * side;
    }
    let goal = Math.atan2(tx - c.x, tz - c.z);

    // when far from the player, prefer the real street direction over driving
    // through blocks: blend only if the road roughly heads toward the intercept
    if (dist > 2.4) {
      const near = nearestRoad(c.x, c.z, 1.2);
      if (near) {
        const s = near.seg;
        const forward = Math.hypot(s.bx - tx, s.az - tz) <= Math.hypot(s.ax - tx, s.az - tz)
          ? Math.atan2(s.bx - s.ax, s.bz - s.az)
          : Math.atan2(s.ax - s.bx, s.az - s.bz);
        if (Math.abs(wrapAngle(forward - goal)) < 1.25) {
          goal = lerpAngle(goal, forward, 0.65);
        }
      }
    }

    if ((c.reverse ?? 0) > 0) {
      c.reverse = (c.reverse ?? 0) - dt;
      c.speed = -Math.min(0.22, speed);
      c.heading = lerpAngle(c.heading, goal + 1.1, 1 - Math.exp(-4 * dt));
    } else {
      c.speed += (speed - c.speed) * Math.min(1, dt * 3.2);
      c.heading = lerpAngle(c.heading, goal, 1 - Math.exp(-(2.6 + this.stats.stars * 0.25) * dt));
    }

    const desiredX = c.x + Math.sin(c.heading) * c.speed * dt;
    const desiredZ = c.z + Math.cos(c.heading) * c.speed * dt;
    const desiredMove = Math.hypot(desiredX - c.x, desiredZ - c.z);
    const p = { x: desiredX, z: desiredZ };
    resolveCircle(p, 0.052);
    const actualMove = Math.hypot(p.x - c.x, p.z - c.z);
    if (Math.abs(c.speed) > 0.12 && actualMove < desiredMove * 0.25) {
      c.stuck = (c.stuck ?? 0) + dt;
      if (c.stuck > 0.35) {
        c.reverse = 0.75;
        c.stuck = 0;
        c.flank = -(c.flank ?? 1);
      }
    } else {
      c.stuck = 0;
    }
    c.x = Math.max(-42.6, Math.min(42.6, p.x));
    c.z = Math.max(-30.4, Math.min(30.4, p.z));
    c.seg = undefined;
  }

  private updateTraffic(dt: number, t: number) {
    let pi = 0;
    for (const c of this.cars) {
      if (!c.police) continue;
      const idx = pi++;
      if (this.stats.stars > 0 && this.activeCar) {
        this.updatePursuit(c, this.activeCar, idx, dt);
      } else {
        if (!c.seg) {
          const near = nearestRoad(c.x, c.z, 3);
          if (near) { c.seg = near.seg; c.t = 0; c.dir = 1; }
        }
        if (c.seg) {
          // patrol along its road segment
          const s = c.seg;
          const L = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
          c.t = (c.t ?? 0) + ((c.dir ?? 1) * 0.13 * dt) / L;
          if ((c.t ?? 0) >= 1 || (c.t ?? 0) <= 0) {
            const endX = (c.t ?? 0) >= 1 ? s.bx : s.ax;
            const endZ = (c.t ?? 0) >= 1 ? s.bz : s.az;
            const near = nearestRoad(endX, endZ, 0.5);
            if (near) {
              c.seg = near.seg;
              c.t = 0;
              c.dir = 1;
              c.heading = near.ang;
            } else {
              c.dir = -(c.dir ?? 1);
              c.t = Math.max(0, Math.min(1, c.t ?? 0));
            }
          } else {
            const tt = c.t ?? 0;
            c.x = s.ax + (s.bx - s.ax) * tt;
            c.z = s.az + (s.bz - s.az) * tt;
            c.heading = Math.atan2(s.bx - s.ax, s.bz - s.az);
          }
        }
        c.speed *= Math.exp(-3 * dt);
      }
      // alternating red / blue light bar
      const chase = this.stats.stars > 0 && !!this.activeCar;
      const flash = Math.sin(t * (chase ? 16 : 5) + idx * 1.7);
      if (c.rig.siren) {
        c.rig.siren[0].emissiveIntensity = chase ? (flash > 0 ? 3.4 : 0.2) : 0.85;
        c.rig.siren[1].emissiveIntensity = chase ? (flash <= 0 ? 3.4 : 0.2) : 0.85;
      }
      if (c.sirenBar) {
        const m = c.sirenBar.children;
        ((m[0] as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = chase ? (flash > 0 ? 3.6 : 0.15) : 0.8;
        ((m[1] as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = chase ? (flash <= 0 ? 3.6 : 0.15) : 0.8;
      }
      c.rig.root.position.set(c.x, surfaceY(c.x, c.z), c.z);
      c.rig.root.rotation.y = c.heading;
      this.spinWheels(c, c.speed, dt);
    }
  }

  private updateNpcs(dt: number, t: number) {
    for (const n of this.npcs) {
      if (n.knocked > 0) {
        n.knocked -= dt;
        n.rig.root.rotation.z = THREE.MathUtils.lerp(n.rig.root.rotation.z, Math.PI / 2.2, 0.2);
        if (n.knocked <= 0) n.rig.root.rotation.z = 0;
        continue;
      }
      // walk along the segment
      const s = n.seg;
      const L = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
      n.t += (n.dir * n.speed * dt) / L;
      if (n.t >= 1 || n.t <= 0) {
        const ex = n.t >= 1 ? s.bx : s.ax;
        const ez = n.t >= 1 ? s.bz : s.az;
        const near = nearestRoad(ex, ez, 0.55);
        if (near) {
          n.seg = near.seg;
          n.t = 0;
          n.dir = 1;
          n.heading = near.ang;
        } else {
          n.dir *= -1;
          n.t = Math.max(0, Math.min(1, n.t));
        }
      } else {
        n.x = s.ax + (s.bx - s.ax) * n.t;
        n.z = s.az + (s.bz - s.az) * n.t;
        n.heading = Math.atan2(s.bx - s.ax, s.bz - s.az) + (n.dir < 0 ? Math.PI : 0);
      }
      n.phase += dt * 7;
      if (n.rig.model) {
        this.models.play(n.rig.model, "walk", 0.85 + n.speed * 4);
      } else {
        const sw = Math.sin(n.phase) * 0.5;
        n.rig.legL.rotation.x = sw;
        n.rig.legR.rotation.x = -sw;
        n.rig.armL.rotation.x = -sw * 0.6;
        n.rig.armR.rotation.x = sw * 0.6;
      }
      const bob = n.rig.model ? 0 : Math.abs(Math.sin(n.phase)) * 0.003;
      n.rig.root.position.set(n.x, surfaceY(n.x, n.z) + bob, n.z);
      n.rig.root.rotation.y = n.heading;
      void t;
    }
  }

  private updateCollectibles(dt: number, t: number) {
    const px = this.activeCar ? this.activeCar.x : this.px;
    const pz = this.activeCar ? this.activeCar.z : this.pz;

    for (const c of this.checkpoints) {
      if (c.done) {
        c.gem.rotation.y += dt * 2;
        continue;
      }
      c.gem.rotation.y += dt * 2.4;
      c.gem.position.y = 0.22 + Math.sin(t * 2.4 + c.pos.x) * 0.02;
      const pulse = 1 + Math.sin(t * 2.6 + c.pos.z) * 0.07;
      c.ring.scale.setScalar(pulse);
      if (Math.hypot(c.pos.x - px, c.pos.z - pz) < 0.16) {
        c.done = true;
        this.stats.visited++;
        c.mat.color.set(0x7fd18a);
        c.mat.emissive.set(0x2f9e54);
        c.mat.emissiveIntensity = 1.1;
        c.gem.visible = false;
        this.beep(660, 0.12, "triangle", 0.05, 990);
        setTimeout(() => this.beep(990, 0.16, "triangle", 0.045, 1320), 110);
        this.burst(c.pos.clone().add(new THREE.Vector3(0, 0.12, 0)), 0xffe6b0, 26);
        const lm = LANDMARKS.find((l) => l.id === c.id);
        this.toast(`📍 ${this.stats.visited}/${this.checkpoints.length} — ${lm ? lm.name : "Landmark"}`, 3);
        if (this.stats.visited >= this.checkpoints.length) {
          this.objective = "🏆 Zakho Explorer — you found every landmark!";
          this.burst(new THREE.Vector3(0, 1.2, 0), 0xffd36b, 80);
          this.beep(523, 0.2, "triangle", 0.06, 784);
          setTimeout(() => this.beep(784, 0.3, "triangle", 0.06, 1046), 180);
          this.toast("🏆 هەموو شوێنە گرنگەکان — Zakho Explorer!", 5);
        }
        this.pushHud(true);
      }
    }

    for (const c of this.coins) {
      if (c.taken) continue;
      c.phase += dt;
      c.gem.rotation.y += dt * 3.2;
      c.gem.position.y = Math.sin(c.phase * 2.2) * 0.012;
      if (Math.hypot(c.pos.x - px, c.pos.z - pz) < 0.09) {
        c.taken = true;
        c.group.visible = false;
        this.stats.cameras++;
        this.beep(988, 0.09, "sine", 0.04, 1318);
        this.burst(c.pos.clone(), 0xffd36b, 10);
        if (this.stats.cameras === this.coins.length) this.toast("📷 هەموو کامێراکان کۆکردنەوە — All cameras found!", 4);
        this.pushHud(true);
      }
    }

    // board idle animation
    this.board.rotation.y = Math.sin(t * 0.8) * 0.12;

    // delivery beacon
    if (this.deliveryTarget) {
      this.beacon.visible = true;
      this.beacon.rotation.y += dt * 1.4;
      const s = 1 + Math.sin(t * 3.4) * 0.08;
      this.beacon.scale.setScalar(s);
      if (Math.hypot(this.deliveryTarget.x - px, this.deliveryTarget.z - pz) < 0.22) {
        this.stats.deliveries++;
        this.burst(this.deliveryTarget.clone().add(new THREE.Vector3(0, 0.2, 0)), 0x7fe08a, 34);
        this.beep(523, 0.12, "triangle", 0.05, 660);
        setTimeout(() => this.beep(784, 0.2, "triangle", 0.05, 1046), 120);
        this.toast("📦 سپاس — Delivery complete!", 3);
        this.deliveryTarget = null;
        this.beacon.visible = false;
        this.objective = "Explore Zakho — follow the brass rings";
        this.pushHud(true);
      }
    }
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      p.vel.y -= 1.4 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 4;
      p.mesh.rotation.y += dt * 5;
      const k = 1 - p.life / p.max;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, k);
      if (p.life >= p.max) {
        this.group.remove(p.mesh);
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      }
    }
  }

  private updateCamera(dt: number) {
    const cam = this.opts.camera;
    // GTA-feeling FOV: a bit wider overall, stretching with driving speed
    const fovTarget = this.baseFov + 4 + (this.closeCamera ? (this.activeCar ? Math.min(12, Math.abs(this.activeCar.speed) * 24) : 0) : 0);
    if (Math.abs(cam.fov - fovTarget) > 0.05) {
      cam.fov += (fovTarget - cam.fov) * Math.min(1, dt * 3.5);
      cam.updateProjectionMatrix();
    }
    const ax = this.activeCar ? this.activeCar.x : this.px;
    const az = this.activeCar ? this.activeCar.z : this.pz;
    const gy = surfaceY(ax, az);
    const yaw = this.activeCar ? this.activeCar.heading + Math.PI : this.camYaw;
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    let tx: number, ty: number, tz: number;
    let lx: number, ly: number, lz: number;
    if (this.closeCamera) {
      // GTA-style third person: ~1-2 body-heights behind, over the shoulder.
      // Actor scale here: person ≈ 0.092 u tall, car ≈ 0.058 u long.
      const back = this.activeCar ? 0.13 : 0.1;
      const up = this.activeCar ? 0.042 : 0.03;
      tx = ax + Math.sin(yaw) * back * cp;
      tz = az + Math.cos(yaw) * back * cp;
      ty = gy + up + sp * back * 0.6;
      if (this.activeCar) {
        // look down the road, not at the bonnet
        lx = ax + Math.sin(this.activeCar.heading) * 0.1;
        lz = az + Math.cos(this.activeCar.heading) * 0.1;
        ly = gy + 0.016;
      } else {
        // over the right shoulder: camera leans right, aim stays ahead
        const rx = Math.cos(this.camYaw), rz = -Math.sin(this.camYaw);
        tx += rx * 0.008;
        tz += rz * 0.008;
        lx = ax + rx * 0.003 + Math.sin(this.camYaw + Math.PI) * 0.05;
        lz = az + rz * 0.003 + Math.cos(this.camYaw + Math.PI) * 0.05;
        ly = gy + 0.02;
      }
    } else {
      // elevated overview for orientation (toggle back with C)
      const back = 1.35;
      const up = 1.8;
      tx = ax + Math.sin(yaw) * back;
      tz = az + Math.cos(yaw) * back;
      ty = gy + up;
      lx = ax;
      lz = az;
      ly = gy + 0.03;
    }
    // boom occlusion: if a wall stands between the actor and the camera,
    // pull the boom in so the view never ends up inside a building.
    // Sample from the ACTOR (not the look target, which may sit past a wall).
    const boomSteps = 10;
    let boomT = 1;
    for (let s = 3; s <= boomSteps; s++) {
      const f = s / boomSteps;
      if (pointInBuilding(ax + (tx - ax) * f, az + (tz - az) * f, 0.004)) {
        boomT = Math.max(0.35, (s - 1) / boomSteps);
        break;
      }
    }
    if (boomT < 1) {
      tx = ax + (tx - ax) * boomT;
      tz = az + (tz - az) * boomT;
      ty = ly + (ty - ly) * boomT;
    }
    ty = Math.max(ty, surfaceY(tx, tz) + 0.012);
    if (this.heroMarker) {
      this.heroMarker.visible = !this.closeCamera;
      this.heroMarker.position.set(ax, gy, az);
      const gem = this.heroMarker.getObjectByName("gem");
      if (gem) {
        gem.rotation.y += dt * 3;
        gem.position.y = 0.24 + Math.sin(performance.now() / 280) * 0.03;
      }
    }
    const k = 1 - Math.exp(-6.5 * dt);
    cam.position.x += (tx - cam.position.x) * k;
    cam.position.y += (ty - cam.position.y) * k;
    cam.position.z += (tz - cam.position.z) * k;
    this.lookTarget.x += (lx - this.lookTarget.x) * k;
    this.lookTarget.y += (ly - this.lookTarget.y) * k;
    this.lookTarget.z += (lz - this.lookTarget.z) * k;
    cam.lookAt(this.lookTarget);
  }
  private lookTarget = new THREE.Vector3(0, 0.05, 0);
  private baseFov = 55;

  // ------------------------------------------------------------ HUD
  private pushHud(force: boolean) {
    if (!force && this.hudTimer < 0.13) return;
    let prompt: string | null = null;
    if (this.activeCar) {
      prompt = `F — Exit ${this.activeCar.name} · H — Horn`;
    } else {
      let bd = 0.09;
      let carName = "";
      for (const c of this.cars) {
        if (c.police) continue;
        const d = Math.hypot(c.x - this.px, c.z - this.pz);
        if (d < bd) {
          bd = d;
          carName = c.name;
        }
      }
      if (carName) prompt = `F — Drive ${carName}`;
      else {
        let sd = 0.13;
        let shopName = "";
        for (const s of this.shops) {
          if (s.done) continue;
          const d = Math.hypot(s.pos.x - this.px, s.pos.z - this.pz);
          if (d < sd) {
            sd = d;
            shopName = s.name;
          }
        }
        if (shopName) prompt = `E — Visit ${shopName}`;
        else if (!this.deliveryTarget && Math.hypot(this.boardPos.x - this.px, this.boardPos.z - this.pz) < 0.15)
          prompt = "E — Take a delivery job";
      }
    }
    const now = performance.now() / 1000;
    this.opts.onHud({
      prompt,
      toast: this.toastText && now < this.toastUntil ? this.toastText : null,
      objective: this.objective,
      speed: this.activeCar ? Math.round(Math.abs(this.activeCar.speed) * 320) : 0,
      inCar: !!this.activeCar,
      stars: this.stats.stars,
      cameras: this.stats.cameras,
      totalCameras: this.coins.length,
      visited: this.stats.visited,
      totalLandmarks: this.checkpoints.length,
      shops: this.stats.shops,
      totalShops: this.shops.length,
      deliveries: this.stats.deliveries,
    });
  }

  dispose() {
    this.disposed = true;
    this.opts.camera.fov = this.baseFov;
    this.opts.camera.updateProjectionMatrix();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointercancel", this.onPointerUp);
    this.opts.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.opts.scene.remove(this.group);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    if (this.ac) void this.ac.close().catch(() => undefined);
  }
}
