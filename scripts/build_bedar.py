#!/usr/bin/env python3
"""
Bêdar supplement generator
==========================

The main pipeline (scripts/build_data.py) filled houses only inside mapped
residential/commercial land-use polygons and along streets within ~2.25 km of the
old centre.  Bêdar (بيدار / Bēdār), the neighbourhood on the western side of
Zakho, has a fully mapped street network but almost no residential land-use
polygons and only a couple of hundred mapped footprints, so it came out nearly
empty in the model.

This script reads a fresh Overpass extract of the Bêdar area (/tmp/bedar/raw.json)
and completes the quarter: houses are generated fronting the real streets and in
the blocks behind them, inside the mapped street fabric, clear of the river and
of everything already in the model.  It also exports the short stretch of mapped
roads west of the main extract's bbox, and picks an open site for the Bêdar
neighbourhood-centre model.

Output: src/data/bedar.ts   (same binary record format as src/data/zakho.ts)

Raw extract (c) OpenStreetMap contributors, ODbL 1.0.
"""
import json, math, base64, struct, random, re, os, sys
from collections import defaultdict

random.seed(20260214)

# ---------------------------------------------------------------- slab geometry (must match build_data.py)
LON0, LON1 = 42.645, 42.742
LAT0, LAT1 = 37.1145, 37.1700
LONC, LATC = (LON0 + LON1) / 2, (LAT0 + LAT1) / 2
MX = 111320 * math.cos(math.radians(LATC))
MY = 110940
HALF_X = (LON1 - LON0) / 2 * MX
HALF_Y = (LAT1 - LAT0) / 2 * MY
EDGE = 35

# generation region (lon0, lat0, lon1, lat1): the western quarter of the city
ROI = (42.6452, 37.1345, 42.6690, 37.1565)
# where the existing extract's road data ends (roads.json bbox started at lon 42.648)
OLD_WEST = 42.6485
SITE_TARGET = (42.6526, 37.1450)   # civic cluster: Bêdar primary school / mosque lanes
SITE_RADIUS = 98                   # metres kept clear for the neighbourhood-centre model
RAW = '/tmp/bedar/raw.json'
OUT = 'src/data/bedar.ts'

ROAD_CLASS = {'motorway': 0, 'motorway_link': 0, 'trunk': 1, 'trunk_link': 1, 'primary': 2, 'primary_link': 2,
              'secondary': 3, 'secondary_link': 3, 'tertiary': 4, 'tertiary_link': 4,
              'unclassified': 5, 'residential': 5, 'living_street': 5, 'pedestrian': 6,
              'service': 7, 'track': 8}
RESIDENTIAL_CLS = (5, 6)
DRAWN_CLS_MAX = 6
BTYPE = {'apartments': 12.0, 'terrace': 7.5, 'house': 7.0, 'school': 10.0, 'mosque': 11.0, 'church': 12.0,
         'industrial': 9.0, 'warehouse': 8.0, 'retail': 7.0, 'commercial': 10.0, 'roof': 4.0, 'garage': 3.5,
         'hospital': 12.0, 'hotel': 14.0, 'bungalow': 5.0, 'construction': 6.0, 'yes': 8.0}


def to_xy(lon, lat):
    return ((lon - LONC) * MX, (lat - LATC) * MY)


def b64(data):
    return base64.b64encode(bytes(data)).decode('ascii')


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


def clip_line_rect(pts, xmin, ymin, xmax, ymax):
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
        return ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, max(4, max(xs) - min(xs)), max(4, max(ys) - min(ys)), 0.0)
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
        return math.hypot(px - ax, py - ay), (ax, ay, 0.0)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
    cx, cy = ax + t * dx, ay + t * dy
    return math.hypot(px - cx, py - cy), (cx, cy, math.atan2(dy, dx))


# ---------------------------------------------------------------- load raw extract
data = json.load(open(RAW, encoding='utf-8'))
els = data['elements']

