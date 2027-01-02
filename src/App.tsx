import { useCallback, useEffect, useRef, useState } from "react";
import { LANDMARKS, landmarkById } from "./data/landmarks";
import { ZakhoScene } from "./scene/ZakhoScene";
import {
  AboutDialog,
  BrandBlock,
  DetailCard,
  Dock,
  IndexPanel,
  LabelLayer,
  Loader,
  TopBar,
} from "./components/AtlasUI";
import GameHud from "./components/GameHud";
import type { GameHudState, GameAction } from "./game/GameMode";

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const labelLayerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ZakhoScene | null>(null);

  const [ready, setReady] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [labels, setLabels] = useState(true);
  const [dusk, setDusk] = useState(false);
  const [indexOpen, setIndexOpen] = useState<boolean>(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches
  );
  const [aboutOpen, setAboutOpen] = useState(false);
  const [mode, setMode] = useState<"atlas" | "game">("atlas");
  const [hud, setHud] = useState<GameHudState | null>(null);

  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedId;

  // Build the 3D scene after the first paint so the loader can show immediately.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let scene: ZakhoScene | null = null;
    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const raf = requestAnimationFrame(() => {
      scene = new ZakhoScene(container, {
        reducedMotion,
        onReady: () => setReady(true),
        onAutoRotateChange: (on) => setAutoRotate(on),
      });
      sceneRef.current = scene;
      scene.attachLabels(labelLayerRef.current);
    });

    return () => {
      cancelAnimationFrame(raf);
      scene?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);
  useEffect(() => {
    sceneRef.current?.setLabels(labels);
  }, [labels]);
  useEffect(() => {
    sceneRef.current?.setDusk(dusk);
  }, [dusk]);

  // Enter / leave the playable free-roam layer.
  useEffect(() => {
    const sc = sceneRef.current;
    if (!sc) return;
    if (mode === "game") {
      setSelectedId(null);
      setIndexOpen(false);
      sc.startGame(setHud);
    } else {
      sc.stopGame();
      setHud(null);
      sc.attachLabels(labelLayerRef.current);
    }
  }, [mode]);

  // Esc leaves the game back to the atlas.
  useEffect(() => {
    if (mode !== "game") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") setMode("atlas");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    sceneRef.current?.flyTo(id);
    setAboutOpen(false);
    // On small screens the index steps aside for the detail card.
    if (id && typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      setIndexOpen(false);
    }
  }, []);

  const step = useCallback((dir: 1 | -1) => {
    const cur = selectedRef.current;
    const idx = LANDMARKS.findIndex((l) => l.id === cur);
    const next =
      idx < 0 ? LANDMARKS[0] : LANDMARKS[(idx + dir + LANDMARKS.length) % LANDMARKS.length];
    setSelectedId(next.id);
    sceneRef.current?.flyTo(next.id);
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      setIndexOpen(false);
    }
  }, []);

  const resetView = useCallback(() => {
    setSelectedId(null);
    sceneRef.current?.flyTo(null);
  }, []);

  // keyboard: Esc closes, arrows walk the landmark tour
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (aboutOpen) setAboutOpen(false);
        else if (selectedRef.current) select(null);
        else setIndexOpen(false);
        return;
      }
      if (aboutOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && selectedRef.current) {
        e.preventDefault();
        step(e.key === "ArrowRight" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aboutOpen, select, step]);

  const selected = selectedId ? landmarkById(selectedId) : undefined;
  const selectedIndex = selectedId ? LANDMARKS.findIndex((l) => l.id === selectedId) : -1;

  return (
    <main
      className="app relative h-[100dvh] w-full overflow-hidden bg-[#081310]"
      data-mode={dusk ? "dusk" : "day"}
    >
      {/* WebGL canvas */}
      <div ref={containerRef} className="absolute inset-0 z-0" />

      {/* warm top-light glow + vignette, above the canvas but below the interface */}
      <div
        className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-700"
        style={{
          background:
            "radial-gradient(120% 90% at 50% 4%, var(--glow), transparent 56%), radial-gradient(120% 105% at 50% 50%, transparent 50%, var(--vignette) 100%)",
        }}
        aria-hidden="true"
      />

      {mode === "atlas" && (
        <>
      <LabelLayer
        layerRef={labelLayerRef}
        labelsOn={labels && ready}
        selectedId={selectedId}
        onSelect={select}
      />

      <TopBar
        indexOpen={indexOpen}
        onToggleIndex={() => setIndexOpen((v) => !v)}
        onOpenAbout={() => setAboutOpen(true)}
      />

      {!selected && <BrandBlock />}

      <IndexPanel
        open={indexOpen}
        onClose={() => setIndexOpen(false)}
        selectedId={selectedId}
        onSelect={select}
      />

      {selected && (
        <DetailCard
          key={selected.id}
          lm={selected}
          index={selectedIndex}
          onClose={() => select(null)}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          onOverview={resetView}
        />
      )}

      <Dock
        onPlay={() => { location.hash = "play"; location.reload(); }}
        autoRotate={autoRotate}
        onToggleOrbit={() => setAutoRotate((v) => !v)}
        dusk={dusk}
        onSetDusk={setDusk}
        labels={labels}
        onToggleLabels={() => setLabels((v) => !v)}
        onZoomIn={() => sceneRef.current?.zoom(0.72)}
        onZoomOut={() => sceneRef.current?.zoom(1.38)}
        onReset={resetView}
      />

      <p className="on-scene pointer-events-none absolute bottom-6 right-9 z-20 hidden text-right text-[8.5px] uppercase leading-[1.8] tracking-[0.18em] text-[#f3ecdf]/50 xl:block">
        Drag to orbit · scroll to zoom
        <br />
        A relief model of Zakho, 37°08′N 42°41′E
      </p>

      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <Loader hidden={ready} />
        </>
      )}

      {mode === "game" && (
        <GameHud
          hud={hud}
          onExit={() => setMode("atlas")}
          onAction={(a: GameAction) => sceneRef.current?.gameAction(a)}
          onMove={(x, y) => sceneRef.current?.gameTouch(x, y)}
        />
      )}
    </main>
  );
}
