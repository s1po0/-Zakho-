/**
 * Post-processing for Zakho: screen-space camera motion blur via depth-aware
 * reprojection of the previous frame's view-projection matrix.
 *
 * The blur is physically tied to camera/subject motion: a slow orbit stays
 * crisp, while a fast chase or landmark flight gets a subtle cinematic smear.
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Pass, FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

const MOTION_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MOTION_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tDepth;
  uniform mat4 uPrevViewProj;
  uniform mat4 uInvCurrViewProj;
  uniform float uStrength;
  uniform float uMaxBlur;
  varying vec2 vUv;

  void main() {
    float depth = texture2D(tDepth, vUv).x;
    vec4 ndc = vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 world = uInvCurrViewProj * ndc;
    world /= max(abs(world.w), 0.000001) * sign(world.w + 0.000001);
    vec4 prev = uPrevViewProj * world;
    vec2 prevUv = (prev.xy / max(prev.w, 0.000001)) * 0.5 + 0.5;
    vec2 vel = (vUv - prevUv) * uStrength;
    float len = length(vel);
    if (len > uMaxBlur) vel *= uMaxBlur / len;
    if (len < 0.00025) {
      gl_FragColor = texture2D(tDiffuse, vUv);
      return;
    }
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float f = float(i) / 7.0 - 0.5;
      sum += texture2D(tDiffuse, clamp(vUv + vel * f, vec2(0.001), vec2(0.999))).rgb;
    }
    gl_FragColor = vec4(sum / 8.0, 1.0);
  }
`;

const GODRAYS_FRAG = /* glsl */ `
  uniform sampler2D tDepth;
  uniform vec2 uSunUv;
  uniform float uSunVisible;
  uniform float uIntensity;
  uniform float uAspect;
  uniform vec3 uColor;
  varying vec2 vUv;

  const int SAMPLES = 16;

  float skyGlow(vec2 uv) {
    if (uSunVisible <= 0.001 || uIntensity <= 0.001) return 0.0;
    float d = texture2D(tDepth, uv).x;
    float sky = smoothstep(0.9994, 0.99995, d);
    float dist = length((uv - uSunUv) * vec2(uAspect, 1.0));
    return sky * (exp(-dist * 3.2) * 0.55 + exp(-dist * 16.0) * 1.1);
  }

  void main() {
    vec2 delta = (uSunUv - vUv) * (0.72 / float(SAMPLES));
    vec2 coord = vUv;
    float illum = 1.0;
    float acc = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      coord += delta;
      acc += skyGlow(coord) * illum;
      illum *= 0.94;
    }
    gl_FragColor = vec4(uColor * acc * (0.13 * uIntensity * uSunVisible), 1.0);
  }
`;

const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tRays;
  varying vec2 vUv;
  void main() {
    vec3 base = texture2D(tDiffuse, vUv).rgb;
    gl_FragColor = vec4(base + texture2D(tRays, vUv).rgb, 1.0);
  }
