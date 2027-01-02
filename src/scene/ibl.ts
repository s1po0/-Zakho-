/**
 * Image-based lighting for Zakho.
 *
 * A small procedural sky (zenith gradient, warm horizon, earth bounce and a
 * soft sun disc) is prefiltered once per mood with PMREMGenerator, giving every
 * PBR surface in the atlas — water, brass, car paint, domes, limestone —
 * realistic ambient reflections instead of flat hemisphere light alone.
 */
import * as THREE from "three";

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunPower;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = h >= 0.0
      ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.65))
      : mix(uHorizon, uGround, pow(clamp(-h, 0.0, 1.0), 0.5));
    float sun = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSunColor * (pow(sun, 420.0) * 6.0 + pow(sun, 18.0) * uSunPower);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export interface EnvironmentSet {
  day: THREE.Texture;
  dusk: THREE.Texture;
  dispose: () => void;
}

export function createZakhoEnvironment(renderer: THREE.WebGLRenderer): EnvironmentSet {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const zenith = new THREE.Color("#5f92b8");
  const horizon = new THREE.Color("#e9d9bd");
  const ground = new THREE.Color("#5a4a38");
  const sunDir = new THREE.Vector3(-58, 80, 48).normalize();
  const sunColor = new THREE.Color("#fff0d8");

  const envScene = new THREE.Scene();
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: zenith },
      uHorizon: { value: horizon },
      uGround: { value: ground },
      uSunDir: { value: sunDir },
      uSunColor: { value: sunColor },
      uSunPower: { value: 0.42 },
    },
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), skyMat);
  envScene.add(dome);

  const day = pmrem.fromScene(envScene, 0.03).texture;
  day.name = "zakho-ibl-day";

  zenith.set("#14213c");
  horizon.set("#c97a54");
  ground.set("#241d1a");
  sunDir.set(-84, 26, 32).normalize();
  sunColor.set("#ff9d5e");
  skyMat.uniforms.uSunPower.value = 0.65;
  const dusk = pmrem.fromScene(envScene, 0.03).texture;
  dusk.name = "zakho-ibl-dusk";

  skyMat.dispose();
  dome.geometry.dispose();
  pmrem.dispose();

  return {
    day,
    dusk,
    dispose: () => {
      day.dispose();
      dusk.dispose();
    },
  };
}

/** Scale reflections by surface glossiness/metalness so matte stone stays natural. */
export function tuneEnvMapIntensity(scene: THREE.Object3D) {
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      const pbr = mat as THREE.MeshStandardMaterial;
      if (!pbr.isMeshStandardMaterial || pbr.userData.iblTuned) continue;
      const metal = pbr.metalness ?? 0;
      const rough = pbr.roughness ?? 1;
      pbr.envMapIntensity = Math.min(1.75, Math.max(0.28, 0.3 + metal * 1.05 + (1 - rough) * 0.45));
      pbr.userData.iblTuned = true;
    }
  });
}
