"""Build the cast of the game.

Bodies, faces, skins, hair and base clothes come from MakeHuman's CC0 assets. Nepali clothing
(wrapped skirts, patuka, aprons, topi, shawls, padded jackets) is modelled here on top of them.
Movement is looped from the CMU Graphics Lab Motion Capture Database.

    python tools/people.py [name ...]     -> public/data/people/<name>.bin, *.webp, anim.bin, look/people.jpg
"""
import gzip, io, json, math, os, struct, sys, zipfile
from collections import defaultdict
from functools import lru_cache
import numpy as np
import requests
from PIL import Image, ImageDraw, ImageFilter
from scipy.spatial import ConvexHull, cKDTree

OUT, RAW, LOOK = 'public/data/people', 'raw', 'look'
UA = {'User-Agent': 'hulaki-people/1.0'}
SRC = {
    'mh.zip': 'https://github.com/makehumancommunity/makehuman/archive/refs/heads/master.zip',
    'pack.zip': 'https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip',
}
CMU = 'https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/{:03d}/{}.bvh'


def fetch(name):
    p = f'{RAW}/{name}'
    if not os.path.exists(p):
        os.makedirs(RAW, exist_ok=True)
        with requests.get(SRC[name], headers=UA, stream=True, timeout=120) as r:
            r.raise_for_status()
            with open(p + '.part', 'wb') as f:
                for c in r.iter_content(1 << 20):
                    f.write(c)
        os.replace(p + '.part', p)
    return zipfile.ZipFile(p)


MH = fetch('mh.zip')
PACK = fetch('pack.zip')
ROOT = MH.namelist()[0].split('/')[0] + '/makehuman/data/'


def read(path):
    try:
        return PACK.read(path)
    except KeyError:
        return MH.read(ROOT + path)


# ---------------------------------------------------------------- meshes

def obj(text):
    v, vt, faces, group, groups = [], [], [], None, defaultdict(list)
    for l in text.splitlines():
        s = l.split()
        if not s:
            continue
        if s[0] == 'v':
            v.append([float(x) for x in s[1:4]])
        elif s[0] == 'vt':
            vt.append([float(x) for x in s[1:3]])
        elif s[0] in ('g', 'o'):
            group = s[1] if len(s) > 1 else None
        elif s[0] == 'f':
            q = [tuple(int(k) - 1 if k else 0 for k in (t.split('/') + [''])[:2]) for t in s[1:]]
            groups[group].append(len(faces))
            faces.append(q)
    return np.array(v), np.array(vt) if vt else np.zeros((1, 2)), faces, groups


BV, BT, BF, BG = obj(read('3dobjs/base.obj').decode())
SKEL = json.loads(read('rigs/default.mhskel'))
_w = json.loads(read('rigs/default_weights.mhw'))['weights']

# 163 bones become 46: enough for hands, gaze and a twisting wrist
BONES, PARENT, HEAD, MERGE = [], [], {}, {}


def bone(name, parent, joint, *merged):
    BONES.append(name)
    PARENT.append(BONES.index(parent) if parent else -1)
    HEAD[name] = joint
    for m in merged:
        MERGE[m] = len(BONES) - 1


bone('hips', None, 'root____head', 'root', 'pelvis.L', 'pelvis.R')
bone('spine', 'hips', 'spine05____head', 'spine05', 'spine04')
bone('spine1', 'spine', 'spine03____head', 'spine03')
bone('chest', 'spine1', 'spine02____head', 'spine02', 'spine01', 'breast.L', 'breast.R')
bone('neck', 'chest', 'neck01____head', 'neck01', 'neck02', 'neck03')
bone('head', 'neck', 'head____head', 'head')
for s in 'LR':
    bone(f'eye.{s}', 'head', f'eye.{s}____head', f'eye.{s}')
for s in 'LR':
    bone(f'shoulder.{s}', 'chest', f'clavicle.{s}____head', f'clavicle.{s}', f'shoulder01.{s}')
    bone(f'arm.{s}', f'shoulder.{s}', f'upperarm01.{s}____head', f'upperarm01.{s}', f'upperarm02.{s}')
    bone(f'fore.{s}', f'arm.{s}', f'lowerarm01.{s}____head', f'lowerarm01.{s}')
    bone(f'twist.{s}', f'fore.{s}', f'lowerarm02.{s}____head', f'lowerarm02.{s}')
    bone(f'hand.{s}', f'fore.{s}', f'wrist.{s}____head', f'wrist.{s}', *[f'metacarpal{i}.{s}' for i in range(1, 5)])
    for i in range(1, 6):
        bone(f'f{i}a.{s}', f'hand.{s}', f'finger{i}-1.{s}____head', f'finger{i}-1.{s}')
        bone(f'f{i}b.{s}', f'f{i}a.{s}', f'finger{i}-2.{s}____head', f'finger{i}-2.{s}', f'finger{i}-3.{s}')
for s in 'LR':
    bone(f'thigh.{s}', 'hips', f'upperleg01.{s}____head', f'upperleg01.{s}', f'upperleg02.{s}')
    bone(f'shin.{s}', f'thigh.{s}', f'lowerleg01.{s}____head', f'lowerleg01.{s}', f'lowerleg02.{s}')
    bone(f'foot.{s}', f'shin.{s}', f'foot.{s}____head', f'foot.{s}')
    bone(f'toe.{s}', f'foot.{s}', f'toe2-1.{s}____head', *[f'toe{i}-{j}.{s}' for i in range(1, 6) for j in range(1, 4)])
NB = len(BONES)
B = {n: i for i, n in enumerate(BONES)}

W = np.zeros((len(BV), NB))
for k, rows in _w.items():
    b = MERGE.get(k, B['head'])  # every other bone is a face muscle
    a = np.array(rows)
    if len(a):
        np.add.at(W[:, b], a[:, 0].astype(int), a[:, 1])
_s = W.sum(1)
_have = np.where(_s > .01)[0]
_t = cKDTree(BV[_have])
_none = np.where(_s <= .01)[0]
W[_none] = W[_have[_t.query(BV[_none])[1]]]
W /= W.sum(1, keepdims=True)


@lru_cache(None)
def target(name):
    rows = [l.split() for l in MH.read(f'{ROOT}targets/{name}.target').decode().splitlines() if l and l[0] != '#']
    a = np.array([r[:4] for r in rows], float).reshape(-1, 4)  # some targets are empty
    return a[:, 0].astype(int), a[:, 1:]


def thirds(x, lo, mid, hi):
    a, b = max(0, 1 - 2 * x), max(0, 2 * x - 1)
    return {lo: a, mid: 1 - a - b, hi: b}


def body(c):
    v = BV.copy()

    def add(name, w):
        if abs(w) > 1e-4:
            try:
                i, d = target(name)
            except KeyError:
                return
            v[i] += d * w
    age = c['age']
    x = .5 * (age - 1) / 24 if age < 25 else .5 + .5 * (age - 25) / 65
    if x < .5:
        baby, young = max(0, 1 - x * 5.333), max(0, (x - .1875) * 3.2)
        ages = {'baby': baby, 'child': max(0, min(1, 5.333 * x) - young), 'young': young}
    else:
        ages = {'young': 2 - 2 * x, 'old': 2 * x - 1}
    g = c['sex']
    mus, wei = thirds(c.get('muscle', .5), 'minmuscle', 'averagemuscle', 'maxmuscle'), thirds(c.get('weight', .5), 'minweight', 'averageweight', 'maxweight')
    hei, pro = thirds(c.get('height', .5), 'minheight', '', 'maxheight'), thirds(c.get('prop', .6), 'uncommonproportions', '', 'idealproportions')
    for a, aw in ages.items():
        for r, rw in c['race'].items():
            add(f'macrodetails/{r}-{g}-{a}', aw * rw)
        for m, mw in mus.items():
            for w, ww in wei.items():
                add(f'macrodetails/universal-{g}-{a}-{m}-{w}', aw * mw * ww)
                for h, hw in hei.items():
                    if h:
                        add(f'macrodetails/height/{g}-{a}-{m}-{w}-{h}', aw * mw * ww * hw)
                for p, pw in pro.items():
                    if p:
                        add(f'macrodetails/proportions/{g}-{a}-{m}-{w}-{p}', aw * mw * ww * pw)
    for n, w in c.get('face', {}).items():
        for side in ('l-', 'r-') if n.split('/')[1].startswith('*') else ('',):
            add(n.replace('*', side), w)
    return v


EXPR = {
    'blink': {'expression/units/asian/eye-left-closure': 1, 'expression/units/asian/eye-right-closure': 1},
    'open': {'expression/units/asian/mouth-open': 1},
    'smile': {'expression/units/asian/mouth-corner-puller': 1, 'expression/units/asian/eye-left-slit': .35, 'expression/units/asian/eye-right-slit': .35},
    'worry': {'expression/units/asian/eyebrows-left-inner-up': 1, 'expression/units/asian/eyebrows-right-inner-up': 1, 'expression/units/asian/mouth-depression': .5},
    'frown': {'expression/units/asian/eyebrows-left-down': 1, 'expression/units/asian/eyebrows-right-down': 1, 'expression/units/asian/mouth-compression': .5},
}


def expr_deltas():
    out = []
    for e in EXPR.values():
        d = np.zeros_like(BV)
        for n, w in e.items():
            i, t = target(n)
            d[i] += t * w
        out.append(d)
    return np.array(out)


ED = expr_deltas()


