/**
 * Curated landmarks shown in the index, on the model and in the fly-to tour.
 * Positions come from OpenStreetMap features (hero footprints in the generated
 * data) or from OSM nodes; `mx`/`my` are local metres east/north of the slab centre.
 */
import { META, HEROES } from "./zakho";
import { BEDAR_META } from "./bedar";
import { EAST_META } from "./east";
import { NW_META } from "./nw";

const LON_C = META.center.lon;
const LON_K = META.metresPerDegLon;
const LAT_C = META.center.lat;
const LAT_K = META.metresPerDegLat;

const fromLonLat = (lon: number, lat: number): [number, number] => [
  (lon - LON_C) * LON_K,
  (lat - LAT_C) * LAT_K,
];

interface HeroInfo {
  x: number;
  y: number;
  w: number;
  d: number;
  rot: number;
}

const hero = (kind: string): HeroInfo => {
  const h = HEROES.find((x) => x.kind === kind);
  return h ? { x: h.x, y: h.y, w: h.w, d: h.d, rot: h.rot } : { x: 0, y: 0, w: 24, d: 24, rot: 0 };
};

export type LandmarkModel =
  | "delal"
  | "castle"
  | "mosque"
  | "cathedral"
  | "chapel"
  | "armenian"
  | "stadium"
  | "cemetery"
  | "campus"
  | "bedar";

export interface Landmark {
  id: string;
  name: string;
  local?: string;
  category: string;
  mx: number;
  my: number;
  model: LandmarkModel;
  /** Height of the label anchor / model top above the local ground, in world units. */
  height: number;
  blurb: string;
  facts: Array<[string, string]>;
  /** Camera preset: distance from target, polar angle and azimuth in degrees. */
  view: { dist: number; polar: number; az: number };
}

const corniche = fromLonLat(42.6924, 37.13666);
const technical = fromLonLat(42.69329, 37.16542);
const military = fromLonLat(42.67273, 37.15904);
const bazaar = fromLonLat(42.6862, 37.1428);
const cemetery = META.cemetery[1] ?? META.cemetery[0];
const stadium = META.stadiums[0] ?? { x: -1887, y: 412 };
const mosque = hero("mosque_grand");
const cathedral = hero("cathedral_mar_gheorgis");
const churchMary = hero("church_mary");
const churchArmenian = hero("church_armenian");
const castle = hero("kalha_zakho");

