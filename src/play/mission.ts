/** Endless delivery jobs: reach the beacon before the timer runs out. */
import * as THREE from "three";
import { roadsAround, groundAt } from "./world";

const SAVE = "zakho-money";

export class Delivery {
  target = { x: 0, z: 0 };
  time = 0;
  money = 0;
  message = "";
  private msgTime = 0;
  private beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(3, 3, 60, 20, 1, true).translate(0, 30, 0),
    new THREE.MeshBasicMaterial({ color: 0x49d27a, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, fog: false })
  );
  constructor(scene: THREE.Scene, x: number, z: number) {
    try { this.money = Number(localStorage.getItem(SAVE)) || 0; } catch { /* storage unavailable */ }
    scene.add(this.beacon);
    this.next(x, z);
  }

  private next(x: number, z: number) {
    let goal = { x: x + 60, z };
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2, r = 200 + Math.random() * 300;
      const s = roadsAround(x + Math.cos(a) * r, z + Math.sin(a) * r).find((q) => q.w >= 5);
      if (s && Math.hypot(s.ax - x, s.az - z) > 150) { goal = { x: s.ax, z: s.az }; break; }
    }
    this.target = goal;
    this.time = Math.round(Math.hypot(goal.x - x, goal.z - z) / 3 + 30);
    this.beacon.position.set(goal.x, groundAt(goal.x, goal.z), goal.z);
  }

  fine(amount: number) {
    this.money = Math.max(0, this.money - amount);
    try { localStorage.setItem(SAVE, String(this.money)); } catch { /* storage unavailable */ }
  }

  private say(text: string) {
    this.message = text;
    this.msgTime = 4;
  }

  update(dt: number, x: number, z: number) {
    this.time -= dt;
    this.msgTime -= dt;
    if (this.msgTime <= 0) this.message = "";
    const d = Math.hypot(this.target.x - x, this.target.z - z);
    if (d < 6) {
      const pay = 1000 + Math.round(this.time) * 50;
      this.money += pay;
      try { localStorage.setItem(SAVE, String(this.money)); } catch { /* storage unavailable */ }
      this.say(`گەیەندرا! +${pay} دینار`);
      this.next(x, z);
    } else if (this.time <= 0) {
      this.say("کاتەکە تەواو بوو، ئەرکێکی نوێ");
      this.next(x, z);
    }
  }
}