class Proxy:
    """A MakeHuman garment, hair or eye mesh, tied to the base mesh by three points per vertex."""

    def __init__(self, path):
        d = os.path.dirname(path)
        t = read(path).decode('utf8', 'replace').splitlines()
        self.scale, self.dele, rows, mode = {}, np.zeros(len(BV), bool), [], None
        for l in t:
            s = l.split()
            if not s or s[0].startswith('#'):
                continue
            if s[0] in ('x_scale', 'y_scale', 'z_scale'):
                self.scale['xyz'.index(s[0][0])] = (int(s[1]), int(s[2]), float(s[3]))
            elif s[0] == 'obj_file':
                o = s[1]
            elif s[0] == 'verts':
                mode = 'v'
            elif s[0] == 'delete_verts':
                mode = 'd'
                self.cut(s[1:])
            elif s[0] == 'material':
                self.mat = f'{d}/{s[1]}'
            elif mode == 'v' and (s[0].isdigit()):
                rows.append([int(s[0]), 0, 0, 1, 0, 0, 0, 0, 0] if len(s) == 1 else [float(x) for x in s[:9]])
            elif mode == 'd' and s[0].isdigit():
                self.cut(s)
        r = np.array(rows, float)
        self.i, self.w, self.o = r[:, :3].astype(int), r[:, 3:6], r[:, 6:9]
        v, self.vt, self.f, _ = obj(read(f'{d}/{o}').decode('utf8', 'replace'))
        self.n = len(v)
        assert self.n == len(r), (path, self.n, len(r))
        cw = np.clip(self.w, 0, None)
        cw /= np.maximum(cw.sum(1, keepdims=True), 1e-6)
        self.W = sum(W[self.i[:, k]] * cw[:, k:k + 1] for k in range(3))

    def cut(self, s):
        k = 0
        while k < len(s):
            if k + 2 < len(s) and s[k + 1] == '-':
                self.dele[int(s[k]):int(s[k + 2]) + 1] = True
                k += 3
            else:
                self.dele[int(s[k])] = True
                k += 1

    def fit(self, v):
        sc = np.array([abs(v[a][k] - v[b][k]) / q for k, (a, b, q) in sorted(self.scale.items())]) if self.scale else np.ones(3)
        return sum(v[self.i[:, k]] * self.w[:, k:k + 1] for k in range(3)) + self.o * sc

    def deltas(self, d):
        return sum(d[:, self.i[:, k]] * self.w[None, :, k:k + 1] for k in range(3))

    def parts(self):
        """Label connected pieces, largest first."""
        p = list(range(self.n))

        def find(a):
            while p[a] != a:
                p[a] = p[p[a]]
                a = p[a]
            return a
        for q in self.f:
            r = find(q[0][0])
            for a, _ in q[1:]:
                p[find(a)] = r
        lab = np.array([find(a) for a in range(self.n)])
        ids, cnt = np.unique(lab, return_counts=True)
        order = ids[np.argsort(-cnt)]
        return {int(k): j for j, k in enumerate(order)}, lab


@lru_cache(None)
def proxy(path):
    return Proxy(path)


