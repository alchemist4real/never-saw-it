"""Sculpt -> game asset.  python bake.py m|f out_dir

High-res fields are polygonised, decimated, unwrapped, skinned, morph targets are found by projecting the
same vertices onto other sculpts, and everything finer than a triangle goes into a tangent-space normal map.
"""
import sys, json, gzip, time, os, struct
import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spl
import scipy.sparse.csgraph
from skimage.measure import marching_cubes
import pyfqmr, xatlas
import body, head, kit, parts, hair, paint
from body import J, UD, FA, ELB
from grid import Grid, tri_pts
from sdf import nrm

FRAME = sys.argv[1] if len(sys.argv) > 1 else 'm'
OUT = sys.argv[2] if len(sys.argv) > 2 else '../../src/view/fighter/assets'
CACHE = os.environ.get('SCULPT_CACHE', '/tmp/sculpt-cache')
TEX = int(os.environ.get('TEX', 1024))
os.makedirs(OUT, exist_ok=True); os.makedirs(CACHE, exist_ok=True)
FEM = 1.0 if FRAME == 'f' else 0.0
paint.FEM = FEM
BASE = dict(mass=0.0, cut=0.75, brow=0.5, nose=0.0, fem=FEM)
VARIANTS = dict(heavy=dict(mass=1.0), light=dict(mass=-1.0), soft=dict(cut=0.0), brow=dict(brow=1.0), nose=dict(nose=1.0))
T0 = time.time()
log = lambda *a: print(f'[{time.time() - T0:5.0f}s]', *a, flush=True)
sm = kit.smooth


def cached(name, fn):
    import hashlib
    h = hashlib.md5()
    kitted, bare = name in ('glove', 'boot'), name.endswith(('-b', '-h', '-mask'))
    for f in ('sdf.py', 'grid.py') + (() if kitted else ('body.py', 'parts.py') if name.endswith('-b') else ('body.py', 'head.py', 'parts.py')) + (() if bare else ('kit.py',)):
        h.update(open(f, 'rb').read())
    path = f'{CACHE}/{name}-{h.hexdigest()[:10]}.npz'
    if os.path.exists(path):
        z = np.load(path)
        g = Grid.__new__(Grid)
        g.lo, g.h, g.sym, g.d = z['lo'], float(z['h']), bool(z['sym']), z['d']
        g.n = np.array(g.d.shape); g.ax = [g.lo[i] + np.arange(g.n[i]) * g.h for i in range(3)]
        if 'lace' in z: g.lace = z['lace']
        return g
    g = fn()
    kw = dict(lace=g.lace) if hasattr(g, 'lace') else {}
    g.d = np.ascontiguousarray(g.d.astype(np.float32))
    np.savez(path, lo=g.lo, h=g.h, sym=g.sym, d=g.d, **kw)
    return g


class Skin:
    """Body grid and the finer head grid, cross-faded in the neck."""

    def __init__(self, tag, p):
        bt = 'base' if tag in ('brow', 'nose') else tag
        self.b = cached(f'{FRAME}-{bt}-b', lambda: parts.skin_body(p, 0.0035))
        self.h = cached(f'{FRAME}-{tag}-h', lambda: parts.skin_head(p))

    def __call__(self, P):
        w = sm(1.505, 1.540, P[:, 1]) * sm(0.100, 0.085, np.abs(P[:, 0]))
        out = np.zeros(len(P))
        a, b = w < 1, w > 0
        if a.any(): out[a] = tri_pts(self.b.d, self.b.lo, self.b.h, True, P[a]) * (1 - w[a])
        if b.any(): out[b] += tri_pts(self.h.d, self.h.lo, self.h.h, True, P[b]) * w[b]
        return out


class Part:
    """A single gridded piece of kit."""

    def __init__(self, g):
        self.g = g

    def __call__(self, P):
        return tri_pts(self.g.d, self.g.lo, self.g.h, self.g.sym, P)


