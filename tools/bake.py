"""Bake real map data for one region of the game.

    python tools/bake.py phewa        -> public/data/phewa/*
    python tools/bake.py nepal        -> public/data/nepal/*
    python tools/bake.py textures     -> public/data/textures/*  (also: stars)

Sources: Copernicus DEM GLO-30/90, Sentinel-2 L2A, ESA WorldCover 2021, OpenStreetMap,
NASA Blue Marble. Runs in GitHub Actions (.github/workflows/bake.yml).

Every raster is resampled to a flat metric grid centred on the region. Row 0 is north.
World axes in the game: +x east, +z south, metres.
"""
import concurrent.futures as cf
import gzip
import io
import json
import math
import os
import sys
import time
from dataclasses import dataclass
from pathlib import Path

os.environ.update(AWS_NO_SIGN_REQUEST='YES', GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',
                  GDAL_HTTP_MERGE_CONSECUTIVE_RANGES='YES', GDAL_HTTP_MAX_RETRY='5',
                  GDAL_HTTP_RETRY_DELAY='1', VSI_CACHE='TRUE')

import numpy as np
import rasterio
import requests
from PIL import Image
from pyproj import Transformer
from rasterio.crs import CRS
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.warp import reproject
from scipy import ndimage as ndi

UA = {'User-Agent': 'hulaki-map-bake/1.0'}
OUT = Path(__file__).resolve().parent.parent / 'public' / 'data'

# near: side of the playable square in metres. mid and far are the scenery around it.
REGIONS = {
    'phewa': dict(lat=28.2225, lon=83.9465, near=6144),
    'bhaktapur': dict(lat=27.6717, lon=85.4288, near=2048),
    'kagbeni': dict(lat=28.8300, lon=83.7790, near=6144),
    'langtang': dict(lat=28.2140, lon=85.4950, near=6144),
    'khumbu': dict(lat=27.9890, lon=86.8290, near=4096, snowy=1),
}
MID, MID_N = 46080, 1536   # 30 m per sample, the native resolution of the elevation model
FAR, FAR_N = 163840, 1024  # 160 m per sample
SAT_N = 2048
YEARS = range(2018, 2026)


@dataclass
class Grid:
    lat: float
    lon: float
    size: float
    n: int

    @property
    def crs(self):
        return CRS.from_proj4(f'+proj=aeqd +lat_0={self.lat} +lon_0={self.lon} +datum=WGS84 +units=m +no_defs')

    @property
    def res(self):
        return self.size / self.n

    @property
    def transform(self):
        return from_origin(-self.size / 2, self.size / 2, self.res, self.res)

    def bbox(self, pad=0.0):
        t = Transformer.from_crs(self.crs, 4326, always_xy=True)
        h = self.size / 2 + pad
        s = np.linspace(-h, h, 9)
        lon, lat = t.transform(np.r_[s, s, s * 0 - h, s * 0 + h], np.r_[s * 0 - h, s * 0 + h, s, s])
        return [float(lon.min()), float(lat.min()), float(lon.max()), float(lat.max())]


def log(*a):
    print(f'[{time.strftime("%H:%M:%S")}]', *a, flush=True)


def warp(url, g, resampling, nodata=0, ovr=None):
    kw = {} if ovr is None else {'overview_level': ovr}
    for attempt in range(4):
        try:
            with rasterio.open(url, **kw) as src, WarpedVRT(
                    src, crs=g.crs, transform=g.transform, width=g.n, height=g.n,
                    resampling=resampling, src_nodata=nodata, nodata=nodata) as v:
                return v.read(1)
        except rasterio.errors.RasterioIOError:
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))


# ---------------------------------------------------------------- elevation