def normals(v, tri):
    n = np.zeros_like(v)
    a, b, c = v[tri[:, 0]], v[tri[:, 1]], v[tri[:, 2]]
    fn = np.cross(b - a, c - a)
    for k in range(3):
        np.add.at(n, tri[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


def fan(faces):
    """Quads to triangles, keeping (vertex, uv) pairs."""
    out = []
    for q in faces:
        for k in range(1, len(q) - 1):
            out.append((q[0], q[k], q[k + 1]))
    return np.array(out, int)  # n,3,2


class Part:
    def __init__(s, name, kind, tex, v, faces, vt, w, norm=None, morph=None, nor=None, two=False):
        t = fan(faces) if not isinstance(faces, np.ndarray) else faces
        if nor is None:
            nor = normals(v, t[:, :, 0])
        key = t.reshape(-1, 2)
        u, inv = np.unique(key, axis=0, return_inverse=True)
        s.name, s.kind, s.tex, s.norm, s.two = name, kind, tex, norm, two
        s.v, s.n, s.uv, s.w = v[u[:, 0]], nor[u[:, 0]], vt[u[:, 1]], w[u[:, 0]]
        s.morph = morph[:, u[:, 0]] if morph is not None else None
        s.t = inv.reshape(-1, 3)


# ---------------------------------------------------------------- textures

TEX = {}


def save(name, img, q=82):
    TEX[name] = img
    img.save(f'{OUT}/{name}.webp', quality=q, method=6)
    return name


def image(path):
    return Image.open(io.BytesIO(read(path)))


def rgb(c):
    c = c.lstrip('#')
    return np.array([int(c[i:i + 2], 16) for i in (0, 2, 4)], float) / 255


def material(path):
    d, m = os.path.dirname(path), {}
    for l in read(path).decode('utf8', 'replace').splitlines():
        s = l.split()
        if len(s) == 2 and s[0].endswith('Texture'):
            m[s[0]] = os.path.normpath(f'{d}/{s[1]}').replace('\\', '/')
    return m


def noise(n, k, seed):
    r = np.random.default_rng(seed).random((k, k))
    r = np.pad(r, ((0, 1), (0, 1)), 'wrap')
    return np.asarray(Image.fromarray((r * 65535).astype(np.uint16).astype(np.int32), 'I').convert('F').resize((n, n), Image.BICUBIC)) / 65535


def weave(n=512, seed=1, amount=.1):
    y, x = np.mgrid[0:n, 0:n]
    w = np.where((x // 2 + y // 2) % 2, .5 + .5 * np.sin(x * math.pi / 2 + .8), .5 + .5 * np.sin(y * math.pi / 2 + .8))
    big = .5 * noise(n, 8, seed) + .3 * noise(n, 32, seed + 1) + .2 * noise(n, 128, seed + 2)
    return (1 - amount) + amount * w + (big - .5) * .22


def fabric(kind, a, b='#ffffff', c='#000000', seed=3, n=512):
    A, B_, C = rgb(a), rgb(b), rgb(c)
    y, x = np.mgrid[0:n, 0:n] / n
    m = np.ones((n, n, 1)) * A
    if kind == 'print':  # small flowers on cotton, with a border at the hem
        k = 8
        for i in range(k):
            for j in range(k * 2):
                r = np.random.default_rng(seed + i * 31 + j * 7)
                cx, cy = (i + .5 + .5 * (j % 2)) / k % 1, (j + .5) / (2 * k)
                dx, dy = (x - cx + .5) % 1 - .5, y - cy
                th, d = np.arctan2(dy, dx), np.hypot(dx, dy) * k * 2.3
                petal = d < .42 * (1 + .45 * np.cos(5 * th + r.random() * 6))
                m[petal] = B_
                m[d < .13] = C
        band = y > .93
        m[band] = C
        m[(y > .945) & (y < .96)] = B_
    elif kind == 'pangden':  # the striped apron of the Himalaya
        cols = [rgb(q) for q in ('#7b1e2b', '#c9a227', '#1f5f5b', '#e6dcc8', '#2c3e73', '#b5472f', '#3d6b35', '#8c4a7a', '#111318')]
        r, p = np.random.default_rng(seed), 0.
        while p < 1:
            h = r.uniform(.012, .05)
            sel = (y >= p) & (y < p + h) & (np.abs(x * 3 % 1) >= 0)
            m[sel] = cols[r.integers(len(cols))]
            p += h
        for e in (1 / 3, 2 / 3):
            m[np.abs(x - e) < .006] *= .45
    elif kind == 'dhaka':  # woven zigzags and diamonds
        u, w = x * 12 % 1, y * 12 % 1
        z = np.abs(u - .5) * 2
        d = np.abs(u - .5) + np.abs(w - .5)
        m[(np.abs(z - w) < .16)] = B_
        m[d < .16] = C
        m[(np.abs(d - .3) < .05)] = B_ * .8
        m[(np.floor(y * 12) % 3 == 2) & (w < .2)] = C
    elif kind == 'knit':
        u, w = x * 40 % 1, (y * 30 + np.abs(x * 40 % 1 - .5) * 1.2) % 1
        m = m * (.62 + .38 * (np.sin(u * math.pi) * np.sin(w * math.pi))[..., None])
        m[(np.floor(y * 30) % 10 == 4)] *= B_ / np.maximum(A, .05) * .6 + .4
    elif kind == 'stripe':
        m[(x * 14 % 1) < .18] = B_
        m[(np.abs(x * 14 % 1 - .5) < .04)] = C
    m = m * weave(n, seed)[..., None]
    return Image.fromarray((np.clip(m, 0, 1) * 255).astype(np.uint8))


def uvmask(p, faces, size):
    im = Image.new('L', (size, size))
    d = ImageDraw.Draw(im)
    for q in faces:
        d.polygon([(p.vt[t][0] * size, (1 - p.vt[t][1]) * size) for _, t in q], fill=255)
    return np.asarray(im.filter(ImageFilter.MaxFilter(9)), float) / 255


def dye(p, piece, cols, size=1024):
    """Recolour the pieces of a garment, keeping its folds and seams."""
    lab, of = piece
    m = material(p.mat)
    im = np.asarray(image(m['diffuseTexture']).convert('RGB').resize((size, size), Image.LANCZOS), float) / 255
    if 'aomapTexture' in m:
        ao = np.asarray(image(m['aomapTexture']).convert('L').resize((size, size), Image.LANCZOS), float) / 255
        im = im * (.35 + .65 * ao[..., None])
    out = im.copy()
    for k, col in cols.items():
        fs = [q for q in p.f if lab[int(of[q[0][0]])] == k]
        if not fs or col is None:
            continue
        a = uvmask(p, fs, size)[..., None]
        lum = im @ np.array([.3, .59, .11])
        base = np.median(lum[a[..., 0] > .5])
        fold = np.clip(lum / max(base, .02), 0, 2.2)[..., None] ** .85
        out = out * (1 - a) + a * rgb(col) * fold
    return Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8)), m.get('normalmapTexture')


# ---------------------------------------------------------------- garments made here

def grid(rows, cols, closed=True):
    f = []
    for j in range(rows - 1):
        for i in range(cols if closed else cols - 1):
            k, q = (i + 1) % cols, i + 1
            a, b, c, d = j * cols + i, j * cols + k, (j + 1) * cols + k, (j + 1) * cols + i
            ta, tb, tc, td = j * (cols + 1) + i, j * (cols + 1) + q, (j + 1) * (cols + 1) + q, (j + 1) * (cols + 1) + i
            f.append([(a, ta), (d, td), (c, tc), (b, tb)])
    u = np.array([[i / cols, 1 - j / (rows - 1)] for j in range(rows) for i in range(cols + 1)])
    return f, u


def radii(pts, th, cx, cz):
    """Distance from (cx, cz) to the hull of the points, for each angle. Angle 0 faces forward."""
    p = pts[:, [0, 2]] - [cx, cz]
    h = p[ConvexHull(p).vertices]
    d = np.stack([np.sin(th), np.cos(th)], 1)
    a, b = h, np.roll(h, -1, 0)
    r = np.zeros(len(th))
    for s, e in zip(a, b):
        w = e - s
        den = d[:, 0] * w[1] - d[:, 1] * w[0]
        with np.errstate(divide='ignore', invalid='ignore'):
            t = (s[0] * w[1] - s[1] * w[0]) / den
            k = (s[0] * d[:, 1] - s[1] * d[:, 0]) / den
        ok = (np.abs(den) > 1e-9) & (t > 0) & (k >= -1e-6) & (k <= 1 + 1e-6)
        r[ok] = np.maximum(r[ok], t[ok])
    return r


class Person:
    def __init__(s, name, c):
        s.name, s.c = name, c
        v = body(c)
        v = v * .1
        top = v[[a for k in BG['body'] for a, _ in BF[k]], 1]
        v *= c['tall'] / (top.max() - top.min())
        s.used = np.array(sorted({a for k in BG['body'] for a, _ in BF[k]}))
        v[:, 1] -= v[s.used, 1].min()
        s.v = v
        s.j = {b: v[SKEL['joints'][HEAD[b]]].mean(0) for b in BONES}
        s.parts, s.hide = [], np.zeros(len(BV), bool)
        s.limb = {n: W[:, [i for i, b in enumerate(BONES) if f(b)]].sum(1) for n, f in {
            'arm': lambda b: b.split('.')[0] in ('arm', 'fore', 'twist', 'hand') or b[0] == 'f' and b[1].isdigit(),
            'head': lambda b: b in ('head', 'eye.L', 'eye.R'), 'neck': lambda b: b == 'neck'}.items()}
        s.wear()
        s.skin()

    # -- slices of the body, for wrapped cloth
    def ring(s, y, th, arms=False, h=.022):
        pts = s.v[s.used]
        ok = (np.abs(pts[:, 1] - y) < h) & (s.limb['head'][s.used] < .5)
        if not arms:
            ok &= s.limb['arm'][s.used] < .35
        p = pts[ok]
        return radii(p, th, 0, s.cz(y)) if len(p) > 4 else np.full(len(th), .05)

    def cz(s, y):
        return float(np.interp(y, [0, s.j['hips'][1], s.j['neck'][1]], [s.j['hips'][2], s.j['hips'][2], s.j['spine1'][2]]))

    def add(s, *a, **k):
        s.parts.append(Part(*a, **k))

    def tube(s, y0, y1, rows, grow, folds, tex, name, kind='cloth', cols=72, seed=5, weigh=None, arc=None, repeat=(1, 1)):
        th = np.arange(cols) / cols * 2 * np.pi if arc is None else np.linspace(arc[0], arc[1], cols)
        r0, v, w = None, [], []
        rng = np.random.default_rng(seed)
        ph = rng.random(6) * 6.28
        for j in range(rows):
            t = j / (rows - 1)
            y = y0 + (y1 - y0) * t
            r = s.ring(y, th)
            if r0 is not None:
                r = np.maximum(r, r0 * .985)
            r0 = r
            f = (np.sin(th * 9 + ph[0] + 1.2 * np.sin(th * 2 + ph[1])) * .5 + np.sin(th * 17 + ph[2]) * .3 + np.sin(th * 5 + ph[3]) * .35)
            front = np.exp(-(((th + np.pi) % (2 * np.pi) - np.pi) / .32) ** 2)
            f = f + front * np.sin(th * 46) * .8
            rr = r + grow(t) + folds(t) * f
            v.append(np.stack([np.sin(th) * rr, np.full(cols, y), s.cz(y) + np.cos(th) * rr], 1))
            w.append((weigh or s.hang)(np.sin(th) * rr, t))
        f, uv = grid(rows, cols, arc is None)
        if arc is not None:
            f, uv = grid_open(rows, cols)
        s.add(name, kind, tex, np.concatenate(v), f, uv * repeat, np.concatenate(w), two=True)

    def hang(s, x, t):
        """Cloth below the waist follows the legs, more toward the hem."""
        w = np.zeros((len(x), NB))
        leg = np.clip((t - .08) / .4, 0, 1) * .82
        low = np.clip((t - .5) / .5, 0, 1) * .55
        l = np.clip(.5 + x / .16, 0, 1)
        for side, k in (('L', l), ('R', 1 - l)):
            w[:, B[f'thigh.{side}']] = leg * (1 - low) * k
            w[:, B[f'shin.{side}']] = leg * low * k
        w[:, B['hips']] = 1 - leg
        return w

    def shell(s, v, faces, w, keep, off, tex, name, sub=1, kind='cloth', scale=6, hem=True, morph=None):
        """A second layer of cloth over an existing surface."""
        t = fan(faces)[:, :, 0]
        t = t[keep[t].all(1)]
        ids, t = np.unique(t, return_inverse=True)
        t = t.reshape(-1, 3)
        v, w = v[ids], w[ids]
        # weld, so seams do not split
        key = np.round(v, 5)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        inv = inv.reshape(-1)
        v, w, t = v[first], w[first], inv[t]
        for _ in range(sub):
            v, w, t = subdivide(v, w, t)
        n = smooth_normals(v, t, 2)
        d = off(v, n)
        vo = v + n * d[:, None]
        # cylinder-like uv around the body
        a = np.arctan2(vo[:, 0], vo[:, 2] - s.cz(1.1)) / (2 * np.pi) + .5
        uv = np.stack([a * scale, vo[:, 1] * scale * .55], 1)
        wrap = uv[t][:, :, 0].max(1) - uv[t][:, :, 0].min(1) > scale * .5
        uvs, tt = [uv], np.stack([t, t], 2)
        extra = {}
        for k in np.where(wrap)[0]:
            for q in range(3):
                i = t[k, q]
                if uv[i, 0] < scale * .5:
                    if i not in extra:
                        extra[i] = len(uv) + len(extra)
                    tt[k, q, 1] = extra[i]
        if extra:
            uvs.append(uv[list(extra)] + [scale, 0])
        if hem:
            e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
            u, c = np.unique(e, axis=0, return_counts=True)
            rim = {tuple(x) for x in u[c == 1]}
            inner = v - n * .002
            base, add = len(vo), []
            for a_, b_, c_ in t:
                for p, q in ((a_, b_), (b_, c_), (c_, a_)):
                    if (min(p, q), max(p, q)) in rim:
                        add += [((q, q), (p, p), (base + p, p)), ((q, q), (base + p, p), (base + q, q))]
            if add:
                vo, w = np.concatenate([vo, inner]), np.concatenate([w, w])
                tt = np.concatenate([tt, np.array(add)])
        s.add(name, kind, tex, vo, tt, np.concatenate(uvs), w, two=True)

    # -- dressing
    def wear(s):
        c = s.c
        tex = lambda n: f'{s.name}-{n}'
        s.cloth = {}
        for path, cols in c.get('clothes', []):
            p = proxy(f'clothes/{path}/{path}.mhclo')
            piece = p.parts()
            keep = {k for k, col in cols.items() if col != 'off'}
            im, nm = dye(p, piece, {k: v for k, v in cols.items() if v not in ('off', 'as is')})
            v = p.fit(s.v)
            lab, of = piece
            fs = [q for q in p.f if (lab[int(of[q[0][0]])] in keep or lab[int(of[q[0][0]])] not in cols)]
            s.cloth[path] = (p, v, fs)
            s.hide |= p.dele
            if fs and not c.get('undercover', {}).get(path):
                nmap = None
                if nm:
                    nmap = f'{path}-n'
                    if nmap not in TEX:
                        save(nmap, image(nm).convert('RGB').resize((1024, 1024), Image.LANCZOS), 80)
                s.add(path, 'cloth', save(tex(path), im), v, fs, p.vt, p.W, norm=nmap)
        for g in c.get('extra', []):
            getattr(s, g[0])(*g[1:])

    def skirt(s, tex, hem=.07, flare=.05, waist=.0, depth=.02):
        y0 = s.j['spine'][1] + .05 + waist
        s.tube(y0, hem, 30, lambda t: .014 + flare * t ** 1.4, lambda t: depth * min(1, t * 1.6) ** 1.2, s.tx('skirt', tex), 'skirt', cols=96, repeat=(3, 1))
        s.skirted = True

    def tx(s, name, spec):
        return save(f'{s.name}-{name}', fabric(*spec))

    def patuka(s, tex, h=.13):
        y = s.j['spine'][1] + .1
        def w(x, t):
            a = np.zeros((len(x), NB))
            a[:, B['spine']] = .6
            a[:, B['hips']] = .4
            return a
        s.tube(y + h / 2, y - h / 2, 14, lambda t: .016 + .02 * math.sin(math.pi * t) ** .6 + .007 * abs(math.sin(t * math.pi * 3.5)), lambda t: .0025, s.tx('patuka', tex), 'patuka', weigh=w, seed=8, repeat=(5, .4))

    def apron(s, tex, hem=.2, arc=.95):
        y0 = s.j['spine'][1] + .08
        s.tube(y0, hem, 22, lambda t: .034 + .055 * t ** 1.4, lambda t: .009 * t, s.tx('apron', tex), 'apron', arc=(-arc, arc), cols=26)

    def gown(s, path, tex, sleeve=False):
        """Sleeveless chuba bodice over the blouse."""
        p, v, fs = s.cloth[path]
        arm = p.W[:, [i for i, b in enumerate(BONES) if b.split('.')[0] in ('arm', 'fore', 'twist', 'hand')]].sum(1)
        y0 = s.j['spine'][1]
        s.shell(v, fs, p.W, (arm < .4) & (v[:, 1] > y0 - .02), lambda a, n: .012 + .003 * np.sin(a[:, 0] * 60 + a[:, 1] * 25), s.tx('gown', tex), 'gown', sub=1)

    def shawl(s, path, tex, drop=.24, puff=.016):
        p, v, fs = s.cloth[path]
        top = s.j['neck'][1]
        arm = p.W[:, [B['fore.L'], B['fore.R'], B['hand.L'], B['hand.R'], B['twist.L'], B['twist.R']]].sum(1)
        slope = v[:, 0] * .25
        keep = (v[:, 1] > top - drop - .06 + slope) & (arm < .3)
        s.shell(v, fs, p.W, keep, lambda a, n: puff + .009 * np.sin(a[:, 1] * 55 + a[:, 0] * 22 + 2 * np.sin(a[:, 2] * 18)) + .006 * np.sin(a[:, 1] * 120 - a[:, 0] * 60), s.tx('shawl', tex), 'shawl', sub=1)

    def down(s, path, tex, piece=None, step=.062):
        """Padded jacket: horizontal tubes with stitched seams."""
        p, v, fs = s.cloth[path]
        lab, of = p.parts()
        if piece is not None:
            fs = [q for q in p.f if lab[int(of[q[0][0]])] in piece]
        y0 = s.j['spine'][1] - .06
        hand = p.W[:, [B['hand.L'], B['hand.R']]].sum(1)
        arm = p.W[:, [i for i, b in enumerate(BONES) if b.split('.')[0] in ('arm', 'fore', 'twist')]].sum(1)

        def off(a, n):
            # along the sleeves the seams run round the arm
            ax = np.abs(a[:, 0])
            sh = s.j['arm.L']
            d = np.where(ax > sh[0] + .02, np.hypot(ax - sh[0], a[:, 1] - sh[1]), sh[1] - a[:, 1])
            return .014 + .016 * np.abs(np.sin(d * math.pi / step)) ** .55
        s.shell(v, fs, p.W, (v[:, 1] > y0) & (hand < .5) | (arm > .5) & (hand < .5), off, s.tx('down', tex), 'down', sub=1, scale=4)

    # -- heads
    def scalp(s, low=0., back=.0):
        """Mask of the skull above a slanted line."""
        eye = (s.j['eye.L'] + s.j['eye.R']) / 2
        v = s.v
        front = np.clip((v[:, 2] - s.j['head'][2]) / .12, -1, 1)
        line = eye[1] + .045 + low + front * .012 - np.clip(-front, 0, 1) * (.045 + back)
        return (v[:, 1] > line) & (s.limb['head'] > .5)

    def beanie(s, tex, up=.0):
        fs = [BF[k] for k in BG['body']]
        eye = (s.j['eye.L'] + s.j['eye.R'])[1] / 2
        s.shell(s.v, fs, W, s.scalp(-.012, .03), lambda a, n: .013 + .008 * np.exp(-((a[:, 1] - eye - .035) / .014) ** 2) + np.clip(a[:, 1] - eye - .1, 0, 1) * (.22 + up), s.tx('hat', tex), 'hat', sub=1, scale=2.5)

    def scarf(s, tex):
        """Cotton cloth over the hair, tied behind."""
        fs = [BF[k] for k in BG['body']]
        v = s.v
        neck = s.j['neck'][1]
        eye = (s.j['eye.L'] + s.j['eye.R']) / 2
        ear = np.abs(v[:, 0]) > .058
        keep = s.scalp(.012, .1) | ((s.limb['head'] + s.limb['neck'] > .5) & (v[:, 2] < s.j['head'][2] + .02) & (v[:, 1] > neck + .015) & (v[:, 2] < eye[2] - .075))
        s.shell(v, fs, W, keep, lambda a, n: .017 + .006 * np.sin(a[:, 1] * 80 + a[:, 0] * 50) + .02 * np.exp(-((a[:, 2] - s.j['head'][2] + .09) / .04) ** 2), s.tx('scarf', tex), 'scarf', sub=1, scale=2.5)

    def topi(s, tex, tall=.085):
        """The folded cap: an oval band, higher on one side, with a crease along the crown."""
        eye = (s.j['eye.L'] + s.j['eye.R']) / 2
        y0 = eye[1] + .052
        cols, th = 48, np.arange(48) / 48 * 2 * np.pi
        pts = s.v[(s.limb['head'] > .5) & (np.abs(s.v[:, 1] - y0 - .012) < .012)]
        cz = (pts[:, 2].max() + pts[:, 2].min()) / 2
        r = radii(pts, th, 0, cz) + .009
        rows, v = 12, []
        for j in range(rows):
            t = j / (rows - 1)
            if t < .62:
                k = t / .62
                h = k * tall * (1 + .22 * np.sin(th) + .1 * np.cos(th))
                rr = r * (1 - .1 * k ** 1.6) + .0015 * np.sin(k * 9)
            else:
                k = (t - .62) / .38
                h = tall * (1 + .22 * np.sin(th) + .1 * np.cos(th)) + .008 * math.sin(k * 3.1) - .02 * k ** 2
                rr = r * .9 * (1 - k)
            y = y0 + h - .012 * np.cos(th + np.pi) * 1.0
            v.append(np.stack([np.sin(th) * rr, y, cz + np.cos(th) * rr], 1))
        f, uv = grid(rows, cols)
        w = np.zeros((rows * cols, NB))
        w[:, B['head']] = 1
        s.add('topi', 'cloth', s.tx('topi', tex), np.concatenate(v), f, uv * (2, 1), w, two=True)

    def helmet(s, a='#d8dcd9', b='#b8452c'):
        eye = (s.j['eye.L'] + s.j['eye.R']) / 2
        top = s.v[s.limb['head'] > .5][:, 1].max()
        c0 = np.array([0, eye[1] + .03, s.j['head'][2] + .012])
        cols, rows, v = 40, 16, []
        for j in range(rows):
            ph = j / (rows - 1) * 1.85
            for i in range(cols):
                th = i / cols * 2 * np.pi
                cut = ph if math.cos(th) < .35 else min(ph, 1.32 + .5 * (1 - math.cos(th)) ** .7)
                q = np.array([math.sin(cut) * math.sin(th) * .098, math.cos(cut) * (top - c0[1] + .022), math.sin(cut) * math.cos(th) * .122])
                v.append(c0 + q)
        f, uv = grid(rows, cols)
        w = np.zeros((rows * cols, NB))
        w[:, B['head']] = 1
        im = np.ones((256, 256, 3)) * rgb(a)
        im[:, 108:148] = rgb(b)
        im[150:160] = .12
        s.add('helmet', 'hard', save(f'{s.name}-helmet', Image.fromarray((im * 255).astype(np.uint8))), np.array(v), f, uv, w, two=True)

    def beads(s, cols=('#c8452f', '#2f8f86', '#d9a13b'), low=.17, n=34, r=.0062):
        """A string of coral and turquoise."""
        c0 = s.j['neck'] + [0, .015, .0]
        ico, tri = sphere(6, 5)
        chest = s.v[s.used][(s.limb['arm'][s.used] < .3)]
        vs, fs, ts, ws = [], [], [], []
        tree = cKDTree(chest[:, :2])
        for i in range(n):
            a = -2.5 + 5 * i / (n - 1)
            p = np.array([math.sin(a) * .075 * (1 + .1 * math.cos(a)), c0[1] - low * (.5 + .5 * math.cos(a)) ** 1.1 + .02, 0])
            near = tree.query_ball_point(p[:2], .018)
            p[2] = (chest[near, 2].max() if near else c0[2]) + .02 if abs(a) < 1.9 else c0[2] + .02 - (abs(a) - 1.9) * .11
            k = len(vs) * len(ico)
            rad = r * (1.7 if i == n // 2 else 1)
            vs.append(ico * rad + p)
            fs += [[(k + q, len(ts)) for q in t] for t in tri]
            ts.append([(i % len(cols) + .5) / len(cols), .5])
            w = np.zeros((len(ico), NB))
            w[:, B['chest']] = 1
            ws.append(w)
        im = np.concatenate([np.ones((16, 16, 3)) * rgb(q) for q in cols], 1)
        s.add('beads', 'hard', save(f'{s.name}-beads', Image.fromarray((im * 255).astype(np.uint8)), 90), np.concatenate(vs), fs, np.array(ts), np.concatenate(ws))

    def strap(s, tex=('plain', '#6b5a3c'), width=.042, to='L'):
        """Carrying strap across the chest, from one shoulder to the other hip."""
        side = 1 if to == 'L' else -1
        a = s.j['shoulder.R' if side > 0 else 'shoulder.L'] * [1, 1, 0] + [-side * .055, .02, 0]
        b = s.j['hips'] * [1, 1, 0] + [side * .15, .02, 0]
        d = (b - a) / np.linalg.norm(b - a)
        m = (a + b) / 2
        cv = np.concatenate([q[1] for k, q in s.cloth.items() if 'shoes' not in k])
        cw = np.concatenate([q[0].W for k, q in s.cloth.items() if 'shoes' not in k])
        arm = cw[:, [i for i, n in enumerate(BONES) if n.split('.')[0] in ('arm', 'fore', 'twist', 'hand')]].sum(1)
        cv, cw = cv[arm < .25], cw[arm < .25]
        up = np.cross([0, 0, 1], d)
        n = 72
        th = np.arange(n) / n * 2 * np.pi
        rows = []
        for o in (-width / 2, -width / 6, width / 6, width / 2):
            rel = cv - m - up * o
            ok = np.abs(rel @ up) < .02
            q = np.stack([rel[ok] @ d, np.zeros(ok.sum()), rel[ok][:, 2]], 1)
            r = radii(q[:, [0, 1, 2]], th, 0, 0) + (.011 if abs(o) < .01 else .007)
            rows.append(m + up * o + np.outer(np.sin(th) * r, d) + np.outer(np.cos(th) * r, [0, 0, 1]))
        v = np.concatenate(rows)
        f, uv = grid(4, n)
        w = cw[cKDTree(cv).query(v)[1]]
        s.add('strap', 'cloth', s.tx('strap', tex), v, f, uv * (14, .5), w, two=True)

    def dupatta(s, tex, width=.09):
        s.strap(tex, width, 'R')
        s.parts[-1].name = 'dupatta'

    # -- skin, eyes, hair
    def skin(s):
        c = s.c
        fs = [BF[k] for k in BG['body']]
        if getattr(s, 'skirted', False):  # nobody sees the legs under a long skirt
            hip = s.j['hips'][1]
            s.hide |= (s.v[:, 1] < hip) & (s.v[:, 1] > c.get('hem', .07) + .1) & (s.limb['arm'] < .3)
        vis = [q for q in fs if not all(s.hide[a] for a, _ in q)]
        neck = s.j['head'][1] - .03
        isH = lambda q: np.mean([s.v[a, 1] for a, _ in q]) > neck and s.limb['arm'][q[0][0]] < .1
        head, rest = [q for q in vis if isH(q)], [q for q in vis if not isH(q)]
        im = image(f"skins/{c['skin']}/" + [n for n in PACK.namelist() if n.startswith(f"skins/{c['skin']}/") and n.endswith('.png')][0].split('/')[-1]).convert('RGB')
        full = im.size[0]
        a = np.asarray(im.resize((2048, 2048), Image.LANCZOS), float) / 255
        a = a ** c.get('gamma', 1.12) * np.array(c.get('tint', (.86, .74, .64)))
        # ruddy cheeks and lips from wind and sun, and a tika where it belongs
        yy, xx = np.mgrid[0:2048, 0:2048]
        eye = {k: s.j[f'eye.{k}'] for k in 'LR'}
        hv = np.array(sorted({x for q in head for x, _ in q}))
        ht = {}
        for q in head:
            for x, t in q:
                ht.setdefault(x, BT[t])

        def dab(p, rad, col, k):
            i = hv[np.argmin(np.linalg.norm(s.v[hv] - p, axis=1))]
            u = ht[i]
            g = np.exp(-(((xx - u[0] * 2048) ** 2 + (yy - (1 - u[1]) * 2048) ** 2) / rad ** 2)) * k
            a[:] = a * (1 - g[..., None]) + np.array(col) * g[..., None] * (a.mean(2, keepdims=True) / .5 if k < .6 else 1)
        if c.get('ruddy'):
            for k, sx in (('L', 1), ('R', -1)):
                dab(eye[k] + [sx * .012, -.04, .02], 62, (.80, .34, .27), c['ruddy'])
        if c.get('tika'):
            dab((eye['L'] + eye['R']) / 2 + [0, .036, .06], 13, rgb(c['tika']), 1.)
        img = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
        hu = np.array([BT[t] for q in head for _, t in q])
        lo, hi = hu.min(0) - .004, hu.max(0) + .004
        box = (lo[0] * 2048, (1 - hi[1]) * 2048, hi[0] * 2048, (1 - lo[1]) * 2048)
        sz = (1024, max(64, int(round(1024 * (box[3] - box[1]) / (box[2] - box[0]) / 32)) * 32))
        ht_ = (BT - lo) / (hi - lo)
        nor = normals(s.v, fan(fs)[:, :, 0])
        s.add('head', 'skin', save(f'{s.name}-head', img.resize(sz, Image.LANCZOS, box=box), 84), s.v, head, ht_, W, morph=ED * .1, nor=nor)
        s.add('skin', 'skin', save(f'{s.name}-skin', img.resize((512, 512), Image.LANCZOS), 80), s.v, rest, BT, W, nor=nor)
        # eyes
        p = proxy('eyes/low-poly/low-poly.mhclo')
        v = p.fit(s.v)
        w = np.zeros((p.n, NB))
        w[v[:, 0] > 0, B['eye.L']] = 1
        w[v[:, 0] <= 0, B['eye.R']] = 1
        if 'eye' not in TEX:
            save('eye', image('eyes/materials/brown_eye.png').convert('RGB').resize((512, 512), Image.LANCZOS), 88)
        s.add('eyes', 'eye', 'eye', v, p.f, p.vt, w)
        for kind, path in (('brow', f"eyebrows/{c.get('brows', 'eyebrow001')}"), ('lash', f"eyelashes/{c.get('lashes', 'eyelashes01')}"), ('hair', f"hair/{c['hair']}" if c.get('hair') else None)):
            if not path:
                continue
            n = path.split('/')[1]
            p = proxy(f'{path}/{n}.mhclo')
            v = p.fit(s.v)
            fs2 = p.f
            col = rgb(c.get('haircol', '#17120f'))
            im = image(material(p.mat)['diffuseTexture']).convert('RGBA')
            im = im.resize((1024, 1024) if kind == 'hair' else (512, 512), Image.LANCZOS)
            q = np.asarray(im, float) / 255
            lum = q[..., :3].mean(2)
            m = q[..., 3] > .4
            med = np.median(lum[m]) if m.any() else .3
            out = np.clip(col * np.clip(lum / max(med, .03), .35, 2.4)[..., None] ** .8, 0, 1)
            out = np.concatenate([out, q[..., 3:]], 2)
            s.add(kind, 'hair' if kind == 'hair' else 'brow', save(f'{s.name}-{kind}', Image.fromarray((out * 255).astype(np.uint8), 'RGBA'), 84), v, fs2, p.vt, p.W,
                  morph=p.deltas(ED) * .1 if kind != 'hair' else None, two=True)
        if 'teeth' not in TEX:
            save('teeth', Image.new('RGB', (8, 8), '#d9d2c2'))
        s.add('teeth', 'teeth', 'teeth', s.v, [BF[k] for g in ('helper-upper-teeth', 'helper-lower-teeth') for k in BG[g]], BT, W, morph=ED * .1)

    def export(s):
        head = {'name': s.name, 'expr': list(EXPR), 'height': float(s.v[s.used, 1].max()),
                'bones': [{'n': b, 'p': PARENT[i], 'at': [round(float(x), 5) for x in s.j[b]]} for i, b in enumerate(BONES)], 'parts': []}
        blob = bytearray()

        def put(a):
            while len(blob) % 4:
                blob.append(0)
            o = len(blob)
            blob.extend(a.tobytes())
            return o
        for p in s.parts:
            lo, hi = p.v.min(0), p.v.max(0)
            ext = np.maximum(hi - lo, 1e-6)
            top = np.argsort(-p.w, 1)[:, :4]
            w = np.take_along_axis(p.w, top, 1)
            w = np.round(w / w.sum(1, keepdims=True) * 255)
            w[:, 0] += 255 - w.sum(1)
            uv0, uvs = p.uv.min(0), np.maximum(p.uv.max(0) - p.uv.min(0), 1e-6)
            m = {'name': p.name, 'kind': p.kind, 'tex': p.tex, 'norm': p.norm, 'two': bool(p.two), 'n': len(p.v), 'tri': len(p.t),
                 'lo': lo.tolist(), 'ext': ext.tolist(), 'uv0': uv0.tolist(), 'uvs': uvs.tolist(),
                 'pos': put(np.round((p.v - lo) / ext * 65535).astype('<u2')), 'nor': put(np.round(p.n * 127).astype(np.int8)),
                 'uv': put(np.round((p.uv - uv0) / uvs * 65535).astype('<u2')), 'bi': put(top.astype(np.uint8)), 'bw': put(w.astype(np.uint8)),
                 'idx': put(p.t.astype('<u2' if len(p.v) < 65536 else '<u4'))}
            if p.morph is not None:
                k = float(np.abs(p.morph).max()) or 1.
                m['mk'], m['mor'] = k, put(np.round(p.morph / k * 32767).astype('<i2'))
            head['parts'].append(m)
        h = json.dumps(head, separators=(',', ':')).encode()
        h += b' ' * (-(len(h) + 4) % 4)
        with open(f'{OUT}/{s.name}.bin', 'wb') as f:
            f.write(gzip.compress(struct.pack('<I', len(h)) + h + bytes(blob), 9))


def grid_open(rows, cols):
    f = []
    for j in range(rows - 1):
        for i in range(cols - 1):
            a = j * cols + i
            f.append([(a, a), (a + cols, a + cols), (a + cols + 1, a + cols + 1), (a + 1, a + 1)])
    u = np.array([[i / (cols - 1), 1 - j / (rows - 1)] for j in range(rows) for i in range(cols)])
    return f, u


def sphere(a, b):
    v = [[math.sin(math.pi * j / b) * math.sin(2 * math.pi * i / a), math.cos(math.pi * j / b), math.sin(math.pi * j / b) * math.cos(2 * math.pi * i / a)] for j in range(b + 1) for i in range(a)]
    f = []
    for j in range(b):
        for i in range(a):
            p, q = j * a + i, j * a + (i + 1) % a
            f += [(p, p + a, q + a), (p, q + a, q)]
    return np.array(v), f


def subdivide(v, w, t):
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
    u, inv = np.unique(e, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    m = len(t)
    a, b, c = inv[:m] + len(v), inv[m:2 * m] + len(v), inv[2 * m:] + len(v)
    v2 = np.concatenate([v, (v[u[:, 0]] + v[u[:, 1]]) / 2])
    w2 = np.concatenate([w, (w[u[:, 0]] + w[u[:, 1]]) / 2])
    t2 = np.concatenate([np.stack(k, 1) for k in ((t[:, 0], a, c), (a, t[:, 1], b), (c, b, t[:, 2]), (a, b, c))])
    # relax the new points a little, so the surface rounds off
    n = np.zeros_like(v2)
    d = np.zeros(len(v2))
    for i, j in ((0, 1), (1, 2), (2, 0)):
        np.add.at(n, t2[:, i], v2[t2[:, j]])
        np.add.at(d, t2[:, i], 1)
    e2 = np.sort(np.concatenate([t2[:, [0, 1]], t2[:, [1, 2]], t2[:, [2, 0]]]), 1)
    q, cn = np.unique(e2, axis=0, return_counts=True)
    rim = np.unique(q[cn == 1])
    s = v2 * .6 + n / np.maximum(d, 1)[:, None] * .4
    s[rim] = v2[rim]
    return s, w2, t2


def smooth_normals(v, t, k):
    n = normals(v, t)
    for _ in range(k):
        a, d = n.copy(), np.ones(len(n))
        for i, j in ((0, 1), (1, 2), (2, 0)):
            np.add.at(a, t[:, i], n[t[:, j]])
            np.add.at(d, t[:, i], 1)
        n = a / np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-9)
    return n


# ---------------------------------------------------------------- the cast

AS, MIX, HILL = {'asian': 1.}, {'asian': .45, 'caucasian': .4, 'african': .15}, {'asian': .78, 'caucasian': .22}
OLD_F = dict(sex='female', skin='old_asian_female', brows='eyebrow002', tint=(.80, .66, .55), haircol='#a9a39a')
CAST = {
    'nisha': dict(tall=1.56, sex='female', age=22, race=HILL, weight=.44, muscle=.52, height=.4, prop=.75, skin='young_asian_female', tint=(.84, .70, .59), hair='braid01', brows='eyebrow010', ruddy=.22,
                  face={'head/head-oval': .35, 'cheek/*cheek-bones-incr': .35, 'nose/nose-width2-incr': .2, 'mouth/mouth-lowerlip-volume-incr': .25, 'chin/chin-width-decr': .2},
                  clothes=[('male_casualsuit05', {0: '#7d2b2a', 1: '#3f5a73', 2: '#d9cfbb'}), ('shoes01', {})], extra=[('strap', ('plain', '#75643f'))]),
    'hajurba': dict(tall=1.6, sex='male', age=72, race=HILL, weight=.34, muscle=.55, height=.38, skin='old_asian_male', tint=(.72, .57, .46), gamma=1.05, hair='short04', haircol='#b9b4aa', brows='eyebrow008',
                    face={'cheek/*cheek-bones-incr': .7, 'head/head-fat-decr': .4, 'nose/nose-scale-horiz-incr': .3},
                    clothes=[('male_casualsuit05', {0: '#6f6242', 1: '#b9ab8b', 2: '#cfc5ae'}), ('shoes04', {})], extra=[('strap', ('plain', '#5c4b2c')), ('topi', ('dhaka', '#26201d', '#a8322b', '#c99a3a'))]),
    'bikash': dict(tall=1.68, sex='male', age=32, race=HILL, weight=.5, muscle=.62, height=.5, skin='young_asian_male', tint=(.80, .65, .54), hair='short02', brows='eyebrow006',
                   face={'head/head-square': .3, 'chin/chin-width-incr': .3},
                   clothes=[('male_casualsuit05', {0: '#2c5d73', 1: '#4c4a44', 2: '#d8a441'}), ('shoes05', {})], extra=[('helmet',)]),
    'thuli': dict(OLD_F, tall=1.47, age=74, race=MIX, weight=.46, height=.32, hair='bob02', ruddy=.12, face={'nose/nose-hump-incr': .5, 'mouth/mouth-angles-down': .3, 'chin/chin-prominent-incr': .5}, hem=.13,
                  clothes=[('shoes03', {}), ('female_elegantsuit01', {0: '#7a2230', 1: 'off'})], extra=[('skirt', ('print', '#274b46', '#c9b27a', '#7a1f28'), .13), ('patuka', ('plain', '#d9c9a0')), ('scarf', ('print', '#b5a27a', '#7a2b2a', '#3b4b3e')), ('shawl', 'female_elegantsuit01', ('stripe', '#6d4a57', '#8d6b78', '#3a262d'))]),
    'sani': dict(OLD_F, tall=1.5, age=67, race=MIX, weight=.58, height=.34, hair='braid01', ruddy=.12, face={'nose/nose-hump-incr': .35, 'cheek/*cheek-volume-incr': .5, 'head/head-round': .4, 'mouth/mouth-laugh-lines-in': .4}, hem=.11,
                 clothes=[('shoes03', {}), ('female_elegantsuit01', {0: '#2f5d50', 1: 'off'})], extra=[('skirt', ('print', '#7d2431', '#dcc58d', '#22342f'), .11), ('patuka', ('plain', '#e3d3ad')), ('shawl', 'female_elegantsuit01', ('dhaka', '#ded3bd', '#9b2f2f', '#33473f'))]),
    'rabin': dict(tall=1.3, sex='male', age=10, race=HILL, weight=.45, height=.5, skin='young_asian_male', tint=(.84, .69, .57), hair='short03', haircol='#1b1410', ruddy=.2,
                  clothes=[('male_casualsuit03', {0: '#3d6480', 1: '#4a3f38'}), ('shoes06', {})]),
    'laxmi': dict(tall=1.53, sex='female', age=46, race=MIX, weight=.55, height=.42, skin='middleage_asian_female', tint=(.78, .63, .52), hair='bob01', haircol='#1c1512', brows='eyebrow003', tika='#a3121c', hem=.09,
                  face={'cheek/*cheek-volume-incr': .25, 'nose/nose-scale-vert-incr': .2}, clothes=[('shoes03', {}), ('female_elegantsuit01', {0: '#5a2140', 1: 'off'})],
                  extra=[('skirt', ('print', '#1f1b22', '#8c2330', '#8c2330'), .09), ('patuka', ('plain', '#cdbb97')), ('apron', ('plain', '#7d6a55'), .3, .8)]),
    'pema': dict(OLD_F, tall=1.46, age=79, race=AS, weight=.4, height=.3, hair='braid01', haircol='#c9c5bd', ruddy=.34, face={'cheek/*cheek-bones-incr': .6}, hem=.1,
                 clothes=[('shoes03', {}), ('female_elegantsuit01', {0: '#c3a0a6', 1: 'off'})], extra=[('skirt', ('plain', '#2a2430'), .1, .035), ('gown', 'female_elegantsuit01', ('plain', '#2a2430')), ('apron', ('pangden', '#000000'), .2), ('beads',), ('beanie', ('knit', '#6d2b35', '#c9a86a'))]),
    'tenzing': dict(tall=1.66, sex='male', age=39, race=AS, weight=.52, muscle=.68, height=.44, skin='middleage_asian_male', tint=(.74, .57, .46), hair='short04', ruddy=.34, brows='eyebrow006',
                    face={'head/head-square': .4, 'cheek/*cheek-bones-incr': .5}, clothes=[('male_casualsuit05', {0: '#4b4a3d', 1: '#5d4a3a', 2: '#8d3a2c'}), ('shoes02', {})], extra=[('beanie', ('knit', '#37414c', '#a8562f'))]),
    'dolma': dict(tall=1.52, sex='female', age=54, race=AS, weight=.6, height=.38, skin='middleage_asian_female', tint=(.76, .58, .47), hair='braid01', haircol='#241b17', ruddy=.38, hem=.12, face={'head/head-round': .5, 'cheek/*cheek-volume-incr': .5},
                  clothes=[('shoes02', {}), ('female_elegantsuit01', {0: '#22262d', 1: 'off'})], extra=[('skirt', ('plain', '#2d2a33'), .12, .035), ('apron', ('pangden', '#000000'), .22), ('down', 'female_elegantsuit01', ('plain', '#8a3324'), {0}), ('beanie', ('knit', '#2f4c63', '#d3c4a2'))]),
    'pujari': dict(tall=1.63, sex='male', age=56, race=MIX, weight=.62, height=.45, skin='middleage_asian_male', tint=(.72, .55, .43), hair='short04', haircol='#3b332d', tika='#b3201c', hem=.2,
                   clothes=[('shoes03', {}), ('male_casualsuit03', {0: '#e4dcc8', 1: 'off'})], extra=[('skirt', ('plain', '#e9e1cd'), .2, .03), ('shawl', 'male_casualsuit03', ('stripe', '#c8742a', '#d58a3c', '#7d2b1a'), .3)]),
    'maila': dict(tall=1.61, sex='male', age=61, race=MIX, weight=.42, height=.42, skin='old_asian_male', tint=(.70, .54, .43), hair='short04', haircol='#8d877e', clothes=[('male_casualsuit05', {0: '#4d4f55', 1: '#a69a80', 2: '#d6cdb8'}), ('shoes04', {})],
                  extra=[('topi', ('dhaka', '#5b2c2c', '#d2b04c', '#2c4a3f'))]),
    'maya': dict(tall=1.54, sex='female', age=34, race=MIX, weight=.52, height=.42, skin='young_asian_female', tint=(.74, .58, .47), hair='ponytail01', tika='#b3121c', hem=.06, clothes=[('shoes03', {}), ('female_elegantsuit01', {0: '#a11f2c', 1: 'off'})],
                 extra=[('skirt', ('print', '#a3202d', '#e0b64c', '#d9a53a'), .06, .06), ('patuka', ('plain', '#8a1b27'), .06), ('dupatta', ('print', '#a3202d', '#e0b64c', '#d9a53a'), .16)]),
}

# ---------------------------------------------------------------- movement

MAP = {'hips': 'Hips', 'spine': 'LowerBack', 'spine1': 'Spine', 'chest': 'Spine1', 'neck': 'Neck', 'head': 'Head'}
for _s1, _s2 in (('L', 'Left'), ('R', 'Right')):
    MAP.update({f'shoulder.{_s1}': f'{_s2}Shoulder', f'arm.{_s1}': f'{_s2}Arm', f'fore.{_s1}': f'{_s2}ForeArm', f'hand.{_s1}': f'{_s2}Hand',
                f'thigh.{_s1}': f'{_s2}UpLeg', f'shin.{_s1}': f'{_s2}Leg', f'foot.{_s1}': f'{_s2}Foot', f'toe.{_s1}': f'{_s2}ToeBase'})
MOVED = [b for b in BONES if b in MAP]
CLIPS = {  # name: takes to choose from, loop length in seconds, travels?
    'walk': (['69_01', '91_29', '91_31', '82_11', '35_01', '07_01'], (1.9, 2.5), True),
    'slow': (['91_27', '105_27', '91_10'], (2.2, 3.4), True),
    'up': (['111_27', '83_27', '83_30', '113_19'], (1.8, 3.4), True),
    'jog': (['35_17', '35_18', '35_22', '09_01', '16_45', '16_35'], (.6, .85), True),
    'idle': (['40_10', '40_11', '113_21', '111_28'], (6, 12), False),
    'talk': (['18_08', '19_08'], (5, 9), False),
    'talk2': (['19_08', '19_09', '18_09'], (4, 8), False),
    'sit': (['13_05', '13_04', '14_30'], (4, 9), False),
    'carry': (['111_36', '113_26'], (1.8, 3), True),
    'look': (['77_05'], (4, 9), False),
}


def rot(axis, a):
    c, s = np.cos(a), np.sin(a)
    o, i = np.zeros_like(a), np.ones_like(a)
    m = {'X': [[i, o, o], [o, c, -s], [o, s, c]], 'Y': [[c, o, s], [o, i, o], [-s, o, c]], 'Z': [[c, -s, o], [s, c, o], [o, o, i]]}[axis]
    return np.moveaxis(np.array(m), (0, 1), (-2, -1))


def bvh(take):
    p = f'{RAW}/{take}.bvh'
    if not os.path.exists(p):
        r = requests.get(CMU.format(int(take.split('_')[0]), take), headers=UA, timeout=60)
        r.raise_for_status()
        open(p, 'w').write(r.text)
    names, par, off, chan, stack, end = [], [], [], [], [], False
    lines = iter(open(p).read().splitlines())
    for l in lines:
        s = l.split()
        if not s:
            continue
        if s[0] in ('ROOT', 'JOINT'):
            names.append(s[1])
            par.append(stack[-1] if stack else -1)
            off.append([0, 0, 0])
            chan.append([])
            cur = len(names) - 1
        elif s[0] == 'End':
            end = True
        elif s[0] == '{':
            stack.append(-9 if end else len(names) - 1)
            end = False
        elif s[0] == '}':
            stack.pop()
        elif s[0] == 'OFFSET' and stack[-1] != -9:
            off[stack[-1]] = [float(x) for x in s[1:4]]
        elif s[0] == 'CHANNELS':
            chan[stack[-1]] = s[2:]
        elif s[0] == 'Frame' and s[1] == 'Time:':
            dt = float(s[2])
            break
    data = np.array([[float(x) for x in l.split()] for l in lines if l.strip()])[1:]
    step = max(1, round((1 / 30) / dt))
    data = data[::step]
    R, k, root = [], 0, None
    for j, n in enumerate(names):
        m = np.broadcast_to(np.eye(3), (len(data), 3, 3))
        pos = np.zeros((len(data), 3))
        for c in chan[j]:
            if c.endswith('position'):
                pos[:, 'XYZ'.index(c[0])] = data[:, k]
            else:
                m = m @ rot(c[0], np.radians(data[:, k]))
            k += 1
        if j == 0:
            root = pos
        R.append(R[par[j]] @ m if par[j] >= 0 else m)
    return names, par, np.array(off), np.array(R), root, dt * step


def align(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), a @ b
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def quats(m):
    """Rotation matrices to quaternions x, y, z, w, without sign jumps in time."""
    t = np.stack([1 + m[..., 0, 0] - m[..., 1, 1] - m[..., 2, 2], 1 - m[..., 0, 0] + m[..., 1, 1] - m[..., 2, 2],
                  1 - m[..., 0, 0] - m[..., 1, 1] + m[..., 2, 2], 1 + m[..., 0, 0] + m[..., 1, 1] + m[..., 2, 2]], -1)
    k = t.argmax(-1)
    q = np.empty(m.shape[:-2] + (4,))
    a = m
    c = [np.stack([t[..., 0], a[..., 0, 1] + a[..., 1, 0], a[..., 0, 2] + a[..., 2, 0], a[..., 2, 1] - a[..., 1, 2]], -1),
         np.stack([a[..., 0, 1] + a[..., 1, 0], t[..., 1], a[..., 1, 2] + a[..., 2, 1], a[..., 0, 2] - a[..., 2, 0]], -1),
         np.stack([a[..., 0, 2] + a[..., 2, 0], a[..., 1, 2] + a[..., 2, 1], t[..., 2], a[..., 1, 0] - a[..., 0, 1]], -1),
         np.stack([a[..., 2, 1] - a[..., 1, 2], a[..., 0, 2] - a[..., 2, 0], a[..., 1, 0] - a[..., 0, 1], t[..., 3]], -1)]
    for i in range(4):
        q[k == i] = c[i][k == i]
    q /= np.linalg.norm(q, axis=-1, keepdims=True)
    for i in range(1, len(q)):
        s = (q[i] * q[i - 1]).sum(-1) < 0
        q[i][s] *= -1
    return q


def clip(name, takes, span, travels, rest):
    best = None
    for take in takes:
        try:
            names, par, off, R, root, dt = bvh(take)
        except Exception as e:
            print('  skip', take, e)
            continue
        at = {n: i for i, n in enumerate(names)}
        kid = {'thigh': 'Leg', 'shin': 'Foot', 'arm': 'ForeArm', 'fore': 'Hand'}
        nxt = {'thigh': 'shin', 'shin': 'foot', 'arm': 'fore', 'fore': 'hand'}
        WR = {}
        for b in MOVED:
            k, _, sd = b.partition('.')
            A = np.eye(3)
            if k in kid or k == 'hand':
                q = 'fore' if k == 'hand' else k
                src = off[at[('Left' if sd == 'L' else 'Right') + kid[q]]]
                A = align(rest[f'{nxt[q]}.{sd}'] - rest[f'{q}.{sd}'], src)
            WR[b] = R[at[MAP[b]]] @ A
        hip = np.median(root[:, 1])
        pos = root / hip
        # face +z
        if travels:
            d = pos[-1] - pos[0]
            yaw = np.arctan2(d[0], d[2])
        else:
            f = WR['hips'][:, :, 2].mean(0)
            yaw = np.arctan2(f[0], f[2])
        T = rot('Y', np.array(-yaw))
        for b in WR:
            WR[b] = T @ WR[b]
        pos = pos @ T.T
        Q = []
        for b in MOVED:
            p = BONES[PARENT[B[b]]] if PARENT[B[b]] >= 0 else None
            Q.append(quats(np.swapaxes(WR[p], -1, -2) @ WR[b] if p else WR[b]))
        Q = np.stack(Q, 1)
        n, fps = len(Q), 1 / dt
        feat = np.concatenate([Q.reshape(n, -1), pos[:, 1:2] * 3], 1)
        vel = np.gradient(feat, axis=0) * 5
        feat = np.concatenate([feat, vel], 1)
        lo, hi = max(int(span[0] * fps), 6), int(span[1] * fps)
        B_ = max(3, int((.1 if name == 'jog' else .25) * fps)) if travels else min(int(.5 * fps), n // 8)
        for L in range(lo, min(hi, n - 2 * B_ - 2) + 1, 1 if travels else 3):
            s = np.arange(B_, n - L - 1)
            if travels:  # steady stretch only
                e = np.linalg.norm(feat[s] - feat[s + L], axis=1)
                v = np.linalg.norm(pos[s + L][:, [0, 2]] - pos[s][:, [0, 2]], axis=1) / L
                e = e + 4 * (v < np.percentile(v, 40) * .8)
            else:
                e = np.linalg.norm(feat[s] - feat[s + L], axis=1) - L / fps * .02
            i = int(e.argmin())
            if best is None or e[i] < best[0]:
                best = (float(e[i]), take, Q, pos, int(s[i]), L, B_, fps)
    if best is None:  # every take was shorter than hoped
        return clip(name, takes, (span[0] * .6, span[1] * .8), travels, rest)
    e, take, Q, pos, s, L, B_, fps = best
    q, p = Q[s:s + L].copy(), pos[s:s + L].copy()
    drift = (pos[s + L] - pos[s]) * [1, 0, 1]
    for i in range(B_):  # ease the end into the start
        k = (i + 1) / (B_ + 1)
        a, b = q[L - B_ + i], Q[s - B_ + i].copy()
        b[(a * b).sum(-1) < 0] *= -1
        m = a * (1 - k) + b * k
        q[L - B_ + i] = m / np.linalg.norm(m, axis=-1, keepdims=True)
        p[L - B_ + i] = p[L - B_ + i] * (1 - k) + (pos[s - B_ + i] + drift) * k
    speed = float(np.linalg.norm(drift)) / (L / fps)
    if travels:
        yaw = np.arctan2(drift[0], drift[2])
        T = rot('Y', np.array(-yaw))
        p = p - np.outer(np.arange(L) / L, drift)
        p = (p - p.mean(0) * [1, 0, 1]) @ T.T
        h = quats((T @ mats(q[:, 0])))
        q[:, 0] = h
    else:
        p = p - p.mean(0) * [1, 0, 1]
    print(f'  {name}: {take} loop {L / fps:.2f}s error {e:.2f} speed {speed:.2f} hip heights/s')
    return {'name': name, 'take': take, 'n': L, 'fps': round(fps, 3), 'speed': speed}, q, p


def mats(q):
    x, y, z, w = np.moveaxis(q, -1, 0)
    return np.moveaxis(np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                                 [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]), (0, 1), (-2, -1))


def movement(rest):
    head, blob = {'bones': MOVED, 'clips': []}, bytearray()
    out = {}
    for n, (takes, span, travels) in CLIPS.items():
        m, q, p = clip(n, takes, span, travels, rest)
        m['q'] = len(blob)
        blob.extend(np.round(q * 32767).astype('<i2').tobytes())
        m['p'] = len(blob)
        blob.extend(p.astype('<f4').tobytes())
        head['clips'].append(m)
        out[n] = (q, p)
    h = json.dumps(head, separators=(',', ':')).encode()
    h += b' ' * (-(len(h) + 4) % 4)
    with open(f'{OUT}/anim.bin', 'wb') as f:
        f.write(gzip.compress(struct.pack('<I', len(h)) + h + bytes(blob), 9))
    return out


# ---------------------------------------------------------------- previews

def pose(person, q, p):
    """Bone matrices for one frame."""
    M = np.zeros((NB, 4, 4))
    loc = {b: mats(q[i]) for i, b in enumerate(MOVED)}
    for i, b in enumerate(BONES):
        L = np.eye(4)
        L[:3, :3] = loc.get(b, np.eye(3))
        k = PARENT[i]
        L[:3, 3] = person.j[b] - (person.j[BONES[k]] if k >= 0 else 0)
        if k < 0:
            L[:3, 3] = p * person.j['hips'][1]
            L[1, 3] = p[1] * person.j['hips'][1]
        M[i] = M[k] @ L if k >= 0 else L
    for i, b in enumerate(BONES):
        T = np.eye(4)
        T[:3, 3] = -person.j[b]
        M[i] = M[i] @ T
    return M


def shot(person, size=(300, 560), box=None, yaw=.5, M=None):
    w, h = size
    img, z = np.ones((h, w, 3)) * .82, np.full((h, w), -1e9)
    cy, sy = math.cos(yaw), math.sin(yaw)
    x0, y0, x1, y1 = box or (-.48, -.03, .48, 1.76)
    light = np.array([.45, .6, .66])
    order = sorted(person.parts, key=lambda p: p.kind in ('hair', 'brow'))
    for p in order:
        v, n = p.v, p.n
        if M is not None:
            S = np.einsum('vb,bij->vij', p.w, M)
            v = np.einsum('vij,vj->vi', S[:, :3, :3], v) + S[:, :3, 3]
            n = np.einsum('vij,vj->vi', S[:, :3, :3], n)
        R = np.array([[cy, 0, -sy], [0, 1, 0], [sy, 0, cy]])
        v, n = v @ R.T, n @ R.T
        X, Y = (v[:, 0] - x0) / (x1 - x0) * w, (1 - (v[:, 1] - y0) / (y1 - y0)) * h
        t = TEX[p.tex]
        im = np.asarray(t.convert('RGBA'), float) / 255
        th, tw = im.shape[:2]
        for a, b, c in p.t:
            xa, xb, xc, ya, yb, yc = X[a], X[b], X[c], Y[a], Y[b], Y[c]
            ar = (xb - xa) * (yc - ya) - (xc - xa) * (yb - ya)
            if abs(ar) < 1e-6 or ar > 0 and not p.two:
                continue
            i0, i1, j0, j1 = max(int(min(xa, xb, xc)), 0), min(int(max(xa, xb, xc)) + 1, w - 1), max(int(min(ya, yb, yc)), 0), min(int(max(ya, yb, yc)) + 1, h - 1)
            if i0 > i1 or j0 > j1:
                continue
            gx, gy = np.meshgrid(np.arange(i0, i1 + 1) + .5, np.arange(j0, j1 + 1) + .5)
            wb, wc = ((gx - xa) * (yc - ya) - (xc - xa) * (gy - ya)) / ar, ((xb - xa) * (gy - ya) - (gx - xa) * (yb - ya)) / ar
            wa = 1 - wb - wc
            ok = (wa >= -.001) & (wb >= -.001) & (wc >= -.001)
            if not ok.any():
                continue
            d = wa * v[a, 2] + wb * v[b, 2] + wc * v[c, 2]
            u = wa[..., None] * p.uv[a] + wb[..., None] * p.uv[b] + wc[..., None] * p.uv[c]
            tx = im[(((1 - u[..., 1]) % 1) * (th - 1)).astype(int), ((u[..., 0] % 1) * (tw - 1)).astype(int)]
            sub = z[j0:j1 + 1, i0:i1 + 1]
            ok &= (d > sub) & (tx[..., 3] > .5)
            if ok.any():
                nn = wa[..., None] * n[a] + wb[..., None] * n[b] + wc[..., None] * n[c]
                if ar > 0:
                    nn = -nn
                l = .3 + .8 * np.clip(nn @ light / np.maximum(np.linalg.norm(nn, axis=-1), 1e-6), 0, 1)
                img[j0:j1 + 1, i0:i1 + 1][ok] = (tx[..., :3] * l[..., None])[ok]
                sub[ok] = d[ok]
    return Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(LOOK, exist_ok=True)
    names = [a for a in sys.argv[1:] if a in CAST] or list(CAST)
    people = {}
    for n in names:
        p = people[n] = Person(n, CAST[n])
        p.export()
        print(n, f"{p.v[p.used, 1].max():.2f} m", sum(len(q.v) for q in p.parts), 'verts', sum(len(q.t) for q in p.parts), 'tris', {q.name: len(q.t) for q in p.parts}, os.path.getsize(f'{OUT}/{n}.bin') // 1024, 'KB')
    for g in ('male_casualsuit05', 'male_casualsuit03', 'female_elegantsuit01'):
        p = proxy(f'clothes/{g}/{g}.mhclo')
        lab, of = p.parts()
        k = np.array([lab[int(x)] for x in of])
        print(g, [(int(i), int((k == i).sum())) for i in np.unique(k)][:8])
    first = people.get('nisha') or next(iter(people.values()))
    clips = movement(first.j) if not sys.argv[1:] or 'anim' in sys.argv else {}
    from concurrent.futures import ProcessPoolExecutor
    jobs = []
    for n in names:
        e = (people[n].j['eye.L'][1] + people[n].j['eye.R'][1]) / 2
        jobs += [(n, (300, 560), None, .5, None), (n, (300, 300), (-.15, e - .17, .15, e + .13), .35, None)]
    for n, (q, p) in clips.items():
        for k in range(4):
            i = len(q) * k // 4
            jobs.append((first.name, (190, 330), (-.6, -.05, .6, 2.0), 1.1, (q[i], p[i])))
    global CREW
    CREW = people
    with ProcessPoolExecutor(os.cpu_count()) as ex:
        ims = list(ex.map(job, jobs))
    k = 2 * len(names)
    C = 7
    sheet = Image.new('RGB', (300 * C, (560 + 300) * ((len(names) + C - 1) // C)), 'white')
    for i in range(len(names)):
        x, y = i % C * 300, i // C * 860
        sheet.paste(ims[2 * i], (x, y))
        sheet.paste(ims[2 * i + 1], (x, y + 560))
    sheet.save(f'{LOOK}/people.jpg', quality=88)
    if clips:
        rows = [ims[k + 4 * i:k + 4 * i + 4] for i in range(len(clips))]
        s2 = Image.new('RGB', (190 * 4 * 3 + 40, 350 * ((len(rows) + 2) // 3)), 'white')
        d = ImageDraw.Draw(s2)
        for i, r in enumerate(rows):
            for j, im in enumerate(r):
                s2.paste(im, (i % 3 * 780 + j * 190, i // 3 * 350 + 18))
            d.text((i % 3 * 780 + 4, i // 3 * 350 + 3), list(clips)[i], fill='black')
        s2.save(f'{LOOK}/moves.jpg', quality=85)


def job(a):
    n, size, box, yaw, fr = a
    return shot(CREW[n], size, box, yaw, pose(CREW[n], *fr) if fr else None)


if __name__ == '__main__':
    main()
