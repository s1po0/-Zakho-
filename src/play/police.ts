/**
 * Police pursuit. Each unit aims where the player will be (position + velocity x time to get
 * there). With a clear line it steers straight at that point; otherwise it takes the shortest
 * way along the streets (a distance field flooded out from the player once a second).
 */
import * as THREE from "three";
import { advance, place, spawn, type Agent } from "./life";
import { insideBuilding, groundAt, nearestSeg, roadsAround } from "./world";
import { Car } from "./car";
import type { Instancer } from "./instancer";

type Unit = { car: Car; road: Agent | null; light: THREE.Mesh; stuck: number; back: number; cut: number };
type Point = { x: number; z: number };

const SIGHT = 45, TOP = 24, LOSE = 170;
const node = (x: number, z: number) => Math.round(x) + "," + Math.round(z);
const lightGeo = new THREE.BoxGeometry(1.1, 0.16, 0.35);
const red = new THREE.MeshBasicMaterial({ color: "#ff2b2b" }), blue = new THREE.MeshBasicMaterial({ color: "#2b6bff" });

function clear(a: Point, b: Point) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2);
  for (let i = 1; i < n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n, z = a.z + ((b.z - a.z) * i) / n;
    if (insideBuilding(x, groundAt(x, z) + 1, z)) return false;
  }
  return true;
}

export class Police {
  units: Unit[] = [];
  level = 0;
  message = "";
  private lost = 0;
  private field = new Map<string, number>();
  private stale = 0;
  private held = 0;
  private msg = 0;
  private time = 0;
  private last: Point | null = null;
  private vel = { x: 0, z: 0 };

  constructor(private scene: THREE.Scene, private actors: Instancer, private onBust: () => void) {}

  /** A crime: start (or escalate to) a chase. */
  alarm(level = 1) {
    this.level = Math.min(2, Math.max(this.level, level));
    this.lost = 0;
    this.say("🚨 پۆلیس بەدواتەوەیە!");
  }

  private say(text: string) {
    this.message = text;
    this.msg = 3;
  }

  private stop(text: string) {
    this.level = 0;
    this.held = this.lost = 0;
    this.say(text);
  }

  update(dt: number, player: Point) {
    this.time += dt;
    if ((this.msg -= dt) <= 0) this.message = "";
    if (this.last && dt > 0) {
      const vx = (player.x - this.last.x) / dt, vz = (player.z - this.last.z) / dt;
      const jump = Math.hypot(vx, vz) > 60; // fast travel, not motion
      this.vel.x += ((jump ? 0 : vx) - this.vel.x) * Math.min(1, dt * 5);
      this.vel.z += ((jump ? 0 : vz) - this.vel.z) * Math.min(1, dt * 5);
    }
    this.last = { x: player.x, z: player.z };

    if (this.level && (this.stale -= dt) <= 0) { this.stale = 1; this.flood(player); }
    while (this.units.length < this.level) if (!this.add(player)) break;

    let nearest = Infinity;
    for (const u of this.units) {
      const c = u.car;
      u.light.visible = c.root.visible = this.level > 0;
      if (!this.level) continue;
      let dist = Math.hypot(player.x - c.x, player.z - c.z);
      if (dist > 220 || u.cut > 2) {
        u.cut = 0; this.respawn(u, player); dist = Math.hypot(player.x - c.x, player.z - c.z); }
      nearest = Math.min(nearest, dist);
      // pursuit: lead the target by the time needed to reach it
      const t = Math.min(2.5, dist / TOP);
      const aim = { x: player.x + this.vel.x * t, z: player.z + this.vel.z * t };
      if (dist < SIGHT && clear(c, player)) this.steer(u, dt, clear(c, aim) ? aim : player, dist);
      else this.cruise(u, dt, player);
      // solid against the player
      if (dist < 2.8 && dist > 0.01) { c.x -= ((player.x - c.x) / dist) * (2.8 - dist); c.z -= ((player.z - c.z) / dist) * (2.8 - dist); c.follow(c.x, c.z, 0, 0); }
      u.light.position.set(c.x, c.root.position.y + 1.8, c.z);
      u.light.rotation.y = c.heading;
      u.light.material = Math.floor(this.time * 5) % 2 ? red : blue;
    }
    if (!this.level) return;
    this.held = nearest < 5 && Math.hypot(this.vel.x, this.vel.z) < 2.5 ? this.held + dt : 0;
    this.lost = nearest > LOSE ? this.lost + dt : 0;
    if (this.held > 2.5) { this.onBust(); this.stop("👮 گیرایت! سزا: 2000 دینار"); }
    else if (this.lost > 8) this.stop("✅ لە پۆلیس ڕزگارت بوو");
  }

