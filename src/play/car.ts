import * as THREE from "three";
import { collide, inWater, groundAt } from "./world";
import { part } from "./instancer";

const BODY = new THREE.BoxGeometry(1.8, 0.6, 4.4);
const CABIN = new THREE.BoxGeometry(1.65, 0.6, 2.2);
const ROOF = new THREE.BoxGeometry(1.7, 0.08, 1.8);
const WHEEL = new THREE.CylinderGeometry(0.38, 0.38, 0.3, 14).rotateZ(Math.PI / 2);

/** Arcade car: 4.4 x 1.8 m, forward = +Z rotated by heading. */
export class Car {
  root = new THREE.Group();
  speed = 0;
  private wheels: THREE.Mesh[] = [];
  constructor(public x: number, public z: number, public heading: number, color: number) {
    const add = (geo: THREE.BufferGeometry, c: number, px: number, py: number, pz: number) => {
      const m = part(geo, c);
      m.position.set(px, py, pz);
      this.root.add(m);
      return m;
    };
    add(BODY, color, 0, 0.75, 0);
    add(CABIN, 0x22323a, 0, 1.33, -0.25);
    add(ROOF, color, 0, 1.67, -0.3);
    for (const sx of [-0.9, 0.9]) for (const sz of [-1.4, 1.4]) this.wheels.push(add(WHEEL, 0x1c1b19, sx, 0.38, sz));
    this.place();
  }

  drive(dt: number, throttle: number, steer: number) {
    const accel = throttle > 0 ? (this.speed < 0 ? 18 : 8) : throttle < 0 ? (this.speed > 0 ? 18 : 5) : 0;
    this.speed += throttle * accel * dt;
    this.speed *= Math.exp(-(throttle ? 0.15 : 0.7) * dt);
    this.speed = Math.max(-8, Math.min(33, this.speed));
    const grip = Math.min(1, Math.abs(this.speed) / 6) * (1 - Math.min(0.6, Math.abs(this.speed) / 55));
    this.heading -= steer * grip * 1.9 * Math.sign(this.speed) * dt;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const nx = this.x + fx * this.speed * dt, nz = this.z + fz * this.speed * dt;
    // two circles cover the body: nose and tail
    let px = 0, pz = 0, hit = false;
    for (const off of [1.3, -1.3]) {
      const p = { x: nx + fx * off, z: nz + fz * off };
      const ox = p.x, oz = p.z;
      hit = collide(p, 0.95) || hit;
      px += p.x - ox;
      pz += p.z - oz;
    }
    if (inWater(nx, nz)) this.speed *= -0.3;
    else { this.x = nx + px; this.z = nz + pz; }
    if (hit) this.speed *= Math.exp(-5 * dt);
    for (const w of this.wheels) w.rotateX((this.speed * dt) / 0.38);
    this.place();
  }

  /** Used by traffic: move to a point on the road. */
  follow(x: number, z: number, speed: number, dt: number) {
    this.x = x;
    this.z = z;
    for (const w of this.wheels) w.rotateX((speed * dt) / 0.38);
    this.place();
  }

  private place() {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const y = groundAt(this.x, this.z);
    const front = groundAt(this.x + fx * 1.4, this.z + fz * 1.4), back = groundAt(this.x - fx * 1.4, this.z - fz * 1.4);
    this.root.position.set(this.x, y, this.z);
    this.root.rotation.set(-Math.atan2(front - back, 2.8), this.heading, 0, "YXZ");
  }
}
