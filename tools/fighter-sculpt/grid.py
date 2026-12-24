"""Sampled fields: lets us stretch 'skin' over the muscles (closing + blur), which analytic smooth-min cannot."""
import numpy as np
from numba import njit, prange
from scipy.ndimage import gaussian_filter
import skfmm
from sdf import eval_grid


class Grid:
    def __init__(self, lo, hi, h, sym=True):
        self.lo = np.array(lo, float)
        self.h = h
        self.n = np.ceil((np.array(hi) - lo) / h).astype(int) + 1
        self.ax = [self.lo[i] + np.arange(self.n[i]) * h for i in range(3)]
        self.sym = sym
        self.d = None

    def sample(self, S):
        self.d = eval_grid(S, *self.ax)
        return self

    def redistance(self, band=0.05):
        d = skfmm.distance(self.d, dx=self.h, narrow=0)
        self.d = np.asarray(d, np.float32)
        return self

    def _pad(self, d):
        """Mirror a few cells across x=0 so filters see the other half."""
        m = 10
        i0 = int(round(-self.lo[0] / self.h))
        return np.concatenate([d[i0 + m:i0:-1], d[i0:]], 0), m, i0

    def blur(self, sigma, w=None):
        if self.sym:
            p, m, i0 = self._pad(self.d)
            b = gaussian_filter(p, sigma / self.h)[m - i0:]
        else:
            b = gaussian_filter(self.d, sigma / self.h)
        self.d = b if w is None else self.d + (b - self.d) * w
        return self

    def close(self, r):
        self.redistance()
        self.d = self.d - r
        self.redistance()
        self.d = self.d + r
        return self


@njit(cache=True, fastmath=True)
def tri(D, lo, h, sym, x, y, z):
    if sym and x < 0:
        x = -x
    a, b, c = (x - lo[0]) / h, (y - lo[1]) / h, (z - lo[2]) / h
    nx, ny, nz = D.shape
    out = 0.0
    if a < 0: out += a * a; a = 0.0
    if b < 0: out += b * b; b = 0.0
    if c < 0: out += c * c; c = 0.0
    if a > nx - 1.001: out += (a - nx + 1.001) ** 2; a = nx - 1.001
    if b > ny - 1.001: out += (b - ny + 1.001) ** 2; b = ny - 1.001
    if c > nz - 1.001: out += (c - nz + 1.001) ** 2; c = nz - 1.001
    i, j, k = int(a), int(b), int(c)
    a -= i; b -= j; c -= k
    v = ((D[i, j, k] * (1 - a) + D[i + 1, j, k] * a) * (1 - b) + (D[i, j + 1, k] * (1 - a) + D[i + 1, j + 1, k] * a) * b) * (1 - c) + \
        ((D[i, j, k + 1] * (1 - a) + D[i + 1, j, k + 1] * a) * (1 - b) + (D[i, j + 1, k + 1] * (1 - a) + D[i + 1, j + 1, k + 1] * a) * b) * c
    if out > 0:
        v = max(v, 0.0) + np.sqrt(out) * h * 0.9
    return v


@njit(cache=True, parallel=True, fastmath=True)
def tri_pts(D, lo, h, sym, pts):
    out = np.empty(len(pts))
    for i in prange(len(pts)):
        out[i] = tri(D, lo, h, sym, pts[i, 0], pts[i, 1], pts[i, 2])
    return out


@njit(cache=True, parallel=True, fastmath=True)
def tri_grad(D, lo, h, sym, pts, eps):
    out = np.empty_like(pts)
    for i in prange(len(pts)):
        x, y, z = pts[i]
        e = eps[i]
        gx = tri(D, lo, h, sym, x + e, y, z) - tri(D, lo, h, sym, x - e, y, z)
        gy = tri(D, lo, h, sym, x, y + e, z) - tri(D, lo, h, sym, x, y - e, z)
        gz = tri(D, lo, h, sym, x, y, z + e) - tri(D, lo, h, sym, x, y, z - e)
        l = 1.0 / np.sqrt(gx * gx + gy * gy + gz * gz + 1e-20)
        out[i, 0], out[i, 1], out[i, 2] = gx * l, gy * l, gz * l
    return out


@njit(fastmath=True)
def _scene(Ds, los, hs, syms, x, y, z):
    m, w = 1e9, 0
    for s in range(len(Ds)):
        d = tri(Ds[s], los[s], hs[s], syms[s], x, y, z)
        if d < m:
            m, w = d, s
    return m, w


@njit(parallel=True, fastmath=True)
def render(Ds, los, hs, syms, tones, spec, W, H, eye, right, up, fwd, half, lights, lcol):
    img = np.zeros((H, W))
    for j in prange(H):
        for i in range(W):
            u, v = (i + 0.5 - W / 2) / H * 2 * half, -(j + 0.5 - H / 2) / H * 2 * half
            o = eye + right * u + up * v
            d = fwd
            t, hit, w = 1.6, False, 0
            for _ in range(160):
                m, w = _scene(Ds, los, hs, syms, o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t)
                if m < 0.0002:
                    hit = True
                    break
                t += m * 0.8
                if t > 3.6:
                    break
            if not hit:
                img[j, i] = 0.02
                continue
            p = o + d * t
            e = hs[w] * 0.7
            n = np.zeros(3)
            for a in range(3):
                q = np.zeros(3); q[a] = e
                n[a] = tri(Ds[w], los[w], hs[w], syms[w], p[0] + q[0], p[1] + q[1], p[2] + q[2]) - tri(Ds[w], los[w], hs[w], syms[w], p[0] - q[0], p[1] - q[1], p[2] - q[2])
            n = n / np.sqrt((n * n).sum() + 1e-20)
            ao = 0.0
            for q in range(1, 5):
                hh = 0.0075 * q * q
                m, _w = _scene(Ds, los, hs, syms, p[0] + n[0] * hh, p[1] + n[1] * hh, p[2] + n[2] * hh)
                ao += max(0.0, 1 - m / hh) * (0.5 ** q)
            ao = max(0.0, 1 - 1.0 * ao)
            c = 0.035 * ao
            for l in range(len(lights)):
                L = lights[l]
                nl = (n * L).sum()
                wr = max(0.0, (nl + 0.15) / 1.15)
                if wr <= 0:
                    continue
                sh = 1.0
                if l == 0:
                    tt = 0.004
                    for _ in range(50):
                        m, _w = _scene(Ds, los, hs, syms, p[0] + n[0] * 0.003 + L[0] * tt, p[1] + n[1] * 0.003 + L[1] * tt, p[2] + n[2] * 0.003 + L[2] * tt)
                        sh = min(sh, 14 * m / tt)
                        if m < 0.0004:
                            sh = 0.0
                            break
                        tt += max(m * 0.8, 0.002)
                        if tt > 0.6:
                            break
                    sh = max(sh, 0.0)
                hx = L - d
                hx = hx / np.sqrt((hx * hx).sum())
                nh = max(0.0, (n * hx).sum())
                c += lcol[l] * sh * (0.35 + 0.65 * ao) * (tones[w] * wr * wr + (spec[w] * (0.35 * nh ** 24 + 0.6 * nh ** 90) if nl > 0 else 0.0))
            img[j, i] = c
    return img
