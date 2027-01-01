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
    this.composer.addPass(new RenderPass(scene, camera));
    this.blur = new MotionBlurPass();
    this.composer.addPass(this.blur);
    this.composer.addPass(new OutputPass());
  }

  setEnabled(on: boolean) {
    this.enabled = on;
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
    this.blur.dispose();
    this.composer.renderTarget1.depthTexture?.dispose();
    this.composer.renderTarget2.depthTexture?.dispose();
    this.composer.dispose();
  }
}
