import * as THREE from "three";
import { META } from "../data/zakho";
import { Car } from "./car";
import { Instancer } from "./instancer";
import { makePerson } from "./people";
import { Life } from "./life";
import { Delivery } from "./mission";
import { Sound } from "./sound";
import { skyEnvironment } from "./sky";
import { Water } from "./water";
import { Police } from "./police";
import { PostEffects } from "./post";
import { BAZAAR, BRIDGE_VIEW } from "./landmarks";
import { World, groundAt, nearestRoad, collide, inWater, insideBuilding, waterLevel } from "./world";

export interface Input { x: number; y: number; run: boolean }

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  world: World;
  input: Input = { x: 0, y: 0, run: false };
  pos = { x: 0, z: 0 };
  heading = 0;
  yaw = 0;
  pitch = 0.2;
  fps = 60;
  cars: Car[] = [];
  life: Life;
  private water!: Water;
  private post!: PostEffects;
  private dt = 1 / 60;
  private actors = new Instancer(this.scene);
  job: Delivery;
  police: Police;
  private siren = 0;
  braking = false;
  private radio = false;
  private beat = 0;
  private note = 0;
  sound = new Sound();
  paused = true;
  /** 0..24, one game day lasts 8 minutes. */
  hour = 10;
  sunDir = new THREE.Vector3(0, 1, 0);
  private day = 1;
  private hemi = new THREE.HemisphereLight(0xdce9f0, 0x7a6a50, 0.6);
  driving: Car | null = null;
  private player = makePerson(0, "boy-with-a-cap");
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
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.environment = skyEnvironment(this.renderer).texture;
    this.scene.add(this.hemi, this.sun, this.sun.target);

    this.water = new Water(mobile ? 0.3 : 0.5);
    this.post = new PostEffects(mobile ? 0 : 4);
    this.world = new World(radius, this.water.material);
    const sx = META.delal.x, sz = -META.delal.y + 80;
    const road = nearestRoad(sx, sz);
    this.pos = road ? { x: road.x, z: road.z } : { x: sx, z: sz };
    this.yaw = this.heading = road?.ang ?? 0;
    this.world.update(this.pos.x, this.pos.z, 9);
    this.y = groundAt(this.pos.x, this.pos.z);
    this.scene.add(this.world.group);
    this.actors.add(this.player.root);
    const colors = [0xe8b53a, 0x9c3f30, 0x3f6f8f, 0xe8e4da, 0x2f2f33, 0x7a8f5a];
    colors.forEach((c, i) => {
      const r = nearestRoad(this.pos.x + Math.sin(this.heading) * (10 + i * 14), this.pos.z + Math.cos(this.heading) * (10 + i * 14));
      if (!r) return;
      const car = new Car(r.x, r.z, r.ang, c);
      this.cars.push(car);
      this.actors.add(car.root);
    });
    this.life = new Life(this.actors, mobile ? 24 : 40, mobile ? 7 : 12);
    this.police = new Police(this.scene, this.actors, () => this.job.fine(2000));
    this.job = new Delivery(this.scene, this.pos.x, this.pos.z);
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Fast travel to a sight, looking at it. */
  goTo(place: "delal" | "bazaar") {
    if (this.driving) return;
    if (place === "delal") {
      const v = BRIDGE_VIEW;
      this.pos = { x: v.x, z: v.z };
      this.yaw = this.heading = Math.atan2(v.lookX - v.x, v.lookZ - v.z);
    } else {
      const r = nearestRoad(BAZAAR.x, BAZAAR.z);
      this.pos = r ? { x: r.x, z: r.z } : { ...BAZAAR };
      this.yaw = this.heading = r?.ang ?? 0;
    }
    this.world.update(this.pos.x, this.pos.z, 25);
    this.y = groundAt(this.pos.x, this.pos.z);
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
  horn() { if (this.driving) this.sound.beep(330, 320, 0.4); }
  toggleRadio() {
    this.radio = !this.radio;
    this.job.say(this.radio ? "📻 ڕادیۆ کرایەوە" : "📻 ڕادیۆ وەستا");
  }
  /** Greet whoever is standing close. */
  talk() {
    if (this.driving || !this.life.walkers.some((w) => Math.hypot(w.x - this.pos.x, w.z - this.pos.z) < 3)) return;
    const lines = ["سڵاو! بەخێربێی بۆ زاخۆ", "پردی دەلال زۆر جوانە، بڕۆ بیبینە", "چۆنی برا؟ کارەکان باشن؟", "کەبابی بازاڕ تاقی بکەوە"];
    this.job.say("💬 " + lines[Math.floor(Math.random() * lines.length)]);
  }
  jump() {
    if (this.vy === 0) { this.vy = 4.5; this.sound.beep(220, 420, 0.12); }
  }

  private frame = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.dt = dt;
    this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.05;
    const { x: ix, y: iy, run } = this.input;
    const len = Math.min(1, Math.hypot(ix, iy));
    if (this.paused) {
      this.sound.drive(null);
      this.updateCamera(3.8, 1.6);
      this.draw();
      this.onFrame();
      this.raf = requestAnimationFrame(this.frame);
      return;
    }
    const car = this.driving;
    this.sound.drive(car ? car.speed : null);
    // wider view with speed
    const fov = 60 + Math.min(18, Math.abs(car?.speed ?? 0) * 0.6);
    if (Math.abs(fov - this.camera.fov) > 0.1) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4);
      this.camera.updateProjectionMatrix();
    }
    if (car) {
      car.drive(dt, iy, ix);
      if (this.braking) car.speed *= Math.exp(-4 * dt);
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
    const paid = this.job.money;
    this.job.update(dt, this.pos.x, this.pos.z);
    if (this.job.money > paid) this.sound.beep(660, 1320, 0.35);
    this.sky(dt);
    this.life.update(dt, this.pos.x, this.pos.z, car);
    // running people over or ramming traffic brings the police
    if (car && Math.abs(car.speed) > 5) {
      const hit = (x: number, z: number, r: number) => Math.hypot(x - car.x, z - car.z) < r;
      if (this.life.walkers.some((w) => hit(w.x, w.z, 1.8))) { if (!this.police.level) this.police.alarm(1); }
      else if (Math.abs(car.speed) > 10 && this.life.drivers.some((d) => hit(d.car.x, d.car.z, 2.8))) this.police.alarm(2);
    }
    this.police.update(dt, this.pos);
    if (this.radio && (this.beat -= dt) <= 0) {
      this.beat = 0.36;
      const tune = [392, 440, 494, 440, 392, 330, 392, 294];
      this.sound.beep(tune[this.note++ % tune.length], undefined, 0.3);
    }
    if (this.police.level && (this.siren -= dt) <= 0) { this.siren = 0.9; this.sound.beep(650, 950, 0.45); }
    this.player.root.position.set(this.pos.x, this.y, this.pos.z);
    this.player.root.rotation.y = this.heading;
    this.updateCamera(car ? 8 : 3.8, car ? 2.3 : 1.6);
    this.world.update(this.pos.x, this.pos.z);
    const a = ((this.hour - 6) / 24) * Math.PI * 2;
    this.sun.position.set(this.pos.x - Math.cos(a) * 140, this.y + Math.max(20, Math.sin(a) * 160), this.pos.z + 60);
    this.sun.target.position.set(this.pos.x, this.y, this.pos.z);
    this.sunDir.subVectors(this.sun.position, this.sun.target.position).normalize();
    this.draw();
    this.onFrame();
    this.raf = requestAnimationFrame(this.frame);
  };

  private draw() {
    this.actors.sync();
    this.water.render(this.renderer, this.scene, this.camera, waterLevel(this.pos.x, this.pos.z), this.last / 1000);
    // blur builds up between 30 and 100 km/h
    const amount = this.paused ? 0 : Math.max(0, Math.min(1, (Math.abs(this.driving?.speed ?? 0) - 8) / 20));
    this.post.render(this.renderer, this.scene, this.camera, amount, this.dt, this.sunDir, this.day);
  }

  private sky(dt: number) {
    this.hour = (this.hour + (dt * 24) / 480) % 24;
    const day = Math.max(0, Math.min(1, Math.sin(((this.hour - 6) / 24) * Math.PI * 2) * 2.5 + 0.35));
    const bg = (this.scene.background as THREE.Color).set("#101a30").lerp(new THREE.Color("#a9cbe0"), day);
    this.scene.fog!.color.copy(bg);
    this.sun.intensity = 0.1 + 2.1 * day;
    this.hemi.intensity = 0.35 + 0.25 * day;
    this.scene.environmentIntensity = 0.12 + 0.88 * day;
    this.day = day;
    this.world.night(1 - day);
  }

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
    this.world.dispose();
    this.sound.dispose();
    this.water.dispose();
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
