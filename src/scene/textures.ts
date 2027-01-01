/** Small procedural textures generated at runtime (no external image assets). */
import * as THREE from "three";

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  return [c, ctx];
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Soft, tileable water streaks. Returns a colour map and a bump map. */
export function makeWaterTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const rnd = mulberry32(11);
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = "#eef3f3";
  ctx.fillRect(0, 0, 256, 256);
  const blob = (x: number, y: number, rx: number, ry: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(((x % 256) + 256) % 256, ((y % 256) + 256) % 256, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(((x % 256) + 256) % 256, ((y % 256) + 256) % 256 - 256, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  for (let i = 0; i < 240; i++) {
    const x = rnd() * 256, y = rnd() * 256;
    const rx = 18 + rnd() * 80, ry = 0.8 + rnd() * 2.4;
    blob(x, y, rx, ry, rnd() > 0.45 ? "rgba(255,255,255,0.55)" : "rgba(118,152,156,0.32)");
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const [c2, ctx2] = canvas(256, 256);
  ctx2.fillStyle = "#808080";
  ctx2.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 300; i++) {
    const x = rnd() * 256, y = rnd() * 256, rx = 10 + rnd() * 60, ry = 1 + rnd() * 4;
    ctx2.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.30)" : "rgba(0,0,0,0.30)";
    ctx2.beginPath();
    ctx2.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx2.fill();
  }
  const bump = new THREE.CanvasTexture(c2);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = 4;
  return { map, bump };
}

/** Drifting cloud shadows: soft black blobs on transparent. */
export function makeCloudShadowTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(5);
  const [c, ctx] = canvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const blobs = 22;
  for (let i = 0; i < blobs; i++) {
    const x = rnd() * 512, y = rnd() * 512;
    const r = 50 + rnd() * 120;
    for (let ox = -512; ox <= 512; ox += 512) {
      for (let oy = -512; oy <= 512; oy += 512) {
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, "rgba(0,0,0,0.55)");
        g.addColorStop(0.55, "rgba(0,0,0,0.26)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, r * (0.7 + rnd() * 0.6), r * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Soft radial glow sprite for lamps. */
export function makeGlowTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,214,150,0.95)");
  g.addColorStop(0.35, "rgba(255,186,110,0.45)");
  g.addColorStop(1, "rgba(255,170,90,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
