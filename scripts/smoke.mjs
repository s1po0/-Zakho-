import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
mkdirSync("shots", { recursive: true });
const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
p.setDefaultTimeout(120000);
const errors = [];
try {
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await p.goto(`file://${process.cwd()}/dist/index.html#play`);
console.log("::notice title=smoke-progress::loading play");
await p.waitForFunction(() => window.__game, null, { timeout: 120000 });
// Do not take the #play screenshots until the embedded Blender palm is ready.
await p.waitForFunction(() => window.__game?.world?.palmLoaded === true, null, { timeout: 60000 });
console.log("::notice title=smoke-progress::rig and scene ready");
const human = await p.evaluate(() => {
  const root = window.__game.player.root;
  let skins = 0, bones = 0;
  root.traverse((o) => { if (o.isSkinnedMesh) skins++; if (o.isBone) bones++; });
  return { clips: root.userData.clipNames ?? [], skins, bones };
});
if (!["idle", "walk", "sprint"].every((name) => human.clips.includes(name)) || human.skins < 1 || human.bones < 10) errors.push("Kurdish human rig or clips missing");
await p.waitForTimeout(8000);
await p.screenshot({ path: "shots/0-start.png" });
await p.getByText("دەست پێ بکە").click();
await p.waitForTimeout(2000);
await p.screenshot({ path: "shots/1-walk.png" });
const before = await p.evaluate(() => ({ ...window.__game.pos }));
await p.keyboard.down("KeyW");
await p.waitForTimeout(10000);
const poseA = await p.evaluate(() => { const root = window.__game.player.root; return (root.getObjectByName("thigh_l") ?? root.getObjectByName("thighL") ?? root.getObjectByName("thigh.L"))?.quaternion.toArray(); });
await p.waitForTimeout(300);
const poseB = await p.evaluate(() => { const root = window.__game.player.root; return (root.getObjectByName("thigh_l") ?? root.getObjectByName("thighL") ?? root.getObjectByName("thigh.L"))?.quaternion.toArray(); });
await p.keyboard.up("KeyW");
if (!poseA || !poseB || poseA.every((v, i) => Math.abs(v - poseB[i]) < 0.0001)) errors.push("human walk clip did not animate");
const s = await p.evaluate(() => {
  const g = window.__game;
  const pos = { ...g.pos };
  g.pos = { x: g.cars[0].x, z: g.cars[0].z };
  g.toggleCar();
  let wheels = 0;
  g.driving?.root.traverse((o) => { if (/wheel/i.test(o.name)) wheels++; });
  return { pos, cars: g.cars.length, driving: !!g.driving, wheels, calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles };
});
const wheelBefore = await p.evaluate(() => {
  const angles = [];
  window.__game.driving?.root.traverse((o) => { if (/^wheel_/.test(o.name)) angles.push(o.rotation.x); });
  return angles;
});
await p.keyboard.down("KeyW");
await p.waitForTimeout(1800);
await p.keyboard.up("KeyW");
const wheelSpin = await p.evaluate((before) => {
  const angles = [];
  window.__game.driving?.root.traverse((o) => { if (/^wheel_/.test(o.name)) angles.push(o.rotation.x); });
  return angles.some((angle, i) => Math.abs(angle - (before[i] ?? angle)) > 0.01);
}, wheelBefore);
if (!wheelSpin) errors.push("wheels did not spin");
await p.waitForTimeout(4000);
await p.screenshot({ path: "shots/2-drive.png" });
// teleport onto the target: the delivery must pay out
await p.evaluate(() => { const g = window.__game; if (g.driving) { g.driving.x = g.job.target.x; g.driving.z = g.job.target.z; } });
await p.waitForTimeout(2000);
const money = await p.evaluate(() => window.__game.job.money);
if (!(money > 0)) errors.push("delivery did not pay");
await p.screenshot({ path: "shots/3-delivered.png" });
// bridge and bazaar views
const view = async (name, fn) => {
  await p.evaluate(fn);
  await p.waitForTimeout(7000);
  await p.screenshot({ path: `shots/${name}.png` });
};
await view("4-delal", () => { const g = window.__game; g.toggleCar(); g.driving = null; g.goTo("delal"); });
await view("5-bazaar", () => window.__game.goTo("bazaar"));
await view("6-night", () => { window.__game.hour = 21; });
console.log(`::notice title=job::money=${money}`);
const moved = Math.hypot(s.pos.x - before.x, s.pos.z - before.z);
console.log(`::notice title=smoke::moved=${moved.toFixed(1)}m cars=${s.cars} people=${await p.evaluate(() => window.__game.life.walkers.length)} driving=${s.driving} wheels=${s.wheels} humanSkins=${human.skins} humanBones=${human.bones} clips=${human.clips.join(",")} calls=${s.calls} tris=${s.tris}`);
for (const e of errors.slice(0, 5)) console.log(`::error::${e}`);
await b.close();
if (errors.length || moved < 0.5 || !s.driving || s.wheels < 4) process.exit(1);
} catch (e) {
  console.log(`::error::smoke exception: ${e?.stack ?? e}`);
  await b.close();
  process.exit(1);
}