def dem(g, arc=10):
    """Copernicus DEM on the grid. arc 10 = 30 m product, 30 = 90 m product."""
    w, s, e, n = g.bbox(2000)
    lats, lons = range(math.floor(n), math.floor(s) - 1, -1), range(math.floor(w), math.floor(e) + 1)
    bucket = 'copernicus-dem-30m' if arc == 10 else 'copernicus-dem-90m'
    ovr = None if g.res < 60 else 1

    def tile(lat, lon):
        name = f'Copernicus_DSM_COG_{arc}_N{lat:02d}_00_E{lon:03d}_00_DEM'
        kw = {} if ovr is None else {'overview_level': ovr}
        with rasterio.open(f'https://{bucket}.s3.amazonaws.com/{name}/{name}.tif', **kw) as src:
            return src.read(1), src.transform

    with cf.ThreadPoolExecutor(8) as ex:
        tiles = {k: ex.submit(tile, *k) for k in [(a, o) for a in lats for o in lons]}
    first = tiles[(lats[0], lons[0])].result()
    mosaic = np.block([[tiles[(a, o)].result()[0] for o in lons] for a in lats]).astype(np.float32)
    out = np.zeros((g.n, g.n), np.float32)
    reproject(mosaic, out, src_transform=first[1], src_crs=CRS.from_epsg(4326),
              dst_transform=g.transform, dst_crs=g.crs,
              resampling=Resampling.cubic if g.res < 60 else Resampling.average)
    log(f'dem {g.size/1000:.0f} km: {out.min():.0f} to {out.max():.0f} m')
    return out


def save_heights(path, h, step):
    """uint16 heights, predicted from three neighbours, split into byte planes, gzipped."""
    lo = math.floor(float(h.min()))
    q = np.round((h - lo) / step).astype(np.int32)
    d = q.copy()
    d[1:, 1:] = q[1:, 1:] - q[1:, :-1] - q[:-1, 1:] + q[:-1, :-1]
    d[0, 1:] = q[0, 1:] - q[0, :-1]
    d[1:, 0] = q[1:, 0] - q[:-1, 0]
    z = ((d << 1) ^ (d >> 31)).astype(np.uint16).ravel()  # zigzag keeps small residuals small
    path.write_bytes(gzip.compress((z & 255).astype(np.uint8).tobytes() + (z >> 8).astype(np.uint8).tobytes(), 9))
    log(path.name, f'{path.stat().st_size/1024:.0f} KB')
    return dict(n=h.shape[0], min=lo, step=step)


# ---------------------------------------------------------------- satellite colour

def stac(bbox, start, end, cloud):
    body = dict(collections=['sentinel-2-l2a'], bbox=bbox, datetime=f'{start}T00:00:00Z/{end}T23:59:59Z',
                query={'eo:cloud_cover': {'lt': cloud}}, limit=200)
    for attempt in range(5):
        r = requests.post('https://earth-search.aws.element84.com/v1/search', json=body, headers=UA, timeout=60)
        if r.ok:
            return r.json()['features']
        time.sleep(3 * (attempt + 1))
    r.raise_for_status()


def sun_vec(it):
    p = it['properties']
    el, az = math.radians(p['view:sun_elevation']), math.radians(p['view:sun_azimuth'])
    return np.array([math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)])  # east, north, up


def cast_shadow(h, res, s):
    """True where terrain blocks the sun."""
    out = np.zeros(h.shape, bool)
    horiz = math.hypot(s[0], s[1])
    reach = min(6000.0, float(np.ptp(h)) * horiz / s[2])
    for k in range(1, int(reach / (res * 1.5)) + 1):
        d = k * 1.5
        dx, dy = s[0] / horiz * d, -s[1] / horiz * d
        moved = ndi.shift(h, (-dy, -dx), order=0, mode='nearest')
        out |= moved > h + d * res * s[2] / horiz
    return out


def pick_days(g, days, want, snowy):
    """Greedy choice: each new day should add clear, snow-free pixels where we still have few."""
    small = Grid(g.lat, g.lon, g.size, 160)

    def look(day):
        ok, snow = np.zeros((160, 160), bool), np.zeros((160, 160), bool)
        for it in days[day]:
            scl = warp(it['assets']['scl']['href'], small, Resampling.nearest, ovr=2)
            ok |= np.isin(scl, [2, 4, 5, 6, 7, 11])
            snow |= scl == 11
        return ok, snow

    keys = list(days)
    with cf.ThreadPoolExecutor(16) as ex:
        seen = dict(zip(keys, ex.map(look, keys)))
    count, chosen = np.zeros((160, 160)), []
    for _ in range(want):
        best = max((k for k in keys if k not in chosen), default=None,
                   key=lambda k: (seen[k][0] / (1 + count) ** 1.5).mean() * (1 - snowy * seen[k][1].mean()))
        if best is None:
            break
        chosen.append(best)
        count += seen[best][0]
    log('days', [(d[0], round(float(seen[d][0].mean()), 2), round(float(seen[d][1].mean()), 2)) for d in chosen],
        'min cover', count.min())
    return chosen