def grad(F, P, e):
    e = np.broadcast_to(np.asarray(e, float), len(P))
    G = np.empty_like(P)
    for a in range(3):
        q = P.copy(); q[:, a] += e
        r = P.copy(); r[:, a] -= e
        G[:, a] = F(q) - F(r)
    return G / (np.linalg.norm(G, axis=1, keepdims=True) + 1e-12)


def project(F, P, n=6, e=0.0015, maxstep=0.006):
    P = P.copy()
    for _ in range(n):
        d = np.clip(F(P), -maxstep, maxstep)
        P -= grad(F, P, e) * d[:, None] * 0.9
    return P


# ------------------------------------------------------------------ meshing
def simplify(V, T, target, **kw):
    s = pyfqmr.Simplify()
    s.setMesh(V.astype(np.float64), T.astype(np.int32))
    s.simplify_mesh(target_count=int(target), aggressiveness=6, max_iterations=300, preserve_border=True, verbose=0, **kw)
    v, t, _ = s.getMesh()
    return np.array(v), np.array(t)


def compact(V, T):
    u, inv = np.unique(T.ravel(), return_inverse=True)
    return V[u], inv.reshape(-1, 3), u


def largest(V, T, keep=1):
    n = len(V)
    A = sp.coo_matrix((np.ones(len(T) * 2), (np.r_[T[:, 0], T[:, 1]], np.r_[T[:, 1], T[:, 2]])), (n, n))
    _, lab = sp.csgraph.connected_components(A, directed=False)
    c = np.bincount(lab[T[:, 0]])
    ok = np.argsort(-c)[:keep]
    return compact(V, T[np.isin(lab[T[:, 0]], ok)])[:2]


def orient(V, T, F):
    """Counter-clockwise from outside, whatever marching cubes thinks."""
    c = V[T].mean(1)
    n = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    s = (n * grad(F, c, 0.002)).sum(1).sum()
    return T if s > 0 else T[:, ::-1]


def mesh_skin(F):
    """Marching cubes on a grid whose cells shrink toward the face."""
    ys = [0.215]
    cell = lambda y: 0.0050 - 0.0031 * sm(1.42, 1.585, y)
    while ys[-1] < 1.815:
        ys.append(ys[-1] + cell(ys[-1]))
    ys = np.array(ys)
    s = cell(ys) / 0.005
    X = np.arange(-0.62, 0.6201, 0.005); Z = np.arange(-0.34, 0.3401, 0.005)
    D = np.empty((len(X), len(ys), len(Z)), np.float32)
    for j, y in enumerate(ys):
        a, b = np.meshgrid(X * s[j], Z * s[j], indexing='ij')
        D[:, j, :] = F(np.stack([a.ravel(), np.full(a.size, y), b.ravel()], 1)).reshape(a.shape)
    V, T, _, _ = marching_cubes(D, 0)
    idx = np.arange(len(ys))

    def unwarp(q):
        y = np.interp(q[:, 1], idx, ys); k = np.interp(q[:, 1], idx, s)
        return np.stack([(q[:, 0] * 0.005 + X[0]) * k, y, (q[:, 2] * 0.005 + Z[0]) * k], 1)

    def warp(p):
        j = np.interp(p[:, 1], ys, idx); k = np.interp(j, idx, s)
        return np.stack([(p[:, 0] / k - X[0]) / 0.005, j, (p[:, 2] / k - Z[0]) / 0.005], 1)
    V = project(F, unwarp(V), 3)
    return V, orient(V, T, F), warp, unwarp


