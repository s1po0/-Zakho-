/**
 * Hardware instancing for moving actors. People and cars stay ordinary Object3D trees
 * (for transforms only); every mesh sharing a geometry is drawn in one InstancedMesh.
 */
import * as THREE from "three";

const CAPACITY = 256;

interface Batch { mesh: THREE.InstancedMesh; parts: { root: THREE.Object3D; node: THREE.Mesh }[] }

/** A transform node for one part: shared geometry plus its own colour, never drawn by itself. */
export function part(geo: THREE.BufferGeometry, color: number) {
  const m = new THREE.Mesh(geo);
  m.userData.color = color;
  return m;
}

export class Instancer {
  private batches = new Map<THREE.BufferGeometry, Batch>();
  private roots: THREE.Object3D[] = [];
  private mat = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  constructor(private scene: THREE.Scene) {}

  add(root: THREE.Object3D) {
    this.roots.push(root);
    root.traverse((o) => {
      const node = o as THREE.Mesh;
      if (!node.isMesh) return;
      let b = this.batches.get(node.geometry);
      if (!b) {
        const mesh = new THREE.InstancedMesh(node.geometry, this.mat, CAPACITY);
        mesh.count = 0;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false; // instances move all over the map
        this.scene.add(mesh);
        this.batches.set(node.geometry, (b = { mesh, parts: [] }));
      }
      if (b.parts.length >= CAPACITY) return;
      b.mesh.setColorAt(b.parts.length, new THREE.Color(node.userData.color));
      b.mesh.instanceColor!.needsUpdate = true;
      b.parts.push({ root, node });
      b.mesh.count = b.parts.length;
    });
  }

  /** Copy this frame's poses into the instance buffers. */
  sync() {
    for (const r of this.roots) r.updateMatrixWorld();
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const { mesh, parts } of this.batches.values()) {
      parts.forEach((p, i) => mesh.setMatrixAt(i, p.root.visible ? p.node.matrixWorld : hidden));
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
