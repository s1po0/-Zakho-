/**
 * Camera motion blur. The scene goes into an off-screen target with depth; each pixel is then
 * reprojected into the previous frame's camera and smeared along that path. The player's own
 * car (anything close to the camera) stays sharp. At low speed the pass is skipped entirely.
 */
import * as THREE from "three";

const fragment = /* glsl */ `
uniform sampler2D tColor, tDepth;
uniform mat4 invViewProj, prevViewProj;
uniform vec3 eye;
uniform float strength;
varying vec2 vUv;

vec3 worldAt(vec2 uv, float depth) {
  vec4 p = invViewProj * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
float farness(vec2 uv) {
  return smoothstep(11.0, 18.0, distance(worldAt(uv, texture2D(tDepth, uv).x), eye));
}
void main() {
  float depth = texture2D(tDepth, vUv).x;
  vec4 before = prevViewProj * vec4(worldAt(vUv, depth), 1.0);
  vec2 path = (vUv - (before.xy / before.w * 0.5 + 0.5)) * strength * farness(vUv);
  path *= min(1.0, 0.045 / max(length(path), 1e-5));
  vec3 center = texture2D(tColor, vUv).rgb, sum = center;
  for (int i = 1; i <= 8; i++) {
    vec2 uv = vUv - path * (float(i) / 8.0);
    // never drag the sharp foreground into the blurred background
    sum += farness(uv) > 0.5 ? texture2D(tColor, uv).rgb : center;
  }
  gl_FragColor = vec4(sum / 9.0, 1.0);
  // the sky is a clear colour, which direct rendering does not tone map either
  if (depth < 1.0) {
    #include <tonemapping_fragment>
  }
  #include <colorspace_fragment>
}`;

export class MotionBlur {
  private target: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private viewProj = new THREE.Matrix4();
  private material = new THREE.ShaderMaterial({
    uniforms: {
      tColor: { value: null }, tDepth: { value: null }, strength: { value: 0 }, eye: { value: new THREE.Vector3() },
      invViewProj: { value: new THREE.Matrix4() }, prevViewProj: { value: new THREE.Matrix4() },
    },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: fragment,
    depthTest: false,
    depthWrite: false,
  });

  constructor(samples: number) {
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(1, 1) });
    this.material.uniforms.tColor.value = this.target.texture;
    this.material.uniforms.tDepth.value = this.target.depthTexture;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
  }

  /** `amount` 0..1; the blur length is normalised to a 1/60 s frame. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, amount: number, dt: number) {
    const u = this.material.uniforms;
    camera.updateMatrixWorld();
    u.prevViewProj.value.copy(this.viewProj);
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (amount <= 0) return renderer.render(scene, camera);
    u.invViewProj.value.copy(this.viewProj).invert();
    u.eye.value.copy(camera.position);
    u.strength.value = amount * Math.min(2, 1 / 60 / Math.max(dt, 1e-3)) * 2.5;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (this.target.width !== size.x || this.target.height !== size.y) this.target.setSize(size.x, size.y);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.ortho);
  }

  dispose() {
    this.target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
