#!/usr/bin/env python3
"""
Build-time data pipeline for the Zakho 3D atlas.

Sources (fetched with the Overpass API via overpass.openstreetmap.fr and the
AWS Terrain Tiles terrarium set):
  /tmp/wide.json     waterways, trunk/primary/secondary roads, places, POIs (greater Zakho)
  /tmp/detail.json   building footprints + minor streets + landuse/leisure/natural (city + surroundings)
  /tmp/bld.json      every building footprint inside the slab
  /tmp/roads.json    every street inside the slab
  /tmp/osmtest.xml   central OSM extract used for landmark footprints
  /tmp/dem/heights.json  SRTM/NED-style elevation grid decoded from terrain tiles

Output: src/data/zakho.ts (compact base64 blobs + hero footprints + labels).

Coordinates: local metres, x = east, y = north, origin at the slab centre.
World units in the scene: 1 unit = 100 m.
"""
import json, math, base64, struct, random, sys
from collections import defaultdict
big_clear = []

random.seed(7)

LON0, LON1 = 42.645, 42.742
LAT0, LAT1 = 37.1145, 37.1700
LONC, LATC = (LON0 + LON1) / 2, (LAT0 + LAT1) / 2
MX = 111320 * math.cos(math.radians(LATC))      # metres per degree lon
MY = 110940                                     # metres per degree lat
HALF_X = (LON1 - LON0) / 2 * MX                 # ~4294 m
HALF_Y = (LAT1 - LAT0) / 2 * MY                 # ~3079 m
EDGE = 35                                       # keep a small unbuilt rim

def to_xy(lon, lat):
    return ((lon - LONC) * MX, (lat - LATC) * MY)

def in_box(x, y, margin=0):
    return abs(x) <= HALF_X - EDGE - margin and abs(y) <= HALF_Y - EDGE - margin

def b64(b):
    return base64.b64encode(bytes(b)).decode('ascii')

# ---------------------------------------------------------------- geometry helpers
def dp_simplify(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]; bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if L2 == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
                d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            stack.append((a, bi)); stack.append((bi, b))
    return [p for p, k in zip(pts, keep) if k]

def clip_poly_rect(poly, xmin, ymin, xmax, ymax):
    def clip_edge(pts, inside, inter):
        out = []
        n = len(pts)
        for i in range(n):
            a, b = pts[i], pts[(i + 1) % n]
            ia, ib = inside(a), inside(b)
            if ia:
                out.append(a)
                if not ib:
                    out.append(inter(a, b))
            elif ib:
                out.append(inter(a, b))
        return out
    def ix(xc):
        return lambda a, b: (xc, a[1] + (b[1] - a[1]) * (xc - a[0]) / (b[0] - a[0]))
    def iy(yc):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (yc - a[1]) / (b[1] - a[1]), yc)
    pts = list(poly)
    for inside, inter in ((lambda p: p[0] >= xmin, ix(xmin)), (lambda p: p[0] <= xmax, ix(xmax)),
                          (lambda p: p[1] >= ymin, iy(ymin)), (lambda p: p[1] <= ymax, iy(ymax))):
        if not pts:
            return []
        pts = clip_edge(pts, inside, inter)
    return pts

def clip_line_rect(pts, xmin, ymin, xmax, ymax):
    """Liang-Barsky: returns list of clipped runs."""
    runs, cur = [], []
    def clip_seg(a, b):
        x0, y0 = a; dx, dy = b[0] - x0, b[1] - y0
        t0, t1 = 0.0, 1.0
        for p, q in ((-dx, x0 - xmin), (dx, xmax - x0), (-dy, y0 - ymin), (dy, ymax - y0)):
            if p == 0:
                if q < 0:
                    return None
            else:
                r = q / p
                if p < 0:
                    if r > t1: return None
                    if r > t0: t0 = r
                else:
                    if r < t0: return None
                    if r < t1: t1 = r
        return ((x0 + t0 * dx, y0 + t0 * dy), (x0 + t1 * dx, y0 + t1 * dy), t0, t1)
    EPS = 1e-9
    for i in range(len(pts) - 1):
        res = clip_seg(pts[i], pts[i + 1])
        if res is None:
            if len(cur) > 1: runs.append(cur)
            cur = []
            continue
        p0, p1, t0, t1 = res
        if not cur or t0 > EPS:
            if len(cur) > 1: runs.append(cur)
            cur = [p0]
        cur.append(p1)
        if t1 < 1 - EPS:
            if len(cur) > 1: runs.append(cur)
            cur = []
    if len(cur) > 1: runs.append(cur)
    return runs

