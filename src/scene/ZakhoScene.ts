/**
 * ZakhoScene — owns the renderer, camera, soft lighting, the diorama and all
 * interaction (orbit, flights, day/dusk, label projection).
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { DISTRICTS } from "../data/zakho";
import { LANDMARKS, landmarkById } from "../data/landmarks";
import { BASE_Y, M2U, surfaceY, groundY, getRivers, lonLatToM, clamp, lerp, riverDistM } from "./core";
import { buildTerrain } from "./terrain";
import { buildCity, type CityParts } from "./city";
import { buildLandmarks } from "./landmarks";
import { batchStatics, type BatchStats } from "./batch";
import { createZakhoEnvironment, tuneEnvMapIntensity, type EnvironmentSet } from "./ibl";
import { WaterReflections } from "./reflections";
import { ZakhoPostFX } from "./postfx";
import { makeCloudShadowTexture } from "./textures";
import { GameMode, type GameHudState, type GameAction } from "../game/GameMode";

interface Look {
  bg: THREE.Color;
  fog: THREE.Color;
  table: THREE.Color;
  cloud: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemi: number;
  sunColor: THREE.Color;
  sun: number;
  sunPos: THREE.Vector3;
  fillColor: THREE.Color;
  fill: number;
  exposure: number;
  buildingGlow: number;
  carGlow: number;
  globeGlow: number;
  spriteGlow: number;
  waterColor: THREE.Color;
  waterEmissive: number;
}

const DAY: Look = {
  bg: new THREE.Color("#0b1613"),
  fog: new THREE.Color("#15261f"),
  table: new THREE.Color("#1b2e27"),
  cloud: 0.15,
  hemiSky: new THREE.Color("#dce9f0"),
  hemiGround: new THREE.Color("#6d5a44"),
  hemi: 0.9,
  sunColor: new THREE.Color("#fff0d8"),
  sun: 2.6,
  sunPos: new THREE.Vector3(-58, 80, 48),
  fillColor: new THREE.Color("#a8c4d6"),
  fill: 0.34,
  exposure: 1.02,
  buildingGlow: 0,
  carGlow: 0.02,
  globeGlow: 0.12,
  spriteGlow: 0,
  waterColor: new THREE.Color("#2c8088"),
  waterEmissive: 0.35,
};

const DUSK: Look = {
  bg: new THREE.Color("#060d1c"),
  fog: new THREE.Color("#141d33"),
  table: new THREE.Color("#0b1322"),
  cloud: 0.07,
  hemiSky: new THREE.Color("#5a6e9a"),
  hemiGround: new THREE.Color("#281f18"),
  hemi: 0.62,
  sunColor: new THREE.Color("#ff9d5e"),
  sun: 2.1,
  sunPos: new THREE.Vector3(-84, 26, 32),
  fillColor: new THREE.Color("#7f92c0"),
  fill: 0.32,
  exposure: 1.0,
  buildingGlow: 0.2,
  carGlow: 1.05,
  globeGlow: 2.8,
  spriteGlow: 0.72,
  waterColor: new THREE.Color("#1d587a"),
  waterEmissive: 0.55,
};

const AZ_HOME_DEG = 26;
const POLAR_HOME_DEG = 56;
const DAY_RAY_DIR = new THREE.Vector3(-0.45, 0.48, -0.75).normalize();
const DUSK_RAY_DIR = new THREE.Vector3(-0.62, 0.2, -0.75).normalize();

export interface SceneOptions {
  onReady?: () => void;
  onAutoRotateChange?: (on: boolean) => void;
  reducedMotion?: boolean;
}

interface LabelEntry {
  el: HTMLElement;
  anchor: THREE.Vector3;
  kind: string;
}

interface Flight {
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  t: number;
  dur: number;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class ZakhoScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private sun: THREE.DirectionalLight;
  private fill: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private tableMat: THREE.MeshStandardMaterial;
  private cloudMat: THREE.MeshBasicMaterial;
  private cloudTex: THREE.Texture;
  private city: CityParts;
  private ring: THREE.Mesh;
  private ringMat: THREE.MeshBasicMaterial;
  private anchors: Map<string, THREE.Vector3>;
  private groundPts: Map<string, THREE.Vector3>;
  private labelLayer: HTMLElement | null = null;
  private labels: LabelEntry[] = [];
  private riverAnchor = new THREE.Vector3();
  private opts: SceneOptions;
  private raf = 0;
  private ro: ResizeObserver;
  private clock = new THREE.Clock();
  private time = 0;
  private width = 1;
  private height = 1;
  private autoRotate = true;
  private labelsOn = true;
  private flight: Flight | null = null;
  private selectedId: string | null = null;
  private duskTarget = 0;
  private duskT = 0;
  private introPending = true;
  private userMoved = false;
  private readyFired = false;
  private disposed = false;
  private reduced: boolean;
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private tmpVec = new THREE.Vector3();
  private homePose = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  private delalAz = 0.6;
  private game: GameMode | null = null;
  private landmarkBatch: BatchStats = { meshesBefore: 0, meshesAfter: 0, batches: 0 };
  private env: EnvironmentSet;
  private reflections: WaterReflections;
  private postfx: ZakhoPostFX;

  constructor(container: HTMLElement, opts: SceneOptions = {}) {
    this.container = container;
    this.opts = opts;
    this.reduced = !!opts.reducedMotion;

    // ------------------------------------------------------------ renderer
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    const coarse = window.matchMedia("(max-width: 820px)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.6 : 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = DAY.exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.setAttribute("aria-label", "Interactive 3D model of Zakho, Iraq");
    renderer.domElement.setAttribute("role", "img");
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    // ------------------------------------------------------------ scene + camera
    this.scene = new THREE.Scene();
    this.scene.background = DAY.bg.clone();
    this.scene.fog = new THREE.Fog(DAY.fog.clone(), 115, 480);

    this.width = Math.max(1, container.clientWidth);
    this.height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(36, this.width / this.height, 0.25, 900);
    this.camera.position.set(30, 55, 80);

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.rotateSpeed = 0.6;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.8;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 3.2;
    this.controls.maxDistance = 190;
    this.controls.minPolarAngle = 0.2;
    this.controls.maxPolarAngle = 1.48;
    this.controls.autoRotateSpeed = 0.5;
    this.controls.target.set(0, 1.3, 0);

    this.controls.addEventListener("start", this.handleControlStart);

    // ------------------------------------------------------------ lighting
    this.hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemi);
    this.scene.add(this.hemi);

    const sun = new THREE.DirectionalLight(DAY.sunColor, DAY.sun);
    sun.position.copy(DAY.sunPos);
    sun.target.position.set(0, 1, 0);
    sun.castShadow = true;
    const shadowRes = coarse ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowRes, shadowRes);
    sun.shadow.camera.left = -62;
    sun.shadow.camera.right = 62;
    sun.shadow.camera.top = 62;
    sun.shadow.camera.bottom = -62;
    sun.shadow.camera.near = 15;
    sun.shadow.camera.far = 240;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.028;
    sun.shadow.radius = 2.2;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;

    const fill = new THREE.DirectionalLight(DAY.fillColor, DAY.fill);
    fill.position.set(60, 40, -60);
    this.scene.add(fill);
    this.fill = fill;

    // ------------------------------------------------------------ world
    const terrain = buildTerrain((mx, my, s) => riverDistM(mx, my, s ?? 1));
    this.scene.add(terrain.group);

    const city = buildCity();
    this.city = city;
    this.scene.add(city.group);

    const lms = buildLandmarks();
    this.landmarkBatch = batchStatics(lms.group);
    this.anchors = lms.anchors;
    this.groundPts = lms.ground;
    this.scene.add(lms.group);

    // studio table under the plinth
    const tableMat = new THREE.MeshStandardMaterial({ color: DAY.table, roughness: 1, metalness: 0 });
    const table = new THREE.Mesh(new THREE.CircleGeometry(320, 72), tableMat);
    table.rotation.x = -Math.PI / 2;
    table.position.y = BASE_Y - 0.66;
    table.receiveShadow = true;
    this.scene.add(table);
    this.tableMat = tableMat;

    // drifting cloud shadows
    this.cloudTex = makeCloudShadowTexture();
    this.cloudTex.repeat.set(1.5, 1.5);
    const cloudMat = new THREE.MeshBasicMaterial({
      map: this.cloudTex,
      transparent: true,
      opacity: DAY.cloud,
      depthWrite: false,
      fog: false,
    });
    const clouds = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), cloudMat);
    clouds.rotation.x = -Math.PI / 2;
    clouds.position.y = 27;
    clouds.renderOrder = 1;
    this.scene.add(clouds);
    this.cloudMat = cloudMat;

    // selection ring
    this.ringMat = new THREE.MeshBasicMaterial({
      color: "#f0d19a",
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.5, 72), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.ring.renderOrder = 3;
    this.scene.add(this.ring);

    // image-based lighting: prefilter the day and dusk sky into PMREM env maps
    this.env = createZakhoEnvironment(renderer);
    this.scene.environment = this.env.day;
    this.scene.environmentIntensity = 0.72;
    tuneEnvMapIntensity(this.scene);
    this.city.materials.water.envMapIntensity = 1.45;
    const waterMesh = this.city.group.getObjectByName("khabur") as THREE.Mesh;
    this.reflections = new WaterReflections(
      this.scene,
      waterMesh,
      this.city.materials.water,
      coarse ? 384 : 512
    );

    // river label anchor (near the middle of the town, just upstream of Pira Delal)
    this.setRiverAnchor();
    // view Pira Delal from along the river so its long arched face is seen
    this.delalAz = this.riverAxisAz(42.69457, 37.13654);
    this.applyLook(0);

    // ------------------------------------------------------------ sizing / loop
    this.postfx = new ZakhoPostFX(renderer, this.scene, this.camera, this.width, this.height);
    if (this.reduced) this.postfx.setEnabled(false);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize(true);
    document.addEventListener("visibilitychange", this.onVisibility);
    // debug / screenshot bridge
    (window as unknown as { __zakho?: ZakhoScene }).__zakho = this;
    this.clock.start();
    this.raf = requestAnimationFrame(this.loop);
  }

  private handleControlStart = () => {
    this.userMoved = true;
    this.introPending = false;
    if (this.autoRotate && !this.flight) {
      this.autoRotate = false;
      this.controls.autoRotate = false;
      this.opts.onAutoRotateChange?.(false);
    }
  };

  private onVisibility = () => {
    if (document.hidden) {
      this.clock.stop();
    } else {
      this.clock.start();
    }
  };

  // ------------------------------------------------------------ sizing + home
  private resize(first = false) {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.postfx?.setSize(w, h);
    this.camera.aspect = w / h;
    // widen the home framing on tall, narrow screens
    const aspect = w / h;
    const fit = aspect < 0.85 ? 1.62 : aspect < 1.2 ? 1.34 : aspect < 1.5 ? 1.12 : 1.0;
    const dist = 96 * fit;
    const polar = THREE.MathUtils.degToRad(POLAR_HOME_DEG);
    const az = THREE.MathUtils.degToRad(AZ_HOME_DEG);
    this.homePose.target.set(0, 1.3, 0);
    this.homePose.pos.set(
      this.homePose.target.x + dist * Math.sin(polar) * Math.sin(az),
      this.homePose.target.y + dist * Math.cos(polar),
      this.homePose.target.z + dist * Math.sin(polar) * Math.cos(az)
    );
    if (first) {
      this.camera.position.copy(this.homePose.pos);
      this.controls.target.copy(this.homePose.target);
      this.camera.lookAt(this.controls.target);
      this.controls.update();
    }
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ public API
  setAutoRotate(on: boolean) {
    this.autoRotate = on;
    if (on) this.userMoved = false;
    this.applyControls();
  }

  setDusk(on: boolean) {
    this.duskTarget = on ? 1 : 0;
  }

  setLabels(on: boolean) {
    this.labelsOn = on;
  }

  // ------------------------------------------------------------ free-roam game
  startGame(onHud: (h: GameHudState) => void) {
    if (this.game) return;
    this.flight = null;
    this.introPending = false;
    this.userMoved = true;
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    // close third-person camera needs a near plane that does not clip the actor
    this.camera.near = 0.02;
    this.camera.updateProjectionMatrix();
    this.postfx.reset();
    this.game = new GameMode({
      scene: this.scene,
      camera: this.camera,
      canvas: this.renderer.domElement,
      onHud,
    });
    tuneEnvMapIntensity(this.scene);
    // test / debug bridge (also handy for console exploration)
    (window as unknown as { __zakhoGame?: GameMode }).__zakhoGame = this.game;
  }

  stopGame() {
    this.game?.dispose();
    this.game = null;
    this.camera.near = 0.25;
    this.camera.updateProjectionMatrix();
    this.postfx.reset();
    this.controls.enabled = true;
    this.controls.autoRotate = this.autoRotate && !this.reduced;
  }

  gameAction(a: GameAction) {
    this.game?.action(a);
  }

  gameTouch(x: number, y: number) {
    this.game?.setTouchMove(x, y);
  }

  get inGame() {
    return !!this.game;
  }

  attachLabels(layer: HTMLElement | null) {
    this.labelLayer = layer;
    this.refreshLabels();
  }

  refreshLabels() {
    this.labels = [];
    if (!this.labelLayer) return;
    const els = this.labelLayer.querySelectorAll<HTMLElement>("[data-label-id]");
    els.forEach((el) => {
      const id = el.dataset.labelId || "";
      const kind = el.dataset.kind || "";
      let anchor: THREE.Vector3 | undefined;
      if (kind === "landmark") {
        anchor = this.anchors.get(id);
      } else if (kind === "district") {
        const d = DISTRICTS[Number(id)];
        if (d) {
          const x = d.x * M2U, z = -d.y * M2U;
          anchor = new THREE.Vector3(x, surfaceY(x, z) + 0.4, z);
        }
      } else if (kind === "river") {
        anchor = this.riverAnchor;
      }
      if (anchor) this.labels.push({ el, anchor, kind });
    });
  }

  flyTo(id: string | null) {
    this.selectedId = id;
    this.userMoved = true;
    this.introPending = false;
    if (!id) {
      this.startFlight(this.homePose.pos.clone(), this.homePose.target.clone(), 1.9);
      this.ring.visible = false;
      return;
    }
    const lm = landmarkById(id);
    const anchor = this.anchors.get(id);
    const gpAnchor = this.groundPts.get(id);
    if (!lm || !anchor || !gpAnchor) return;
    const isBridge = id === "delal";
    // Aim at mid-height of the model so the roofscape stays below the sight line,
    // and lift the camera enough that foreground houses never block the landmark.
    const target = new THREE.Vector3(gpAnchor.x, gpAnchor.y + Math.max(0.34, lm.height * 0.42), gpAnchor.z);
    const dist = lm.view.dist * (this.width / this.height < 1 ? 1.26 : 1);
    const polar = THREE.MathUtils.degToRad(isBridge ? 66 : lm.view.polar);
    const az = isBridge ? this.delalAz : THREE.MathUtils.degToRad(lm.view.az);
    const pos = new THREE.Vector3(
      target.x + dist * Math.sin(polar) * Math.sin(az),
      target.y + dist * Math.cos(polar),
      target.z + dist * Math.sin(polar) * Math.cos(az)
    );
    this.startFlight(pos, target, clamp(1.1 + dist / 90, 1.2, 2.3));
    const gp = this.groundPts.get(id);
    if (gp) {
      this.ring.position.set(gp.x, gp.y + 0.09, gp.z);
      this.ring.visible = true;
      const r = clamp(lm.view.dist * 0.09, 0.26, 0.72);
      this.ring.userData.baseScale = r / 0.5;
    }
  }

  zoom(factor: number) {
    const offset = this.tmpVec.copy(this.camera.position).sub(this.controls.target);
    const dist = clamp(offset.length() * factor, this.controls.minDistance, this.controls.maxDistance);
    offset.setLength(dist);
    const to = offset.add(this.controls.target).clone();
    this.startFlight(to, this.controls.target.clone(), 0.42);
  }

  // ------------------------------------------------------------ internals
  private applyControls() {
    this.controls.autoRotate = this.autoRotate && !this.reduced;
    this.controls.update();
  }

  private startFlight(toPos: THREE.Vector3, toTarget: THREE.Vector3, dur: number) {
    const scale = this.reduced ? 0.35 : 1;
    this.flight = {
      fromPos: this.camera.position.clone(),
      toPos,
      fromTarget: this.controls.target.clone(),
      toTarget,
      t: 0,
      dur: Math.max(0.2, dur * scale),
    };
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    if (this.flight) {
      if (this.camera.position.distanceTo(toPos) < 0.02 && this.controls.target.distanceTo(toTarget) < 0.02) {
        this.finishFlight();
      }
    }
  }

  private finishFlight() {
    const f = this.flight;
    if (f) {
      this.camera.position.copy(f.toPos);
      this.controls.target.copy(f.toTarget);
    }
    this.flight = null;
    this.controls.enabled = true;
    this.controls.autoRotate = this.autoRotate && !this.reduced;
    this.controls.update();
  }

  /**
   * Azimuth of a camera placed along the river axis at a given site, on the
   * downstream (eastern) side, so a bridge is seen across its full span.
   */
  private riverAxisAz(lon: number, lat: number): number {
    const [mx, my] = lonLatToM(lon, lat);
    let best = 1e9, dx0 = 1, dy0 = 0;
    for (const pts of getRivers()) {
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3];
        const dx = bx - ax, dy = by - ay;
        const L2 = dx * dx + dy * dy || 1;
        let t = ((mx - ax) * dx + (my - ay) * dy) / L2;
        t = clamp(t, 0, 1);
        const d = Math.hypot(mx - (ax + t * dx), my - (ay + t * dy));
        if (d < best) {
          best = d;
          dx0 = dx;
          dy0 = dy;
        }
      }
    }
    // local metres -> world: x east, z south; pick the eastward-pointing direction
    let wx = dx0, wz = -dy0;
    const len = Math.hypot(wx, wz) || 1;
    wx /= len;
    wz /= len;
    if (wx < 0) {
      wx = -wx;
      wz = -wz;
    }
    return Math.atan2(wx, wz);
  }

  private setRiverAnchor() {
    const target = lonLatToM(42.6962, 37.1372);
    let bestD = 1e9, bx = target[0], by = target[1];
    for (const pts of getRivers()) {
      for (let i = 0; i + 1 < pts.length; i += 2) {
        const d = Math.hypot(pts[i] - target[0], pts[i + 1] - target[1]);
        if (d < bestD) {
          bestD = d;
          bx = pts[i];
          by = pts[i + 1];
        }
      }
    }
    const x = bx * M2U, z = -by * M2U;
    this.riverAnchor.set(x, groundY(x, z) - 0.05, z);
  }

  private applyLook(t: number) {
    const scene = this.scene;
    (scene.background as THREE.Color).lerpColors(DAY.bg, DUSK.bg, t);
    (scene.fog as THREE.Fog).color.lerpColors(DAY.fog, DUSK.fog, t);
    this.tableMat.color.lerpColors(DAY.table, DUSK.table, t);
    this.cloudMat.opacity = lerp(DAY.cloud, DUSK.cloud, t);

    this.hemi.color.lerpColors(DAY.hemiSky, DUSK.hemiSky, t);
    this.hemi.groundColor.lerpColors(DAY.hemiGround, DUSK.hemiGround, t);
    this.hemi.intensity = lerp(DAY.hemi, DUSK.hemi, t);

    this.sun.color.lerpColors(DAY.sunColor, DUSK.sunColor, t);
    this.sun.intensity = lerp(DAY.sun, DUSK.sun, t);
    this.sun.position.lerpVectors(DAY.sunPos, DUSK.sunPos, t);

    this.fill.color.lerpColors(DAY.fillColor, DUSK.fillColor, t);
    this.fill.intensity = lerp(DAY.fill, DUSK.fill, t);

    this.renderer.toneMappingExposure = lerp(DAY.exposure, DUSK.exposure, t);
    // IBL crossfade: pick the matching prefiltered sky, with a gentle dip at the swap
    this.scene.environment = t > 0.5 ? this.env.dusk : this.env.day;
    const swapDip = 1 - 0.16 * Math.exp(-Math.pow((t - 0.5) * 9, 2));
    this.scene.environmentIntensity = lerp(0.72, 0.58, t) * swapDip;

    const m = this.city.materials;
    m.buildings.emissiveIntensity = lerp(DAY.buildingGlow, DUSK.buildingGlow, t);
    m.cars.emissiveIntensity = lerp(DAY.carGlow, DUSK.carGlow, t);
    m.lampGlobes.emissiveIntensity = lerp(DAY.globeGlow, DUSK.globeGlow, t);
    m.lampGlow.opacity = lerp(DAY.spriteGlow, DUSK.spriteGlow, t);
    m.water.color.lerpColors(DAY.waterColor, DUSK.waterColor, t);
    m.water.emissiveIntensity = lerp(DAY.waterEmissive, DUSK.waterEmissive, t);
    this.reflections?.setMood(t);
    this.postfx?.setMood(t);
    this.ringMat.opacity = lerp(0.9, 0.95, t);
  }

  private updateLabels() {
    if (this.labels.length === 0) return;
    const cam = this.camera;
    cam.updateMatrixWorld();
    const inv = cam.matrixWorldInverse;
    const w = this.width, h = this.height;
    const overview = cam.position.distanceTo(this.controls.target) > 30;
    const labelsOn = this.labelsOn;
    // priority: the open landmark, then close-up landmarks, then collapsed ones,
    // then districts and the river. Lower-priority labels collide out of the way.
    const rank = (L: LabelEntry) => {
      if (L.kind === "landmark") {
        if (L.el.classList.contains("is-active")) return 0;
        return L.el.classList.contains("is-far") ? 3 : 1;
      }
      return L.kind === "river" ? 5 : 4;
    };
    const order = this.labels.slice().sort((a, b) => rank(a) - rank(b));
    const placed: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];

    for (const L of order) {
      let visible = false;
      let opacity = 1;
      if (labelsOn) {
        this.v.copy(L.anchor).applyMatrix4(inv);
        const inFront = this.v.z < -0.05;
        this.v2.copy(L.anchor).project(cam);
        const sx = (this.v2.x * 0.5 + 0.5) * w;
        const sy = (-this.v2.y * 0.5 + 0.5) * h;
        const inside = sx > -100 && sx < w + 100 && sy > -60 && sy < h + 60;
        visible = inFront && inside;
        if (visible) {
          L.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
          let box: { x0: number; y0: number; x1: number; y1: number };
          if (L.kind === "district") {
            const dist = cam.position.distanceTo(L.anchor);
            if (!overview) visible = false;
            else opacity = clamp((dist - 40) / 45, 0.18, 0.72);
            box = { x0: sx - 58, y0: sy - 8, x1: sx + 58, y1: sy + 8 };
          } else if (L.kind === "river") {
            const dist = cam.position.distanceTo(L.anchor);
            if (dist < 11) visible = false;
            else opacity = clamp(1 - (dist - 26) / 190, 0.4, 0.95);
            box = { x0: sx - 52, y0: sy - 10, x1: sx + 52, y1: sy + 10 };
          } else {
            const dist = cam.position.distanceTo(L.anchor);
            const far = dist > 46;
            if (far !== L.el.classList.contains("is-far")) L.el.classList.toggle("is-far", far);
            const active = L.el.classList.contains("is-active");
            opacity = clamp(1.3 - dist / 210, 0.74, 1);
            const half = active ? 74 : far ? 9 : 64;
            box = active || !far
              ? { x0: sx - half, y0: sy - 34, x1: sx + half, y1: sy - 8 }
              : { x0: sx - 8, y0: sy - 20, x1: sx + 8, y1: sy + 2 };
          }
          if (visible) {
            const pad = 3;
            for (const p of placed) {
              if (box.x0 - pad < p.x1 && box.x1 + pad > p.x0 && box.y0 - pad < p.y1 && box.y1 + pad > p.y0) {
                visible = false;
                break;
              }
            }
            if (visible) placed.push(box);
          }
          if (visible) L.el.style.opacity = opacity.toFixed(3);
        }
      }
      L.el.style.visibility = visible ? "visible" : "hidden";
    }
  }

  private updateRing(t: number) {
    if (!this.ring.visible) return;
    const base = (this.ring.userData.baseScale as number) || 1;
    const pulse = 1 + 0.055 * Math.sin(t * 2.1);
    this.ring.scale.setScalar(base * pulse);
    this.ring.rotation.z = t * 0.16;
    this.ringMat.opacity = 0.62 + 0.28 * Math.sin(t * 2.1 + 1);
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dtRaw = this.clock.getDelta();
    const dt = Math.min(0.05, dtRaw);
    const flow = this.reduced ? 0.35 : 1;
    this.time += dt * flow;

    // playable free-roam layer owns the camera while active
    this.game?.update(dt, this.time);

    // intro: rise gently into the home view
    if (this.introPending && !this.userMoved) {
      this.introPending = false;
      const target = this.homePose.target.clone();
      const p = this.homePose.pos.clone();
      const offset = p.clone().sub(target);
      offset.multiplyScalar(1.55);
      offset.y *= 1.25;
      const startPos = target.clone().add(offset);
      this.camera.position.copy(startPos);
      this.controls.target.copy(target);
      this.camera.lookAt(target);
      this.controls.update();
      const dur = this.reduced ? 0.01 : 2.8;
      this.flight = {
        fromPos: startPos.clone(),
        toPos: p.clone(),
        fromTarget: target.clone(),
        toTarget: target.clone(),
        t: 0,
        dur,
      };
      this.controls.enabled = false;
      this.controls.autoRotate = false;
    }

    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dtRaw / f.dur);
      const e = easeInOut(f.t);
      this.camera.position.lerpVectors(f.fromPos, f.toPos, e);
      this.controls.target.lerpVectors(f.fromTarget, f.toTarget, e);
      this.camera.lookAt(this.controls.target);
      if (f.t >= 1) this.finishFlight();
    } else {
      // dusk / day cross-fade
      if (this.duskT !== this.duskTarget) {
        const rate = 1.7;
        const diff = this.duskTarget - this.duskT;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), rate * dt);
        this.duskT = clamp(this.duskT + step, 0, 1);
        this.applyLook(this.duskT);
      }
      if (!this.game) this.controls.update();
    }

    // slow cloud drift
    this.cloudTex.offset.x = (this.time * 0.0038) % 1;
    this.cloudTex.offset.y = (this.time * 0.0016) % 1;

    this.city.update(dt * flow, this.time);
    this.reflections?.setTime(this.time);
    this.updateRing(this.time);
    this.camera.updateMatrixWorld();
    // low warm sun direction over the foothills drives the volumetric shafts
    this.tmpVec.copy(DAY_RAY_DIR).lerp(DUSK_RAY_DIR, this.duskT).normalize();
    this.postfx.setSun(this.tmpVec, this.camera);
    this.postfx.render(dt);
    this.updateLabels();

    if (!this.readyFired) {
      this.readyFired = true;
      this.opts.onReady?.();
    }
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.controls.removeEventListener("start", this.handleControlStart);
    this.controls.dispose();
    this.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mm of mats) {
        const anyMat = mm as THREE.MeshStandardMaterial;
        for (const key of ["map", "bumpMap", "alphaMap"] as const) {
          const tex = anyMat[key];
          if (tex) tex.dispose();
        }
        mm.dispose();
      }
    });
    this.postfx?.dispose();
    this.reflections?.dispose();
    this.env?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  /** For UI read-outs: camera distance to the orbit target. */
  get distance() {
    return this.camera.position.distanceTo(this.controls.target);
  }

  /** Currently selected landmark id (or null for the overview). */
  get selection() {
    return this.selectedId;
  }

  /** Landmark anchors in world space, for external tools / debugging. */
  get anchorList() {
    return LANDMARKS.map((l) => ({ id: l.id, anchor: this.anchors.get(l.id) ?? null }));
  }

  /** Instancing and renderer stats for diagnostics / verification. */
  get stats() {
    return {
      landmarkBatch: this.landmarkBatch,
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }
}


