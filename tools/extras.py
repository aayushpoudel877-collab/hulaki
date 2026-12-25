"""Surface textures (Poly Haven, CC0) and the night sky (Yale Bright Star Catalogue)."""
import concurrent.futures as cf
import gzip
import io
import json

import numpy as np
import requests
from PIL import Image

UA = {'User-Agent': 'hulaki-textures/1.0'}
SIZE = 512

# Layer order matters: src/gfx/textures.ts uses the same names.
GROUND = dict(grass='leafy_grass', forest='forest_leaves_02', alpine='grass_path_2', trail='rocky_trail',
              scree='rocks_ground_01', pebbles='ganges_river_pebbles', cliff='rock_face_03', rocky='rocks_ground_02',
              snow='snow_02', sand='gravelly_sand', brick='medieval_red_brick', flagstone='monastery_stone_floor')
WALL = dict(brick='medieval_red_brick', plaster='white_plaster_rough_01', clay='clay_plaster',
            concrete='concrete_wall_008', stone='broken_wall', stacked='stacked_stone_wall', wood='weathered_planks',
            tile='roof_slates_02', tin='corrugated_iron_02', planks='medieval_wood')


def fetch(asset):
    files = requests.get(f'https://api.polyhaven.com/files/{asset}', headers=UA, timeout=60).json()

    def load(*names, mode='RGB'):
        for n in names:
            if n in files:
                r = requests.get(files[n]['1k']['jpg']['url'], headers=UA, timeout=120)
                r.raise_for_status()
                return np.asarray(Image.open(io.BytesIO(r.content)).convert(mode).resize((SIZE, SIZE), Image.LANCZOS),
                                  np.float32) / 255
        return None

    col, nor = load('Diffuse', 'diffuse', 'col'), load('nor_gl')
    rough, ao = load('Rough', 'rough', mode='L'), load('AO', 'ao', mode='L')
    if ao is not None:
        col = col * (0.45 + 0.55 * ao[..., None])
    if rough is None:
        rough = np.full((SIZE, SIZE), 0.85, np.float32)
    return col, np.dstack([nor[..., 0], nor[..., 1], rough])


def textures(out):
    out.mkdir(parents=True, exist_ok=True)
    meta = {}
    for name, layers in (('ground', GROUND), ('wall', WALL)):
        with cf.ThreadPoolExecutor(6) as ex:
            got = list(ex.map(fetch, layers.values()))
        for part, k, q in (('albedo', 0, 84), ('normal', 1, 90)):
            strip = (np.concatenate([g[k] for g in got]) * 255 + 0.5).clip(0, 255).astype(np.uint8)
            f = out / f'{name}-{part}.webp'
            Image.fromarray(strip).save(f, quality=q, method=6)
            print(f.name, f.stat().st_size // 1024, 'KB', flush=True)
        # mean linear colour of each layer, so the satellite tint can be applied without shifting brightness
        mean = [((g[0] ** 2.2).mean((0, 1))).round(4).tolist() for g in got]
        meta[name] = dict(size=SIZE, layers=list(layers), assets=list(layers.values()), mean=mean)
    (out / 'meta.json').write_text(json.dumps(meta))


def stars(out):
    out.mkdir(parents=True, exist_ok=True)
    raw = None
    for url in ('https://cdsarc.cds.unistra.fr/ftp/V/50/catalog.gz', 'http://tdc-www.harvard.edu/catalogs/bsc5.dat.gz'):
        r = requests.get(url, headers=UA, timeout=90)
        if r.ok:
            raw = gzip.decompress(r.content).decode('latin1').splitlines()
            break
    rows = []
    for ln in raw:
        try:
            ra = (int(ln[75:77]) + int(ln[77:79]) / 60 + float(ln[79:83]) / 3600) * 15
            de = (int(ln[84:86]) + int(ln[86:88]) / 60 + int(ln[88:90]) / 3600) * (-1 if ln[83] == '-' else 1)
            mag = float(ln[102:107])
        except ValueError:
            continue
        bv = float(ln[109:114]) if ln[109:114].strip() else 0.4
        a, d = np.radians(ra), np.radians(de)
        rows.append((np.cos(d) * np.cos(a), np.cos(d) * np.sin(a), np.sin(d), mag, bv))
    rows.sort(key=lambda r: r[3])
    a = np.array(rows, np.float32)
    a.tofile(out / 'stars.bin')
    print(len(a), 'stars, brightest', a[0], flush=True)