  private steer(u: Unit, dt: number, aim: Point, dist: number) {
    const c = u.car;
    u.road = null;
    u.cut = 0;
    const want = Math.atan2(aim.x - c.x, aim.z - c.z);
    const turn = Math.atan2(Math.sin(want - c.heading), Math.cos(want - c.heading));
    // reverse out when wedged against a wall
    u.stuck = Math.abs(c.speed) < 1 && dist > 6 ? u.stuck + dt : 0;
    if (u.stuck > 1.2) { u.stuck = 0; u.back = 1; }
    u.back -= dt;
    const cruise = Math.min(TOP, Math.max(0, (dist - 3.5) * 1.6)) * (Math.abs(turn) > 0.9 ? 0.4 : 1);
    const throttle = u.back > 0 ? -1 : c.speed < cruise ? 1 : c.speed > cruise + 2 ? -1 : 0;
    // car.drive: positive steer turns towards decreasing heading, mirrored in reverse
    c.drive(dt, throttle, Math.max(-1, Math.min(1, -turn * 2)));
  }

  private cruise(u: Unit, dt: number, player: Point) {
    const c = u.car;
    if (!u.road) { this.snap(u); if (!u.road) return; }
    c.speed += Math.max(-14 * dt, Math.min(8 * dt, TOP * 0.8 - c.speed));
    // a unit on a street with no way to the player gets redeployed
    const s = u.road!.seg;
    u.cut = this.field.has(node(s.ax, s.az)) || this.field.has(node(s.bx, s.bz)) ? 0 : u.cut + dt;
    advance(u.road!, c.speed * dt, (x, z) => this.field.get(node(x, z)) ?? 1e5 + Math.hypot(x - player.x, z - player.z));
    const p = place(u.road!, u.road!.seg.w / 6), k = Math.min(1, dt * 8);
    c.heading += Math.atan2(Math.sin(p.h - c.heading), Math.cos(p.h - c.heading)) * k;
    c.follow(c.x + (p.x - c.x) * k, c.z + (p.z - c.z) * k, c.speed, dt);
  }

  /** A spawn point that has a street route to the player, if one turns up. */
  private deploy(player: Point, min: number) {
    let a: Agent | null = null;
    for (let i = 0; i < 10; i++) {
      a = spawn(player.x, player.z, min, 5) ?? a;
      if (a && this.field.has(node(a.seg.ax, a.seg.az))) break;
    }
    return a;
  }

  /** Street distance from every junction within reach to the player. */
  private flood(player: Point) {
    this.field.clear();
    const start = nearestSeg(player.x, player.z);
    if (!start) return;
    const queue: Point[] = [];
    const visit = (x: number, z: number, d: number) => {
      const k = node(x, z);
      if (d < (this.field.get(k) ?? 600) && Math.hypot(x - player.x, z - player.z) < 300) { this.field.set(k, d); queue.push({ x, z }); }
    };
    visit(start.seg.ax, start.seg.az, 0);
    visit(start.seg.bx, start.seg.bz, 0);
    for (let i = 0; i < queue.length && i < 6000; i++) {
      const p = queue[i], d = this.field.get(node(p.x, p.z))!;
      for (const s of roadsAround(p.x, p.z)) {
        const l = Math.hypot(s.bx - s.ax, s.bz - s.az);
        if (Math.hypot(s.ax - p.x, s.az - p.z) < 1.5) visit(s.bx, s.bz, d + l);
        else if (Math.hypot(s.bx - p.x, s.bz - p.z) < 1.5) visit(s.ax, s.az, d + l);
      }
    }
  }

  /** Back onto the nearest street, heading the way the car already points. */
  private snap(u: Unit) {
    const r = spawn.nearest(u.car.x, u.car.z, u.car.heading);
    if (r) u.road = r;
  }

  private respawn(u: Unit, player: Point) {
    const a = this.deploy(player, 70);
    if (!a) return;
    const p = place(a, a.seg.w / 6);
    u.road = a;
    u.car.heading = p.h;
    u.car.follow(p.x, p.z, 0, 0);
  }

  private add(player: Point) {
    const a = this.deploy(player, 60);
    if (!a) return false;
    const p = place(a, a.seg.w / 6);
    const car = new Car(p.x, p.z, p.h, 0xf4f4f4);
    const light = new THREE.Mesh(lightGeo, red);
    this.actors.add(car.root);
    this.scene.add(light);
    this.units.push({ car, road: a, light, stuck: 0, back: 0, cut: 0 });
    return true;
  }
}
