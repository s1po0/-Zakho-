import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

mkdirSync("shots", { recursive: true });
const b = await chromium.launch({
  args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => m.type() === "error" && errors.push(m.text()));

await p.goto(`file://${process.cwd()}/dist/index.html`);
await p.waitForFunction(() => window.__zakho, null, { timeout: 90000 });
await p.waitForTimeout(4500);
const stats = await p.evaluate(() => ({ ...window.__zakho.stats }));
await p.screenshot({ path: "shots/atlas-day.png" });

await p.evaluate(() => window.__zakho.setDusk(true));
await p.waitForTimeout(2800);
await p.screenshot({ path: "shots/atlas-dusk.png" });

await p.evaluate(() => {
  window.__zakho.setDusk(false);
  window.__zakho.flyTo("delal");
});
await p.waitForTimeout(3600);
await p.screenshot({ path: "shots/atlas-delal.png" });

await p.getByLabel("Play Zakho Free Roam").click();
await p.waitForTimeout(3000);
await p.screenshot({ path: "shots/game.png" });
const gameStats = await p.evaluate(() => ({ ...window.__zakho.stats }));

console.log(
  `::notice title=shots::calls=${stats.calls} tris=${stats.triangles} ` +
    `landmarks=${stats.landmarkBatch.meshesBefore}->${stats.landmarkBatch.meshesAfter} ` +
    `batches=${stats.landmarkBatch.batches} gameCalls=${gameStats.calls}`
);
for (const e of errors.slice(0, 5)) console.log(`::error::${e}`);
await b.close();
if (errors.length) process.exit(1);