def poly_area(pts):
    s = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % len(pts)]
        s += x1 * y2 - x2 * y1
    return s / 2

def point_in_poly(x, y, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]; xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-18) + xi:
            inside = not inside
        j = i
    return inside

def dist_seg(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    if L2 == 0:
        return math.hypot(px - ax, py - ay), (ax, ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
    cx, cy = ax + t * dx, ay + t * dy
    return math.hypot(px - cx, py - cy), (cx, cy, math.atan2(dy, dx))

def convex_hull(points):
    pts = sorted(set(points))
    if len(pts) <= 2:
        return pts
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lower = []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    upper = []
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]

def ombb(points):
    """Oriented minimum bounding rectangle -> (cx, cy, w, d, angle)."""
    h = convex_hull(points)
    if len(h) < 3:
        xs = [p[0] for p in points]; ys = [p[1] for p in points]
        return ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, max(xs) - min(xs), max(ys) - min(ys), 0.0)
    best = None
    for i in range(len(h)):
        x1, y1 = h[i]; x2, y2 = h[(i + 1) % len(h)]
        ang = math.atan2(y2 - y1, x2 - x1)
        c, s = math.cos(ang), math.sin(ang)
        us = [(p[0] - x1) * c + (p[1] - y1) * s for p in h]
        vs = [-(p[0] - x1) * s + (p[1] - y1) * c for p in h]
        w, d = max(us) - min(us), max(vs) - min(vs)
        area = w * d
        if best is None or area < best[0]:
            uc, vc = (max(us) + min(us)) / 2, (max(vs) + min(vs)) / 2
            cx, cy = x1 + uc * c - vc * s, y1 + uc * s + vc * c
            best = (area, cx, cy, w, d, ang)
    _, cx, cy, w, d, ang = best
    if d > w:
        w, d = d, w
        ang += math.pi / 2
    ang = (ang + math.pi / 2) % math.pi - math.pi / 2
    return (cx, cy, w, d, ang)

# ---------------------------------------------------------------- load data
wide = json.load(open('/tmp/wide.json'))['elements']
detail = json.load(open('/tmp/detail.json'))['elements']
bld = json.load(open('/tmp/bld.json'))['elements']
roads_raw = json.load(open('/tmp/roads.json'))['elements']
dem = json.load(open('/tmp/dem/heights.json'))
raw = open('/tmp/osmtest.xml', encoding='utf-8').read()

# ---------------------------------------------------------------- rivers
rivers = []           # list of polylines in metres
river_names = []
for e in wide:
    t = e.get('tags', {}); g = e.get('geometry')
    if e.get('type') != 'way' or not g or t.get('waterway') != 'river':
        continue
    pts = [to_xy(p['lon'], p['lat']) for p in g]
    runs = clip_line_rect(pts, -HALF_X, -HALF_Y, HALF_X, HALF_Y)
    for run in runs:
        sim = dp_simplify(run, 2.0)
        length = sum(math.hypot(sim[i+1][0]-sim[i][0], sim[i+1][1]-sim[i][1]) for i in range(len(sim)-1))
        if length > 70:
            rivers.append(sim)
            river_names.append((t.get('name') or '', length))
rivers.sort(key=lambda r: -sum(math.hypot(r[i+1][0]-r[i][0], r[i+1][1]-r[i][1]) for i in range(len(r)-1)))
print('river runs:', [(round(L), n) for (n, L) in sorted(river_names, key=lambda q: -q[1])[:6]])
river_pts = [p for r in rivers for p in r]