def season(g, h, seasons, want, snowy, pct):
    """Median-like colour of sunlit, cloud-free pixels, plus how many samples each pixel had."""
    items = []
    with cf.ThreadPoolExecutor(8) as ex:
        for f in ex.map(lambda y: stac(g.bbox(), f'{y}-{seasons[0]}', f'{y}-{seasons[1]}', 35), YEARS):
            items += f
    days = {}
    for it in items:
        days.setdefault((it['properties']['datetime'][:10], it['properties'].get('s2:datatake_id', '')[:4]), []).append(it)
    log(f'{seasons}: {len(items)} scenes on {len(days)} days')
    best = pick_days(g, days, want, snowy)
    ovr = {True: None, False: 0}[g.res < 15] if g.res < 30 else 2
    ny, nx = np.gradient(ndi.gaussian_filter(h, max(1.0, 45 / g.res)), g.res)
    norm = np.sqrt(nx * nx + ny * ny + 1)
    lit = np.full((len(best), 3, g.n, g.n), np.nan, np.float32)
    dim = np.full((len(best), 3, g.n, g.n), np.nan, np.float32)

    def day_colour(k):
        refl, scl = np.zeros((3, g.n, g.n), np.float32), np.zeros((g.n, g.n), np.uint8)
        for it in days[best[k]]:
            s = warp(it['assets']['scl']['href'], g, Resampling.nearest, ovr=1 if ovr == 2 else None)
            put = (scl == 0) & (s > 0)
            applied = it['properties'].get('earthsearch:boa_offset_applied')
            base = float(it['properties'].get('s2:processing_baseline', '0') or 0)
            off = 0.0 if applied or base < 4 else -0.1
            for b, name in enumerate(('red', 'green', 'blue')):
                dn = warp(it['assets'][name]['href'], g, Resampling.cubic if g.res < 15 else Resampling.average, ovr=ovr)
                refl[b][put] = (dn.astype(np.float32) * 1e-4 + off)[put]
            scl[put] = s[put]
        sv = sun_vec(days[best[k]][0])
        cos_i = np.clip((-nx * sv[0] + ny * sv[1] + sv[2]) / norm, 0, 1)  # rows run south
        shade = cast_shadow(h, g.res, sv) if g.res > 15 else cos_i < 0
        c = 0.42
        gain = np.clip((sv[2] + c) / (np.where(shade, 0, cos_i) + c), 0.6, 2.6)
        bad = ndi.binary_dilation(np.isin(scl, [0, 1, 3, 8, 9, 10]), iterations=2)
        out = np.clip(refl, 0.002, 1.2) * gain
        out[:, bad] = np.nan
        dark = shade | (cos_i < 0.22)
        lit[k] = np.where(dark, np.nan, out)
        # light in shadow comes from the blue sky, so pull it back towards the red
        dim[k] = out * np.array([1.1, 1.0, 0.8], np.float32)[:, None, None]

    with cf.ThreadPoolExecutor(3) as ex:
        list(ex.map(day_colour, range(len(best))))

    def blend(stack):
        lum = stack.sum(1)
        order, cnt = np.argsort(lum, axis=0), np.isfinite(lum).sum(0)  # NaN sorts last
        out = np.zeros((3, g.n, g.n), np.float32)
        for off, w in ((-1, 0.25), (0, 0.5), (1, 0.25)):
            k = np.clip(np.floor((cnt - 1) * pct).astype(int) + off, 0, np.maximum(cnt - 1, 0))
            pick = np.take_along_axis(order, k[None], 0)
            out += w * np.nan_to_num(np.take_along_axis(stack, pick[:, None].repeat(3, 1), 0)[0])
        return out, cnt

    return blend(lit), blend(dim)


def composite(g, h, want, snowy):
    """Autumn colour where the sun reached the ground, spring where it did not, shadow colour as a last resort."""
    pct = 0.42 - 0.17 * snowy
    months = ('11-01', '12-25') if snowy else ('10-01', '12-05')
    (autumn, n_a), (dim, n_d) = season(g, h, months, want, snowy, pct)
    out, cnt = autumn, n_a
    if g.res < 30 and (n_a < 2).mean() > 0.01:
        (spring, n_s), _ = season(g, h, ('04-10', '06-05'), 6, max(snowy, 0.7), 0.3)
        w = ndi.gaussian_filter((n_a < 2).astype(np.float32), 2.5) * (n_s > 0)
        w = np.where(n_a == 0, (n_s > 0).astype(np.float32), w)
        out, cnt = out * (1 - w) + spring * w, n_a + n_s
    use = (cnt == 0) & (n_d > 0)
    out = np.where(use, dim, out)
    hole = (cnt == 0) & (n_d == 0)
    if hole.any():
        idx = ndi.distance_transform_edt(hole, return_distances=False, return_indices=True)
        out = out[:, idx[0], idx[1]]
    log(f'composite {g.size/1000:.0f} km, shadow {use.mean():.3f}, holes {hole.mean():.4f}, mean {out.mean((1, 2)).round(3)}')
    return out


