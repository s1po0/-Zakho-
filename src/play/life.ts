/** Pedestrians and traffic that follow the real street segments around the player. */
import { nearestSeg, roadsAround, groundAt, type Seg } from "./world";
import { Car } from "./car";
import { makePerson } from "./people";
import type { Instancer } from "./instancer";

export interface Agent { seg: Seg; t: number; dir: 1 | -1 }
type Walker = Agent & { rig: ReturnType<typeof makePerson>; speed: number; phase: number; flee: number; x: number; z: number };
type Driver = Agent & { car: Car; speed: number };

const SHIRTS = [0x9c3f30, 0x3f6f8f, 0xe8e4da, 0x2f2f33, 0x7a8f5a, 0xb9853f, 0x6a4c7a];
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const len = (s: Seg) => Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;

/** Advance along the road, continuing onto a connected segment at each end. */
export function advance(a: Agent, dist: number, cost?: (x: number, z: number) => number) {
  a.t += (dist / len(a.seg)) * a.dir;
  for (let guard = 0; guard < 4 && (a.t > 1 || a.t < 0); guard++) {
    const s = a.seg;
    const ex = a.dir > 0 ? s.bx : s.ax, ez = a.dir > 0 ? s.bz : s.az;
    const next = roadsAround(ex, ez).flatMap((n): { seg: Seg; dir: 1 | -1 }[] => {
      if (Math.hypot(n.ax - s.ax, n.az - s.az) < 0.1 && Math.hypot(n.bx - s.bx, n.bz - s.bz) < 0.1) return [];
      if (Math.hypot(n.ax - ex, n.az - ez) < 1.5) return [{ seg: n, dir: 1 }];
      if (Math.hypot(n.bx - ex, n.bz - ez) < 1.5) return [{ seg: n, dir: -1 }];
      return [];
    });
    if (next.length) {
      // chasers take the branch whose far end is cheapest
      const gap = (o: (typeof next)[number]) => cost!(o.dir > 0 ? o.seg.bx : o.seg.ax, o.dir > 0 ? o.seg.bz : o.seg.az);
      const n = cost ? next.reduce((best, o) => (gap(o) < gap(best) ? o : best)) : pick(next);
      a.seg = n.seg; a.dir = n.dir; a.t = n.dir > 0 ? 0 : 1;
    } else {
      a.dir = a.dir > 0 ? -1 : 1;
      a.t = Math.max(0, Math.min(1, a.t));
    }
  }
}

/** Point beside the road, `side` metres to the traveller's right. */
export function place(a: Agent, side: number) {
  const s = a.seg, h = Math.atan2(s.bx - s.ax, s.bz - s.az) + (a.dir > 0 ? 0 : Math.PI);
  return { x: s.ax + (s.bx - s.ax) * a.t - Math.cos(h) * side, z: s.az + (s.bz - s.az) * a.t + Math.sin(h) * side, h };
}

export function spawn(x: number, z: number, min: number, minWidth = 0): Agent | null {
  for (let i = 0; i < 12; i++) {
    const ang = Math.random() * Math.PI * 2, r = min + Math.random() * 110;
    const segs = roadsAround(x + Math.cos(ang) * r, z + Math.sin(ang) * r).filter((s) => s.w >= minWidth);
    if (!segs.length) continue;
    const seg = pick(segs);
    const d = Math.hypot(seg.ax - x, seg.az - z);
    if (d >= min && d < 160) return { seg, t: Math.random(), dir: Math.random() < 0.5 ? 1 : -1 };
  }
  return null;
}

/** The closest street to a point, as an agent heading roughly the same way. */
spawn.nearest = (x: number, z: number, heading: number): Agent | null => {
  const found = nearestSeg(x, z);
  if (!found) return null;
  const { seg, t } = found;
  return { seg, t, dir: Math.cos(Math.atan2(seg.bx - seg.ax, seg.bz - seg.az) - heading) >= 0 ? 1 : -1 };
};

export class Life {
  walkers: Walker[] = [];
  drivers: Driver[] = [];
  constructor(private actors: Instancer, private people = 40, private traffic = 12) {}

  update(dt: number, px: number, pz: number, playerCar: Car | null) {
    if (this.walkers.length < this.people) {
      const a = spawn(px, pz, 8);
      if (a) {
        const rig = makePerson(pick(SHIRTS), undefined, false);
        this.actors.add(rig.root);
        this.walkers.push({ ...a, rig, speed: 1 + Math.random() * 0.8, phase: Math.random() * 6, flee: 0, x: 0, z: 0 });
      }
    }
    if (this.drivers.length < this.traffic) {
      const a = spawn(px, pz, 30, 5);
      if (a) {
        const p = place(a, a.seg.w / 4);
        const car = new Car(p.x, p.z, p.h, pick(SHIRTS));
        this.actors.add(car.root);
        this.drivers.push({ ...a, car, speed: 0 });
      }
    }
    for (const w of this.walkers) {
      if (playerCar && Math.abs(playerCar.speed) > 3 && Math.hypot(w.x - playerCar.x, w.z - playerCar.z) < 5) w.flee = 2;
      w.flee = Math.max(0, w.flee - dt);
      const speed = w.flee ? 4.5 : w.speed;
      advance(w, speed * dt);
      const p = place(w, w.seg.w / 2 + (w.flee ? 2.5 : 0.7));
      w.x = p.x; w.z = p.z; w.phase += dt * speed * 2.6;
      // skinned people cost a draw call each: only the nearby ones are shown
      w.rig.root.visible = Math.hypot(p.x - px, p.z - pz) < 70;
      if (w.rig.root.visible) w.rig.walk(w.phase, w.flee ? 0.9 : 0.5);
      w.rig.root.position.set(p.x, groundAt(p.x, p.z), p.z);
      w.rig.root.rotation.y = p.h;
      if (Math.hypot(p.x - px, p.z - pz) > 180) { const a = spawn(px, pz, 60); if (a) Object.assign(w, a); }
    }
    for (const d of this.drivers) {
      const c = d.car, fx = Math.sin(c.heading), fz = Math.cos(c.heading);
      // brake for the player (or the player's car) just ahead
      const ahead = (px - c.x) * fx + (pz - c.z) * fz, beside = Math.abs((px - c.x) * fz - (pz - c.z) * fx);
      const target = ahead > 0 && ahead < 10 && beside < 2.2 ? 0 : d.seg.w >= 8 ? 11 : 6;
      d.speed += Math.max(-14 * dt, Math.min(4 * dt, target - d.speed));
      advance(d, d.speed * dt);
      const p = place(d, d.seg.w / 4);
      const k = Math.min(1, dt * 8);
      c.heading += Math.atan2(Math.sin(p.h - c.heading), Math.cos(p.h - c.heading)) * k;
      c.follow(c.x + (p.x - c.x) * k, c.z + (p.z - c.z) * k, d.speed, dt);
      if (playerCar) {
        const dx = playerCar.x - c.x, dz = playerCar.z - c.z, dist = Math.hypot(dx, dz);
        if (dist < 2.6 && dist > 0.01) {
          playerCar.x += (dx / dist) * (2.6 - dist);
          playerCar.z += (dz / dist) * (2.6 - dist);
          playerCar.speed *= 0.6;
        }
      }
      if (Math.hypot(c.x - px, c.z - pz) > 200) {
        const a = spawn(px, pz, 80, 5);
        if (a) { Object.assign(d, a); const q = place(d, d.seg.w / 4); c.x = q.x; c.z = q.z; c.heading = q.h; }
      }
    }
  }
}
