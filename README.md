# Zakho — City Between River and Mountain

An interactive 3D relief atlas of **Zakho** (Duhok Governorate, Kurdistan Region, Iraq), built with
Three.js, React and Tailwind CSS. The city is reconstructed from open map, river and elevation data
rather than hand-placed geometry.

## What is in the scene

- **Terrain** — a cut-earth diorama slab with real relief from the AWS Terrain Tiles set
  (SRTM/NED, ~241 m of fall from the Judi foothills to the Khabur valley, raised ×3 vertically).
  Quads along the river are locally subdivided so the channel is carved crisply.
- **The Little Khabur** — the mapped river centre line with banks cut into the terrain, a flowing
  animated water surface, planted poplars/willows and a lit corniche.
- **The city** — 20,099 roofs: 1,671 real OpenStreetMap footprints and 18,428 houses generated
  inside mapped urban land use and along the real street network where the map is still blank.
  3,377 street entries, 516 land-use patches, traffic and lamps.
- **Bêdar (بێدار)** — the western quarter has a fully mapped street network but almost no
  mapped footprints or residential land use, so the main pipeline left it nearly empty. A
  dedicated supplement (`scripts/build_bedar.py`) completes the quarter: 3,408 houses built
  fronting Bêdar's real lanes and in the blocks behind them, 14 additional mapped footprints,
  and 5.4 km of street stretches that were missing from the main extract. Bêdar Hospital, which
  OSM maps as one oversized polygon, is rebuilt as a proper compound model instead of a box.
- **Eastern city** — the same gap existed east of the Khabur (Şkeft Mara, 'Ebasîk, Tilkeber,
  Ava City): 370 km of mapped streets but few footprints, and beyond the main pipeline's
  infill radius. A second supplement (`scripts/build_east.py`) adds 7,500 houses along those
  real streets and in the blocks behind them, 92 mapped footprints and 1.8 km of missing road
  stretches, kept off the river and off the steep hillside at the eastern edge (elevation and
  slope guards).
- **Landmarks** — eleven hand-built models at their mapped sites: Pira Delal (five arches across
  the Khabur), Kalha Zakho, the Grand Mosque, Mar Gheorgis cathedral, Zakho International Stadium,
  the hexagonal Qubad Pasha pavilion in the old cemetery, two college campuses, the bazaar
  quarter and the Bêdar neighbourhood centre (mosque, school, water tower and garden square),
  plus Bêdar Hospital and the two smaller churches.

## Playable layer — Zakho Free Roam

A small GTA-inspired sandbox runs inside the same real city (`src/game/GameMode.ts`,
HUD in `src/components/GameHud.tsx`). Press the brass **Play** button in the dock.

- **Walk** with `WASD` / arrows, `Shift` to run; on touch use the left joystick.
- **Drive** one of five enterable cars (walk to a car, press `F` / the F button);
  `W/S` throttle and brake, `A/D` steer, `H` horn, `F` exit.
- **NPCs** wander the real street segments; two **police cars** patrol and give
  chase with a wanted-star system if you knock pedestrians or ram the police.
- **Activities**: eleven landmark checkpoint rings (the full index tour), 24
  collectible cameras, eight shop visits (`E`) and a delivery mini-job with a
  green beacon. Progress shows in the HUD chips.
- A high 3/4 chase camera keeps the tiny actor, the brass hero beacon and the
  readable miniature blocks in frame; a third-person close mode and full
  simulation are in the same controller for further tuning.

The layer is intentionally non-violent and cultural (explore, deliver, visit
shops and landmarks). It is a playable prototype of the larger game plan below.

## Rendering & gameplay upgrades

- **Instancing** — landmark meshes that share geometry and material collapse into `InstancedMesh` batches (`src/scene/batch.ts`: 295 → 80 meshes in 10 batches), alongside the already-instanced city, traffic, people and cars.
- **Image-based lighting** — day and dusk PMREM sky maps (`src/scene/ibl.ts`) provide PBR ambient reflections on water, brass, glass and car paint.
- **Planar reflections** — the Little Khabur mirrors the city and Pira Delal through a rippled projective reflection pass (`src/scene/reflections.ts`).
- **Pursuit behaviour** — police predict the player's intercept point, use real streets when far away, flank in pairs, flash alternating sirens, avoid obstacles and back out when stuck (`src/game/GameMode.ts`).
- **Motion blur** — depth-aware reprojection of the previous frame's camera matrix gives speed-proportional blur (`src/scene/postfx.ts`).
- **God rays** — quarter-resolution volumetric light scattering from the low sun, composited additively over the scene (`src/scene/postfx.ts`).

## Build plan for a full Zakho open-world game

1. **Graphics / map** — keep the real OSM + DEM + satellite base; optionally add
   official 3D Tiles (Google Maps Platform Photorealistic 3D Tiles or Mapbox) with
   an API key for photogrammetric buildings, or hand-authored landmarks. Google
   Earth’s cached 3D imagery cannot be extracted or redistributed directly.
2. **World systems** — streaming/chunking for the whole district, LOD, day/night,
   weather, pedestrians and traffic density, interior shop scenes.
3. **Gameplay** — mission graph (delivery/taxi/photo/heritage quests), economy and
   shops, safe houses, vehicle variety, NPC schedules and Kurdish/English/Arabic
   VO/subtitles; a respectful, non-shooter design fits the atlas.
4. **Polish** — gamepad support, save/progress, minimap navigation, sound and
   music, mobile performance presets.

## Interaction

- Orbit / zoom / pan with the mouse or touch; a gentle auto-orbit plays by default and pauses as
  soon as you touch the scene.
- Index of landmarks and map chips fly the camera to each site; `←` / `→` walk the tour, `Esc`
  returns to the overview.
- Day / Dusk lighting with warm windows, headlights and glowing river lamps.
- Toggle map labels, zoom, reset, and open “The model” for data notes.

## Data pipeline

`scripts/build_data.py` converts raw Overpass API extracts and terrarium elevation tiles into
`src/data/zakho.ts` (base64 blobs + landmark footprints). Coordinates are local metres
(x = east, y = north) from the slab centre; the scene uses 1 unit = 100 m.

## Attribution

- Map data © OpenStreetMap contributors, ODbL 1.0 (Overpass API).
- Elevation: AWS Terrain Tiles / Mapzen terrarium format (SRTM, NED).
- Rendering: three.js. The model is an atlas illustration with exaggerated heights, not a survey.
- Real CC0 low-poly GLB models in the playable layer: Quaternius & Kenney via [Mint free 3D models](https://github.com/mintdotgg/free-low-poly-models), CC0 1.0 (embedded by `scripts/embed_models.py`).

## Development

```bash
npm install
npm run dev      # local dev server
npm run build    # production build (single-file dist/index.html)
```