def save_colour(path, refl, quality=86):
    lin = np.clip(np.moveaxis(refl, 0, -1), 0, 1)
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(np.maximum(lin, 1e-6), 1 / 2.4) - 0.055)
    im = Image.fromarray((srgb * 255 + 0.5).astype(np.uint8))
    im.save(path, quality=quality, method=6)
    log(path.name, f'{path.stat().st_size/1024:.0f} KB')
    return im


# ---------------------------------------------------------------- land cover

def cover(g):
    w, s, e, n = g.bbox(500)
    out = np.zeros((g.n, g.n), np.uint8)
    for la in range(math.floor(s / 3) * 3, math.floor(n / 3) * 3 + 1, 3):
        for lo in range(math.floor(w / 3) * 3, math.floor(e / 3) * 3 + 1, 3):
            url = ('https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/'
                   f'ESA_WorldCover_10m_2021_v200_N{la:02d}E{lo:03d}_Map.tif')
            a = warp(url, g, Resampling.nearest if g.res < 15 else Resampling.mode, ovr=None if g.res < 15 else 1)
            out = np.where(out == 0, a, out)
    # 10 tree 20 shrub 30 grass 40 crop 50 built 60 bare 70 snow 80 water 90 wetland 100 moss
    log('cover', {int(k): round(float(v) / out.size, 3) for k, v in zip(*np.unique(out, return_counts=True))})
    return (out // 10).astype(np.uint8)


# ---------------------------------------------------------------- OpenStreetMap

def overpass(q):
    hosts = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
             'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
    err = None
    for attempt in range(8):
        try:
            r = requests.post(hosts[attempt % 4], data={'data': q}, headers=UA, timeout=180)
            if r.ok and r.headers.get('content-type', '').startswith('application/json'):
                return r.json()['elements']
            err = f'{r.status_code} {r.text[:200]}'
        except requests.RequestException as e:
            err = e
        log('overpass retry', err)
        time.sleep(6)
    raise RuntimeError(f'Overpass failed: {err}')


KEEP = ('name', 'name:en', 'name:ne', 'building', 'building:levels', 'height', 'highway', 'surface', 'bridge',
        'waterway', 'natural', 'water', 'amenity', 'tourism', 'historic', 'religion', 'place', 'barrier',
        'landuse', 'leisure', 'man_made', 'ele', 'roof:shape', 'width', 'steps', 'aerialway', 'sport')


def osm(region, g):
    w, s, e, n = g.bbox()
    b = f'({s},{w},{n},{e})'
    q = f'''[out:json][timeout:170];(
way["building"]{b};relation["building"]{b};way["highway"]{b};way["waterway"]{b};
way["natural"]{b};relation["natural"]{b};way["landuse"]{b};way["leisure"]{b};way["barrier"]{b};
way["amenity"="place_of_worship"]{b};way["historic"]{b};way["aerialway"]{b};
node["place"]{b};node["natural"]{b};node["amenity"]{b};node["tourism"]{b};node["historic"]{b};
node["man_made"]{b};node["sport"]{b};node["highway"]{b};
);out geom;'''
    els = overpass(q)
    to_xy = Transformer.from_crs(4326, g.crs, always_xy=True)

    def pts(geom):
        lon, lat = np.array([p['lon'] for p in geom]), np.array([p['lat'] for p in geom])
        x, y = to_xy.transform(lon, lat)
        return np.round(np.c_[x, -y], 1)

    out = dict(ways=[], nodes=[])
    for el in els:
        tags = {k: v for k, v in el.get('tags', {}).items() if k in KEEP}
        if not tags:
            continue
        if el['type'] == 'node':
            x, z = pts([el])[0]
            out['nodes'].append(dict(p=[float(x), float(z)], t=tags))
        elif el['type'] == 'way' and el.get('geometry'):
            p = pts(el['geometry'])
            closed = len(p) > 3 and np.allclose(p[0], p[-1])
            out['ways'].append(dict(p=(p[:-1] if closed else p).ravel().tolist(), c=int(closed), t=tags))
        elif el['type'] == 'relation':
            # join outer members into rings
            segs = [pts(m['geometry']) for m in el.get('members', []) if m.get('role') == 'outer' and m.get('geometry')]
            while segs:
                ring = segs.pop(0)
                grown = True
                while grown and not np.allclose(ring[0], ring[-1]):
                    grown = False
                    for i, sg in enumerate(segs):
                        if np.allclose(ring[-1], sg[0]):
                            ring = np.r_[ring, sg[1:]]
                        elif np.allclose(ring[-1], sg[-1]):
                            ring = np.r_[ring, sg[::-1][1:]]
                        else:
                            continue
                        segs.pop(i)
                        grown = True
                        break
                if len(ring) > 3:
                    out['ways'].append(dict(p=ring[:-1].ravel().tolist(), c=1, t=tags))
    log('osm', {k: len(v) for k, v in out.items()}, 'buildings', sum('building' in x['t'] for x in out['ways']))
    return out


def peaks(g):
    w, s, e, n = g.bbox(-4000)
    els = overpass(f'[out:json][timeout:120];node["natural"~"^(peak|saddle|volcano)$"]["name"]["ele"]({s},{w},{n},{e});out;')
    t = Transformer.from_crs(4326, g.crs, always_xy=True)
    out = []
    for el in els:
        try:
            ele = float(str(el['tags']['ele']).replace(',', '').replace('m', '').strip())
        except ValueError:
            continue
        x, y = t.transform(el['lon'], el['lat'])
        out.append(dict(n=el['tags'].get('name:en') or el['tags']['name'], ne=el['tags'].get('name:ne', ''),
                        e=round(ele), p=[round(x), round(-y)]))
    out.sort(key=lambda p: -p['e'])
    log(f'{len(out)} named peaks, highest', [(p['n'], p['e']) for p in out[:4]])
    return out[:260]


def old_langtang(g):
    """Buildings of Langtang village as mapped before the avalanche of 25 April 2015."""
    out = []
    for date in ('2015-04-24T00:00:00Z', '2015-05-20T00:00:00Z'):
        els = overpass(f'[out:json][timeout:120][date:"{date}"];way["building"](28.205,85.485,28.222,85.515);out geom;')
        log('langtang', date, len(els), 'buildings')
        t = Transformer.from_crs(4326, g.crs, always_xy=True)
        ways = []
        for el in els:
            x, y = t.transform([p['lon'] for p in el['geometry']], [p['lat'] for p in el['geometry']])
            ways.append(np.round(np.c_[x, -np.array(y)], 1).ravel().tolist())
        out.append(dict(date=date[:10], ways=ways))
    return out


# ---------------------------------------------------------------- regions

def hillshade(h, res):
    gy, gx = np.gradient(h, res)
    n = np.sqrt(gx * gx + gy * gy + 1)
    return np.clip((0.5 * gx + 0.5 * gy + 0.7) / n, 0.05, 1)


def region(name):
    r = REGIONS[name]
    d = OUT / name
    d.mkdir(parents=True, exist_ok=True)
    mid, far = Grid(r['lat'], r['lon'], MID, MID_N), Grid(r['lat'], r['lon'], FAR, FAR_N)
    h_mid, h_far = dem(mid), dem(far)
    meta = dict(id=name, lat=r['lat'], lon=r['lon'], near=r['near'], mid=MID, far=FAR,
                hMid=save_heights(d / 'mid.bin', h_mid, 0.5), hFar=save_heights(d / 'far.bin', h_far, 1.0))

    sat = {'near': Grid(r['lat'], r['lon'], r['near'], 1024), 'mid': Grid(r['lat'], r['lon'], MID, SAT_N),
           'far': Grid(r['lat'], r['lon'], FAR, SAT_N)}
    ims = {}
    for k, g in sat.items():
        src_h, src_size = (h_far, FAR) if k == 'far' else (h_mid, MID)
        c = ((np.arange(g.n) + 0.5) * g.res - g.size / 2 + src_size / 2) / (src_size / src_h.shape[0]) - 0.5
        yy, xx = np.meshgrid(c, c, indexing='ij')
        h = ndi.map_coordinates(src_h, [yy, xx], order=1, mode='nearest')
        ims[k] = save_colour(d / f'{k}.webp', composite(g, h, 9 if k != 'far' else 12, r.get('snowy', 0)))

    cn, cm = Grid(r['lat'], r['lon'], r['near'], 768), Grid(r['lat'], r['lon'], MID, 1024)
    near_cover = cover(cn)
    (d / 'cover.bin').write_bytes(gzip.compress(near_cover.tobytes() + cover(cm).tobytes(), 9))
    meta['cover'] = [768, 1024]

    data = osm(name, Grid(r['lat'], r['lon'], r['near'], 1024))
    if name == 'langtang':
        data['before'] = old_langtang(mid)
    (d / 'osm.json').write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
    meta['peaks'] = peaks(far)
    (d / 'meta.json').write_text(json.dumps(meta, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')

    # a contact sheet to look at, not shipped
    look = OUT.parent.parent / 'raw'
    look.mkdir(exist_ok=True)
    sheet = Image.new('RGB', (1024 * 3, 1024))
    for i, k in enumerate(('near', 'mid', 'far')):
        sheet.paste(ims[k].resize((1024, 1024)), (1024 * i, 0))
    sheet.save(look / f'{name}.jpg', quality=85)
    for f in sorted(d.iterdir()):
        log(f'  {f.name:12s} {f.stat().st_size/1024:8.0f} KB')


def nepal():
    """The whole country, for the map on the title screen."""
    d = OUT / 'nepal'
    d.mkdir(parents=True, exist_ok=True)
    w, s, e, n = 79.8, 26.1, 88.5, 30.7
    W, H = 1740, 920  # 0.005 degrees per sample

    def tile(la, lo):
        name = f'Copernicus_DSM_COG_30_N{la:02d}_00_E{lo:03d}_00_DEM'
        with rasterio.open(f'https://copernicus-dem-90m.s3.amazonaws.com/{name}/{name}.tif', overview_level=1) as src:
            out = np.full((H, W), -9999, np.float32)
            reproject(rasterio.band(src, 1), out, dst_transform=from_origin(w, n, (e - w) / W, (n - s) / H),
                      dst_crs=CRS.from_epsg(4326), resampling=Resampling.average, dst_nodata=-9999)
            return out

    h = np.full((H, W), -9999, np.float32)
    keys = [(la, lo) for la in range(26, 31) for lo in range(79, 89)]
    with cf.ThreadPoolExecutor(8) as ex:
        for a in ex.map(lambda k: tile(*k), keys):
            h = np.where(h < -1000, a, h)
    idx = ndi.distance_transform_edt(h < -1000, return_distances=False, return_indices=True)
    h = h[idx[0], idx[1]]
    big = np.zeros((W, W), np.float32)  # square, so the game can use one decoder
    big[:H] = h
    big[H:] = h[-1:]
    hm = save_heights(d / 'mid.bin', big, 2.0)
    r = requests.get('https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi', headers=UA, timeout=120, params=dict(
        SERVICE='WMS', REQUEST='GetMap', VERSION='1.1.1', LAYERS='BlueMarble_NextGeneration', SRS='EPSG:4326',
        BBOX=f'{w},{s},{e},{n}', WIDTH=2048, HEIGHT=1083, FORMAT='image/jpeg', STYLES=''))
    r.raise_for_status()
    im = Image.open(io.BytesIO(r.content)).convert('RGB')
    im.save(d / 'near.webp', quality=88, method=6)
    (d / 'meta.json').write_text(json.dumps(dict(id='nepal', bbox=[w, s, e, n], w=W, h=H, hMid=hm)))
    look = OUT.parent.parent / 'raw'
    look.mkdir(exist_ok=True)
    shade = Image.fromarray((hillshade(h, 550) * 255).astype(np.uint8)).resize((2048, 1083))
    sheet = Image.new('RGB', (2048, 2166))
    sheet.paste(im, (0, 0))
    sheet.paste(shade.convert('RGB'), (0, 1083))
    sheet.save(look / 'nepal.jpg', quality=85)
    log('nepal', h.min(), h.max())


if __name__ == '__main__':
    t0 = time.time()
    job = sys.argv[1]
    if job in ('textures', 'stars'):
        import extras
        getattr(extras, job)(OUT / job)
    elif job == 'nepal':
        nepal()
    else:
        region(job)
    log(f'done in {time.time() - t0:.0f} s')
