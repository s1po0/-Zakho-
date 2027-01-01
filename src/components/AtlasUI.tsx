import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { DISTRICTS } from "../data/zakho";
import { CITY_STATS, LANDMARKS, type Landmark } from "../data/landmarks";

export const pad2 = (n: number) => String(n).padStart(2, "0");
const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

// ------------------------------------------------------------------ icons
type IconName =
  | "play" | "pause" | "sun" | "moon" | "tag" | "reset" | "plus" | "minus" | "close" | "info"
  | "chevronLeft" | "chevronRight" | "index" | "compass";

const ICONS: Record<IconName, ReactNode> = {
  play: <path d="M8.2 5.4v13.2L19 12 8.2 5.4Z" />,
  pause: <path d="M9 5.6v12.8M15 5.6v12.8" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.6v2.1M12 19.3v2.1M4.3 4.3l1.5 1.5M18.2 18.2l1.5 1.5M2.6 12h2.1M19.3 12h2.1M4.3 19.7l1.5-1.5M18.2 5.8l1.5-1.5" />
    </>
  ),
  moon: <path d="M20 14.4A8.4 8.4 0 0 1 9.6 4 8.5 8.5 0 1 0 20 14.4Z" />,
  tag: (
    <>
      <path d="M4 5.6h7.1l8.3 8.2a1.4 1.4 0 0 1 0 2l-4.6 4.6a1.4 1.4 0 0 1-2 0L4.5 12.1V5.6Z" />
      <circle cx="8.3" cy="9.4" r="1.1" />
    </>
  ),
  reset: (
    <>
      <path d="M4.2 12a7.8 7.8 0 1 0 2.5-5.7" />
      <path d="M4.2 4.7v4.4h4.4" />
    </>
  ),
  plus: <path d="M12 5.2v13.6M5.2 12h13.6" />,
  minus: <path d="M5.2 12h13.6" />,
  close: <path d="M6.2 6.2l11.6 11.6M17.8 6.2 6.2 17.8" />,
  info: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path d="M12 11v5.4" />
      <circle cx="12" cy="7.7" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  chevronLeft: <path d="M14.4 5.6 8 12l6.4 6.4" />,
  chevronRight: <path d="M9.6 5.6 16 12l-6.4 6.4" />,
  index: <path d="M5 7h14M5 12h14M5 17h9" />,
  compass: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M15.3 8.7l-1.9 4.7-4.7 1.9 1.9-4.7 4.7-1.9Z" />
    </>
  ),
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className ?? "h-4 w-4"}
    >
      {ICONS[name]}
    </svg>
  );
}

// ------------------------------------------------------------------ top bar
export function TopBar({
  indexOpen,
  onToggleIndex,
  onOpenAbout,
}: {
  indexOpen: boolean;
  onToggleIndex: () => void;
  onOpenAbout: () => void;
}) {
  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-3 px-5 py-4 sm:px-6 lg:px-9 lg:py-5">
      <div className="on-scene pointer-events-auto flex items-center gap-3">
        <span className="grid h-8 w-8 place-items-center rounded-full border border-[color:var(--line-strong)] bg-[color:var(--panel)] backdrop-blur-md">
          <Icon name="compass" className="h-4 w-4 c-brass" />
        </span>
        <span className="leading-none">
          <span className="block text-[9.5px] uppercase tracking-[0.3em] c-cream">
            Atlas of Kurdistan
          </span>
          <span className="mt-1 block text-[8.5px] uppercase tracking-[0.24em] text-[#f3ecdf]/55">
            Sheet 01 · Zakho
          </span>
        </span>
      </div>
      <div className="pointer-events-auto flex items-center gap-2">
        <button
          type="button"
          className="pill-btn"
          onClick={onToggleIndex}
          aria-expanded={indexOpen}
          aria-controls="landmark-index"
        >
          <Icon name="index" className="h-3.5 w-3.5" />
          <span>Index</span>
        </button>
        <button type="button" className="pill-btn" onClick={onOpenAbout}>
          <Icon name="info" className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">The model</span>
        </button>
      </div>
    </header>
  );
}