`;

/**
 * Volumetric light shafts at quarter resolution: the scattering integral is
 * cheap there, and a single upscaled add composites it onto the beauty pass.
 */
class GodRaysPass extends Pass {
  uniforms: Record<string, THREE.IUniform>;
  private raysRT: THREE.WebGLRenderTarget;
  private raysMaterial: THREE.ShaderMaterial;
  private compositeMaterial: THREE.ShaderMaterial;
  private raysQuad: FullScreenQuad;
  private compositeQuad: FullScreenQuad;

  constructor(depthTexture: THREE.DepthTexture, aspect: number, width: number, height: number) {
    super();
    this.raysRT = new THREE.WebGLRenderTarget(Math.max(1, Math.floor(width / 4)), Math.max(1, Math.floor(height / 4)));
    this.uniforms = {
      tDepth: { value: depthTexture },
      uSunUv: { value: new THREE.Vector2(0.2, 0.9) },
      uSunVisible: { value: 0 },
      uIntensity: { value: 0.8 },
      uAspect: { value: aspect },
      uColor: { value: new THREE.Color("#ffd8a0") },
    };
    this.raysMaterial = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: MOTION_VERT,
      fragmentShader: GODRAYS_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.compositeMaterial = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tRays: { value: this.raysRT.texture } },
      vertexShader: MOTION_VERT,
      fragmentShader: COMPOSITE_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.raysQuad = new FullScreenQuad(this.raysMaterial);
    this.compositeQuad = new FullScreenQuad(this.compositeMaterial);
  }

  setSize(width: number, height: number) {
    this.raysRT.setSize(Math.max(1, Math.floor(width / 4)), Math.max(1, Math.floor(height / 4)));
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ) {
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.raysRT);
    if (this.clear) renderer.clear();
    this.raysQuad.render(renderer);
    renderer.setRenderTarget(prevTarget);

    this.compositeMaterial.uniforms.tDiffuse.value = readBuffer.texture;
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
    }
    this.compositeQuad.render(renderer);
  }

  override dispose() {
    this.raysRT.dispose();
    this.raysMaterial.dispose();
    this.compositeMaterial.dispose();
    this.raysQuad.dispose();
    this.compositeQuad.dispose();
  }
}

class MotionBlurPass extends Pass {
  uniforms: Record<string, THREE.IUniform>;
  private fsQuad: FullScreenQuad;
  private material: THREE.ShaderMaterial;

  constructor() {
    super();
    this.uniforms = {
      tDiffuse: { value: null },
      tDepth: { value: null },
      uPrevViewProj: { value: new THREE.Matrix4() },
      uInvCurrViewProj: { value: new THREE.Matrix4() },
      uStrength: { value: 1.1 },
      uMaxBlur: { value: 0.022 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: MOTION_VERT,
      fragmentShader: MOTION_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.tDepth.value = readBuffer.depthTexture;
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
    }
    this.fsQuad.render(renderer);
  }

  override dispose() {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}

export class ZakhoPostFX {
  private composer: EffectComposer;
  private blur: MotionBlurPass;
  private godRays: GodRaysPass;
  private sunDir = new THREE.Vector3(-0.5, 0.35, -0.8).normalize();
  private sunPoint = new THREE.Vector3();
  private sunUv = new THREE.Vector3();
  private viewDir = new THREE.Vector3();
  private aspect = 1;
  private prevVP = new THREE.Matrix4();
  private currVP = new THREE.Matrix4();
  private invVP = new THREE.Matrix4();
  private initialized = false;
  private enabled = true;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) {
    const pr = renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(Math.floor(width * pr), Math.floor(height * pr), {
      type: THREE.HalfFloatType,
      samples: 0,
    });
    rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height, THREE.UnsignedIntType);
    this.composer = new EffectComposer(renderer, rt);
    this.composer.renderTarget2.depthTexture = new THREE.DepthTexture(rt.width, rt.height, THREE.UnsignedIntType);
    this.aspect = width / Math.max(1, height);
    this.composer.addPass(new RenderPass(scene, camera));
    this.blur = new MotionBlurPass();
    this.composer.addPass(this.blur);
    this.godRays = new GodRaysPass(this.composer.renderTarget2.depthTexture, this.aspect, rt.width, rt.height);
    this.composer.addPass(this.godRays);
    this.composer.addPass(new OutputPass());
  }

  setEnabled(on: boolean) {
    this.enabled = on;
  }

  /** Day/dusk tint and strength of the volumetric shafts. */
  setMood(duskT: number) {
    const u = this.godRays.uniforms;
    (u.uColor.value as THREE.Color).set("#fff1d2").lerp(new THREE.Color("#ff9c5a"), duskT);
    u.uIntensity.value = THREE.MathUtils.lerp(0.85, 1.35, duskT);
  }

  /** Direction toward the scattering sun in world space. */
  setSun(dir: THREE.Vector3, camera: THREE.PerspectiveCamera) {
    this.sunDir.copy(dir).normalize();
    camera.getWorldDirection(this.viewDir);
    // fade out when the light source is behind the camera
    const facing = THREE.MathUtils.smoothstep(this.viewDir.dot(this.sunDir), 0.05, 0.55);
    this.sunPoint.copy(camera.position).addScaledVector(this.sunDir, 300);
    this.sunUv.copy(this.sunPoint).project(camera);
    const u = this.godRays.uniforms;
    (u.uSunUv.value as THREE.Vector2).set(this.sunUv.x * 0.5 + 0.5, this.sunUv.y * 0.5 + 0.5);
    const nearScreen =
      1 - THREE.MathUtils.smoothstep(Math.abs(this.sunUv.x), 1.2, 2.2) *
          THREE.MathUtils.smoothstep(Math.abs(this.sunUv.y), 1.2, 2.2);
    u.uSunVisible.value = facing * nearScreen;
  }

  reset() {
    this.initialized = false;
  }

  setSize(width: number, height: number) {
    this.composer.setSize(width, height);
    const pr = this.renderer.getPixelRatio();
    const tw = Math.floor(width * pr), th = Math.floor(height * pr);
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      rt.depthTexture?.dispose();
      rt.depthTexture = new THREE.DepthTexture(tw, th, THREE.UnsignedIntType);
    }
    this.godRays.uniforms.tDepth.value = this.composer.renderTarget2.depthTexture;
    this.godRays.setSize(tw, th);
    this.aspect = width / Math.max(1, height);
    this.godRays.uniforms.uAspect.value = this.aspect;
    this.reset();
  }

  render(dt: number) {
    if (!this.enabled) {
      this.renderer.render(this.scene, this.camera);
      this.reset();
      return;
    }
    this.camera.updateMatrixWorld();
    this.currVP.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    if (!this.initialized) {
      this.prevVP.copy(this.currVP);
      this.initialized = true;
    }
    this.invVP.copy(this.currVP).invert();
    this.blur.uniforms.uPrevViewProj.value.copy(this.prevVP);
    this.blur.uniforms.uInvCurrViewProj.value.copy(this.invVP);
    this.composer.render(dt);
    this.prevVP.copy(this.currVP);
  }

  dispose() {
    this.godRays.dispose();
    this.blur.dispose();
    this.composer.renderTarget1.depthTexture?.dispose();
    this.composer.renderTarget2.depthTexture?.dispose();
    this.composer.dispose();
  }
}
