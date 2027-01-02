import { useRef, useState } from "react";
import type { GameAction, GameHudState } from "../game/GameMode";

// ------------------------------------------------------------------ joystick
function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const baseRef = useRef<HTMLDivElement>(null);
  const pointerId = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const update = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const max = r.width / 2 - 22;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > max) {
      dx = (dx / d) * max;
      dy = (dy / d) * max;
    }
    setKnob({ x: dx, y: dy });
    onMove(dx / max, -dy / max);
  };
  const release = () => {
    pointerId.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  return (
    <div
      ref={baseRef}
      className="pointer-events-auto relative h-[118px] w-[118px] touch-none rounded-full border border-[#f0e4cf]/25 bg-[#081310]/45 backdrop-blur-md md:hidden"
      style={{ boxShadow: "inset 0 0 24px rgba(0,0,0,0.35)" }}
      onPointerDown={(e) => {
        pointerId.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointerId.current === e.pointerId) update(e.clientX, e.clientY);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      aria-label="Movement joystick"
      role="application"
    >
      <span className="absolute left-1/2 top-2 -translate-x-1/2 text-[8px] uppercase tracking-[0.3em] text-[#f3ecdf]/45">
        Move
      </span>
      <div
        className="absolute left-1/2 top-1/2 h-[52px] w-[52px] rounded-full border border-[#f0d19a]/60 bg-[#e3c189]/85"
        style={{
          transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
          boxShadow: "0 6px 18px rgba(0,0,0,0.45)",
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ action button
function ActionButton({
  keyLabel,
  label,
  onPress,
  accent = false,
}: {
  keyLabel: string;
  label: string;
  onPress: () => void;
  accent?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className="pointer-events-auto flex h-[58px] w-[58px] touch-none flex-col items-center justify-center rounded-full border backdrop-blur-md transition-transform active:scale-90"
      style={{
        borderColor: accent ? "rgba(240,209,154,0.65)" : "rgba(240,228,207,0.28)",
        background: accent ? "rgba(201,158,94,0.92)" : "rgba(8,19,16,0.6)",
        color: accent ? "#1a241f" : "#f3ecdf",
        boxShadow: "0 8px 22px rgba(0,0,0,0.4)",
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        onPress();
      }}
    >
      <span className="text-[17px] font-semibold leading-none">{keyLabel}</span>
      <span className="mt-1 max-w-[52px] truncate text-[7.5px] uppercase tracking-[0.14em] opacity-80">{label}</span>
    </button>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#f0e4cf]/15 bg-[#081310]/55 px-3 py-1.5 text-[10.5px] font-medium tracking-wide text-[#f3ecdf]/90 backdrop-blur-md">
      {children}
    </span>
  );
}

// ------------------------------------------------------------------ HUD
export default function GameHud({
  hud,
  onExit,
  onAction,
  onMove,
}: {
  hud: GameHudState | null;
  onExit: () => void;
  onAction: (a: GameAction) => void;
  onMove: (x: number, y: number) => void;
}) {
  const stars = hud?.stars ?? 0;
  const [started, setStarted] = useState(false);
  if (!started) {
    return (
      <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#081310]/92 backdrop-blur-sm" dir="rtl">
        <div className="mx-4 w-full max-w-[440px] rounded-3xl border border-[#f0d19a]/25 bg-[#0d1915]/95 p-7 text-center shadow-2xl">
          <p className="text-[10px] uppercase tracking-[0.4em] text-[#e3c189]/80">Zakho Free Roam</p>
          <h1 className="mt-2 font-display text-[42px] leading-none text-[#f7f0e3]">زاخۆ <span className="text-[#f0d19a]">ڕاستەوخۆ</span></h1>
          <p className="mt-3 text-[13px] leading-relaxed text-[#f3ecdf]/75">
            شارەکە بەدەستەوە بگەڕێ، ئۆتۆمبێل لێبخوڕە، لەگەڵ خەڵک قسە بکە و شوێنە گرنگەکان بدۆزەوە.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2 text-[11.5px] text-[#f3ecdf]/85">
            {[
              ["WASD", "جووڵە / لێخوڕین"],
              ["Space", "برێک"],
              ["E", "قسە / بازاڕ"],
              ["F", "ئۆتۆمبێل"],
              ["H", "هۆڕن"],
              ["C / T", "کامێرا / ڕادیۆ"],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between rounded-xl border border-[#f0e4cf]/12 bg-[#081310]/60 px-3 py-2">
                <kbd className="rounded-md bg-[#e3c189]/90 px-2 py-0.5 font-mono text-[10px] font-bold text-[#1a241f]">{k}</kbd>
                <span>{v}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[10.5px] text-[#f3ecdf]/50">لە مۆبایل: جۆیستیک + دوگمەکان · ڕاکێشان بۆ سەیرکردن</p>
          <button
            type="button"
            onClick={() => setStarted(true)}
            className="mt-6 w-full rounded-full bg-gradient-to-br from-[#e7c78f] to-[#c99e5e] px-8 py-3.5 text-[15px] font-bold text-[#1a241f] shadow-lg transition-transform active:scale-95"
          >
            ▶ دەست پێ بکە
          </button>
          <button type="button" onClick={onExit} className="mt-3 text-[11px] text-[#f3ecdf]/50 underline-offset-2 hover:underline">
            گەڕانەوە بۆ نەخشەکە
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="pointer-events-none absolute inset-0 z-40 select-none" dir="ltr">
      {/* top-left: exit */}
      <div className="absolute left-4 top-4 sm:left-6 sm:top-5">
        <button
          type="button"
          onClick={onExit}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-[#f0e4cf]/20 bg-[#081310]/60 px-4 py-2.5 text-[10px] uppercase tracking-[0.22em] text-[#f3ecdf]/90 backdrop-blur-md transition-colors hover:border-[#f0d19a]/60 hover:text-white"
        >
          <span aria-hidden className="text-sm leading-none">←</span>
          <span>Atlas</span>
          <span className="hidden text-[#f0d19a]/80 sm:inline">· گەڕانەوە</span>
        </button>
      </div>

      {/* top-center: objective + progress (sits below the exit on small screens) */}
      <div className="absolute left-1/2 top-[70px] flex w-[min(96vw,560px)] -translate-x-1/2 flex-col items-center gap-2 lg:top-5">
        <div className="rounded-full border border-[#f0d19a]/30 bg-[#081310]/65 px-5 py-2 text-center backdrop-blur-md">
          <p className="text-[9px] uppercase tracking-[0.34em] text-[#e3c189]">Zakho Free Roam</p>
          <p className="mt-0.5 max-w-[86vw] truncate text-[12.5px] font-medium text-[#f7f0e3]">{hud?.objective ?? "Loading the city…"}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <Chip>
            <span className="h-1.5 w-1.5 rounded-full bg-[#e3c189]" />
            LANDMARKS <b className="num text-[#f0d19a]">{hud?.visited ?? 0}/{hud?.totalLandmarks ?? 11}</b>
          </Chip>
          <Chip>
            <span className="h-1.5 w-1.5 rounded-full bg-[#ffd36b]" />
            CAMERAS <b className="num text-[#f0d19a]">{hud?.cameras ?? 0}/{hud?.totalCameras ?? 24}</b>
          </Chip>
          <Chip>
            <span className="h-1.5 w-1.5 rounded-full bg-[#7fd6cf]" />
            SHOPS <b className="num text-[#f0d19a]">{hud?.shops ?? 0}/{hud?.totalShops ?? 8}</b>
          </Chip>
          <Chip>
            <span className="h-1.5 w-1.5 rounded-full bg-[#7fe08a]" />
            DELIVERIES <b className="num text-[#f0d19a]">{hud?.deliveries ?? 0}</b>
          </Chip>
          {hud?.inCar && (
            <Chip>
              <span className="h-1.5 w-1.5 rounded-full bg-[#ffd36b]" />
              SPEED <b className="num text-[#f0d19a]">{hud.speed}</b> KM/H
            </Chip>
          )}
          <Chip>
            <span className="tracking-[0.2em] text-[#ffd36b]">
              {"★".repeat(stars)}
              <span className="text-[#f3ecdf]/30">{"★".repeat(3 - stars)}</span>
            </span>
            <span className="text-[9px] uppercase tracking-[0.18em] opacity-70">Wanted</span>
          </Chip>
        </div>
        {hud?.toast && (
          <div
            key={hud.toast}
            className="sheet-in mt-1 max-w-[92vw] rounded-2xl border border-[#f0d19a]/35 bg-[#101d18]/85 px-5 py-2.5 text-center text-[13px] font-medium leading-snug text-[#f7f0e3] shadow-2xl backdrop-blur-md"
          >
            {hud.toast}
          </div>
        )}
      </div>

      {/* bottom-left: joystick (touch) */}
      <div className="absolute bottom-[max(20px,env(safe-area-inset-bottom))] left-5">
        <Joystick onMove={onMove} />
      </div>

      {/* bottom-right: actions */}
      <div className="absolute bottom-[max(22px,env(safe-area-inset-bottom))] right-5 flex items-end gap-3">
        <ActionButton keyLabel="H" label="Horn" onPress={() => onAction("horn")} />
        <ActionButton keyLabel="E" label="Interact" onPress={() => onAction("interact")} />
        <ActionButton keyLabel="F" label="Car" accent onPress={() => onAction("car")} />
      </div>

      {/* bottom-center: interaction prompt / hint */}
      <div className="absolute bottom-[max(26px,env(safe-area-inset-bottom))] left-1/2 flex -translate-x-1/2 flex-col items-center gap-2">
        {hud?.prompt && (
          <div className="sheet-in rounded-full border border-[#f0d19a]/45 bg-[#e3c189]/95 px-5 py-2.5 text-[12.5px] font-semibold text-[#1a241f] shadow-xl">
            {hud.prompt}
          </div>
        )}
        <p className="mt-1 hidden rounded-full bg-[#081310]/45 px-4 py-1.5 text-[9.5px] uppercase tracking-[0.22em] text-[#f3ecdf]/65 backdrop-blur-sm md:block">
          WASD drive/walk · Space brake · E talk/shop · F car · H horn · C camera · T radio
        </p>
      </div>
    </div>
  );
}