// ------------------------------------------------------------------ brand
export function BrandBlock() {
  return (
    <section className="rise pointer-events-none absolute left-5 top-[74px] z-20 max-w-[min(88vw,450px)] select-none sm:left-6 lg:left-9 lg:top-[104px]">
      <p className="eyebrow">Duhok Governorate · Kurdistan Region · Iraq</p>
      <h1 className="mt-2 flex items-baseline gap-3 font-display text-[48px] font-medium leading-[0.84] tracking-[-0.025em] text-[#f7f0e3] sm:text-[64px] lg:text-[94px]">
        <span>Zakho</span>
        <span className="font-arabic text-[0.4em] font-normal leading-none c-brass" dir="rtl" lang="ckb">
          زاخۆ
        </span>
      </h1>
      <div className="mt-4 hidden h-px w-16 bg-[color:var(--brass-soft)] sm:block" />
      <p className="on-scene mt-4 hidden max-w-[352px] text-[12.75px] leading-[1.72] text-[#f3ecdf]/78 lg:block">
        The city on the Little Khabur, held between the Judi foothills and the northern plain.
        Drawn in three dimensions from open map, river and elevation data — orbit it, cross its
        bridge, and watch the light change.
      </p>
      <dl className="on-scene mt-6 hidden max-w-[390px] grid-cols-3 gap-x-5 sm:grid">
        <div>
          <dt className="text-[8.5px] uppercase tracking-[0.2em] c-faint">Modelled</dt>
          <dd className="num mt-1 font-display text-[24px] leading-none c-cream">
            {CITY_STATS.buildings.toLocaleString()}
          </dd>
          <dd className="mt-1 text-[9px] uppercase tracking-[0.16em] c-faint">Buildings</dd>
        </div>
        <div>
          <dt className="text-[8.5px] uppercase tracking-[0.2em] c-faint">Relief</dt>
          <dd className="num mt-1 font-display text-[24px] leading-none c-cream">
            {CITY_STATS.relief} m
          </dd>
          <dd className="mt-1 text-[9px] uppercase tracking-[0.16em] c-faint">Foothills to river</dd>
        </div>
        <div>
          <dt className="text-[8.5px] uppercase tracking-[0.2em] c-faint">Extent</dt>
          <dd className="num mt-1 font-display text-[24px] leading-none c-cream">
            {Math.round(CITY_STATS.area)} km²
          </dd>
          <dd className="mt-1 text-[9px] uppercase tracking-[0.16em] c-faint">On the slab</dd>
        </div>
      </dl>
      <p className="mt-5 text-[8.5px] uppercase tracking-[0.2em] c-faint lg:hidden">
        © OpenStreetMap contributors
      </p>
    </section>
  );
}

// ------------------------------------------------------------------ index panel
function LegendRow({ color, label }: { color: string; label: string }) {
  return (
    <li className="legend-row">
      <span className="legend-swatch" style={{ backgroundColor: color }} />
      <span>{label}</span>
    </li>
  );
}

