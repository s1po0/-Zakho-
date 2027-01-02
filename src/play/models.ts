/** Embedded CC0 and original Blender GLB models; no runtime asset fetches. */
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { MODEL_B64 } from "../game/modelsData";

const loaded = new Map<string, GLTF>();

/** Animation clips can be shared by bodies with the same MakeHuman skeleton. */
export function animationClips(name: string) {
  return loaded.get(name)!.animations;
}

export async function loadModels() {
  const loader = new GLTFLoader();
  await Promise.all(
    Object.entries(MODEL_B64).map(async ([name, b64]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      loaded.set(name, await loader.parseAsync(bytes.buffer, ""));
    })
  );
}

/** A raw Blender-origin copy, used by assets whose ground origin is intentional. */
export function rawModel(name: string): THREE.Group {
  const gltf = loaded.get(name)!;
  return clone(gltf.scene) as THREE.Group;
}

/** A copy standing on y = 0, centred, with its height (or longest side) equal to `size` metres. */
export function model(name: string, size: number, axis: "height" | "length" = "height") {
  const gltf = loaded.get(name)!;
  const inner = clone(gltf.scene);
  const box = new THREE.Box3().setFromObject(inner);
  const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const k = size / (axis === "height" ? s.y : Math.max(s.x, s.z));
  inner.scale.multiplyScalar(k);
  inner.position.set(-c.x * k, -box.min.y * k, -c.z * k);
  const root = new THREE.Group().add(inner) as THREE.Group;
  return { root, animations: gltf.animations };
}