def mesh_grid(g, step=1):
    d = g.d[::step, ::step, ::step]
    lo = g.lo
    if g.sym:
        i0 = int(round(-g.lo[0] / g.h / step))
        d = np.concatenate([d[:i0:-1], d[i0:]], 0)
        lo = np.array([-(d.shape[0] // 2) * g.h * step, g.lo[1], g.lo[2]])
    d = np.pad(d, 1, constant_values=0.05)
    V, T, _, _ = marching_cubes(d, 0)
    V = (V - 1) * g.h * step + lo
    return V, orient(V, T, Part(g))


def cull(V, T, hide):
    """Drop triangles whose every corner is hidden."""
    return compact(V, T[~hide[T].all(1)])[:2]


# ------------------------------------------------------------------ skeleton
BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'jaw', 'lidL', 'lidR']
SIDE = ['clav', 'shHalf', 'uarm0', 'uarm', 'elHalf', 'farm0', 'farm', 'hand', 'hipHalf', 'thigh', 'knHalf', 'shin', 'foot', 'toe']
for q in 'LR':
    BONES += [n + q for n in SIDE]
BI = {n: i for i, n in enumerate(BONES)}


def smoothlap(V, T, lam):
    n = len(V)
    I, Jx, W = [], [], []
    for a, b in ((0, 1), (1, 2), (2, 0)):
        l = np.linalg.norm(V[T[:, a]] - V[T[:, b]], axis=1) + 1e-6
        I += [T[:, a], T[:, b]]; Jx += [T[:, b], T[:, a]]; W += [1 / l ** 2, 1 / l ** 2]
    A = sp.coo_matrix((np.concatenate(W), (np.concatenate(I), np.concatenate(Jx))), (n, n)).tocsr() * 0.33
    L = sp.diags(np.asarray(A.sum(1)).ravel()) - A
    M = (sp.identity(n) + sp.diags(lam) @ L).tocsc()
    return spl.splu(M)


def weights_skin(V, T, F_mask):
    n = len(V)
    W = np.zeros((n, len(BONES)))
    left = V[:, 0] >= 0
    P = V.copy(); P[:, 0] = np.abs(P[:, 0])
    Sh, Kn = (np.array(J[k]) for k in ('shoulder', 'knee'))
    pl = nrm(UD + np.array([0.30, 0.05, 0]))
    # past the shoulder, and on the arm's side of the bisector that runs down from the armpit
    arm = ((P - Sh) @ pl > -0.004) & ((P - np.array([0.190, 1.360, 0])) @ np.array([0.924, 0.383, 0]) > 0) & (P[:, 1] > 0.8)
    fore = arm & ((P - ELB) @ nrm(UD + FA) > 0)
    y = P[:, 1]
    isleg = (y < 0.95) & ~arm
    f = F_mask(P)
    isneck = (y > 1.485 - 0.25 * (P[:, 2] + 0.045)) & (P[:, 0] < np.where(y > 1.60, 0.13, 0.075)) & ~arm
    ishead = isneck & ((f < 0.004) | (y > 1.665) | ((P[:, 2] > 0.050) & (y > 1.572)) | ((P[:, 0] > 0.058) & (y > 1.61))) & (y > 1.545)
    torso = ~arm & ~isleg & ~isneck
    sides = [('L', left), ('R', ~left)]
    W[isneck & ~ishead, BI['neck']] = 1
    W[ishead, BI['head']] = 1
    cw = sm(0.045, 0.13, P[:, 0]) * sm(1.27, 1.42, y) * 0.75
    W[torso & (y > 1.185), BI['chest']] = 1
    W[torso & (y <= 1.185) & (y > 1.045), BI['spine']] = 1
    W[torso & (y <= 1.045), BI['hips']] = 1
    for q, s in sides:
        m = torso & s & (y > 1.185)
        W[m, BI['clav' + q]] = cw[m]; W[m, BI['chest']] -= cw[m]
        W[arm & ~fore & s, BI['uarm' + q]] = 1
        W[fore & s, BI['farm' + q]] = 1
        W[isleg & s & (y > Kn[1]), BI['thigh' + q]] = 1
        W[isleg & s & (y <= Kn[1]), BI['shin' + q]] = 1
    # diffuse over the surface: how far each joint is allowed to pull the skin
    lam = np.full(n, 0.030 ** 2)
    dist = lambda c: np.linalg.norm(P - np.asarray(c), axis=1)
    lam += (0.042 ** 2 - lam) * np.exp(-(dist(Sh) / 0.13) ** 2)
    lam += (0.017 ** 2 - lam) * np.exp(-(dist(ELB) / 0.08) ** 2)
    lam += (0.020 ** 2 - lam) * np.exp(-(dist(Kn) / 0.09) ** 2)
    lam += (0.013 ** 2 - lam) * (sm(1.53, 1.57, y) * (P[:, 0] < 0.1))
    W = np.clip(smoothlap(V, T, lam).solve(W), 0, 1)
    # jaw: everything below the lip line that swings about the hinge
    mm = (P - np.array([0, head.EYE_Y, 0])) * 1000
    hy, hz = -14.0, -4.0
    ang = np.degrees(np.arctan2(mm[:, 1] - hy, mm[:, 2] - hz))
    lip = np.degrees(np.arctan2(-64.0 - hy, 92 - hz))
    soft = 1.0 + 9.0 * sm(24, 42, mm[:, 0]) + 14 * sm(86, 60, mm[:, 2])
    jw = sm(0, 1, (lip - ang) / soft * 0.5 + 0.5) * sm(-2, 22, mm[:, 2])
    jw *= sm(-142, -104, mm[:, 1] - 0.25 * mm[:, 2])
    inmouth = (mm[:, 0] < 27) & (np.abs(mm[:, 1] + 64) < 9) & (mm[:, 2] < 90)
    jw = np.where(inmouth, np.where(mm[:, 1] < -64, 1.0, 0.0), jw)
    # the opening is an almond: where the slit ends, both lips move together
    c = sm(5, 18.5, mm[:, 0]) * np.exp(-((mm[:, 1] + 65) / 14) ** 4) * sm(35, 60, mm[:, 2])
    jw = jw * (1 - c) + 0.42 * c * sm(36, 24, mm[:, 0])
    take = jw * W[:, BI['head']]
    W[:, BI['jaw']] += take; W[:, BI['head']] -= take
    # upper lids
    e = mm - np.array(head.EYE)
    r = np.linalg.norm(e, axis=1)
    la = np.degrees(np.arctan2(e[:, 1], e[:, 2]))
    lw = sm(19.5, 15.5, r) * sm(48, 27, la) * sm(-6, 8, la) * sm(17.5, 13.5, np.abs(e[:, 0])) * (e[:, 2] > 0)
    for q, s in sides:
        t = lw * s * W[:, BI['head']]
        W[:, BI['lid' + q]] += t; W[:, BI['head']] -= t
    split(W, P)
    return W


def split(W, P):
    """Halfway bones at the hinges, twist bones along the long bones."""
    for q in 'LR':
        def half(a, b, h):
            m = 2 * np.minimum(W[:, a], W[:, b])
            W[:, h] += m; W[:, a] -= m / 2; W[:, b] -= m / 2
        c, ch, u, f = BI['clav' + q], BI['chest'], BI['uarm' + q], BI['farm' + q]
        body_w = W[:, c] + W[:, ch] + 1e-9
        m = 2 * np.minimum(body_w, W[:, u])
        W[:, BI['shHalf' + q]] += m
        k1, k2 = W[:, c] / body_w, W[:, ch] / body_w
        W[:, c] -= m / 2 * k1; W[:, ch] -= m / 2 * k2; W[:, u] -= m / 2
        half(u, f, BI['elHalf' + q])
        half(BI['hips'], BI['thigh' + q], BI['hipHalf' + q])
        half(BI['thigh' + q], BI['shin' + q], BI['knHalf' + q])
        tu = sm(0.02, 0.24, (P - np.array(J['shoulder'])) @ UD)
        W[:, BI['uarm0' + q]] = W[:, u] * (1 - tu); W[:, u] *= tu
        tf = np.clip(((P - ELB) @ FA - 0.02) / 0.22, 0, 1)
        W[:, BI['farm0' + q]] = W[:, f] * (1 - tf); W[:, f] *= tf
    np.clip(W, 0, 1, out=W)


def weights_trunks(V, T):
    W = np.zeros((len(V), len(BONES)))
    x, y = V[:, 0], V[:, 1]
    leg = y < 0.875
    W[(y > 1.055), BI['spine']] = 0.35
    W[(y > 1.055), BI['hips']] = 0.65
    W[(y <= 1.055) & ~leg, BI['hips']] = 1
    W[leg & (x >= 0), BI['thighL']] = 1
    W[leg & (x < 0), BI['thighR']] = 1
    W = np.clip(smoothlap(V, T, np.full(len(V), 0.052 ** 2)).solve(W), 0, 1)
    P = V.copy(); P[:, 0] = np.abs(x)
    split(W, P)
    return W


def weights_boot(V, T):
    An = np.array(J['ankle'])
    W = np.zeros((len(V), len(BONES)))
    foot = (V - An) @ nrm((0.0, -0.75, 0.62)) > 0.004
    toe = (V[:, 2] > 0.075) & foot
    W[~foot, BI['shinL']] = 1; W[foot & ~toe, BI['footL']] = 1; W[toe, BI['toeL']] = 1
    return np.clip(smoothlap(V, T, np.full(len(V), 0.018 ** 2)).solve(W), 0, 1)


def rigid(n, bone):
    W = np.zeros((n, len(BONES))); W[:, BI[bone]] = 1
    return W


def braid_w(v):
    w = np.zeros((len(v), len(BONES)))
    k = sm(1.60, 1.50, v[:, 1])
    w[:, BI['head']] = 1 - k; w[:, BI['neck']] = k
    return w


# ------------------------------------------------------------------ assemble
def main():
    skin = Skin('base', BASE)
    masks = cached(f'{FRAME}-mask', lambda: Grid((-0.02, 1.50, -0.15), (0.14, 1.86, 0.16), 0.0025).sample(head.mask(BASE).pack()).redistance())
    F_mask = Part(masks)
    gl = cached('glove', lambda: kit.glove(BASE)); bo = cached('boot', lambda: kit.boot(BASE))
    tr = cached(f'{FRAME}-trunks', lambda: kit.trunks(BASE, skin.b))
    F_gl, F_bo, F_tr = Part(gl), Part(bo), Part(tr)
    log('fields')

    V, T, warp, unwarp = mesh_skin(skin)
    V, T = largest(V, T)
    P = V * [1, 1, 1]; P[:, 0] = np.abs(P[:, 0])
    mm = (P - np.array([0, head.EYE_Y, 0])) * 1000
    e = np.linalg.norm(mm - np.array(head.EYE), axis=1)
    hide = ((P[:, 1] < 1.085) & (P[:, 1] > 0.70) & (F_tr(V) < 0.004) & (P[:, 0] < 0.24)) | (P[:, 1] < 0.232)
    hide |= F_gl(P) < -0.006
    hide |= (e < 12.9) & (mm[:, 2] < head.EYE[2] + 4)
    V, T = cull(V, T, hide)
    V, T = largest(V, T, 3)   # torso and two legs: the trunks hide what joined them
    log('skin mc', len(V), len(T))
    q, T = simplify(warp(V), T, 15500)
    V = project(skin, unwarp(q), 4)
    T = orient(V, T, skin)
    V, T = largest(V, T, 3)
    log('skin', len(V), len(T))

    # name, material, V, T, W, field, texture scale
    pieces = [['skin', 0, V, T, weights_skin(V, T, F_mask), skin, None]]

    def piece(name, mat, g, target, w, scale, keep=1, drop=None):
        v, t = mesh_grid(g); v, t = largest(v, t, keep)
        if drop is not None: v, t = cull(v, t, drop(v))
        v, t = simplify(v, t, target)
        F = Part(g); v = project(F, v, 5, 0.0015, 0.004); t = orient(v, t, F)
        return [name, mat, v, t, w(v, t), F, scale]
    pieces.append(piece('trunks', 2, tr, 2600, weights_trunks, 0.75))
    pieces.append(piece('glove', 1, gl, 1500, lambda v, t: rigid(len(v), 'handL'), 1.5))
    pieces.append(piece('boot', 3, bo, 1300, weights_boot, 0.9))
    pieces.append(piece('eyes', 5, parts.eyes(), 420, lambda v, t: rigid(len(v), 'head'), 0.5, 2, lambda v: v[:, 2] < head.EYE[2] / 1000 - 0.001))
    pieces.append(piece('guard', 6, parts.mouthguard(), 260, lambda v, t: rigid(len(v), 'head'), 0.4))
    if FEM:
        top = cached('f-top', lambda: parts.top(BASE, skin.b))
        pieces.append(piece('top', 7, top, 1800, lambda v, t: weights_skin(v, t, F_mask), 0.75))
    hairs = {}
    for style, n in hair.STYLES.items():
        g = cached(f'{FRAME}-hair-{style}-{hair.version()}', lambda: hair.build(style, skin.h))
        hairs[style] = piece(style, 4, g, n, lambda v, t: braid_w(v), 0, 4, lambda v: skin(v) < -0.003)
    log('parts', {p[0]: len(p[3]) for p in pieces}, {k: len(h[3]) for k, h in hairs.items()})

    # ---- unwrap everything textured into one atlas
    atlas = xatlas.Atlas()
    for p in pieces:
        v = p[2]
        if p[6] is None:
            k = 1.0 + 1.25 * sm(1.50, 1.57, v[:, 1]) - 0.35 * sm(0.75, 0.65, v[:, 1])
            v = (v - np.array([0, 1.52, 0])) * k[:, None]
        else:
            v = v * p[6]
        atlas.add_mesh((v * 100).astype(np.float32), p[3].astype(np.uint32))
    co, po = xatlas.ChartOptions(), xatlas.PackOptions()
    co.max_iterations = 4; co.normal_deviation_weight = 1.2; co.max_cost = 4.0
    po.resolution = TEX; po.padding = 4; po.bilinear = True; po.create_image = False
    atlas.generate(co, po)
    aw, ah = atlas.width, atlas.height
    log('atlas', aw, ah, 'charts', atlas.chart_count, 'atlases', atlas.atlas_count)

    tex = paint.Tex(TEX)
    out = []
    for i, p in enumerate(pieces):
        vm, idx, uv = atlas[i]
        uv = uv * [aw / max(aw, ah), ah / max(aw, ah)]
        name, mat, v, t, W, F, _ = p
        v, W = v[vm], W[vm]
        n = grad(F, v, 0.002)
        if name == 'skin':
            hd = sm(1.54, 1.58, v[:, 1])[:, None]
            n = grad(F, v, 0.0012) * hd + grad(F, v, 0.0045) * (1 - hd)
            n /= np.linalg.norm(n, axis=1, keepdims=True)
        t = idx.astype(np.int64)
        tan = tangents(v, n, uv, t)
        out.append(dict(name=name, mat=mat, v=v, n=n, tan=tan, uv=uv, t=t, W=W))
        tex.bake(name, v, n, tan, uv, t, F, [skin, F_tr, F_gl, F_bo], grad)
        log('baked', name, len(v))
    tex.finish(f'{OUT}/fighter-{FRAME}.webp')
    log('texture')

    # ---- morphs: the same vertices, on other men
    base_v = out[0]['v']
    morphs = {}
    for k, d in VARIANTS.items():
        Fv = Skin(k, {**BASE, **d})
        m = [np.zeros_like(o['v']) for o in out]
        m[0] = project(Fv, base_v, 12, 0.002, 0.004) - base_v
        if k in ('heavy', 'light', 'soft'):
            g2 = cached(f'{FRAME}-trunks-{k}', lambda: kit.trunks({**BASE, **d}, Fv.b))
            m[1] = project(Part(g2), out[1]['v'], 8, 0.003, 0.004) - out[1]['v']
            if FEM and k != 'soft':
                g3 = cached(f'f-top-{k}', lambda: parts.top({**BASE, **d}, Fv.b))
                m[-1] = project(Part(g3), out[-1]['v'], 8, 0.003, 0.004) - out[-1]['v']
        morphs[k] = m
        log('morph', k, np.abs(m[0]).max().round(4), np.abs(m[1]).max().round(4))
    zero = lambda o: np.zeros_like(o['v'])
    morphs['wince'] = [paint.wince(o['v']) if o['name'] == 'skin' else zero(o) for o in out]
    morphs['swell'] = [paint.swell(o['v'], o['n']) if o['name'] == 'skin' else zero(o) for o in out]
    hs = [dict(name=k, mat=4, v=h[2], n=grad(h[5], h[2], 0.002), tan=np.zeros((len(h[2]), 4)), uv=np.zeros((len(h[2]), 2)), t=h[3], W=h[4]) for k, h in hairs.items()]
    write(f'{OUT}/fighter-{FRAME}.bin', out, morphs, hs)


def tangents(v, n, uv, t):
    e1, e2 = v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]
    d1, d2 = uv[t[:, 1]] - uv[t[:, 0]], uv[t[:, 2]] - uv[t[:, 0]]
    r = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    sg = np.where(r < 0, -1.0, 1.0)
    tu = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * sg[:, None]
    tv = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * sg[:, None]
    A, B = np.zeros_like(v), np.zeros_like(v)
    for k in range(3):
        np.add.at(A, t[:, k], tu); np.add.at(B, t[:, k], tv)
    A -= n * (A * n).sum(1, keepdims=True)
    A /= np.linalg.norm(A, axis=1, keepdims=True) + 1e-12
    h = np.where((np.cross(n, A) * B).sum(1) < 0, -1.0, 1.0)
    return np.concatenate([A, h[:, None]], 1)


def write(path, out, morphs, hs):
    chunks, hdr, off = [], dict(bones=BONES, joints={k: list(map(float, v)) for k, v in J.items()}, parts=[], hair=[]), 0

    def put(a):
        nonlocal off
        b = a.tobytes(); pad = (-len(b)) % 4
        chunks.append(b + b'\0' * pad)
        r = [off, int(a.size)]
        off += len(b) + pad
        return r
    lo, hi = np.array([-0.7, 0.0, -0.4]), np.array([0.7, 2.0, 0.4])
    hdr['lo'], hdr['size'] = lo.tolist(), (hi - lo).tolist()

    def geo(o):
        W = o['W']
        ix = np.argsort(-W, 1)[:, :4]
        w = np.take_along_axis(W, ix, 1); w = w / w.sum(1, keepdims=True)
        wi = np.floor(w * 255 + 1e-6).astype(int); wi[:, 0] += 255 - wi.sum(1)
        ix = np.where(wi == 0, 0, ix)
        i8 = lambda a: np.round(a * 127).astype(np.int8)
        return dict(name=o['name'], mat=o['mat'],
                    p=put(np.round((o['v'] - lo) / (hi - lo) * 65535).astype(np.uint16)), n=put(i8(o['n'])), g=put(i8(o['tan'])),
                    u=put(np.round(np.clip(o['uv'], 0, 1) * 65535).astype(np.uint16)),
                    i=put(o['t'].astype(np.uint16)), si=put(ix.astype(np.uint8)), sw=put(wi.astype(np.uint8)))

    for i, o in enumerate(out):
        g = geo(o); g['m'] = {}
        for k, m in morphs.items():
            s = float(np.abs(m[i]).max())
            if s > 1e-5: g['m'][k] = dict(s=s, d=put(np.round(m[i] / s * 127).astype(np.int8)))
        hdr['parts'].append(g)
    hdr['hair'] = [geo(o) for o in hs]
    j = json.dumps(hdr, separators=(',', ':')).encode(); j += b' ' * ((-len(j)) % 4)
    raw = struct.pack('<4sI', b'BOXR', len(j)) + j + b''.join(chunks)
    z = gzip.compress(raw, 9)
    open(path, 'wb').write(z)
    log('wrote', path, len(raw), '->', len(z), 'tris', sum(len(o['t']) for o in out))


if __name__ == '__main__':
    main()
