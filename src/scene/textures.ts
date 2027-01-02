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

// ------------------------------------------------------------------ realism pack (step 1)
// Runtime-generated material atlas so buildings/roads read as real surfaces
// while staying at one draw call each. Layout (1024x1536, flipY=false):
//   v [0.0000,0.3333) facade row A (4 bays of 256x512)
//   v [0.3333,0.6667) facade row B (4 bays)
//   v [0.6667,1.0   ) roof sheet (1024x512)

interface FacadeStyle {
  wall: string;
  joints: boolean;
  frame: string;
  glass: string;
}

const FACADE_STYLES: FacadeStyle[] = [
  { wall: "#e6d9bd", joints: true, frame: "#f4efe2", glass: "#202c38" }, // Zakho limestone
  { wall: "#efe6d2", joints: false, frame: "#e8e0d0", glass: "#1e2831" }, // cream plaster
  { wall: "#d9b98a", joints: true, frame: "#efe4cf", glass: "#25313c" }, // ochre render
  { wall: "#c9c0b0", joints: false, frame: "#ded8ca", glass: "#222e3a" }, // warm concrete
  { wall: "#d8b39a", joints: false, frame: "#f0e8d8", glass: "#1f2a35" }, // rosy plaster
  { wall: "#e8d9a8", joints: true, frame: "#e9dfc8", glass: "#26313d" }, // pale yellow
  { wall: "#b8b2a4", joints: true, frame: "#cfc9bb", glass: "#242f3a" }, // stone grey
  { wall: "#f0ece0", joints: false, frame: "#d9d2c2", glass: "#1d2731" }, // whitewash
];

function speckle(ctx: CanvasRenderingContext2D, rnd: () => number, x0: number, y0: number, w: number, h: number, n: number, dark = 0.10, light = 0.10) {
  for (let i = 0; i < n; i++) {
    const x = x0 + rnd() * w;
    const y = y0 + rnd() * h;
    ctx.fillStyle = rnd() > 0.5 ? `rgba(0,0,0,${dark * rnd()})` : `rgba(255,255,255,${light * rnd()})`;
    ctx.fillRect(x, y, 1 + rnd() * 1.6, 1 + rnd() * 1.6);
  }
}

function drawFacadeBay(ctx: CanvasRenderingContext2D, emi: CanvasRenderingContext2D | null, st: FacadeStyle, x0: number, y0: number, seed: number) {
  const rnd = mulberry32(seed);
  const W = 256, H = 512;
  // wall
  ctx.fillStyle = st.wall;
  ctx.fillRect(x0, y0, W, H);
  speckle(ctx, rnd, x0, y0, W, H, 620, 0.09, 0.09);
  if (st.joints) {
    ctx.strokeStyle = "rgba(0,0,0,0.10)";
    ctx.lineWidth = 1.4;
    for (let y = 54; y < H; y += 58) {
      ctx.beginPath();
      ctx.moveTo(x0, y0 + y);
      ctx.lineTo(x0 + W, y0 + y);
      ctx.stroke();
      for (let k = 0; k < 3; k++) {
        const vx = x0 + 30 + rnd() * (W - 60);
        ctx.beginPath();
        ctx.moveTo(vx, y0 + y);
        ctx.lineTo(vx, y0 + y + 58);
        ctx.stroke();
      }
    }
  }
  // floor ledge at the top of the bay
  ctx.fillStyle = "rgba(0,0,0,0.13)";
  ctx.fillRect(x0, y0, W, 9);
  ctx.fillStyle = "rgba(255,255,255,0.20)";
  ctx.fillRect(x0, y0 + 9, W, 3);

  // window: stone frame -> white frame -> two-pane glass
  const wx = x0 + 58, wy = y0 + 108, ww = 140, wh = 306;
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(wx - 6, wy - 6, ww + 12, wh + 16); // recess shadow
  ctx.fillStyle = st.frame;
  ctx.fillRect(wx, wy, ww, wh);
  ctx.fillStyle = "#fbf7ee";
  ctx.fillRect(wx + 9, wy + 9, ww - 18, wh - 18);
  // glass with a soft vertical gradient + sky streak
  const g = ctx.createLinearGradient(0, wy + 12, 0, wy + wh - 12);
  g.addColorStop(0, st.glass);
  g.addColorStop(0.5, "#2c3d4d");
  g.addColorStop(1, st.glass);
  ctx.fillStyle = g;
  ctx.fillRect(wx + 12, wy + 12, ww - 24, wh - 24);
  ctx.fillStyle = "rgba(190,215,235,0.16)";
  ctx.beginPath();
  ctx.moveTo(wx + 16, wy + wh * 0.55);
  ctx.lineTo(wx + ww * 0.6, wy + 16);
  ctx.lineTo(wx + ww * 0.82, wy + 16);
  ctx.lineTo(wx + 42, wy + wh * 0.55);
  ctx.closePath();
  ctx.fill();
  // pane divider
  ctx.fillStyle = "#fbf7ee";
  ctx.fillRect(wx + 12, wy + wh * 0.46, ww - 24, 5);
  // sill
  ctx.fillStyle = "rgba(255,255,255,0.26)";
  ctx.fillRect(wx - 8, wy + wh + 6, ww + 16, 10);

  if (emi) {
    // emissive mask: warm light only through the glass
    emi.fillStyle = "#000";
    emi.fillRect(x0, y0, W, H);
    const eg = emi.createLinearGradient(0, wy + 12, 0, wy + wh - 12);
    eg.addColorStop(0, "#7a5618");
    eg.addColorStop(0.5, "#e8b45e");
    eg.addColorStop(1, "#8a611f");
    emi.fillStyle = eg;
    emi.fillRect(wx + 12, wy + 12, ww - 24, wh - 24);
    emi.fillStyle = "#000";
    emi.fillRect(wx + 12, wy + wh * 0.46, ww - 24, 5);
  }
}

