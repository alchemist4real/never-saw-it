"""Texture baking and painting. Colours never appear here: the world is grey."""
import numpy as np
from numba import njit
from scipy.ndimage import distance_transform_edt, gaussian_filter
from PIL import Image
import head, kit
from body import ARM, FOR
from hair import hairline
from kit import bump, smooth as sm

rng = np.random.default_rng(7)
FEM = 0.0   # set by the bake


@njit(cache=True)
def raster(uv, t, n, tri, bar):
    for f in range(len(t)):
        a, b, c = uv[t[f, 0]] * n - 0.5, uv[t[f, 1]] * n - 0.5, uv[t[f, 2]] * n - 0.5
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-12:
            continue
        x0, x1 = int(max(0, np.floor(min(a[0], b[0], c[0])))), int(min(n - 1, np.ceil(max(a[0], b[0], c[0]))))
        y0, y1 = int(max(0, np.floor(min(a[1], b[1], c[1])))), int(min(n - 1, np.ceil(max(a[1], b[1], c[1]))))
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                l0 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / den
                l1 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / den
                l2 = 1 - l0 - l1
                m = min(l0, l1, l2)
                if m >= -0.02 or (m > -0.6 and tri[y, x] < 0):
                    tri[y, x] = f
                    bar[y, x, 0], bar[y, x, 1], bar[y, x, 2] = l0, l1, l2


def noise(P, f, seed):
    """Cheap smooth value noise from a few rotated sines; good enough for skin mottling."""
    r = np.random.default_rng(seed)
    v = np.zeros(len(P))
    for _ in range(7):
        k = r.normal(size=3); k *= f * r.uniform(0.6, 1.5) / np.linalg.norm(k)
        v += np.sin(P @ k + r.uniform(0, 6.28) + 1.7 * np.sin(P @ np.roll(k, 1) * 0.6))
    return v / 2.6


def seg(P, pts):
    """Distance to a polyline."""
    d = np.full(len(P), 1e9)
    for a, b in zip(pts[:-1], pts[1:]):
        a, b = np.asarray(a, float), np.asarray(b, float)
        ab = b - a
        t = np.clip((P - a) @ ab / (ab @ ab), 0, 1)
        d = np.minimum(d, np.linalg.norm(P - a - t[:, None] * ab, axis=1))
    return d


def curve(a, c, b, n=9):
    a, c, b = map(lambda v: np.asarray(v, float), (a, c, b))
    q = 2 * c - (a + b) / 2
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 2 * a + 2 * t * (1 - t) * q + t * t * b


VEINS = [[ARM.p(v) for v in curve(*c)] for c in (
    ((0.012, -0.10, 0.052), (0.010, -0.19, 0.060), (0.016, -0.27, 0.040)),)] + \
    [[FOR.p(v) for v in curve(*c)] for c in (
        ((0.020, 0.00, 0.034), (0.006, -0.075, 0.049), (0.020, -0.16, 0.030)), ((0.006, -0.075, 0.049), (-0.012, -0.12, 0.034), (-0.012, -0.19, 0.020)),
        ((-0.026, -0.03, 0.022), (-0.026, -0.10, 0.018), (-0.014, -0.18, 0.018)), ((0.040, -0.06, 0.000), (0.038, -0.12, -0.004), (0.024, -0.19, -0.006)))]


def relief(P):
    """Skin height finer than the field grid: veins, forehead lines, neck creases."""
    Q = P.copy(); Q[:, 0] = np.abs(Q[:, 0])
    wob = 0.0022 * noise(P, 60, 5)
    h = np.zeros(len(P))
    for c in VEINS:
        h += 0.0010 * bump(seg(Q, c) + wob, 0.0030)
    m = (Q - [0, head.EYE_Y, 0]) * 1000
    x, y, z = m.T
    fh = (z > 40) & (y > 25) & (FEM < 0.5)
    for i, y0 in enumerate((36, 45, 54)):
        h -= fh * 0.00035 * bump(y - y0 - 2.5 * np.cos(x * 0.09) - 0.8 * noise(P, 90, i), 1.0) * sm(46, 30, x)
    h -= 0.0005 * (1 - FEM) * (z > 70) * bump(x - 5.5 - 0.10 * (y - 14), 1.1) * bump(y - 16, 8)
    for i in range(3):
        c = seg(m, [(49, -1 - 2 * i, 68), (60, 3 - 7 * i, 52)])
        h -= 0.0003 * bump(c, 1.0)
    h -= 0.00016 * (np.abs(y + 128) < 40) * (z > -20) * (bump(y + 122 + 4 * np.cos(x * 0.05), 1.5) + bump(y + 141 + 5 * np.cos(x * 0.05), 1.5))
    lips = lipmask(x, y, z)
    h -= 0.00022 * lips * (0.5 + 0.5 * np.sin(x * 1.9 + 0.7 * noise(P, 200, 9)))
    return h


