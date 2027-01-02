/**
 * Real CC0 3D models for Zakho Free Roam.
 *
 * GLBs come from mintdotgg/free-low-poly-models (Quaternius / Kenney, CC0 1.0)
 * and are embedded as base64 in modelsData.ts so the single-file build plays
 * offline, including from file:// in CI. Every model is scaled to real metres
 * and then to Zakho's horizontal unit (1 m = 0.01 world units).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { MODEL_B64 } from "./modelsData";

export const U = 0.01; // 1 real metre -> 0.01 world unit (M2U in scene/core.ts)

export interface ModelInstance {
  root: THREE.Group;
  mixer?: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  wheels: THREE.Object3D[];
  frontWheels: THREE.Object3D[];
  current: string;
}

interface Template {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

const KEY = (n: string) => (n.endsWith(".glb") ? n.slice(0, -4) : n);
const NAMES = Array.from(new Set(Object.keys(MODEL_B64).map(KEY)));

/** Target real-world size in world units (horizontal length for cars, height for others). */
function measure(root: THREE.Object3D, property: "length" | "height"): number {
  const b = new THREE.Box3().setFromObject(root);
  const s = b.getSize(new THREE.Vector3());
  return property === "length" ? Math.max(s.x, s.z) : s.y;
}

export class ModelLibrary {
  private loader = new GLTFLoader();
  private cache = new Map<string, Template>();
  ready = false;

  async loadAll(): Promise<void> {
    await Promise.all(NAMES.map((n) => this.load(n)));
    this.ready = true;
  }

  private async load(name: string): Promise<Template> {
    const key = KEY(name);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const b64 = MODEL_B64[key];
    if (!b64) throw new Error(`unknown model: ${name}`);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((res, rej) =>
      this.loader.parse(bytes.buffer, "", res, rej)
    );
    const tpl = { scene: gltf.scene, animations: gltf.animations };
    this.cache.set(key, tpl);
    return tpl;
  }

  /** Build an independent instance scaled to a real size and grounded at y = 0.
   *  `heightM`/`lengthM` use real metres (×U); `fit` sets the target size in
   *  world units directly so actors can match the atlas' stylised rig sizes. */
  create(name: string, opts: { heightM?: number; lengthM?: number; scale?: number; fit?: number; fitAxis?: "length" | "height" } = {}): ModelInstance {
    const tpl = this.cache.get(KEY(name));
    if (!tpl) throw new Error(`model not loaded: ${name}`);
    const root = cloneSkinned(tpl.scene) as THREE.Group;
    root.name = name;

    if (opts.fit) {
      const current = measure(root, opts.fitAxis ?? (opts.lengthM ? "length" : "height")) || 1;
      root.scale.setScalar(opts.fit / current);
    } else if (opts.heightM || opts.lengthM) {
      const current = measure(root, opts.lengthM ? "length" : "height") || 1;
      const target = (opts.lengthM ?? opts.heightM)! * U;
      root.scale.setScalar(target / current);
    } else if (opts.scale) {
      root.scale.setScalar(opts.scale * U);
    }
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    root.position.y -= box.min.y;

    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });

    const wheels: THREE.Object3D[] = [];
    const frontWheels: THREE.Object3D[] = [];
    root.traverse((o) => {
      if (/wheel/i.test(o.name)) {
        o.userData.baseRotY = o.rotation.y;
        wheels.push(o);
        if (/front/i.test(o.name)) frontWheels.push(o);
      }
    });

    const actions = new Map<string, THREE.AnimationAction>();
    let mixer: THREE.AnimationMixer | undefined;
    if (tpl.animations.length) {
      mixer = new THREE.AnimationMixer(root);
      for (const clip of tpl.animations) actions.set(clip.name.toLowerCase(), mixer.clipAction(clip));
      actions.get("idle")?.play();
    }
    return { root, mixer, actions, wheels, frontWheels, current: "idle" };
  }

  /** Switch a character's clip without restarting an already-playing one. */
  play(inst: ModelInstance, name: string, speed = 1) {
    if (!inst.mixer || inst.current === name) return;
    const fuzzy = [...inst.actions.keys()].find((k) => k.includes(name));
    const action = inst.actions.get(name) ?? inst.actions.get(`${name}ing`) ?? (fuzzy !== undefined ? inst.actions.get(fuzzy) : null);
    if (!action) return;
    const prev = inst.actions.get(inst.current);
    action.reset().setEffectiveTimeScale(speed).play();
    if (prev) prev.crossFadeTo(action, 0.22, false);
    inst.current = name;
  }
}
