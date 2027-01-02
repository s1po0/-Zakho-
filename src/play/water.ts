/**
 * Planar reflections for the Khabur: the scene is rendered once more from a camera mirrored
 * in the water plane nearest the player. The river slopes, so distant reaches are approximate.
 */
import * as THREE from "three";

export class Water {
  material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.25 });
  private target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private camera = new THREE.PerspectiveCamera();
  private uniforms = {
    tMirror: { value: this.target.texture },
    mirrorMatrix: { value: new THREE.Matrix4() },
    waterTime: { value: 0 },
    mirrorOn: { value: 0 },
  };

  constructor(private scale: number) {
    this.material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nuniform mat4 mirrorMatrix;\nvarying vec4 vMirror;\nvarying vec3 vWater;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvWater = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvMirror = mirrorMatrix * vec4(vWater, 1.0);");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform sampler2D tMirror;\nuniform float waterTime, mirrorOn;\nvarying vec4 vMirror;\nvarying vec3 vWater;")
        .replace("#include <opaque_fragment>", `
          vec2 ripple = vec2(sin(vWater.z * 0.9 + waterTime * 1.6) + sin(vWater.x * 2.3 - waterTime),
                             cos(vWater.x * 1.1 + waterTime * 1.3) + sin(vWater.z * 2.1 + waterTime)) * 0.006;
          vec3 mirrored = texture2D(tMirror, vMirror.xy / vMirror.w + ripple).rgb * vec3(0.6, 0.85, 0.9);
          float facing = abs(normalize(cameraPosition - vWater).y);
          float fresnel = 0.2 + 0.45 * pow(1.0 - facing, 3.0);
          outgoingLight = mix(outgoingLight, mirrored, fresnel * mirrorOn);
          #include <opaque_fragment>`);
    };
  }

  /** Refresh the mirror image; call before the main render. `height` is null away from the river. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, view: THREE.PerspectiveCamera, height: number | null, time: number) {
    this.uniforms.waterTime.value = time;
    view.updateMatrixWorld();
    const on = height !== null && view.position.y > height;
    this.uniforms.mirrorOn.value = on ? 1 : 0;
    if (!on) return;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2()).multiplyScalar(this.scale).floor();
    if (this.target.width !== size.x || this.target.height !== size.y) this.target.setSize(size.x, size.y);

    // mirror position, target and up vector in the plane y = height
    const cam = this.camera;
    const look = view.getWorldDirection(new THREE.Vector3()).add(view.position);
    cam.position.set(view.position.x, 2 * height - view.position.y, view.position.z);
    cam.up.set(0, 1, 0).applyQuaternion(view.quaternion);
    cam.up.y *= -1;
    cam.lookAt(look.x, 2 * height - look.y, look.z);
    cam.far = view.far;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(view.projectionMatrix);
    this.uniforms.mirrorMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix)
      .multiply(cam.matrixWorldInverse);

    // oblique near plane so nothing under the water leaks into the reflection (Lengyel)
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -height).applyMatrix4(cam.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = cam.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;

    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    this.material.visible = false; // the water must not sample itself
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    this.material.visible = true;
    renderer.shadowMap.autoUpdate = shadows;
  }

  dispose() {
    this.target.dispose();
  }
}
