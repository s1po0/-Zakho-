/**
 * Static-mesh instancing pass for hand-built landmark geometry.
 *
 * The landmark builders compose hundreds of small boxes, arches and domes from a
 * handful of shared geometries and materials. Each `new THREE.Mesh` is its own
 * draw call; collapsing meshes that share (geometry, material, shadow flags,
 * renderOrder) into a single InstancedMesh keeps the exact same picture while
 * cutting draw calls by an order of magnitude.
 */
import * as THREE from "three";

export interface BatchStats {
  meshesBefore: number;
  meshesAfter: number;
  batches: number;
}

export function batchStatics(root: THREE.Object3D): BatchStats {
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  type Entry = { mesh: THREE.Mesh; local: THREE.Matrix4 };
  const groups = new Map<string, Entry[]>();
  let meshesBefore = 0;

  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) return;
    if (Array.isArray(m.material) || !m.geometry || !m.material) return;
    if (m.userData.noBatch || !m.visible) return;
    meshesBefore++;
    const key = `${m.geometry.uuid}|${m.material.uuid}|${m.castShadow ? 1 : 0}|${m.receiveShadow ? 1 : 0}|${m.renderOrder}`;
    let list = groups.get(key);
    if (!list) groups.set(key, (list = []));
    list.push({ mesh: m, local: new THREE.Matrix4().multiplyMatrices(invRoot, m.matrixWorld) });
  });

  let batches = 0;
  let meshesAfter = meshesBefore;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const first = list[0].mesh;
    const im = new THREE.InstancedMesh(first.geometry, first.material, list.length);
    im.name = `batch:${first.name || first.geometry.type}`;
    im.castShadow = first.castShadow;
    im.receiveShadow = first.receiveShadow;
    im.renderOrder = first.renderOrder;
    list.forEach((e, i) => im.setMatrixAt(i, e.local));
    im.instanceMatrix.needsUpdate = true;
    for (const e of list) e.mesh.parent?.remove(e.mesh);
    root.add(im);
    batches++;
    meshesAfter -= list.length - 1;
  }
  return { meshesBefore, meshesAfter, batches };
}