function drawRoofSheet(ctx: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number, seed: number) {
  const rnd = mulberry32(seed);
  ctx.fillStyle = "#8e8676";
  ctx.fillRect(x0, y0, w, h);
  speckle(ctx, rnd, x0, y0, w, h, 2600, 0.16, 0.13);
  for (let i = 0; i < 26; i++) {
    const bx = x0 + rnd() * w, by = y0 + rnd() * h, r = 14 + rnd() * 60;
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, r);
    g.addColorStop(0, `rgba(58,54,46,${0.10 + rnd() * 0.12})`);
    g.addColorStop(1, "rgba(58,54,46,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(bx, by, r, r * 0.7, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // water tanks / vents — the Zakho roofline look
  for (let i = 0; i < 7; i++) {
    const vx = x0 + 40 + rnd() * (w - 110), vy = y0 + 40 + rnd() * (h - 100);
    const vw = 26 + rnd() * 34, vh = 20 + rnd() * 26;
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fillRect(vx + 3, vy + 4, vw, vh);
    ctx.fillStyle = "#6e6a5e";
    ctx.fillRect(vx, vy, vw, vh);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(vx, vy, vw, 4);
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.strokeRect(vx, vy, vw, vh);
  }
}

/** Facade + roof atlas and its night-window emissive mask. */
export function makeFacadeAtlas(): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const [c, ctx] = canvas(1024, 1536);
  const [ce, emi] = canvas(1024, 1536);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 1024, 1536);
  emi.fillStyle = "#000";
  emi.fillRect(0, 0, 1024, 1536);
  for (let i = 0; i < 8; i++) {
    const col = i % 4, row = Math.floor(i / 4);
    drawFacadeBay(ctx, emi, FACADE_STYLES[i], col * 256, row * 512, 7000 + i * 131);
  }
  drawRoofSheet(ctx, 0, 1024, 1024, 512, 4242);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;

  const emissive = new THREE.CanvasTexture(ce);
  emissive.wrapS = emissive.wrapT = THREE.RepeatWrapping;
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.flipY = false;
  emissive.anisotropy = 4;
  return { map, emissive };
}

/** Tileable asphalt with aggregate and cracks. */
export function makeAsphaltTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(777);
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = "#35342f";
  ctx.fillRect(0, 0, 256, 256);
  speckle(ctx, rnd, 0, 0, 256, 256, 1500, 0.16, 0.10);
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = `rgba(190,185,170,${0.05 + rnd() * 0.10})`;
    ctx.beginPath();
    ctx.ellipse(rnd() * 256, rnd() * 256, 0.8 + rnd() * 1.8, 0.8 + rnd() * 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = "rgba(12,12,10,0.55)";
  for (let i = 0; i < 5; i++) {
    let x = rnd() * 256, y = rnd() * 256;
    ctx.lineWidth = 0.8 + rnd();
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (rnd() - 0.5) * 60;
      y += (rnd() - 0.5) * 60;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Neutral detail noise multiplied over land-use vertex colours. */
export function makeGroundDetailTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(313);
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = "#8f8f88";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 46; i++) {
    const x = rnd() * 256, y = rnd() * 256, r = 12 + rnd() * 42;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.05 + rnd() * 0.06;
    g.addColorStop(0, rnd() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(20,24,14,${a})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.6 + rnd() * 0.5), rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, rnd, 0, 0, 256, 256, 900, 0.10, 0.10);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
