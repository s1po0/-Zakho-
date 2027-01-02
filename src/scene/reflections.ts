/**
 * Planar reflections on the Little Khabur.
 *
 * The river is a ribbon following the real mapped centre line, so a single
 * horizontal mirror plane is used at the river's mean height. A virtual camera
 * mirrored across that plane renders the city with an oblique clipping plane;
 * the resulting texture is projected back onto the water ribbon and rippled by
 * the existing animated flow UVs.
 */
import * as THREE from "three";

export class WaterReflections {
  private rt: THREE.WebGLRenderTarget;
  private virtualCamera = new THREE.PerspectiveCamera();
  private textureMatrix = new THREE.Matrix4();
  private plane = new THREE.Plane();
  private clipPlane = new THREE.Vector4();
  private q = new THREE.Vector4();
  private view = new THREE.Vector3();
  private target = new THREE.Vector3();
  private normal = new THREE.Vector3(0, 1, 0);
  private cameraPos = new THREE.Vector3();
  private lookAt = new THREE.Vector3();
  private rot = new THREE.Matrix4();
  private origin = new THREE.Vector3();
  private frame = 0;
  private strength = 0.58;
  private tint = new THREE.Color(0xdff3f6);

  constructor(
    private scene: THREE.Scene,
    private water: THREE.Mesh,
    private material: THREE.MeshStandardMaterial,
    size = 512
  ) {
    this.rt = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.HalfFloatType,
      samples: 0,
      depthBuffer: true,
    });
    this.rt.texture.name = "khabur-reflection";

    // mean water height from the ribbon vertices
    const pos = water.geometry.getAttribute("position");
    let sum = 0;
    for (let i = 0; i < pos.count; i++) sum += pos.getY(i);
    const waterY = pos.count ? sum / pos.count : 0;
    this.origin.set(0, waterY, 0);
    this.plane.setFromNormalAndCoplanarPoint(this.normal, this.origin);

    const uniforms = {
      tReflection: { value: this.rt.texture },
      uReflMatrix: { value: this.textureMatrix },
      uReflStrength: { value: this.strength },
      uReflTint: { value: this.tint },
      uRipple: { value: 0 },
    };
    material.userData.reflectionUniforms = uniforms;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.tReflection = uniforms.tReflection;
      shader.uniforms.uReflMatrix = uniforms.uReflMatrix;
      shader.uniforms.uReflStrength = uniforms.uReflStrength;
      shader.uniforms.uReflTint = uniforms.uReflTint;
      shader.uniforms.uRipple = uniforms.uRipple;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
           uniform mat4 uReflMatrix;
           varying vec4 vRefl;
           varying vec2 vWaterUv;`
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
           vRefl = uReflMatrix * vec4( transformed, 1.0 );
           vWaterUv = uv;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
           uniform sampler2D tReflection;
           uniform float uReflStrength;
           uniform vec3 uReflTint;
           uniform float uRipple;
           varying vec4 vRefl;
           varying vec2 vWaterUv;`
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
           vec2 reflUv = vRefl.xy / max(vRefl.w, 0.0001);
           float w1 = sin(vWaterUv.y * 11.0 + uRipple * 1.7) * 0.0032;
           float w2 = sin(vWaterUv.y * 24.0 - uRipple * 2.3 + vWaterUv.x * 4.0) * 0.0018;
           reflUv += vec2((w1 + w2) * 0.45, w1 + w2);
           vec3 mirror = texture2D(tReflection, clamp(reflUv, 0.002, 0.998)).rgb * uReflTint;
           float fres = pow(1.0 - clamp(abs(normalize(vViewPosition).z), 0.0, 1.0), 2.2);
           diffuseColor.rgb = mix(diffuseColor.rgb, mirror, uReflStrength * (0.45 + 0.55 * fres));`
        );
    };
    material.customProgramCacheKey = () => "zakho-water-planar-reflection";
    material.needsUpdate = true;

    water.onBeforeRender = (renderer, _scene, camera) => this.update(renderer, camera);
  }

  /** Day/dusk reflection balance. */
  setMood(duskT: number) {
    this.strength = THREE.MathUtils.lerp(0.56, 0.74, duskT);
    this.tint.set("#dff3f6").lerp(new THREE.Color("#ffc8a0"), duskT);
    const u = this.material.userData.reflectionUniforms;
    if (u) {
      u.uReflStrength.value = this.strength;
      u.uReflTint.value.copy(this.tint);
    }
  }

  setTime(t: number) {
    const u = this.material.userData.reflectionUniforms;
    if (u) u.uRipple.value = t * 0.75;
  }

  private update(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    // refresh every other frame: reflections move smoothly but cost half as much
    if (++this.frame % 2 === 0) return;
    if (!(camera instanceof THREE.PerspectiveCamera)) return;

    this.cameraPos.setFromMatrixPosition(camera.matrixWorld);
    this.rot.extractRotation(camera.matrixWorld);

    // mirror the camera across the horizontal plane
    this.view.subVectors(this.origin, this.cameraPos).reflect(this.normal).negate().add(this.origin);
    this.lookAt.set(0, 0, -1).applyMatrix4(this.rot).add(this.cameraPos);
    this.target.subVectors(this.origin, this.lookAt).reflect(this.normal).negate().add(this.origin);

    const vc = this.virtualCamera;
    vc.position.copy(this.view);
    vc.up.set(0, 1, 0).applyMatrix4(this.rot).reflect(this.normal);
    vc.lookAt(this.target);
    vc.far = camera.far;
    vc.near = camera.near;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);

    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    this.textureMatrix.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);

    // oblique near plane at the water surface (Lengyel)
    this.plane.applyMatrix4(vc.matrixWorldInverse);
    this.clipPlane.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const p = vc.projectionMatrix.elements;
    this.q.set(
      (Math.sign(this.clipPlane.x) + p[8]) / p[0],
      (Math.sign(this.clipPlane.y) + p[9]) / p[5],
      -1,
      (1 + p[10]) / p[14]
    );
    this.clipPlane.multiplyScalar(2 / this.clipPlane.dot(this.q));
    p[2] = this.clipPlane.x;
    p[6] = this.clipPlane.y;
    p[10] = this.clipPlane.z + 1 - 0.003;
    p[14] = this.clipPlane.w;

    const prevRT = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevShadow = renderer.shadowMap.autoUpdate;
    const prevXr = renderer.xr.enabled;
    this.water.visible = false;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt);
    renderer.state.buffers.depth.setMask(true);
    if (!prevAutoClear) renderer.clear();
    renderer.render(this.scene, vc);
    renderer.xr.enabled = prevXr;
    renderer.shadowMap.autoUpdate = prevShadow;
    renderer.setRenderTarget(prevRT);
    if (camera.viewport) renderer.state.viewport(camera.viewport);
    this.water.visible = true;
  }

  dispose() {
    this.water.onBeforeRender = () => {};
    this.material.onBeforeCompile = () => {};
    this.material.needsUpdate = true;
    this.rt.dispose();
  }
}