# river spatial hash for distance queries
RCELL = 120
river_hash = defaultdict(list)
for r in rivers:
    for i in range(len(r) - 1):
        a, b = r[i], r[i + 1]
        for cx in range(int(math.floor(min(a[0], b[0]) / RCELL)), int(math.floor(max(a[0], b[0]) / RCELL)) + 1):
            for cy in range(int(math.floor(min(a[1], b[1]) / RCELL)), int(math.floor(max(a[1], b[1]) / RCELL)) + 1):
                river_hash[(cx, cy)].append((a[0], a[1], b[0], b[1]))

def river_dist(x, y, search=4):
    best = 1e9
    cx0, cy0 = int(x // RCELL), int(y // RCELL)
    for cx in range(cx0 - search, cx0 + search + 1):
        for cy in range(cy0 - search, cy0 + search + 1):
            for (ax, ay, bx, by) in river_hash.get((cx, cy), ()):
                d, _ = dist_seg(x, y, ax, ay, bx, by)
                if d < best: best = d
    return best

# ---------------------------------------------------------------- roads
ROAD_CLASS = {'motorway': 0, 'motorway_link': 0, 'trunk': 1, 'trunk_link': 1, 'primary': 2, 'primary_link': 2,
              'secondary': 3, 'secondary_link': 3, 'tertiary': 4, 'tertiary_link': 4,
              'unclassified': 5, 'residential': 5, 'living_street': 5, 'pedestrian': 6}
roads = []            # (cls, pts)
road_hash = defaultdict(list)
RCELL2 = 120
for e in roads_raw:
    t = e.get('tags', {}); g = e.get('geometry')
    if not g or 'highway' not in t:
        continue
    cls = ROAD_CLASS.get(t['highway'])
    if cls is None:
        continue
    pts = [to_xy(p['lon'], p['lat']) for p in g]
    merged = []
    for run in clip_line_rect(pts, -HALF_X + 12, -HALF_Y + 12, HALF_X - 12, HALF_Y - 12):
        sim = dp_simplify(run, 2.2 if cls <= 3 else 5.0)
        if len(sim) >= 2:
            merged.append(sim)
    for sim in merged:
        length = sum(math.hypot(sim[i+1][0]-sim[i][0], sim[i+1][1]-sim[i][1]) for i in range(len(sim)-1))
        if length < 14: continue
        roads.append((cls, sim))
        for i in range(len(sim) - 1):
            a, b = sim[i], sim[i + 1]
            for cx in range(int(math.floor(min(a[0], b[0]) / RCELL2)), int(math.floor(max(a[0], b[0]) / RCELL2)) + 1):
                for cy in range(int(math.floor(min(a[1], b[1]) / RCELL2)), int(math.floor(max(a[1], b[1]) / RCELL2)) + 1):
                    road_hash[(cx, cy)].append((a[0], a[1], b[0], b[1], cls))
print('roads kept:', len(roads), 'points:', sum(len(p) for _, p in roads))

def nearest_road(x, y, cls_max=6, search=2):
    best = (1e9, None)
    cx0, cy0 = int(x // RCELL2), int(y // RCELL2)
    for cx in range(cx0 - search, cx0 + search + 1):
        for cy in range(cy0 - search, cy0 + search + 1):
            for (ax, ay, bx, by, cls) in road_hash.get((cx, cy), ()):
                if cls > cls_max: continue
                d, info = dist_seg(x, y, ax, ay, bx, by)
                if d < best[0]: best = (d, info)
    return best

# ---------------------------------------------------------------- landuse / surfaces
CAT = {'residential': 0, 'commercial': 1, 'industrial': 2, 'farmland': 3, 'orchard': 4, 'forest': 5,
       'grass': 6, 'meadow': 6, 'park': 7, 'garden': 7, 'pitch': 8, 'stadium': 8, 'cemetery': 9, 'water': 10}
surfaces = []          # (cat, pts, area)
urban_polys = []       # residential/commercial/industrial only
excl_polys = []        # polygons where no infill buildings may go
leisure_stadium = []

for e in detail:
    t = e.get('tags', {}); g = e.get('geometry')
    if not g or len(g) < 4 or e.get('type') != 'way':
        continue
    cat = None
    if 'landuse' in t and t['landuse'] in CAT: cat = CAT[t['landuse']]
    elif 'leisure' in t and t['leisure'] in CAT: cat = CAT[t['leisure']]
    elif t.get('natural') in ('water', 'wood', 'scrub') and t['natural'] in CAT: cat = CAT[t['natural']]
    elif t.get('amenity') == 'grave_yard': cat = 9
    if cat is None:
        continue
    pts = [to_xy(p['lon'], p['lat']) for p in g]
    pts = clip_poly_rect(pts, -HALF_X + 8, -HALF_Y + 8, HALF_X - 8, HALF_Y - 8)
    if len(pts) < 3:
        continue
    area = abs(poly_area(pts))
    if area < (350 if cat in (7, 8, 9, 10) else 900):
        continue
    pts = dp_simplify(pts + [pts[0]], 5.0)[:-1]
    if len(pts) < 3: continue
    surfaces.append((cat, pts, area))
    if cat in (0, 1, 2):
        urban_polys.append((cat, pts, area))
    if cat in (7, 8, 9, 10, 4, 5, 3):
        excl_polys.append((cat, pts, area))
    if cat == 8 and t.get('leisure') == 'stadium':
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        leisure_stadium.append((sum(xs) / len(xs), sum(ys) / len(ys), area))
print('surface polys:', len(surfaces), 'urban:', [(c, round(a / 1e6, 2)) for c, p, a in urban_polys][:8])

# spatial hash for polygon tests
PCELL = 260
def build_poly_hash(polys):
    h = defaultdict(list)
    for idx, (cat, pts, area) in enumerate(polys):
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        for cx in range(int(math.floor(min(xs) / PCELL)), int(math.floor(max(xs) / PCELL)) + 1):
            for cy in range(int(math.floor(min(ys) / PCELL)), int(math.floor(max(ys) / PCELL)) + 1):
                h[(cx, cy)].append(idx)
    return h
urban_hash = build_poly_hash(urban_polys)
excl_hash = build_poly_hash(excl_polys)

def in_polys(x, y, polys, h):
    for idx in h.get((int(x // PCELL), int(y // PCELL)), ()):
        cat, pts, area = polys[idx]
        if point_in_poly(x, y, pts):
            return cat
    return None

# ---------------------------------------------------------------- buildings (OSM)
OVERRIDE_IDS = {}
def extract_way_ring(way_id):
    """Pull a way's node coordinates out of the central OSM XML extract."""
    import re, xml.etree.ElementTree as ET
    root = ET.fromstring(raw)
    nodes = {}
    for n in root.findall('node'):
        nodes[n.get('id')] = (float(n.get('lon')), float(n.get('lat')))
    for w in root.findall('way'):
        if w.get('id') == str(way_id):
            ring = [nodes[nd.get('ref')] for nd in w.findall('nd') if nd.get('ref') in nodes]
            tags = {t.get('k'): t.get('v') for t in w.findall('tag')}
            return ring, tags
    return None, None

def clip_ring(ring):
    pts = [to_xy(lon, lat) for lon, lat in ring if lon is not None]
    if len(pts) < 3: return []
    return pts

# hero footprints pulled from the detailed central extract
hero_ids = {
    'mosque_grand': 1120953115, 'cathedral_mar_gheorgis': 878936705,
    'church_mary': 878940087, 'church_armenian': 1289139650, 'kalha_zakho': 1316737342,
}
heroes = []
for kind, wid in hero_ids.items():
    ring, tags = extract_way_ring(wid)
    if not ring:
        print('!! hero way missing', kind, wid); continue
    pts = clip_ring(ring)
    cx, cy, w, d, ang = ombb(pts)
    heroes.append({'kind': kind, 'id': wid, 'x': round(cx, 1), 'y': round(cy, 1), 'w': round(w, 1),
                   'd': round(d, 1), 'rot': round(math.degrees(ang), 2),
                   'name': tags.get('name', ''), 'ring': [[round(px, 1), round(py, 1)] for px, py in pts]})
hero_xy = [(h['x'], h['y'], h['w'], h['d'], h['rot'], h['kind']) for h in heroes]
delal = to_xy(42.69457, 37.13654)
# large sites whose mapped buildings are replaced by custom models
big_sites = [(to_xy(42.67206, 37.14624), 195), (to_xy(42.68464, 37.1349), 108),
             (to_xy(42.67273, 37.15904), 150), (to_xy(42.69329, 37.16542), 135)]
core_xy = [(to_xy(42.6812, 37.1443), 120), (to_xy(42.6864, 37.1428), 110), (to_xy(42.6934, 37.1369), 95)]
for (cp, cr) in big_sites:
    big_clear.append((cp[0], cp[1], cr))
print('heroes:', [(h['kind'], round(h['x']), round(h['y']), round(h['w']), round(h['d']), round(h['rot'])) for h in heroes])

BTYPE = {'apartments': 12.0, 'terrace': 7.5, 'house': 7.0, 'school': 10.0, 'mosque': 11.0, 'church': 12.0,
         'cathedral': 16.0, 'industrial': 9.0, 'warehouse': 8.0, 'retail': 7.0, 'commercial': 10.0,
         'roof': 4.0, 'garage': 3.5, 'garages': 3.5, 'hospital': 12.0, 'hotel': 14.0, 'kindergarten': 6.0,
         'bungalow': 5.0, 'farm_auxiliary': 5.0, 'construction': 6.0, 'ruins': 4.0, 'yes': 8.0}
SKIP_HERO_IDS = set(hero_ids.values())
osm_buildings = []
for e in bld:
    t = e.get('tags', {}); g = e.get('geometry')
    if not g or len(g) < 4 or 'building' not in t:
        continue
    if e.get('id') in SKIP_HERO_IDS:
        continue
    pts = [to_xy(p['lon'], p['lat']) for p in g]
    cx, cy, w, d, ang = ombb(pts)
    if not in_box(cx, cy, 20):
        continue
    if not (4 <= w <= 120 and 4 <= d <= 90):
        # keep oversized compounds but clamp the long side
        w = min(w, 120); d = min(d, 90)
        if w < 4 or d < 4: continue
    h = None
    for key in ('height', 'building:height'):
        if key in t:
            try:
                h = float(str(t[key]).replace('m', '').strip()); break
            except Exception:
                pass
    if h is None and 'building:levels' in t:
        try:
            h = float(t['building:levels']) * 3.2 + 1.0
        except Exception:
            pass
    if h is None:
        h = BTYPE.get(t.get('building'), BTYPE.get('yes')) or 8.0
    h = max(3.0, min(25.0, h))
    # drop OSM buildings that sit under a hero landmark's footprint
    skip = False
    for (hx, hy, hw, hd, hrot, kind) in hero_xy:
        if math.hypot(cx - hx, cy - hy) < max(hw, hd) * 0.42 + 3:
            skip = True; break
    if not skip and math.hypot(cx - delal[0], cy - delal[1]) < 190:
        skip = True
    if not skip:
        for (qx, qy, qr) in big_clear:
            if math.hypot(cx - qx, cy - qy) < qr:
                skip = True; break
    if skip:
        continue
    variant = (hash((round(cx), round(cy))) % 8)
    osm_buildings.append([round(cx), round(cy), max(4, min(65535, round(w))), max(4, min(65535, round(d))),
                          max(30, min(255, round(h * 10))), round((ang % (2 * math.pi)) / (2 * math.pi) * 256) % 256,
                          variant])
print('OSM buildings kept:', len(osm_buildings))

# spatial hash of existing buildings
BCELL = 100
bcell_size = 100
def bkey(x, y): return (int(x // bcell_size), int(y // bcell_size))
bh = defaultdict(list)
for b in osm_buildings:
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            bh[bkey(b[0] + dx * 40, b[1] + dy * 40)].append(b)

def near_building(x, y, r):
    for b in bh.get(bkey(x, y), ()):
        if math.hypot(x - b[0], y - b[1]) < r + max(b[2], b[3]) * 0.45:
            return True
    return False

# hero keep-out circles (metres) for infill
hero_keepout = []
for (hx, hy, hw, hd, hrot, kind) in hero_xy:
    r = max(hw, hd) * 0.9 + (95 if kind in ('mosque_grand', 'cathedral_mar_gheorgis', 'kalha_zakho') else 75)
    hero_keepout.append((hx, hy, r))
# Delal bridge keep-out
hero_keepout.append((delal[0], delal[1], 185))
for (cp, cr) in core_xy:
    hero_keepout.append((cp[0], cp[1], cr))
for (cp, cr) in big_sites:
    hero_keepout.append((cp[0], cp[1], cr))
# Delal bridge keep-out
delal = to_xy(42.69457, 37.13654)
hero_keepout.append((delal[0], delal[1], 185))

# ---------------------------------------------------------------- procedural city infill
FLOOR_WEIGHTS = [1, 2, 2, 2, 3, 3, 3, 4, 4, 5]
infill = []
grid_hash = defaultdict(list)
DBG = defaultdict(int)

def existing_near(x, y, r):
    for b in grid_hash.get(bkey(x, y), ()):
        if math.hypot(x - b[0], y - b[1]) < r + max(b[2], b[3]) * 0.42:
            return True
    return False

def add_candidate(px, py, cat, rinfo, dens, kind):
    """Turn a vetted candidate plot into a building; returns True when kept."""
    road_ang = rinfo[2]
    w = random.uniform(15, 25) + 9 * dens
    d = random.uniform(12, 19) + 6 * dens
    if cat == 2:
        w, d = random.uniform(26, 48), random.uniform(20, 36)
    elif cat == 1 and dens > 0.35:
        w, d = w * 1.12, d * 1.04
    if kind == 'roadfront':
        w, d = random.uniform(14, 23), random.uniform(11, 17)
    floors = random.choices(FLOOR_WEIGHTS, weights=[6, 14, 16, 16, 15, 12, 8, 6, 3, 2])[0]
    if cat == 2:
        floors = random.choice([1, 1, 2, 2, 3])
    if kind == 'roadfront':
        floors = random.choices([1, 2, 2, 3], weights=[4, 9, 7, 3])[0]
    h = (floors * 3.2 + random.uniform(0.8, 2.0)) * (1.0 + 0.12 * dens)
    ang = road_ang + random.choice([0, 0, math.pi / 2]) + random.uniform(-0.06, 0.06)
    rec = [round(px), round(py), round(w), round(d), max(30, min(255, round(h * 10))),
           round((ang % (2 * math.pi)) / (2 * math.pi) * 256) % 256, random.randrange(8)]
    infill.append(rec)
    for bx in range(-1, 2):
        for by in range(-1, 2):
            grid_hash[bkey(px + bx * 45, py + by * 45)].append(rec)
    return True

def elev_at(x, y):
    lon, lat = LONC + x / MX, LATC + y / MY
    fx = (lon - dem['lonMin']) / (dem['lonMax'] - dem['lonMin']) * (dem['nx'] - 1)
    fy = (lat - dem['latMin']) / (dem['latMax'] - dem['latMin']) * (dem['ny'] - 1)
    if fx < 0 or fy < 0 or fx > dem['nx'] - 1 or fy > dem['ny'] - 1:
        return 9999.0
    x0, y0 = int(fx), int(fy)
    x1, y1 = min(x0 + 1, dem['nx'] - 1), min(y0 + 1, dem['ny'] - 1)
    tx, ty = fx - x0, fy - y0
    g = dem['grid']
    return ((g[y0][x0] * (1 - tx) + g[y0][x1] * tx) * (1 - ty) +
            (g[y1][x0] * (1 - tx) + g[y1][x1] * tx) * ty)

CORE = to_xy(42.690, 37.142)
for b in osm_buildings:
    grid_hash[bkey(b[0], b[1])].append(b)

def blocked(x, y):
    for (hx, hy, hr) in hero_keepout:
        if math.hypot(x - hx, y - hy) < hr:
            return True
    return False

# pass 1 — inside mapped urban landuse
STEP1 = 21
x = -HALF_X + 46
while x < HALF_X - 46:
    y = -HALF_Y + 46
    while y < HALF_Y - 46:
        px = x + random.uniform(-7, 7); py = y + random.uniform(-7, 7)
        DBG['pass1_candidates'] += 1
        cat = in_polys(px, py, urban_polys, urban_hash)
        if cat is None:
            y += STEP1; continue
        DBG['pass1_in_urban'] += 1
        if in_polys(px, py, excl_polys, excl_hash) is not None:
            DBG['excl_poly'] += 1; y += STEP1; continue
        if river_dist(px, py, 2) < 42:
            DBG['river'] += 1; y += STEP1; continue
        dr, rinfo = nearest_road(px, py, 5, 2)
        if rinfo is None or dr > 105:
            DBG['road_far'] += 1; y += STEP1; continue
        if dr < 9 + 0.42 * 14:
            DBG['road_near'] += 1; y += STEP1; continue
        if existing_near(px, py, 17):
            DBG['existing'] += 1; y += STEP1; continue
        if blocked(px, py):
            DBG['blocked'] += 1; y += STEP1; continue
        core_d = math.hypot(px - CORE[0], py - CORE[1])
        dens = max(0.0, 1.0 - core_d / 2100.0)
        add_candidate(px, py, cat, rinfo, dens, 'grid')
        y += STEP1
    x += STEP1

# pass 2 — houses lining the real street network, outside mapped urban landuse
STEP2 = 23
for cls, pts in roads:
    if cls > 5:
        continue
    # weight by class: main roads get fewer, more set-back houses
    for i in range(len(pts) - 1):
        ax, ay = pts[i]; bx, by = pts[i + 1]
        L = math.hypot(bx - ax, by - ay)
        if L < 3: continue
        ux, uy = (bx - ax) / L, (by - ay) / L
        t = random.uniform(0, STEP2)
        while t < L:
            for side in (-1, 1):
                if random.random() < 0.12: continue
                off = (random.uniform(15, 21) + (6 if cls <= 3 else 0)) * side
                px = ax + ux * t - uy * off; py = ay + uy * t + ux * off
                DBG['pass2_candidates'] += 1
                if not in_box(px, py, 8): continue
                if math.hypot(px - CORE[0], py - CORE[1]) > 2250: continue
                if elev_at(px, py) > 472: continue
                if in_polys(px, py, urban_polys, urban_hash) is not None:
                    DBG['pass2_urban_overlap'] += 1; continue
                if in_polys(px, py, excl_polys, excl_hash) is not None: continue
                if river_dist(px, py, 2) < 38: continue
                dr, rinfo = nearest_road(px, py, 6, 2)
                if rinfo is None or dr > 46 or dr < 10: continue
                if existing_near(px, py, 13): continue
                if blocked(px, py): continue
                core_d = math.hypot(px - CORE[0], py - CORE[1])
                dens = max(0.0, 1.0 - core_d / 2100.0)
                add_candidate(px, py, 0, rinfo, dens, 'roadfront')
            t += STEP2 * random.uniform(0.8, 1.25)

print('DBG', dict(DBG))
print('infill buildings:', len(infill), 'total:', len(infill) + len(osm_buildings))
all_buildings = osm_buildings + infill

# ---------------------------------------------------------------- label anchors
districts = []
for e in wide:
    t = e.get('tags', {})
    if e.get('type') != 'node' or t.get('place') not in ('neighbourhood', 'locality', 'suburb', 'quarter'):
        continue
    if not t.get('name'): continue
    x, y = to_xy(e['lon'], e['lat'])
    if not in_box(x, y, 60): continue
    districts.append({'name': t['name'], 'x': round(x), 'y': round(y)})
# de-duplicate by distance
dedup = []
for d in districts:
    if all(math.hypot(d['x'] - q['x'], d['y'] - q['y']) > 220 or d['name'] != q['name'] for q in dedup):
        dedup.append(d)
districts = dedup[:14]
print('district labels:', [(d['name'], d['x'], d['y']) for d in districts])

# cemetery centroid for the Qubad Pasha / Zakho cemetery landmark
cem = [(sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), area) for cat, pts, area in surfaces if cat == 9]
cem.sort(key=lambda c: math.hypot(c[0] - delal[0] + 100, c[1] - delal[1] - 100))
print('cemetery centroids:', [(round(a), round(b), round(ar)) for a, b, ar in cem])

# ---------------------------------------------------------------- pack blobs
def pack_points(fmt_prefix, pts):
    out = bytearray()
    for px, py in pts:
        out += struct.pack('<hh', max(-32768, min(32767, round(px))), max(-32768, min(32767, round(py))))
    return bytes(out)

roads_blob = bytearray()
for cls, pts in roads:
    roads_blob += struct.pack('<BH', cls, len(pts)) + pack_points('', pts)

surf_blob = bytearray()
for cat, pts, area in surfaces:
    surf_blob += struct.pack('<BH', cat, len(pts)) + pack_points('', pts)

river_blob = bytearray()
for r in rivers:
    river_blob += struct.pack('<H', len(r)) + pack_points('', r)

bld_blob = bytearray()
for b in all_buildings:
    bld_blob += struct.pack('<hhHHBBB', b[0], b[1], b[2], b[3], b[4], b[5], b[6])

h_base = 410.0
h_ints = []
for row in dem['grid']:
    for h in row:
        h_ints.append(max(0, min(65535, round((h - h_base) * 10))))
heights_blob = struct.pack('<%dH' % len(h_ints), *h_ints)

meta = {
    'bbox': {'lon0': LON0, 'lon1': LON1, 'lat0': LAT0, 'lat1': LAT1},
    'center': {'lon': LONC, 'lat': LATC},
    'metresPerDegLon': round(MX, 3), 'metresPerDegLat': MY,
    'halfX': round(HALF_X, 1), 'halfY': round(HALF_Y, 2),
    'hBase': h_base, 'hMin': round(min(min(r) for r in dem['grid']), 1), 'hMax': round(max(max(r) for r in dem['grid']), 1),
    'gridNx': dem['nx'], 'gridNy': dem['ny'],
    'demBbox': {'lon0': dem['lonMin'], 'lon1': dem['lonMax'], 'lat0': dem['latMin'], 'lat1': dem['latMax']},
    'counts': {'buildings': len(all_buildings), 'osmBuildings': len(osm_buildings), 'infill': len(infill),
               'roads': len(roads), 'surfaces': len(surfaces), 'rivers': len(rivers)},
    'delal': {'x': round(delal[0], 1), 'y': round(delal[1], 1)},
    'cemetery': [{'x': round(a, 1), 'y': round(b, 1)} for a, b, ar in sorted(cem, key=lambda c: -c[2])[:3]],
    'stadiums': [{'x': round(a, 1), 'y': round(b, 1)} for a, b, ar in sorted(leisure_stadium, key=lambda c: -c[2])[:3]],
}

out = []
out.append('/* AUTO-GENERATED by scripts/build_data.py — do not edit by hand.\n'
           ' * City data (c) OpenStreetMap contributors, ODbL 1.0. Elevation: AWS Terrain Tiles (SRTM/NED).\n'
           ' * Coordinates in the blobs are local metres (x east, y north) from the slab centre;\n'
           ' * world units in the scene are 1 unit = 100 m. */\n')
out.append('export const META = ' + json.dumps(meta, ensure_ascii=False, indent=1) + ' as const;\n')
out.append('export const HEIGHTS_B64 = "' + b64(heights_blob) + '";\n')
out.append('export const ROADS_B64 = "' + b64(roads_blob) + '";\n')
out.append('export const SURFACES_B64 = "' + b64(surf_blob) + '";\n')
out.append('export const RIVERS_B64 = "' + b64(river_blob) + '";\n')
out.append('export const BUILDINGS_B64 = "' + b64(bld_blob) + '";\n')
out.append('export const HEROES = ' + json.dumps(heroes, ensure_ascii=False) + ';\n')
out.append('export const DISTRICTS = ' + json.dumps(districts, ensure_ascii=False) + ';\n')

import os
os.makedirs('src/data', exist_ok=True)
open('src/data/zakho.ts', 'w', encoding='utf-8').write('\n'.join(out))
print('wrote src/data/zakho.ts', os.path.getsize('src/data/zakho.ts') // 1024, 'KB')
print(json.dumps(meta, ensure_ascii=False, indent=1))