export const LANDMARKS: Landmark[] = [
  {
    id: "delal",
    name: "Pira Delal",
    local: "پڕا دەلال",
    category: "Monument",
    mx: META.delal.x,
    my: META.delal.y,
    model: "delal",
    height: 0.62,
    blurb:
      "A 115-metre stone bridge of five arches, lifted some sixteen metres above the Little Khabur. The stonework we see is dated to the Abbasid era, though the crossing is older still. Legend says Delal, the builder's beloved, was buried beneath the central span so that the bridge would never fall.",
    facts: [
      ["Span", "115 m · five arches"],
      ["Deck", "About 16 m above the water"],
      ["River", "Little Khabur"],
    ],
    view: { dist: 6.2, polar: 66, az: 35 },
  },
  {
    id: "castle",
    name: "Kalha Zakho",
    local: "کەلها زاخۆ",
    category: "Fortress",
    mx: castle.x,
    my: castle.y,
    model: "castle",
    height: 1.45,
    blurb:
      "Zakho Castle, seat of the Badinan princes, raised on older foundations above the west bank of the Khabur and enlarged under Prince Ali Khan. A stout round tower and fragments of curtain wall are all that remain today.",
    facts: [
      ["Period", "Badinan emirate"],
      ["Remains", "Round tower and ramparts"],
    ],
    view: { dist: 7.0, polar: 57, az: 40 },
  },
  {
    id: "mosque",
    name: "Grand Mosque of Zakho",
    local: "مزگەوتی گەورەی زاخۆ",
    category: "Faith",
    mx: mosque.x,
    my: mosque.y,
    model: "mosque",
    height: 1.2,
    blurb:
      "The city's principal mosque stands in the old bazaar quarter, a short walk from the river and the castle. Its prayer hall, dome and minaret form the pivot of Zakho's commercial heart.",
    facts: [
      ["District", "Old bazaar quarter"],
      ["Role", "Friday mosque"],
    ],
    view: { dist: 6.8, polar: 57, az: 24 },
  },
  {
    id: "cathedral",
    name: "Cathedral of Mar Gheorgis",
    local: "كاتدرائية مار كوركيس",
    category: "Faith",
    mx: cathedral.x,
    my: cathedral.y,
    model: "cathedral",
    height: 1.3,
    blurb:
      "The Chaldean Catholic cathedral in Mahalat al-Nasara, the Christian quarter of Zakho. The town has long been a Chaldean episcopal seat, and its churches cluster in the lanes west of the centre.",
    facts: [
      ["Church", "Chaldean Catholic"],
      ["Quarter", "Mahalat al-Nasara"],
    ],
    view: { dist: 6.8, polar: 57, az: 24 },
  },
  {
    id: "corniche",
    name: "Delal Corniche",
    local: "دەلال کۆرنیش",
    category: "Waterfront",
    mx: corniche[0],
    my: corniche[1],
    model: "campus",
    height: 0.55,
    blurb:
      "Riverside gardens and promenades beside the bridge, where Zakho gathers on summer evenings. The Little Khabur comes down from the Turkish border hills, loops through the city and continues eastward toward the Tigris.",
    facts: [
      ["River", "Little Khabur"],
      ["Course", "Enters from the north, leaves east"],
    ],
    view: { dist: 7.6, polar: 60, az: 38 },
  },
  {
    id: "cemetery",
    name: "Zakho Cemetery & Qubad Pasha Pavilion",
    category: "Cemetery",
    mx: cemetery.x,
    my: cemetery.y,
    model: "cemetery",
    height: 0.85,
    blurb:
      "In the old cemetery near the centre stands the hexagonal pavilion of Qubad Pasha, a small stone kiosk with six windows and a single gate. The surrounding graves lie in the shade of cypresses below the castle.",
    facts: [
      ["Pavilion", "Hexagonal, six windows"],
      ["Position", "Old city, above the bridge"],
    ],
    view: { dist: 6.6, polar: 55, az: 28 },
  },
  {
    id: "stadium",
    name: "Zakho International Stadium",
    category: "Sport",
    mx: stadium.x,
    my: stadium.y,
    model: "stadium",
    height: 0.95,
    blurb:
      "Home ground of Zakho SC and the city's largest arena, set on the valley floor west of the river. Floodlit football on a warm evening is one of the constants of Zakho life.",
    facts: [
      ["Tenant", "Zakho SC"],
      ["District", "West Zakho"],
    ],
    view: { dist: 9.0, polar: 57, az: 40 },
  },
  {
    id: "technical",
    name: "Zakho Technical Institute",
    category: "Campus",
    mx: technical[0],
    my: technical[1],
    model: "campus",
    height: 1.0,
    blurb:
      "A campus of technical colleges on the northern side of the city. The University of Zakho was founded in 2010 from an earlier institute; education remains one of the district's largest employers.",
    facts: [
      ["Founded", "University of Zakho, 2010"],
      ["District", "North Zakho"],
    ],
    view: { dist: 9.6, polar: 57, az: 28 },
  },
  {
    id: "military",
    name: "Second Military College",
    category: "Campus",
    mx: military[0],
    my: military[1],
    model: "campus",
    height: 1.0,
    blurb:
      "A large military campus with parade ground, lecture halls and student housing in the north-western districts. Its long roofs are among the largest single buildings in the city.",
    facts: [
      ["Use", "Officer cadet college"],
      ["District", "North-west Zakho"],
    ],
    view: { dist: 9.6, polar: 57, az: 28 },
  },
  {
    id: "bazaar",
    name: "Old Bazaar Quarter",
    category: "Quarter",
    mx: bazaar[0],
    my: bazaar[1],
    model: "campus",
    height: 0.55,
    blurb:
      "Dense lanes of small shops around the Grand Mosque that made Zakho a crossroads of trade between the northern mountains and the Mesopotamian plain. The old town still follows the shape of its bazaar.",
    facts: [
      ["Character", "Lanes, souk, caravanserai trade"],
      ["Position", "North of Pira Delal"],
    ],
    view: { dist: 8.2, polar: 57, az: 28 },
  },
  {
    id: "bedar",
    name: "Bêdar",
    local: "بێدار",
    category: "Neighbourhood",
    mx: BEDAR_META.site.x,
    my: BEDAR_META.site.y,
    model: "bedar",
    height: 1.0,
    blurb:
      "Bêdar — also written Bidar or Baydār — spreads over the western end of Zakho on the flat valley floor at about 433 metres. Its lanes are long and its blocks are low: schools, a mosque, a clinic and a hospital are mapped among the houses. Because the map holds Bêdar's streets but few footprints, the quarter is completed here with houses raised along its real lanes, and its two civic anchors rebuilt in miniature.",
    facts: [
      ["Position", "Western Zakho, valley floor"],
      ["Elevation", "About 433 m"],
      ["Also known as", "Bidar · Baydār · Bēdār"],
      ["Hospital", "Bêdar Hospital, on the western approach"],
    ],
    view: { dist: 10.2, polar: 56, az: 30 },
  },
];

export const landmarkById = (id: string): Landmark | undefined => LANDMARKS.find((l) => l.id === id);

/** Extra, non-interactive hero models built from small OSM footprints. */
export const MINOR_CHURCHES = {
  mary: { mx: churchMary.x, my: churchMary.y, w: churchMary.w, d: churchMary.d, rot: churchMary.rot },
  armenian: { mx: churchArmenian.x, my: churchArmenian.y, w: churchArmenian.w, d: churchArmenian.d, rot: churchArmenian.rot },
};

export const HERO_FOOTPRINTS = {
  mosque, cathedral, castle, churchMary, churchArmenian,
};

const BEDAR_TOTAL = BEDAR_META.houses + BEDAR_META.mapped;
const EAST_TOTAL = EAST_META.houses + EAST_META.mapped;
const NW_TOTAL = NW_META.houses + NW_META.mapped;

export const CITY_STATS = {
  buildings: META.counts.buildings + BEDAR_TOTAL + EAST_TOTAL + NW_TOTAL,
  /** Mapped OpenStreetMap footprints, including those added by the supplements. */
  mapped: META.counts.osmBuildings + BEDAR_META.mapped + EAST_META.mapped + NW_META.mapped,
  /** Houses generated along real streets, including the Bêdar, eastern and north-west supplements. */
  generated: META.counts.infill + BEDAR_META.houses + EAST_META.houses + NW_META.houses,
  roads: META.counts.roads + BEDAR_META.roads + EAST_META.roads + NW_META.roads,
  surfaces: META.counts.surfaces,
  relief: Math.round(META.hMax - META.hMin),
  area: ((META.bbox.lon1 - META.bbox.lon0) * META.metresPerDegLon / 1000 *
    ((META.bbox.lat1 - META.bbox.lat0) * META.metresPerDegLat / 1000)),
  elevation: 440,
  lat: 37.1436,
  lon: 42.6819,
};

export type { META };
