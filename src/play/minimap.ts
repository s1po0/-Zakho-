import { roadsAround } from "./world";
import type { Game } from "./game";

const R = 180; // metres from centre to edge

/** Heading-up minimap: streets, cars and the delivery target. */
export function drawMinimap(canvas: HTMLCanvasElement, g: Game) {
  const c = canvas.getContext("2d")!;
  const half = canvas.width / 2, k = half / R;
  const fx = Math.sin(g.yaw), fz = Math.cos(g.yaw);
  const map = (x: number, z: number): [number, number] => {
    const dx = x - g.pos.x, dz = z - g.pos.z;
    return [half + (-dx * fz + dz * fx) * k, half - (dx * fx + dz * fz) * k];
  };
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.save();
  c.beginPath();
  c.arc(half, half, half - 2, 0, Math.PI * 2);
  c.clip();
  c.fillStyle = "#1d2b26dd";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.strokeStyle = "#d7cdbc";
  for (const s of roadsAround(g.pos.x, g.pos.z)) {
    c.lineWidth = Math.max(1, s.w * k);
    c.beginPath();
    c.moveTo(...map(s.ax, s.az));
    c.lineTo(...map(s.bx, s.bz));
    c.stroke();
  }
  const dot = (x: number, y: number, r: number, color: string) => {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  };
  for (const car of g.cars) dot(...map(car.x, car.z), 5, "#e8b53a");
  if (g.police.level) for (const u of g.police.units) dot(...map(u.car.x, u.car.z), 6, "#ff3b3b");
  c.restore();
  // target stays on the rim when it is out of range
  let [tx, ty] = map(g.job.target.x, g.job.target.z);
  const d = Math.hypot(tx - half, ty - half), max = half - 10;
  if (d > max) { tx = half + ((tx - half) * max) / d; ty = half + ((ty - half) * max) / d; }
  dot(tx, ty, 9, "#49d27a");
  c.fillStyle = "#fff";
  c.beginPath();
  c.moveTo(half, half - 11);
  c.lineTo(half + 8, half + 9);
  c.lineTo(half - 8, half + 9);
  c.fill();
}
