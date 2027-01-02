import * as THREE from "three";
import { GROUND_TEXTURES } from "./groundTexturesData";

const loader = new THREE.TextureLoader();

function map(key: string, srgb = false) {
  const texture = loader.load(`data:image/jpeg;base64,${GROUND_TEXTURES[key]}`);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function materialMaps(prefix: "soil" | "grass") {
  const cap = prefix === "soil" ? "soil" : "grass";
  return {
    map: map(`${cap}Diffuse`, true),
    normalMap: map(`${cap}Normal`),
    // Poly Haven ARM: red=AO, green=roughness, blue=metalness.
    arm: map(`${cap}Arm`),
  };
}

export const SOIL = materialMaps("soil");
export const GRASS = materialMaps("grass");