# ---------------------------------------------------------------- existing buildings from the main blob
src = open('src/data/zakho.ts', encoding='utf-8').read()
m = re.search(r'BUILDINGS_B64 = "([^"]+)"', src)
blob = base64.b64decode(m.group(1))
existing = []
for i in range(0, len(blob), 11):
    x, y, w, d, h, rot, var = struct.unpack_from('<hhHHBBB', blob, i)
    existing.append((x, y, w, d))
print('existing buildings in main blob:', len(existing))


def in_slab(x, y, margin=0):
    return abs(x) <= HALF_X - EDGE - margin and abs(y) <= HALF_Y - EDGE - margin


def in_roi(x, y):
    lon = LONC + x / MX; lat = LATC + y / MY
    return ROI[0] <= lon <= ROI[2] and ROI[1] <= lat <= ROI[3]


# ---------------------------------------------------------------- parse mapped features
mapped = []      # OSM footprints in the extract: dict(x,y,w,d,rot,h,lon)
roads = []       # dict(cls, pts, tags)
rivers = []      # list of polylines (m)
urban = []       # polygons (m) of residential/commercial/industrial land
pois = []
for e in els:
    t = e.get('tags', {})
    g = e.get('geometry')
    if e.get('type') == 'node':
        if t.get('name') and (t.get('place') or t.get('amenity') or t.get('tourism')):
            pois.append((t.get('place') or t.get('amenity') or t.get('tourism'), t['name'], e['lon'], e['lat']))
        continue
    if e.get('type') != 'way' or not g or len(g) < 2:
        continue
    if 'building' in t:
        pts = [to_xy(p['lon'], p['lat']) for p in g]
        if len(pts) < 4:
            continue
        cx, cy, w, d, ang = ombb(pts)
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
        mapped.append({'x': cx, 'y': cy, 'w': max(4, min(65535, round(w))), 'd': max(4, min(65535, round(d))),
                       'rot': (ang % (2 * math.pi)) / (2 * math.pi) * 256 % 256, 'h': max(3.0, min(25.0, h)),
                       'lon': sum(p['lon'] for p in g) / len(g), 'name': t.get('name', '')})
    if 'highway' in t:
        cls = ROAD_CLASS.get(t['highway'])
        if cls is None:
            continue
        roads.append({'cls': cls, 'pts': [to_xy(p['lon'], p['lat']) for p in g],
                      'lon0': min(p['lon'] for p in g)})
    if 'waterway' in t:
        rivers.append([to_xy(p['lon'], p['lat']) for p in g])
    if t.get('landuse') in ('residential', 'commercial', 'industrial'):
        urban.append([to_xy(p['lon'], p['lat']) for p in g])
    if t.get('natural') == 'water':
        urban.append([to_xy(p['lon'], p['lat']) for p in g]) if False else None

in_roi_mapped = [b for b in mapped if in_slab(b['x'], b['y'], 12) and in_roi(b['x'], b['y'])]
# Oversized mapped footprints (hospitals, halls, compounds) are not drawn as generic
# boxes; the ones we know are replaced by a purpose-built model (see BEDAR_META.hospital).
hospitals = [b for b in mapped if b.get('name', '').lower().find('hospital') >= 0 or 'نەخۆشخانا' in b.get('name', '')]
new_mapped_all = [b for b in mapped if b['lon'] < OLD_WEST and in_slab(b['x'], b['y'], 8)]
new_mapped = [b for b in new_mapped_all if b['w'] <= 60 and b['d'] <= 60]
skipped_big = [b for b in new_mapped_all if b['w'] > 60 or b['d'] > 60]
print('mapped buildings in extract:', len(mapped), '| in ROI:', len(in_roi_mapped), '| new (west of old bbox):', len(new_mapped_all), '| skipped oversized:', [(round(b['x']), round(b['y']), b['w'], b['d'], b.get('name')) for b in skipped_big])
# the hospital model is placed at the centroid of the mapped hospital footprint
hosp = None
if hospitals:
    hb = hospitals[0]
    hosp = {'x': round(hb['x']), 'y': round(hb['y'])}