export function IndexPanel({
  open,
  onClose,
  selectedId,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <aside
      id="landmark-index"
      aria-label="Landmark index"
      className={cx(
        "panel thin-scroll absolute right-4 top-[68px] z-30 w-[min(88vw,306px)] overflow-y-auto rounded-[22px] p-2 sm:right-6",
        "max-h-[min(68dvh,640px)] lg:right-9 lg:top-[96px] lg:w-[318px]",
        open ? "sheet-in block" : "hidden"
      )}
    >
      <div className="flex items-start justify-between gap-4 px-2 pb-1 pt-2">
        <div>
          <p className="eyebrow">Index</p>
          <h2 className="mt-1.5 font-display text-[25px] leading-none c-cream">Landmarks</h2>
        </div>
        <button type="button" className="icon-btn lg:hidden" aria-label="Close index" onClick={onClose}>
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      </div>
      <ul className="mt-2 space-y-0.5">
        {LANDMARKS.map((lm, i) => (
          <li key={lm.id}>
            <button
              type="button"
              className={cx("index-item", selectedId === lm.id && "is-active")}
              onClick={() => onSelect(lm.id)}
              aria-current={selectedId === lm.id ? "true" : undefined}
            >
              <span className="index-item__num">{pad2(i + 1)}</span>
              <span className="index-item__name">{lm.name}</span>
              <span className="index-item__cat">{lm.category}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-3 px-2 pb-2">
        <div className="hairline" />
        <p className="eyebrow mt-4">Reading the model</p>
        <ul className="mt-3 space-y-2">
          <LegendRow color="#3d8c91" label="Little Khabur" />
          <LegendRow color="#e3d2b6" label="Rooftops and lanes" />
          <LegendRow color="#86975f" label="Orchards and gardens" />
          <LegendRow color="#c8b078" label="Fields and terraces" />
          <LegendRow color="#a38765" label="Judi foothills" />
          <LegendRow color="#d9c7a6" label="Landmark models" />
        </ul>
        <p className="mt-4 text-[10px] leading-[1.65] c-faint">
          Relief is raised ×3 vertically and buildings ×4.5. An interpretive model, not a survey.
        </p>
        <div className="hairline mt-4" />
        <p className="mt-3 text-[8.5px] uppercase leading-[1.8] tracking-[0.16em] c-faint">
          Map data © OpenStreetMap contributors
          <br />
          Terrain © AWS Terrain Tiles
          <br />
          Built with three.js
        </p>
      </div>
    </aside>
  );
}

// ------------------------------------------------------------------ detail card
export function DetailCard({
  lm,
  index,
  onClose,
  onPrev,
  onNext,
  onOverview,
}: {
  lm: Landmark;
  index: number;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onOverview: () => void;
}) {
  return (
    <article
      className="panel thin-scroll sheet-in absolute inset-x-3 bottom-[84px] z-30 max-h-[46dvh] overflow-y-auto rounded-[22px] p-4 sm:inset-x-auto sm:bottom-[104px] sm:left-6 sm:w-[360px] sm:max-h-[min(72dvh,660px)] sm:p-5 lg:left-9 lg:w-[382px]"
      aria-live="polite"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow">
            {lm.category} · {pad2(index + 1)} / {pad2(LANDMARKS.length)}
          </p>
          <h2 className="mt-2 font-display text-[28px] leading-[1.04] text-[#f7f0e3]">{lm.name}</h2>
          {lm.local && (
            <p className="mt-1.5 font-arabic text-[15px] leading-none c-brass" dir="rtl" lang="ckb">
              {lm.local}
            </p>
          )}
        </div>
        <button type="button" className="icon-btn" aria-label="Close landmark" onClick={onClose}>
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      </div>
      <p className="mt-3.5 text-[12.5px] leading-[1.7] c-dim">{lm.blurb}</p>
      <dl className="mt-4 space-y-2 border-t border-[color:var(--line)] pt-3.5">
        {lm.facts.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-5">
            <dt className="text-[8.5px] uppercase tracking-[0.2em] c-faint">{k}</dt>
            <dd className="text-right text-[11.5px] leading-snug c-cream">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-[color:var(--line)] pt-3.5">
        <button type="button" className="pill-btn" onClick={onPrev} aria-label="Previous landmark">
          <Icon name="chevronLeft" className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Prev</span>
        </button>
        <button type="button" className="pill-btn" onClick={onOverview}>
          Overview
        </button>
        <button type="button" className="pill-btn" onClick={onNext} aria-label="Next landmark">
          <span className="hidden sm:inline">Next</span>
          <Icon name="chevronRight" className="h-3.5 w-3.5" />
        </button>
      </div>
    </article>
  );
}

// ------------------------------------------------------------------ dock
export function Dock({
  onPlay,
  autoRotate,
  onToggleOrbit,
  dusk,
  onSetDusk,
  labels,
  onToggleLabels,
  onZoomIn,
  onZoomOut,
  onReset,
}: {
  onPlay: () => void;
  autoRotate: boolean;
  onToggleOrbit: () => void;
  dusk: boolean;
  onSetDusk: (on: boolean) => void;
  labels: boolean;
  onToggleLabels: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 flex justify-center px-2 pb-[max(12px,env(safe-area-inset-bottom))] lg:pb-6">
      <div
        className="panel pointer-events-auto flex max-w-full items-center gap-0.5 rounded-full px-1.5 py-1.5"
        role="toolbar"
        aria-label="View controls"
      >
        <button
          type="button"
          className="dock-btn"
          onClick={onPlay}
          title="Play Zakho Free Roam"
          aria-label="Play Zakho Free Roam"
          style={{
            background: "linear-gradient(135deg, #e7c78f, #c99e5e)",
            color: "#1a241f",
            boxShadow: "0 6px 18px rgba(201,158,94,0.35)",
          }}
        >
          <Icon name="play" className="h-4 w-4" />
          <span className="hidden sm:inline">Play</span>
        </button>
        <span className="mx-0.5 h-5 w-px shrink-0 bg-[color:var(--line)] sm:mx-1" aria-hidden="true" />
        <button
          type="button"
          className={cx("dock-btn", autoRotate && "is-on")}
          aria-pressed={autoRotate}
          onClick={onToggleOrbit}
          title={autoRotate ? "Pause the gentle orbit" : "Resume the gentle orbit"}
        >
          <Icon name={autoRotate ? "pause" : "play"} className="h-4 w-4" />
          <span className="hidden sm:inline">Orbit</span>
        </button>
        <span className="mx-0.5 h-5 w-px shrink-0 bg-[color:var(--line)] sm:mx-1" aria-hidden="true" />
        <button
          type="button"
          className={cx("dock-btn", !dusk && "is-on")}
          aria-pressed={!dusk}
          onClick={() => onSetDusk(false)}
          title="Daylight"
        >
          <Icon name="sun" className="h-4 w-4" />
          <span className="hidden md:inline">Day</span>
        </button>
        <button
          type="button"
          className={cx("dock-btn", dusk && "is-on")}
          aria-pressed={dusk}
          onClick={() => onSetDusk(true)}
          title="Dusk lights"
        >
          <Icon name="moon" className="h-4 w-4" />
          <span className="hidden md:inline">Dusk</span>
        </button>
        <span className="mx-0.5 h-5 w-px shrink-0 bg-[color:var(--line)] sm:mx-1" aria-hidden="true" />
        <button
          type="button"
          className={cx("dock-btn", labels && "is-on")}
          aria-pressed={labels}
          onClick={onToggleLabels}
          title="Show or hide map labels"
        >
          <Icon name="tag" className="h-4 w-4" />
          <span className="hidden md:inline">Labels</span>
        </button>
        <span className="mx-0.5 h-5 w-px shrink-0 bg-[color:var(--line)] sm:mx-1" aria-hidden="true" />
        <button type="button" className="dock-btn" onClick={onZoomIn} title="Zoom in" aria-label="Zoom in">
          <Icon name="plus" className="h-4 w-4" />
        </button>
        <button type="button" className="dock-btn" onClick={onZoomOut} title="Zoom out" aria-label="Zoom out">
          <Icon name="minus" className="h-4 w-4" />
        </button>
        <button type="button" className="dock-btn" onClick={onReset} title="Back to the overview">
          <Icon name="reset" className="h-4 w-4" />
          <span className="hidden md:inline">Reset</span>
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ map labels
export function LabelLayer({
  layerRef,
  labelsOn,
  selectedId,
  onSelect,
}: {
  layerRef: RefObject<HTMLDivElement | null>;
  labelsOn: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div
      ref={layerRef}
      className={cx(
        "map-labels pointer-events-none absolute inset-0 z-20 overflow-hidden",
        !labelsOn && "is-hidden"
      )}
      aria-hidden={!labelsOn}
    >
      {LANDMARKS.map((lm, i) => (
        <div
          key={lm.id}
          data-label-id={lm.id}
          data-kind="landmark"
          className={cx("map-label is-landmark", selectedId === lm.id && "is-active")}
        >
          <button
            type="button"
            className="landmark-chip"
            tabIndex={labelsOn ? 0 : -1}
            onClick={() => onSelect(lm.id)}
            aria-label={`${pad2(i + 1)} — ${lm.name}. Fly to this landmark.`}
          >
            <span className="landmark-chip__num">{pad2(i + 1)}</span>
            <span className="landmark-chip__name">{lm.name}</span>
          </button>
        </div>
      ))}
      {DISTRICTS.map((d, i) => (
        <div key={`${d.name}-${i}`} data-label-id={String(i)} data-kind="district" className="map-label is-district">
          <span className="district-label">{d.name}</span>
        </div>
      ))}
      <div data-label-id="river" data-kind="river" className="map-label is-river">
        <span className="river-label">Little Khabur</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ about
function AboutRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[104px_1fr] gap-3 border-t border-[color:var(--line)] py-3 first:border-t-0 sm:grid-cols-[132px_1fr]">
      <dt className="text-[8.5px] uppercase leading-[1.7] tracking-[0.2em] c-brass">{label}</dt>
      <dd className="text-[12px] leading-[1.72] c-dim">{children}</dd>
    </div>
  );
}

export function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-md sm:items-center sm:p-6"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        className="panel thin-scroll sheet-in max-h-[88dvh] w-full max-w-[600px] overflow-y-auto rounded-[24px] p-6 sm:p-8"
        style={{ background: "var(--panel-2)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-6">
          <div>
            <p className="eyebrow">About the model</p>
            <h2 id="about-title" className="mt-2 font-display text-[31px] leading-[1.05] text-[#f7f0e3]">
              A city, drawn from its own data
            </h2>
          </div>
          <button ref={closeRef} type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        </div>
        <p className="mt-4 text-[12.5px] leading-[1.75] c-dim">
          Zakho sits where the Little Khabur leaves the Turkish border hills for the Mesopotamian
          plain. This is the city rebuilt as a relief maquette: real streets, real river, real land
          use and real elevation, with roofs and landmarks raised in the third dimension.
        </p>
        <dl className="mt-5">
          <AboutRow label="Buildings">
            {CITY_STATS.buildings.toLocaleString()} roofs in all. {CITY_STATS.mapped.toLocaleString()}{" "}
            are footprints mapped in OpenStreetMap; the other{" "}
            {CITY_STATS.generated.toLocaleString()} are houses generated inside mapped land and
            along real streets where the map is still blank — including Bêdar, the eastern
            suburbs, and the north-west grid around the military college and technical institute.
          </AboutRow>
          <AboutRow label="Streets & river">
            {CITY_STATS.roads.toLocaleString()} classified street segments and the mapped centre
            line of the Little Khabur, with its banks cut into the terrain so the water sits in a
            true channel.
          </AboutRow>
          <AboutRow label="Land use">
            {CITY_STATS.surfaces} patches of residential, commercial, industrial, farmland,
            orchard, park and cemetery land, draped over the relief.
          </AboutRow>
          <AboutRow label="Relief">
            {CITY_STATS.relief} m of fall from the Judi foothills to the river valley, from the AWS
            Terrain Tiles elevation set (SRTM/NED), raised ×3 vertically for legibility.
          </AboutRow>
          <AboutRow label="Landmarks">
            Eleven hand-built models at their mapped sites: Pira Delal with its five arches, Kalha
            Zakho, the Grand Mosque, Mar Gheorgis cathedral, the stadium, the hexagonal Qubad
            Pasha pavilion, the two college campuses and the neighbourhood-centre square of Bêdar.
          </AboutRow>
          <AboutRow label="Stylisation">
            Building heights are exaggerated about ×4.5 and landmark details are interpretive.
            This is an atlas illustration, not a survey.
          </AboutRow>
        </dl>
        <div className="mt-5 rounded-2xl border border-[color:var(--line)] p-4">
          <p className="eyebrow">Ways to explore</p>
          <ul className="mt-3 space-y-1.5 text-[11.5px] leading-[1.6] c-dim">
            <li>
              <span className="c-cream">Drag</span> to orbit · <span className="c-cream">scroll or pinch</span>{" "}
              to zoom · <span className="c-cream">right-drag</span> to pan.
            </li>
            <li>
              <span className="c-cream">Orbit</span> keeps a slow turn around the city; touching the
              scene pauses it.
            </li>
            <li>
              Pick a landmark in the <span className="c-cream">Index</span> or on the model, then use{" "}
              <span className="c-cream">← →</span> to walk through the tour and{" "}
              <span className="c-cream">Esc</span> to return to the overview.
            </li>
            <li>
              <span className="c-cream">Dusk</span> lowers the sun, warms the windows and lights the
              river lamps.
            </li>
          </ul>
        </div>
        <p className="mt-5 text-[9px] uppercase leading-[1.9] tracking-[0.16em] c-faint">
          Map data © OpenStreetMap contributors, ODbL 1.0 · Terrain tiles: AWS Terrain Tiles /
          Mapzen terrarium format (SRTM, NED) · Rendering: three.js · Type: Cormorant Garamond,
          Inter, Noto Naskh Arabic · Data retrieved 2026
        </p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ loader
export function Loader({ hidden }: { hidden: boolean }) {
  return (
    <div
      aria-hidden={hidden}
      className={cx(
        "pointer-events-none absolute inset-0 z-50 grid place-items-center bg-[#081310] transition-opacity duration-700 ease-out",
        hidden && "opacity-0"
      )}
    >
      <div className="text-center">
        <p className="eyebrow">Atlas of Kurdistan</p>
        <p className="mt-3 font-display text-[56px] leading-none text-[#f7f0e3] sm:text-[76px]">Zakho</p>
        <p className="mt-1.5 font-arabic text-[21px] leading-none c-brass" dir="rtl" lang="ckb">
          زاخۆ
        </p>
        <div className="loader-bar mx-auto mt-9 h-px w-44 bg-white/10" />
        <p className="mt-4 text-[9px] uppercase tracking-[0.3em] c-faint">Raising the city</p>
      </div>
    </div>
  );
}