def lipmask(x, y, z):
    x = np.abs(x)
    u = np.clip(x / 26.0, 0, 1)
    up = -53.0 + 1.8 * bump(x - 5.5, 4) - 1.2 * bump(x, 2.5) - 10.5 * u ** 1.9
    lo = -78.0 + 12.5 * u ** 2.2
    return sm(1.2, -1.2, y - up) * sm(-1.2, 1.2, y - lo) * sm(27.5, 25, x) * (z > 70)


class Tex:
    def __init__(self, n):
        self.n = n
        self.tri = np.full((n, n), -1, np.int32)
        self.a = np.zeros((n, n, 4), np.float32); self.a[..., :2] = 0.5; self.a[..., 2:] = [1, 0.5]
        self.b = np.zeros((n, n, 4), np.float32); self.b[..., 0] = 0.5

    def bake(self, name, v, nn, tan, uv, t, F, solids, grad):
        n = self.n
        tri = np.full((n, n), -1, np.int32); bar = np.zeros((n, n, 3))
        raster(uv.astype(float), t, n, tri, bar)
        tri[self.tri >= 0] = -1
        ys, xs = np.nonzero(tri >= 0)
        f = tri[ys, xs]; b = np.clip(bar[ys, xs], 0, 1); b /= b.sum(1, keepdims=True)
        self.tri[ys, xs] = f
        mix = lambda a: (a[t[f]] * b[:, :, None]).sum(1)
        P, N, Tn = mix(v), mix(nn), mix(tan)
        N /= np.linalg.norm(N, axis=1, keepdims=True)
        hs = np.sign(Tn[:, 3:]); Tn = Tn[:, :3]
        Tn = Tn - N * (Tn * N).sum(1, keepdims=True); Tn /= np.linalg.norm(Tn, axis=1, keepdims=True) + 1e-9
        B = np.cross(N, Tn) * hs
        # walk to the high-res surface along the low-poly normal
        Q = P.copy()
        for _ in range(5):
            Q -= N * np.clip(F(Q), -0.003, 0.003)[:, None] * 0.9
        face = sm(1.54, 1.57, P[:, 1]) if name == 'skin' else 1.0
        G = grad(F, Q, 0.0013)
        if name == 'skin':
            G2 = grad(F, Q, 0.0032)
            G = G * np.reshape(face, (-1, 1)) + G2 * (1 - np.reshape(face, (-1, 1)))
            e = 0.0005
            dh = np.stack([(relief(Q + d) - relief(Q - d)) / (2 * e) for d in np.eye(3) * e], 1)
            G = G - (dh - G * (dh * G).sum(1, keepdims=True))
        G /= np.linalg.norm(G, axis=1, keepdims=True)
        nx, ny = (G * Tn).sum(1), (G * B).sum(1)
        self.a[ys, xs, 0] = nx * 0.5 + 0.5; self.a[ys, xs, 1] = ny * 0.5 + 0.5
        self.a[ys, xs, 2] = self.ao(Q, G, name, F, solids)
        tone, gloss, m1, m2, m3 = getattr(self, 'p_' + name, self.p_plain)(Q, G)
        self.a[ys, xs, 3] = np.clip(tone * 0.5, 0, 1)
        for i, m in enumerate((gloss, m1, m2, m3)):
            self.b[ys, xs, i] = np.clip(m, 0, 1)

    def ao(self, P, N, name, F, solids):
        dirs = np.random.default_rng(1).normal(size=(14, 3)); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
        o = np.zeros(len(P))
        skin, tr, gl, bo = solids

        def scene(Q):
            A = Q.copy(); A[:, 0] = np.abs(A[:, 0])
            if name == 'skin': return np.minimum(np.minimum(skin(Q), tr(Q)), np.minimum(gl(A), bo(A)))
            if name == 'glove': return np.minimum(F(Q), skin(Q))
            if name in ('trunks', 'top'): return np.minimum(F(Q), skin(Q))
            return np.minimum(F(Q), skin(Q)) if name in ('eyes', 'guard') else F(Q)
        for d in dirs:
            D = N * 1.05 + d; D /= np.linalg.norm(D, axis=1, keepdims=True)
            vis = np.ones(len(P)); nd = (N * D).sum(1)
            for r in (0.003, 0.008, 0.018, 0.040, 0.085):
                s = scene(P + N * 0.0008 + D * r)
                vis = np.minimum(vis, np.clip(1.06 * s / (r * nd) - 0.04, 0, 1))   # 1 on a flat wall, less in any hollow
            o += vis
        o /= len(dirs)
        return np.clip(o, 0, 1) ** 0.8

    # -------- painting: tone multiplier, gloss, mask1, mask2, mask3
    def p_plain(self, P, N):
        o = np.ones(len(P)); return o, o * 0.7, o * 0, o * 0, o * 0

    def p_skin(self, P, N):
        o = np.ones(len(P))
        Q = P.copy(); Q[:, 0] = np.abs(Q[:, 0])
        m = (P - [0, head.EYE_Y, 0]) * 1000
        x, y, z = m.T; ax = np.abs(x)
        on = sm(1.52, 1.56, P[:, 1])
        tone = 1 + 0.05 * noise(P, 35, 1) + 0.035 * noise(P, 160, 2) + 0.03 * noise(P, 600, 3)
        lips = lipmask(x, y, z)
        tone *= 1 - (0.34 + 0.16 * FEM) * lips
        cav = (ax < 25) & (np.abs(y + 64.3) < 8.0 - 0.18 * ax) & (z < np.interp(ax, [0, 14, 25], [85, 82, 72]))
        tone = np.where(cav, 0.10, tone)
        # brows: short strokes that follow the ridge
        by = np.interp(ax, [8, 14, 34, 48, 58], [15.5, 17.0, 23.5, 21.0, 14.5]); bw = np.interp(ax, [8, 14, 34, 48, 58], [2.0, 4.6, 4.0, 2.8, 1.0]) * (1 - 0.42 * FEM); by = by + FEM * np.interp(ax, [8, 34, 46, 58], [1.0, 2.5, 4.0, 1.5])
        stroke = 0.65 + 0.35 * np.sin(ax * 1.7 + (y - by) * 1.5 + 1.2 * noise(P, 500, 8))
        brow = sm(1.35, 0.5, np.abs(y - by) / bw) * sm(7, 12, ax) * sm(60, 54, ax) * stroke * (z > 40)
        tone *= 1 - 0.80 * brow
        # lash line and lid shadow
        e = m.copy(); e[:, 0] = ax; e -= np.array(head.EYE)
        r = np.linalg.norm(e, axis=1)
        inner = sm(14.0, 12.9, r) * (e[:, 2] > 0)
        tone *= 1 - np.where(y > -0.5, 0.78 + 0.14 * FEM, 0.45) * inner
        tone *= 1 - 0.16 * bump(np.hypot(ax - 33, (y + 13) * 1.5), 12) * (z > 50)
        # nose tip, ears and cheeks run a little darker, blood under the skin
        tone *= 1 - 0.07 * bump(np.hypot(ax, y + 31), 14) * (z > 80) - 0.07 * bump(np.hypot(ax - 46, y + 28), 18) * (z > 40)
        nost = bump(np.linalg.norm(np.stack([ax - 7, y + 42, z - 98], 1), axis=1), 4.6)
        tone *= 1 - 0.75 * nost
        # nipples
        nd = np.hypot(Q[:, 0] - 0.112, Q[:, 1] - 1.312) * (P[:, 2] > 0) + 1.0 * (P[:, 2] <= 0)
        tone *= 1 - 0.36 * sm(0.0135, 0.0095, nd) - 0.15 * sm(0.0045, 0.003, nd)
        for J_, w in ((ARM.p((0, -0.30, -0.03)), 0.028), ((0.131, 0.51, 0.055), 0.035)):
            tone *= 1 - 0.13 * bump(np.linalg.norm(Q - np.asarray(J_), axis=1), w)
        # sweat
        gloss = 0.50 + 0.10 * noise(P, 26, 4) + 0.09 * noise(P, 90, 6)
        gloss += on * (0.20 * bump(np.hypot(ax, y - 45), 38) + 0.28 * bump(np.hypot(ax, y + 15), 20) * (z > 80) + 0.16 * bump(np.hypot(ax - 50, y + 14), 18))
        gloss += 0.12 * sm(1.36, 1.46, P[:, 1]) * (1 - on)
        gloss = np.where(cav, 0.6, gloss) - 0.25 * brow + 0.15 * lips
        # beard: sideburn to jaw, moustache, chin, fading down the neck
        line = np.interp(ax, [0, 10, 24, 36, 52, 66, 75], [-46, -48, -52, -54, -38, -10, -2])
        beard = sm(4, -4, y - line + 1.6 * noise(P, 260, 12)) * sm(-138, -112, y - 0.32 * z + 8) * sm(-14, 6, z + 0.1 * (y + 60))
        beard *= (1 - lips) * (1 - 0.85 * bump(np.hypot(ax - 17, y + 84) , 6)) * (1 - 0.7 * bump(ax, 3) * bump(y + 50, 5))
        beard *= on * (~cav)
        H = hairline(x, y, z)
        crop = sm(-1.5, 7, H + 1.6 * noise(P, 420, 13)) * on
        ear = np.sqrt(((y + 9) / 31) ** 2 + ((z + 12) / 21) ** 2) < 1.02
        crop = np.where(ear & (ax > 64), 0, crop)
        # where punishment shows: orbit, cheek, brow cut, lip, nose
        br = 0.95 * bump(np.hypot(ax - 36, (y + 7) * 1.15) / 24, 0.62) * (z > 40) + 0.5 * bump(np.hypot(ax - 48, y + 34) / 20, 0.7) * (z > 30)
        br += 0.6 * bump(np.hypot(ax, y + 12) / 14, 0.7) * (z > 70) + 0.35 * bump(np.hypot(x - 14, y + 70) / 9, 0.8) * (z > 70)
        rib = bump(np.hypot((P[:, 1] - 1.20) / 0.07, (P[:, 2] - 0.02) / 0.07), 0.8) * 0.55 * (np.abs(P[:, 0]) > 0.08) * (np.abs(P[:, 0]) < 0.2)
        return tone, gloss, beard, crop, np.clip(br * on + rib + 0.12 * noise(P, 120, 21) * (br + rib), 0, 1)

    def p_glove(self, P, N):
        L = (P - kit.GLOVE.o) @ kit.GLOVE.R / 0.001
        x, y, z = L.T
        ph = (y + 66) / 15.0
        tr = np.abs((ph % 2) - 1) * 2 - 1
        cord = np.minimum(np.abs(z - 10 * tr), np.abs(z + 10 * tr))
        lace = sm(3.2, 2.4, cord) * (np.abs(z) < 12.5) * (x < -22) * sm(-68, -62, y) * sm(32, 26, y)
        scuff = 0.5 + 0.5 * noise(P, 120, 31)
        tone = 1 + 0.10 * noise(P, 50, 32) + 0.22 * scuff * sm(70, 125, y) - 0.25 * bump(y - 1, 3)
        tone = np.where(y < -79, 0.15, tone)
        gloss = 0.75 + 0.15 * noise(P, 70, 33) - 0.35 * scuff * sm(80, 125, y)
        trim = sm(-66, -69, y)
        o = np.zeros(len(P))
        return tone, gloss * (1 - 0.8 * lace), lace, trim, o

    def p_boot(self, P, N):
        from body import J
        An, To = np.array(J['ankle']), np.array(J['toe'])
        ax = np.array([To[0] - An[0], 0, To[2] - An[2]]); ax /= np.linalg.norm(ax)
        L = (P - [An[0], 0, An[2]]) * 1000
        x, y, z = L @ np.cross((0, 1, 0), ax), L[:, 1], L @ ax
        v = np.where(y > 95, y, 95 + (y - 95) - (z - 40) * 0.5)
        ph = v / 13.0
        tr = np.abs((ph % 2) - 1) * 2 - 1
        cord = np.minimum(np.abs(x - 12 * tr), np.abs(x + 12 * tr))
        front = (z + (y - 70) * 0.25 > 18) & (y > 44) & (y < 221)
        lace = sm(3.4, 2.5, cord) * (np.abs(x) < 14.5) * front
        sock = sm(221, 225, y)
        tone = 1 + 0.12 * noise(P, 50, 41) + 0.25 * sm(120, 170, z) * (0.5 + 0.5 * noise(P, 90, 42))
        tone = np.where(y < 11, 0.45, tone)
        gloss = 0.6 + 0.15 * noise(P, 60, 43)
        gloss = np.where(y < 11, 0.2, gloss) * (1 - sock) * (1 - 0.8 * lace)
        return tone, gloss, np.maximum(lace, sock), np.zeros(len(P)), np.zeros(len(P))

    def p_trunks(self, P, N):
        o = np.ones(len(P))
        return 1 + 0.03 * noise(P, 60, 51), 0.62 + 0.10 * noise(P, 30, 52), o * 0, sm(1.0535, 1.0565, P[:, 1]), o * 0

    def p_guard(self, P, N):
        o = np.ones(len(P)); return o, o * 0.9, o * 0, o * 0, o * 0

    def finish(self, path):
        hole = self.tri < 0
        d, ix = distance_transform_edt(hole, return_indices=True)
        for k in ('a', 'b'):
            im = getattr(self, k); setattr(self, k, im[ix[0], ix[1]])
        n, h = self.n, self.n // 2
        im = np.zeros((2 * n + h, 2 * n), np.uint8)
        q = lambda a: np.round(np.clip(a, 0, 1) * 255).astype(np.uint8)
        im[:n, :n], im[:n, n:], im[n:2 * n, :n], im[n:2 * n, n:] = (q(self.a[..., i]) for i in range(4))
        for i in range(4):
            s = self.b[..., i]; s = (s[::2, ::2] + s[1::2, ::2] + s[::2, 1::2] + s[1::2, 1::2]) / 4
            im[2 * n:, i * h:(i + 1) * h] = q(s)
        Image.fromarray(im).save(path, quality=88, method=6)
        Image.fromarray(im).save('/tmp/sculpt-cache/tex.png')
        import os
        print('texture bytes', os.path.getsize(path))


