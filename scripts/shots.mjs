import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

mkdirSync("shots", { recursive: true });
const note = (m) => console.log(`::notice title=shots::${m}`);
const b = await chromium.launch({
  args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
p.on("console", (m) => m.type() === "error" && errors.push("console: " + m.text()));

try {
  note("goto");
  await p.goto(`file://${process.cwd()}/dist/index.html`);
  note("wait-for-scene");
  await p.waitForFunction(() => !!window.__zakho, null, { timeout: 90000 });
  await p.evaluate(() => {
    document.querySelectorAll("canvas").forEach((c) =>
      c.addEventListener("webglcontextlost", () => console.error("WEBGL_CONTEXT_LOST"))
    );
  });
  await p.waitForTimeout(4500);
  const stats = await p.evaluate(() => ({ ...window.__zakho.stats }));
  note(`day calls=${stats.calls} tris=${stats.triangles}`);
  await p.screenshot({ path: "shots/atlas-day.png" });

  note("dusk");
  await p.evaluate(() => window.__zakho.setDusk(true));
  await p.waitForTimeout(2800);
  await p.screenshot({ path: "shots/atlas-dusk.png" });

  note("delal");
  await p.evaluate(() => {
    window.__zakho.setDusk(false);
    window.__zakho.flyTo("delal");
  });
  await p.waitForTimeout(3600);
  await p.screenshot({ path: "shots/atlas-delal.png" });

  note("game");
  await p.evaluate(() => window.__zakho.startGame(() => {}));
  // the app UI shows a start screen; the harness may bypass it (no React mode)
  await p.locator("text=دەست پێ بکە").first().click({ timeout: 4000 }).catch(() => {});
  await p.waitForFunction(() => window.__zakhoGame?.modelsReady, null, { timeout: 40000 });
  await p.waitForTimeout(2500);
  // hide the atlas overlay so the WebGL game layer is the only thing on screen
  await p.evaluate(() => {
    document.querySelectorAll(".app > *").forEach((el) => {
      const cls = String(el.className || "");
      if (cls.indexOf("z-0") === -1) el.style.display = "none";
    });
  });
  await p.screenshot({ path: "shots/game.png" });
  const gameStats = await p.evaluate(() => ({ ...window.__zakho.stats }));
  note("pursuit");
  await p.evaluate(() => window.__zakhoGame?.startPursuit());
  await p.waitForTimeout(2400);
  await p.screenshot({ path: "shots/game-pursuit.png" });
  note("close camera");
  await p.keyboard.down("KeyW");
  await p.waitForTimeout(1100);
  await p.keyboard.up("KeyW");
  await p.waitForTimeout(1600);
  await p.screenshot({ path: "shots/game-close.png" });
  // elevated overview (C toggles between GTA cam and overview)
  await p.keyboard.press("KeyC");
  await p.waitForTimeout(1600);
  await p.screenshot({ path: "shots/game-overview.png" });
  await p.keyboard.press("KeyC");
  // orbit the drag-look camera around to see the character from the front
  await p.mouse.move(640, 360);
  await p.mouse.down();
  for (let i = 0; i < 10; i++) {
    await p.mouse.move(640 + (i + 1) * 45, 360, { steps: 4 });
    await p.waitForTimeout(30);
  }
  await p.mouse.up();
  await p.waitForTimeout(1400);
  await p.screenshot({ path: "shots/game-face.png" });
  note("drive");
  const carNear = await p.evaluate(() => {
    const g = window.__zakhoGame;
    const car = g.cars.find((c) => !c.police);
    g.action("car");
    return !!car;
  });
  await p.waitForTimeout(600);
  await p.keyboard.down("KeyW");
  await p.waitForTimeout(2600);
  await p.keyboard.up("KeyW");
  await p.screenshot({ path: "shots/game-drive.png" });
  note(`drive ok=${carNear}`);
  note(
    `done landmarks=${stats.landmarkBatch.meshesBefore}->${stats.landmarkBatch.meshesAfter} ` +
      `batches=${stats.landmarkBatch.batches} gameCalls=${gameStats.calls}`
  );
} catch (e) {
  note(`FAILED ${e.message}`);
  for (const err of errors.slice(0, 8)) console.log(`::error::${err}`);
  await b.close();
  process.exit(1);
}
for (const err of errors.slice(0, 8)) console.log(`::warning ${err}`);
await b.close();
