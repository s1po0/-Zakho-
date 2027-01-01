import * as THREE from "three";
import { META } from "../data/zakho";
import { Car } from "./car";
import { World, groundAt, nearestRoad, collide, inWater, insideBuilding } from "./world";

export interface Input { x: number; y: number; run: boolean }

export function makePerson(shirt: number) {
  const root = new THREE.Group();
  const mat = (c: number) => new THREE.MeshLambertMaterial({ color: c });
  const part = (w: number, h: number, d: number, c: number, x: number, y: number, drop = 0) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(0, -drop, 0);
    const m = new THREE.Mesh(geo, mat(c));
    m.position.set(x, y, 0);
    m.castShadow = true;
    root.add(m);
    return m;
  };
  const legs = [part(0.18, 0.85, 0.2, 0x3a3a40, -0.12, 0.85, 0.42), part(0.18, 0.85, 0.2, 0x3a3a40, 0.12, 0.85, 0.42)];
  part(0.48, 0.65, 0.26, shirt, 0, 1.18);
  const arms = [part(0.12, 0.65, 0.14, shirt, -0.31, 1.47, 0.3), part(0.12, 0.65, 0.14, shirt, 0.31, 1.47, 0.3)];
  part(0.26, 0.28, 0.26, 0xc98e63, 0, 1.66);
  part(0.28, 0.08, 0.28, 0x221c18, 0, 1.82);
  const walk = (phase: number, amp: number) => {
    const a = Math.sin(phase) * amp;
    legs[0].rotation.x = a; legs[1].rotation.x = -a;
    arms[0].rotation.x = -a; arms[1].rotation.x = a;
  };
  return { root, walk };
}

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  world: World;
  input: Input = { x: 0, y: 0, run: false };
  pos = { x: 0, z: 0 };
  heading = 0;
  yaw = 0;
  pitch = 0.28;
  fps = 60;
  cars: Car[] = [];
  driving: Car | null = null;
  private player = makePerson(0x2f7d7a);
  private sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
  private phase = 0;
  private y = 0;
  private vy = 0;
  private raf = 0;
  private last = performance.now();

  constructor(private el: HTMLElement, private onFrame: () => void) {
    const mobile = window.matchMedia("(pointer: coarse)").matches;
    this.renderer = new THREE.WebGLRenderer({ antialias: !mobile, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.25 : 2));
    this.renderer.setSize(el.clientWidth, el.clientHeight);
    this.renderer.shadowMap.enabled = !mobile;
    el.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(60, el.clientWidth / el.clientHeight, 0.3, 1600);
    const radius = mobile ? 2 : 3;
    this.scene.background = new THREE.Color("#a9cbe0");
    this.scene.fog = new THREE.Fog("#a9cbe0", radius * 150, radius * 260);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 400 });
    this.scene.add(new THREE.HemisphereLight(0xdce9f0, 0x7a6a50, 1.5), this.sun, this.sun.target);

    this.world = new World(radius);
    const sx = META.delal.x, sz = -META.delal.y + 80;
    const road = nearestRoad(sx, sz);
    this.pos = road ? { x: road.x, z: road.z } : { x: sx, z: sz };
    this.yaw = this.heading = road?.ang ?? 0;
    this.world.update(this.pos.x, this.pos.z, 9);
    this.y = groundAt(this.pos.x, this.pos.z);
    this.scene.add(this.world.group, this.player.root);
    const colors = [0xe8b53a, 0x9c3f30, 0x3f6f8f, 0xe8e4da, 0x2f2f33, 0x7a8f5a];
    colors.forEach((c, i) => {
      const r = nearestRoad(this.pos.x + Math.sin(this.heading) * (10 + i * 14), this.pos.z + Math.cos(this.heading) * (10 + i * 14));
      if (!r) return;
      const car = new Car(r.x, r.z, r.ang, c);
      this.cars.push(car);
      this.scene.add(car.root);
    });
    this.raf = requestAnimationFrame(this.frame);
  }

  /** The car close enough to enter, if any. */
  nearCar() {
    return this.cars.find((c) => Math.hypot(c.x - this.pos.x, c.z - this.pos.z) < 3.5) ?? null;
  }
  toggleCar() {
    const c = this.driving;
    if (c) {
      if (Math.abs(c.speed) > 3) return;
      const side = { x: c.x + Math.cos(c.heading) * 1.8, z: c.z - Math.sin(c.heading) * 1.8 };
      collide(side, 0.35);
      this.pos = side;
      this.y = groundAt(side.x, side.z);
      c.speed = 0;
      this.driving = null;
    } else this.driving = this.nearCar();
    this.player.root.visible = !this.driving;
  }

  resize() {
    this.camera.aspect = this.el.clientWidth / this.el.clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.el.clientWidth, this.el.clientHeight);
  }
  look(dx: number, dy: number) {
    this.yaw -= dx * 0.005;
    this.pitch = Math.max(0.05, Math.min(1.1, this.pitch + dy * 0.004));
  }
  jump() {
    if (this.vy === 0) this.vy = 4.5;
  }

  private frame = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.05;
    const { x: ix, y: iy, run } = this.input;
    const len = Math.min(1, Math.hypot(ix, iy));
    const car = this.driving;
    if (car) {
      car.drive(dt, iy, ix);
      this.pos = { x: car.x, z: car.z };
      this.y = groundAt(car.x, car.z);
      this.vy = 0;
      // camera swings back behind the car once it is moving
      if (Math.abs(car.speed) > 2) this.yaw += Math.atan2(Math.sin(car.heading - this.yaw), Math.cos(car.heading - this.yaw)) * Math.min(1, dt * 2.5);
    } else if (len > 0.05) {
      // forward is (sin yaw, cos yaw); right is (-cos yaw, sin yaw)
      const target = this.yaw + Math.atan2(-ix, iy);
      this.heading += Math.atan2(Math.sin(target - this.heading), Math.cos(target - this.heading)) * Math.min(1, dt * 12);
      const speed = (run ? 6 : 2.2) * len;
      const next = { x: this.pos.x + Math.sin(this.heading) * speed * dt, z: this.pos.z + Math.cos(this.heading) * speed * dt };
      collide(next, 0.35);
      if (!inWater(next.x, next.z)) this.pos = next;
      this.phase += dt * speed * 2.6;
    }
    this.player.walk(this.phase, len > 0.05 ? (run ? 0.9 : 0.5) : 0);
    const ground = groundAt(this.pos.x, this.pos.z);
    this.vy -= 12 * dt;
    this.y += this.vy * dt;
    if (this.y <= ground) { this.y = ground; this.vy = 0; }
    this.player.root.position.set(this.pos.x, this.y, this.pos.z);
    this.player.root.rotation.y = this.heading;
    this.updateCamera(car ? 9 : 5.5, car ? 2.4 : 1.6);
    this.world.update(this.pos.x, this.pos.z);
    this.sun.position.set(this.pos.x - 80, this.y + 140, this.pos.z + 60);
    this.sun.target.position.set(this.pos.x, this.y, this.pos.z);
    this.renderer.render(this.scene, this.camera);
    this.onFrame();
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Third-person camera that pulls in before it enters a building. */
  private updateCamera(dist: number, height: number) {
    const tx = this.pos.x, ty = this.y + height, tz = this.pos.z;
    let x = tx, y = ty, z = tz;
    for (let d = 0.5; d <= dist; d += 0.25) {
      const nx = tx - Math.sin(this.yaw) * Math.cos(this.pitch) * d;
      const ny = ty + Math.sin(this.pitch) * d;
      const nz = tz - Math.cos(this.yaw) * Math.cos(this.pitch) * d;
      if (insideBuilding(nx, ny, nz)) break;
      x = nx; y = ny; z = nz;
    }
    this.camera.position.set(x, Math.max(y, groundAt(x, z) + 0.4), z);
    this.camera.lookAt(tx, ty, tz);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
