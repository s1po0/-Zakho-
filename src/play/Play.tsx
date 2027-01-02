import { useEffect, useRef, useState } from "react";
import { Game } from "./game";
import { drawMinimap } from "./minimap";

const btn: React.CSSProperties = { position: "absolute", width: 64, height: 64, borderRadius: 32, border: "1px solid #fff8", background: "#0007", color: "#fff", fontSize: 14, touchAction: "none" };

export default function Play() {
  const host = useRef<HTMLDivElement>(null);
  const info = useRef<HTMLDivElement>(null);
  const game = useRef<Game | null>(null);
  const [paused, setPaused] = useState(true);
  useEffect(() => { if (game.current) game.current.paused = paused; }, [paused]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.code === "Escape" || e.code === "KeyP") setPaused((v) => !v); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  const map = useRef<HTMLCanvasElement>(null);
  const jobLine = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current!;
    let n = 0;
    const g: Game = new Game(el, () => {
      if (++n % 3 === 0 && map.current) drawMinimap(map.current, g);
      if (n % 15 === 0 && jobLine.current) {
        const j = g.job, d = Math.round(Math.hypot(j.target.x - g.pos.x, j.target.z - g.pos.z));
        jobLine.current.textContent = g.police.message || j.message || `📦 گەیاندن: ${d} م · ${Math.max(0, Math.ceil(j.time))} چرکە · ${j.money} دینار`;
      }
      if (n % 15 === 0 && info.current) info.current.textContent = g.driving
        ? `${Math.round(Math.abs(g.driving.speed) * 3.6)} km/h · F: دابەزین · FPS ${Math.round(g.fps)}`
        : `${g.nearCar() ? "F: سواربوون · " : ""}FPS ${Math.round(g.fps)}`;
    });
    game.current = g;
    (window as unknown as { __game?: Game }).__game = g;

    const keys = new Set<string>();
    const sync = () => {
      const k = (...c: string[]) => (c.some((v) => keys.has(v)) ? 1 : 0);
      g.input.x = k("KeyD", "ArrowRight") - k("KeyA", "ArrowLeft");
      g.input.y = k("KeyW", "ArrowUp") - k("KeyS", "ArrowDown");
      g.input.run = !!k("ShiftLeft", "ShiftRight");
    };
    const down = (e: KeyboardEvent) => { keys.add(e.code); sync(); if (e.code === "Space") { g.jump(); g.braking = true; } if (e.code === "KeyH") g.horn(); if (e.code === "KeyT" && !e.repeat) g.toggleRadio(); if (e.code === "KeyE" && !e.repeat) g.talk(); if (e.code === "KeyF" && !e.repeat) g.toggleCar(); };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") g.braking = false; keys.delete(e.code); sync(); };

    // left half = joystick, right half = look (mouse drags always look)
    const touches = new Map<number, { x: number; y: number; stick: boolean }>();
    const start = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY, stick: e.pointerType === "touch" && e.clientX < innerWidth / 2 });
    };
    const move = (e: PointerEvent) => {
      const t = touches.get(e.pointerId);
      if (!t) return;
      if (t.stick) {
        const dx = (e.clientX - t.x) / 60, dy = (e.clientY - t.y) / 60;
        g.input = { x: Math.max(-1, Math.min(1, dx)), y: Math.max(-1, Math.min(1, -dy)), run: Math.hypot(dx, dy) > 1.4 };
      } else {
        g.look(e.clientX - t.x, e.clientY - t.y);
        t.x = e.clientX;
        t.y = e.clientY;
      }
    };
    const end = (e: PointerEvent) => {
      if (touches.get(e.pointerId)?.stick) g.input = { x: 0, y: 0, run: false };
      touches.delete(e.pointerId);
    };
    const resize = () => g.resize();
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    addEventListener("resize", resize);
    el.addEventListener("pointerdown", start);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    return () => {
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
      removeEventListener("resize", resize);
      el.removeEventListener("pointerdown", start);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      g.dispose();
    };
  }, []);

  const play = () => { game.current?.sound.wake(); setPaused(false); };
  const exit = () => { location.hash = ""; location.reload(); };
  return (
    <div style={{ position: "fixed", inset: 0 }}>
      <div ref={host} style={{ width: "100%", height: "100%", touchAction: "none" }} />
      <div ref={info} style={{ position: "absolute", top: 8, left: 8, color: "#fff", font: "12px monospace", textShadow: "0 0 3px #000" }} />
      <canvas ref={map} width={320} height={320} style={{ position: "absolute", top: 30, left: 8, width: "min(160px, 30vw)", pointerEvents: "none" }} />
      <div ref={jobLine} dir="rtl" style={{ position: "absolute", top: 10, left: "50%", transform: "translateX(-50%)", padding: "6px 14px", borderRadius: 16, background: "#000a", color: "#fff", fontSize: 14, whiteSpace: "nowrap", pointerEvents: "none" }} />
      <div style={{ position: "absolute", bottom: 12, left: "50%", transform: "translateX(-50%)", display: "flex", gap: 8 }}>
        <button style={{ ...btn, position: "static", width: 80, height: 34 }} onClick={() => game.current?.goTo("delal")}>دەلال</button>
        <button style={{ ...btn, position: "static", width: 80, height: 34 }} onClick={() => game.current?.goTo("bazaar")}>بازاڕ</button>
      </div>
      {paused && (
        <div dir="rtl" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "#0008", zIndex: 2 }}>
          <div style={{ background: "#14211d", color: "#fff", borderRadius: 16, padding: "24px 32px", textAlign: "center", maxWidth: "min(420px, 86vw)", lineHeight: 1.9 }}>
            <h1 style={{ margin: 0, fontSize: 28 }}>زاخۆ</h1>
            <p>بە شاردا بگەڕێ، ئۆتۆمبێل لێبخوڕە و کاڵاکان بگەیەنە ستوونی سەوز.</p>
            <p style={{ fontSize: 13, opacity: 0.8 }}>WASD جووڵە · Shift ڕاکردن · Space باز · F سواربوون · E قسە · H هۆڕن · T ڕادیۆ · P وەستان</p>
            <button style={{ ...btn, position: "static", width: 160, height: 44, background: "#2f7d5a" }} onClick={play}>دەست پێ بکە</button>
            <div><button style={{ background: "none", border: 0, color: "#aaa", marginTop: 10 }} onClick={exit}>گەڕانەوە بۆ نەخشە</button></div>
          </div>
        </div>
      )}
      <button style={{ ...btn, top: 56, right: 8, width: 44, height: 44 }} onClick={exit}>✕</button>
      <button style={{ ...btn, bottom: 24, right: 24 }} onPointerDown={() => game.current?.jump()}>باز</button>
      <button style={{ ...btn, bottom: 100, right: 24 }} onPointerDown={() => game.current?.toggleCar()}>سوار</button>
    </div>
  );
}
