# Usage: python3 tools/country-map.py ne_50m_admin_0_countries.geojson assets/countries-1024.png assets/country-codes.json 1024
# Rasterise Natural Earth admin-0 polygons into an equirectangular country index map.
# Output: countries-WxH.png (grey value = index, 0 = none) + codes JSON (index -> ISO alpha-2).
import json, sys
import numpy as np
from PIL import Image, ImageDraw

src, out_png, out_codes, W = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
H = W // 2
data = json.load(open(src))

def code(p):
    for k in ('ISO_A2_EH', 'ISO_A2'):
        v = p.get(k)
        if v and v != '-99':
            return v
    return None

def xy(lng, lat):
    return ((lng + 180) / 360 * W, (90 - lat) / 180 * H)

def area(ring):
    a = 0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        a += x1 * y2 - x2 * y1
    return abs(a) / 2

feats = []
for f in data['features']:
    c = code(f['properties'])
    if not c:
        continue
    g = f['geometry']
    polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
    feats.append((c, polys, sum(area(p[0]) for p in polys)))

codes = sorted({c for c, _, _ in feats})
assert len(codes) < 255
index = {c: i + 1 for i, c in enumerate(codes)}
img = Image.new('L', (W, H), 0)
draw = ImageDraw.Draw(img)
for c, polys, _ in sorted(feats, key=lambda t: -t[2]):  # large first, enclaves drawn over them
    for poly in polys:
        draw.polygon([xy(*pt[:2]) for pt in poly[0]], fill=index[c])
        for hole in poly[1:]:
            draw.polygon([xy(*pt[:2]) for pt in hole], fill=0)

# Grow countries 2 px into the sea so coastal land dots still find their country.
a = np.array(img)
for _ in range(2):
    grown = a.copy()
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        sh = np.roll(np.roll(a, dy, 0), dx, 1)  # wraps east-west (correct), not north-south:
        if dy == 1: sh[0] = 0
        if dy == -1: sh[-1] = 0
        grown = np.where((grown == 0) & (sh > 0), sh, grown)
    a = grown
Image.fromarray(a.astype(np.uint8), 'L').save(out_png, optimize=True)
json.dump(codes, open(out_codes, 'w'), separators=(',', ':'))
print(len(codes), 'countries')