print('road ways:', len(roads), '| drawn ways:', sum(1 for r in roads if r['cls'] <= DRAWN_CLS_MAX),
      '| rivers/streams:', len(rivers), '| urban polys:', len(urban))

res_len = 0.0
for r in roads:
    if r['cls'] in RESIDENTIAL_CLS:
        p = r['pts']
        for i in range(len(p) - 1):
            ax, ay = p[i]; bx, by = p[i + 1]
            mx, my = (ax + bx) / 2, (ay + by) / 2
            if in_roi(mx, my):
                res_len += math.hypot(bx - ax, by - ay)
print('residential-class streets inside ROI: %.1f km' % (res_len / 1000))

# ---------------------------------------------------------------- spatial indices
BCELL = 70
bhash = defaultdict(list)


def bkey(x, y):
    return (int(x // BCELL), int(y // BCELL))


def add_building(x, y, w, d):
    rec = (x, y, w, d)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            bhash[bkey(x + dx * BCELL * 0.6, y + dy * BCELL * 0.6)].append(rec)


for (x, y, w, d) in existing:
    add_building(x, y, w, d)


def collides(x, y, r, others=None):
    lst = others if others is not None else bhash.get(bkey(x, y), ())
    for (bx, by, bw, bd) in lst:
        if math.hypot(x - bx, y - by) < r + max(bw, bd) * 0.42:
            return True
    return False


RCELL = 110
rhash = defaultdict(list)


def rkey(x, y):
    return (int(x // RCELL), int(y // RCELL))


for r in roads:
    p = r['pts']
    for i in range(len(p) - 1):
        a, b = p[i], p[i + 1]
        idx = r['cls']
        for cx in range(int(math.floor(min(a[0], b[0]) / RCELL)), int(math.floor(max(a[0], b[0]) / RCELL)) + 1):
            for cy in range(int(math.floor(min(a[1], b[1]) / RCELL)), int(math.floor(max(a[1], b[1]) / RCELL)) + 1):
                rhash[(cx, cy)].append((a[0], a[1], b[0], b[1], idx))


def nearest_road(x, y, cls_max=DRAWN_CLS_MAX, search=2):
    best = (1e9, None, None)
    cx0, cy0 = int(x // RCELL), int(y // RCELL)
    for cx in range(cx0 - search, cx0 + search + 1):
        for cy in range(cy0 - search, cy0 + search + 1):
            for (ax, ay, bx, by, cls) in rhash.get((cx, cy), ()):
                if cls > cls_max:
                    continue
                d, info = dist_seg(x, y, ax, ay, bx, by)
                if d < best[0]:
                    best = (d, cls, info[2])
    return best


# river distance: flatten the polylines into short segments in a grid
WCELL = 120
whash = defaultdict(list)
for line in rivers:
    for i in range(len(line) - 1):
        a, b = line[i], line[i + 1]
        for cx in range(int(math.floor(min(a[0], b[0]) / WCELL)), int(math.floor(max(a[0], b[0]) / WCELL)) + 1):
            for cy in range(int(math.floor(min(a[1], b[1]) / WCELL)), int(math.floor(max(a[1], b[1]) / WCELL)) + 1):
                whash[(cx, cy)].append((a[0], a[1], b[0], b[1]))


def river_dist(x, y, search=3):
    best = 1e9
    cx0, cy0 = int(x // WCELL), int(y // WCELL)
    for cx in range(cx0 - search, cx0 + search + 1):
        for cy in range(cy0 - search, cy0 + search + 1):
            for (ax, ay, bx, by) in whash.get((cx, cy), ()):
                d, _ = dist_seg(x, y, ax, ay, bx, by)
                if d < best:
                    best = d
    return best


def in_urban(x, y):
    for poly in urban:
        xs = [p[0] for p in poly]; ys = [p[1] for p in poly]
        if x < min(xs) or x > max(xs) or y < min(ys) or y > max(ys):
            continue
        if point_in_poly(x, y, poly):
            return True
    return False


# ---------------------------------------------------------------- site for the neighbourhood centre
tx, ty = to_xy(*SITE_TARGET)
near_existing = [(x, y, w, d) for (x, y, w, d) in existing if math.hypot(x - tx, y - ty) < 420]
best_site = None
for gx in range(-26, 27):
    for gy in range(-26, 27):
        cx_, cy_ = tx + gx * 11, ty + gy * 11
        dist_t = math.hypot(cx_ - tx, cy_ - ty)
        if dist_t > 290 or not in_slab(cx_, cy_, 120) or not in_roi(cx_, cy_):
            continue
        dr, cls, _ = nearest_road(cx_, cy_)
        if dr < 26 or dr > 66:
            continue
        db = min([math.hypot(cx_ - x, cy_ - y) - 0.42 * max(w, d) for (x, y, w, d) in near_existing] + [80.0])
        if db < 16:
            continue
        if river_dist(cx_, cy_) < 90:
            continue
        score = min(db, 46) + 0.5 * min(dr, 46) - 0.05 * dist_t
        if best_site is None or score > best_site[0]:
            best_site = (score, cx_, cy_, db, dr)
site_x, site_y = (round(best_site[1]), round(best_site[2])) if best_site else (round(tx), round(ty))
print('site chosen: (%d, %d) m  clearance to buildings %.0f m, to road %.0f m' % (site_x, site_y, best_site[3] if best_site else -1, best_site[4] if best_site else -1))

# ---------------------------------------------------------------- house generator
new_b = []          # records [x, y, w, d, h10, rot, variant]
DBG = defaultdict(int)
ANCHOR_R = 330      # metres around mapped buildings / urban land where the quarter is completed
FLOORS = [1, 2, 2, 2, 3]
FLOOR_W = [22, 34, 22, 14, 8]


def accept(x, y, r=12.0, road_max=46.0):
    if not in_roi(x, y) or not in_slab(x, y, 10):
        DBG['out_of_roi'] += 1; return False
    if math.hypot(x - site_x, y - site_y) < SITE_RADIUS:
        DBG['site'] += 1; return False
    if river_dist(x, y) < 44:
        DBG['river'] += 1; return False
    dr, cls, _ = nearest_road(x, y)
    if cls is None or dr > road_max:
        DBG['road_far'] += 1; return False
    if dr < 8.6:
        DBG['road_near'] += 1; return False
    if collides(x, y, r):
        DBG['collision'] += 1; return False
    return True


def emit(x, y, w, d, floors, ang, variant=None):
    h = (floors * 3.2 + random.uniform(0.8, 1.8))
    rec = [round(x), round(y), max(8, round(w)), max(8, round(d)), max(30, min(255, round(h * 10))),
           round((ang % (2 * math.pi)) / (2 * math.pi) * 256) % 256,
           random.randrange(8) if variant is None else variant]
    new_b.append(rec)
    add_building(rec[0], rec[1], rec[2], rec[3])


# pass A — houses fronting the real streets
STEP_A = 18.0
for r in roads:
    if r['cls'] > DRAWN_CLS_MAX:
        continue
    p = r['pts']
    wide = 3.5 if r['cls'] <= 3 else 0.0
    for i in range(len(p) - 1):
        ax, ay = p[i]; bx, by = p[i + 1]
        L = math.hypot(bx - ax, by - ay)
        if L < 3.0:
            continue
        mx, my = (ax + bx) / 2, (ay + by) / 2
        if not in_roi(mx, my):
            continue
        ux, uy = (bx - ax) / L, (by - ay) / L
        t = random.uniform(0, STEP_A)
        while t < L:
            for side in (-1, 1):
                if random.random() < 0.10:
                    continue
                off = (random.uniform(10.5, 17.0) + wide) * side
                px = ax + ux * t - uy * off
                py = ay + uy * t + ux * off
                DBG['A_candidates'] += 1
                # highway classes carry traffic, not front doors: keep houses off them
                drm, clsm, _ = nearest_road(px, py)
                if clsm is not None and clsm <= 1 and drm < 26:
                    DBG['A_highway'] += 1; continue
                if not accept(px, py, r=11.0, road_max=52.0):
                    continue
                dr, cls, ang = nearest_road(px, py)
                w = random.uniform(13.5, 22.0)
                d = random.uniform(11.0, 16.5)
                floors = random.choices(FLOORS, weights=FLOOR_W)[0]
                ang2 = ang + random.choice([0, 0, math.pi / 2]) + random.uniform(-0.05, 0.05)
                emit(px, py, w, d, floors, ang2)
                DBG['A_kept'] += 1
            t += STEP_A * random.uniform(0.85, 1.2)

# pass B — blocks behind the street fronts
STEP_B = 24.0
x = -HALF_X + 40
while x < HALF_X - 40:
    y = -HALF_Y + 40
    while y < HALF_Y - 40:
        px = x + random.uniform(-8, 8); py = y + random.uniform(-8, 8)
        if not in_roi(px, py):
            y += STEP_B; continue
        DBG['B_candidates'] += 1
        dr, cls, ang = nearest_road(px, py)
        if cls is None or cls > DRAWN_CLS_MAX:
            y += STEP_B; continue
        # density falls away from the residential lanes
        if dr <= 150:
            p_keep = 0.72 if cls in RESIDENTIAL_CLS else 0.5
        elif dr <= 300:
            p_keep = 0.4 if cls in RESIDENTIAL_CLS else 0.22
        else:
            y += STEP_B; continue
        if random.random() > p_keep:
            DBG['B_prob'] += 1; y += STEP_B; continue
        if not accept(px, py, r=13.0, road_max=300.0):
            y += STEP_B; continue
        w = random.uniform(14.0, 22.0)
        d = random.uniform(11.0, 17.0)
        floors = random.choices(FLOORS, weights=FLOOR_W)[0]
        ang2 = ang + random.choice([0, 0, math.pi / 2]) + random.uniform(-0.06, 0.06)
        emit(px, py, w, d, floors, ang2)
        DBG['B_kept'] += 1
        y += STEP_B
    x += STEP_B

print('DBG', dict(DBG))
print('new generated houses:', len(new_b), '| new mapped footprints:', len(new_mapped))

# ---------------------------------------------------------------- roads missing from the main extract
# The main blob already contains ways that cross the old bbox edge, so only the
# stretches with no main road within ~4 m are added (no overlapping ribbons).
main_blob = base64.b64decode(re.search(r'ROADS_B64 = "([^"]+)"', src).group(1))
main_segs = []
o = 0
while o < len(main_blob):
    cnt = struct.unpack_from('<H', main_blob, o + 1)[0]; o += 3
    pts = [struct.unpack_from('<hh', main_blob, o + i * 4) for i in range(cnt)]; o += cnt * 4
    for i in range(cnt - 1):
        main_segs.append((pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]))
MCELL = 90
mhash = defaultdict(list)


def mkey(x, y):
    return (int(x // MCELL), int(y // MCELL))


for seg in main_segs:
    for cx in range(int(min(seg[0], seg[2]) // MCELL), int(max(seg[0], seg[2]) // MCELL) + 1):
        for cy in range(int(min(seg[1], seg[3]) // MCELL), int(max(seg[1], seg[3]) // MCELL) + 1):
            mhash[(cx, cy)].append(seg)


def main_road_dist(x, y):
    best = 1e9
    cx0, cy0 = int(x // MCELL), int(y // MCELL)
    for cx in range(cx0 - 1, cx0 + 2):
        for cy in range(cy0 - 1, cy0 + 2):
            for seg in mhash.get((cx, cy), ()):
                d, _ = dist_seg(x, y, seg[0], seg[1], seg[2], seg[3])
                if d < best:
                    best = d
    return best


def uncovered_runs(pts, step=22.0, tol=4.2):
    """Split a plain line into runs of sub-segments that no main road covers."""
    runs, cur = [], []
    for i in range(len(pts) - 1):
        ax, ay = pts[i]; bx, by = pts[i + 1]
        L = math.hypot(bx - ax, by - ay)
        n = max(1, int(round(L / step)))
        for k in range(n):
            p0 = (ax + (bx - ax) * k / n, ay + (by - ay) * k / n)
            p1 = (ax + (bx - ax) * (k + 1) / n, ay + (by - ay) * (k + 1) / n)
            mx, my = (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2
            if main_road_dist(mx, my) > tol:
                if not cur:
                    cur.append(p0)
                cur.append(p1)
            else:
                if len(cur) > 1:
                    runs.append(cur)
                cur = []
    if len(cur) > 1:
        runs.append(cur)
    return runs


roads_blob = bytearray()
kept_roads = 0
gap_len = 0.0
for r in roads:
    if r['cls'] > DRAWN_CLS_MAX:
        continue
    for run0 in clip_line_rect(r['pts'], -HALF_X + 12, -HALF_Y + 12, HALF_X - 12, HALF_Y - 12):
        for run in uncovered_runs(run0):
            sim = dp_simplify(run, 2.0 if r['cls'] <= 3 else 3.5)
            if len(sim) < 2:
                continue
            length = sum(math.hypot(sim[i + 1][0] - sim[i][0], sim[i + 1][1] - sim[i][1]) for i in range(len(sim) - 1))
            if length < 12.0:
                continue
            if len(sim) > 65535:
                continue
            roads_blob += struct.pack('<BH', r['cls'], len(sim))
            for (px, py) in sim:
                roads_blob += struct.pack('<hh', max(-32768, min(32767, round(px))), max(-32768, min(32767, round(py))))
            kept_roads += 1
            gap_len += length
print('supplement road stretches filling gaps in the main network:', kept_roads, '(%.2f km)' % (gap_len / 1000))

# ---------------------------------------------------------------- pack buildings blob
bld_blob = bytearray()
for (px, py, w, d, h10, rot, var) in new_b:
    bld_blob += struct.pack('<hhHHBBB', max(-32768, min(32767, px)), max(-32768, min(32767, py)), w, d, h10, rot, var)
for b in new_mapped:
    bld_blob += struct.pack('<hhHHBBB', max(-32768, min(32767, round(b['x']))), max(-32768, min(32767, round(b['y']))),
                            int(b['w']), int(b['d']), max(30, min(255, round(b['h'] * 10))), int(b['rot']), 3)
total_new = len(new_b) + len(new_mapped)

out = []
out.append('/* AUTO-GENERATED by scripts/build_bedar.py — do not edit by hand.\n'
           ' * Bêdar supplement: houses completed along the mapped street network of the western\n'
           ' * neighbourhood of Zakho, plus mapped footprints and roads west of the main extract.\n'
           ' * Map data (c) OpenStreetMap contributors, ODbL 1.0. */\n')
out.append('export const BEDAR_BUILDINGS_B64 = "' + b64(bld_blob) + '";\n')
out.append('export const BEDAR_ROADS_B64 = "' + b64(roads_blob) + '";\n')
out.append('export const BEDAR_META = ' + json.dumps({
    'site': {'x': site_x, 'y': site_y},
    'hospital': hosp,
    'houses': len(new_b), 'mapped': len(new_mapped), 'roads': kept_roads,
}, ensure_ascii=False) + ' as const;\n')
os.makedirs('src/data', exist_ok=True)
open(OUT, 'w', encoding='utf-8').write('\n'.join(out))
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')

# sample POIs near the site for editorial reference
print('POIs within 450 m of the site:')
for kind, name, lon, lat in pois:
    px, py = to_xy(lon, lat)
    if math.hypot(px - site_x, py - site_y) < 450:
        print('   ', kind, name[:52], round(lon, 5), round(lat, 5), int(math.hypot(px - site_x, py - site_y)), 'm')