def _mm(v):
    m = (v - np.array([0, head.EYE_Y, 0])) * 1000
    return m, np.sign(m[:, 0]) + (m[:, 0] == 0)


def _blob(m, c, r):
    a = m.copy(); a[:, 0] = np.abs(a[:, 0])
    return np.exp(-(((a - np.array(c)) / np.array(r)) ** 2).sum(1))


def wince(v):
    """Everything screws up toward the eyes."""
    m, s = _mm(v)
    d = np.zeros_like(m)
    a = _blob(m, (24, 20, 86), (20, 9, 20)); d += a[:, None] * np.stack([-2.6 * s, -5.5 + 0 * s, 0.6 + 0 * s], 1)
    a = _blob(m, (32, -9, 82), (15, 6, 12)); d += a[:, None] * np.stack([0 * s, 3.4 + 0 * s, 0.9 + 0 * s], 1)
    a = _blob(m, (42, -26, 74), (15, 13, 22)); d += a[:, None] * np.stack([1.0 * s, 4.6 + 0 * s, 2.2 + 0 * s], 1)
    a = _blob(m, (27, -64, 84), (10, 11, 16)); d += a[:, None] * np.stack([4.6 * s, 2.4 + 0 * s, -1.6 + 0 * s], 1)
    a = _blob(m, (9, -52, 98), (12, 7, 14)); d += a[:, None] * np.stack([0.8 * s, 2.4 + 0 * s, 0 * s], 1)
    return d / 1000


def swell(v, n):
    m, _ = _mm(v)
    q = m.copy(); q[:, 0] = np.where(m[:, 0] > 0, m[:, 0], 1e3)          # one eye takes most of it
    f = 6.5 * _blob(q, (36, 9, 82), (17, 8, 14)) + 5.0 * _blob(q, (40, -13, 78), (17, 9, 16)) + 3.5 * _blob(q, (50, -28, 62), (15, 13, 18))
    r = m.copy(); r[:, 0] = np.where(m[:, 0] < 0, m[:, 0], 1e3)
    f += 2.6 * _blob(r, (38, -12, 78), (15, 8, 14)) + 3.2 * _blob(r, (13, -70, 96), (9, 5, 10)) + 1.4 * _blob(m, (8, -8, 95), (9, 14, 12))
    return n * f[:, None] / 1000
