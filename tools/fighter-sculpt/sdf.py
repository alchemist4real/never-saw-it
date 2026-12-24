"""Tiny signed-distance sculpting engine (numba). Shapes are rows of numbers, evaluated in order.

Everything is authored for the fighter's left half (+x) and mirrored with a softened abs(x).
"""
import numpy as np
from numba import njit, prange

ELL, CONE, MUS, BOX, TORUS = 0, 1, 2, 3, 4
ADD, SUB, GROOVE = 0, 1, 2
N = 40  # floats per row
# row: 0 type 1 op 2 k 3..5 bc 6 br 7.. params ; 38 mirror flag, 39 tag


def rot(rx=0, ry=0, rz=0):
    x, y, z = np.radians([rx, ry, rz])
    cx, sx, cy, sy, cz, sz = np.cos(x), np.sin(x), np.cos(y), np.sin(y), np.cos(z), np.sin(z)
    X = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Z = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Z @ Y @ X


def nrm(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


class Frame:
    """Local authoring space: columns of R are the local axes in model space."""

    def __init__(self, o=(0, 0, 0), R=None, s=1.0):
        self.s = s
        self.o = np.asarray(o, float)
        self.R = np.eye(3) if R is None else np.asarray(R, float)

    def p(self, v):
        return self.o + self.R @ (np.asarray(v, float) * self.s)

    def d(self, v):
        return self.R @ np.asarray(v, float)


class Sculpt:
    def __init__(self, sym=True):
        self.rows = []
        self.f = Frame()
        self.sym = sym

    def at(self, frame):
        self.f = frame or Frame()
        return self

    def _row(self, t, op, k, bc, br, params, side=0):
        r = np.zeros(N)
        r[0], r[1], r[2] = t, op, max(k, 1e-5)
        r[3:6] = bc
        r[6] = br
        r[7:7 + len(params)] = params
        r[38] = 1.0 if (self.sym and side == 0) else 0.0
        self.rows.append(r)
        return self

    def ell(self, c, r, rot_=(0, 0, 0), k=0.02, op=ADD, side=0):
        c = self.f.p(c)
        r = np.broadcast_to(np.asarray(r, float) * self.f.s, 3)
        k *= self.f.s
        R = self.f.R @ rot(*rot_)
        return self._row(ELL, op, k, c, r.max(), [*c, *r, *R.T.ravel()], side)

    def box(self, c, h, rd, rot_=(0, 0, 0), k=0.02, op=ADD, side=0):
        c = self.f.p(c)
        R = self.f.R @ rot(*rot_)
        h = np.asarray(h, float) * self.f.s
        k *= self.f.s; rd *= self.f.s
        return self._row(BOX, op, k, c, np.linalg.norm(h) + 0.001, [*c, *h, *R.T.ravel(), rd], side)

    def cone(self, a, b, ra, rb, k=0.02, op=ADD, side=0):
        a, b = self.f.p(a), self.f.p(b)
        ra, rb, k = ra * self.f.s, rb * self.f.s, k * self.f.s
        return self._row(CONE, op, k, (a + b) / 2, np.linalg.norm(a - b) / 2 + max(ra, rb), [*a, *b, ra, rb], side)

    def mus(self, a, c, b, ra, rm, rb, n=(0, 0, 1), h=1.0, peak=0.5, e=1.0, k=0.012, op=ADD, side=0):
        """Bezier spindle a -> (through c) -> b. Half-width ra/rm/rb, thickness = h * width along normal n."""
        a, c, b = self.f.p(a), self.f.p(c), self.f.p(b)
        q = 2 * c - (a + b) / 2  # control point so that the curve passes through c
        n = nrm(self.f.d(n))
        ra, rm, rb, k = ra * self.f.s, rm * self.f.s, rb * self.f.s, k * self.f.s
        g = np.log(0.5) / np.log(peak)
        cen = (a + b + c) / 3
        br = max(np.linalg.norm(p - cen) for p in (a, b, c)) + max(ra, rm, rb) * max(1, h) + 0.004
        return self._row(MUS, op, k, cen, br, [*a, *q, *b, ra, rm, rb, *n, h, g, e], side)

    def groove(self, a, c, b, w, amp, e=0.6, side=0):
        """Crease (amp > 0) or ridge (amp < 0) along a bezier, fading toward its ends."""
        a, c, b = self.f.p(a), self.f.p(c), self.f.p(b)
        q = 2 * c - (a + b) / 2
        cen = (a + b + c) / 3
        w, amp = w * self.f.s, amp * self.f.s
        br = max(np.linalg.norm(p - cen) for p in (a, b, c)) + 2.6 * w
        return self._row(MUS, GROOVE, w, cen, br, [*a, *q, *b, w, amp, 0, 0, 0, 1, 1, 1, e], side)

    def pack(self):
        return np.array(self.rows) if self.rows else np.zeros((0, N))


@njit(cache=True, fastmath=True)
def _bez(P, o, x, y, z):
    ax, ay, az = P[o], P[o + 1], P[o + 2]
    qx, qy, qz = P[o + 3], P[o + 4], P[o + 5]
    bx, by, bz = P[o + 6], P[o + 7], P[o + 8]
    best, bt = 1e9, 0.0
    for i in range(7):
        t = i / 6.0
        s = 1 - t
        cx = s * s * ax + 2 * s * t * qx + t * t * bx - x
        cy = s * s * ay + 2 * s * t * qy + t * t * by - y
        cz = s * s * az + 2 * s * t * qz + t * t * bz - z
        d = cx * cx + cy * cy + cz * cz
        if d < best:
            best, bt = d, t
    t = bt
    d2x, d2y, d2z = 2 * (ax - 2 * qx + bx), 2 * (ay - 2 * qy + by), 2 * (az - 2 * qz + bz)
    for _ in range(3):
        s = 1 - t
        cx = s * s * ax + 2 * s * t * qx + t * t * bx - x
        cy = s * s * ay + 2 * s * t * qy + t * t * by - y
        cz = s * s * az + 2 * s * t * qz + t * t * bz - z
        dx = 2 * s * (qx - ax) + 2 * t * (bx - qx)
        dy = 2 * s * (qy - ay) + 2 * t * (by - qy)
        dz = 2 * s * (qz - az) + 2 * t * (bz - qz)
        g = cx * dx + cy * dy + cz * dz
        dd = dx * dx + dy * dy + dz * dz
        hh = dd + cx * d2x + cy * d2y + cz * d2z
        if hh < 0.3 * dd:
            hh = dd
        t = min(1.0, max(0.0, t - g / (hh + 1e-12)))
    s = 1 - t
    cx = x - (s * s * ax + 2 * s * t * qx + t * t * bx)
    cy = y - (s * s * ay + 2 * s * t * qy + t * t * by)
    cz = z - (s * s * az + 2 * s * t * qz + t * t * bz)
    dx = 2 * s * (qx - ax) + 2 * t * (bx - qx)
    dy = 2 * s * (qy - ay) + 2 * t * (by - qy)
    dz = 2 * s * (qz - az) + 2 * t * (bz - qz)
    return t, cx, cy, cz, dx, dy, dz


@njit(cache=True, fastmath=True)
def prim(P, x, y, z):
    ty = int(P[0])
    o = 7
    if ty == 0 or ty == 3:
        dx, dy, dz = x - P[o], y - P[o + 1], z - P[o + 2]
        r1, r2, r3 = P[o + 3], P[o + 4], P[o + 5]
        R = o + 6
        u = P[R] * dx + P[R + 1] * dy + P[R + 2] * dz
        v = P[R + 3] * dx + P[R + 4] * dy + P[R + 5] * dz
        w = P[R + 6] * dx + P[R + 7] * dy + P[R + 8] * dz
        if ty == 0:
            k0 = np.sqrt((u / r1) ** 2 + (v / r2) ** 2 + (w / r3) ** 2)
            k1 = np.sqrt((u / r1 ** 2) ** 2 + (v / r2 ** 2) ** 2 + (w / r3 ** 2) ** 2)
            if k1 < 1e-9:
                return -min(r1, r2, r3)
            return k0 * (k0 - 1.0) / k1
        rd = P[R + 9]
        a, b, c = abs(u) - r1 + rd, abs(v) - r2 + rd, abs(w) - r3 + rd
        q = np.sqrt(max(a, 0) ** 2 + max(b, 0) ** 2 + max(c, 0) ** 2)
        return q + min(max(a, max(b, c)), 0.0) - rd
    if ty == 1:
        ax, ay, az, bx, by, bz, ra, rb = P[o], P[o + 1], P[o + 2], P[o + 3], P[o + 4], P[o + 5], P[o + 6], P[o + 7]
        bx, by, bz = bx - ax, by - ay, bz - az
        l2 = bx * bx + by * by + bz * bz
        rr = ra - rb
        a2 = l2 - rr * rr
        il2 = 1.0 / l2
        px, py, pz = x - ax, y - ay, z - az
        yy = px * bx + py * by + pz * bz
        zz = yy - l2
        vx, vy, vz = px * l2 - bx * yy, py * l2 - by * yy, pz * l2 - bz * yy
        x2 = vx * vx + vy * vy + vz * vz
        y2 = yy * yy * l2
        z2 = zz * zz * l2
        k = np.sign(rr) * rr * rr * x2
        if np.sign(zz) * a2 * z2 > k:
            return np.sqrt(x2 + z2) * il2 - rb
        if np.sign(yy) * a2 * y2 < k:
            return np.sqrt(x2 + y2) * il2 - ra
        return (np.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra
    # muscle
    t, cx, cy, cz, dx, dy, dz = _bez(P, o, x, y, z)
    ra, rm, rb = P[o + 9], P[o + 10], P[o + 11]
    nx, ny, nz, h, g, e = P[o + 12], P[o + 13], P[o + 14], P[o + 15], P[o + 16], P[o + 17]
    base = ra + (rb - ra) * t
    b = np.sin(np.pi * min(1.0, max(0.0, t)) ** g)
    b = max(b, 0.0) ** e
    r = max(base + (rm - (ra + rb) * 0.5) * b, 0.0006)
    il = 1.0 / np.sqrt(dx * dx + dy * dy + dz * dz + 1e-14)
    dx, dy, dz = dx * il, dy * il, dz * il
    dn = nx * dx + ny * dy + nz * dz
    nx, ny, nz = nx - dn * dx, ny - dn * dy, nz - dn * dz
    il = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-14)
    v = (cx * nx + cy * ny + cz * nz) * il
    l2 = cx * cx + cy * cy + cz * cz
    u2 = max(l2 - v * v, 0.0)
    rh = r * h
    k0 = np.sqrt(u2 / (r * r) + v * v / (rh * rh))
    k1 = np.sqrt(u2 / r ** 4 + v * v / rh ** 4)
    if k1 < 1e-9:
        return -min(r, rh)
    return k0 * (k0 - 1.0) / k1


@njit(cache=True, fastmath=True)
def field(S, x, y, z, d=1.0):
    ax = np.sqrt(x * x + 9e-6)
    for i in range(S.shape[0]):
        P = S[i]
        px = ax if P[38] > 0.5 else x
        ddx, ddy, ddz = px - P[3], y - P[4], z - P[5]
        lb = np.sqrt(ddx * ddx + ddy * ddy + ddz * ddz) - P[6]
        op = P[1]
        k = P[2]
        if op == 0:
            if lb > d + k:
                continue
            q = prim(P, px, y, z)
            h = max(k - abs(d - q), 0.0) / k
            d = min(d, q) - h * h * h * k / 6.0
        elif op == 1:
            if lb > -d + k:
                continue
            q = -prim(P, px, y, z)
            h = max(k - abs(d - q), 0.0) / k
            d = max(d, q) + h * h * h * k / 6.0
        else:
            if lb > 0 or abs(d) > 0.05:
                continue
            t, cx, cy, cz, _, _, _ = _bez(P, 7, px, y, z)
            e = P[25]
            f = max(np.sin(np.pi * min(1.0, max(0.0, t))), 0.0) ** e
            d += P[17] * f * np.exp(-(cx * cx + cy * cy + cz * cz) / (P[16] * P[16]))
    return d


@njit(cache=True, parallel=True, fastmath=True)
def eval_pts(S, pts):
    out = np.empty(pts.shape[0])
    for i in prange(pts.shape[0]):
        out[i] = field(S, pts[i, 0], pts[i, 1], pts[i, 2])
    return out


@njit(cache=True, parallel=True, fastmath=True)
def eval_grid(S, xs, ys, zs):
    """Grid evaluation that skips empty space: coarse 6-cell blocks first."""
    nx, ny, nz = len(xs), len(ys), len(zs)
    out = np.empty((nx, ny, nz), dtype=np.float32)
    B = 6
    for bi in prange((nx + B - 1) // B):
        i0, i1 = bi * B, min(nx, bi * B + B)
        for j0 in range(0, ny, B):
            j1 = min(ny, j0 + B)
            for k0 in range(0, nz, B):
                k1 = min(nz, k0 + B)
                cx, cy, cz = (xs[i0] + xs[i1 - 1]) / 2, (ys[j0] + ys[j1 - 1]) / 2, (zs[k0] + zs[k1 - 1]) / 2
                r = np.sqrt((xs[i1 - 1] - cx) ** 2 + (ys[j1 - 1] - cy) ** 2 + (zs[k1 - 1] - cz) ** 2)
                c = field(S, cx, cy, cz)
                if abs(c) > 2.2 * r + 0.004:
                    out[i0:i1, j0:j1, k0:k1] = c
                    continue
                for i in range(i0, i1):
                    for j in range(j0, j1):
                        for k in range(k0, k1):
                            out[i, j, k] = field(S, xs[i], ys[j], zs[k])
    return out


@njit(cache=True, parallel=True, fastmath=True)
def grads(S, pts, eps):
    out = np.empty_like(pts)
    for i in prange(pts.shape[0]):
        x, y, z = pts[i]
        e = eps[i]
        gx = field(S, x + e, y, z) - field(S, x - e, y, z)
        gy = field(S, x, y + e, z) - field(S, x, y - e, z)
        gz = field(S, x, y, z + e) - field(S, x, y, z - e)
        l = 1.0 / np.sqrt(gx * gx + gy * gy + gz * gz + 1e-20)
        out[i, 0], out[i, 1], out[i, 2] = gx * l, gy * l, gz * l
    return out


@njit(cache=True, fastmath=True)
def _march(S, ox, oy, oz, dx, dy, dz, tmax, t):
    for _ in range(110):
        d = field(S, ox + dx * t, oy + dy * t, oz + dz * t)
        if d < 0.00025:
            return t
        t += d * 0.72
        if t > tmax:
            return -1.0
    return -1.0


@njit(cache=True, parallel=True, fastmath=True)
def render(sets, offs, tones, W, H, eye, right, up, fwd, fov, ortho, lights, lcol, spec):
    """Sphere-traced preview. sets = all rows concatenated; offs splits them into separate surfaces."""
    img = np.zeros((H, W))
    ns = len(tones)
    for j in prange(H):
        for i in range(W):
            u = (i + 0.5 - W / 2) / H * 2 * fov
            v = -(j + 0.5 - H / 2) / H * 2 * fov
            if ortho:
                o = eye + right * u + up * v
                d = fwd.copy()
            else:
                o = eye.copy()
                d = right * u + up * v + fwd
                d = d / np.sqrt((d * d).sum())
            best, bs = 1e9, -1
            for s in range(ns):
                S = sets[offs[s]:offs[s + 1]]
                t = _march(S, o[0], o[1], o[2], d[0], d[1], d[2], min(best, 6.0), 0.05)
                if t > 0 and t < best:
                    best, bs = t, s
            if bs < 0:
                img[j, i] = 0.02
                continue
            S = sets[offs[bs]:offs[bs + 1]]
            p = o + d * best
            e = 0.0008
            n = np.array([
                field(S, p[0] + e, p[1], p[2]) - field(S, p[0] - e, p[1], p[2]),
                field(S, p[0], p[1] + e, p[2]) - field(S, p[0], p[1] - e, p[2]),
                field(S, p[0], p[1], p[2] + e) - field(S, p[0], p[1], p[2] - e)])
            n = n / np.sqrt((n * n).sum() + 1e-20)
            ao = 0.0
            for q in range(1, 5):
                h = 0.012 * q * q * 0.6
                m = 1.0
                for s in range(ns):
                    m = min(m, field(sets[offs[s]:offs[s + 1]], p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h))
                ao += max(0.0, 1 - m / h) * (0.5 ** q)
            ao = max(0.0, 1 - 1.05 * ao)
            c = 0.035 * ao
            for l in range(lights.shape[0]):
                L = lights[l]
                nl = n[0] * L[0] + n[1] * L[1] + n[2] * L[2]
                w = max(0.0, (nl + 0.15) / 1.15)
                if w <= 0:
                    continue
                sh = 1.0
                if l == 0:
                    q0 = p + n * 0.003
                    t = 0.004
                    for _ in range(50):
                        m = 1.0
                        for s in range(ns):
                            m = min(m, field(sets[offs[s]:offs[s + 1]], q0[0] + L[0] * t, q0[1] + L[1] * t, q0[2] + L[2] * t))
                        sh = min(sh, 14 * m / t)
                        if m < 0.0004:
                            sh = 0.0
                            break
                        t += max(m * 0.8, 0.002)
                        if t > 0.6:
                            break
                    sh = max(sh, 0.0)
                hx = L - d
                hx = hx / np.sqrt((hx * hx).sum())
                nh = max(0.0, n[0] * hx[0] + n[1] * hx[1] + n[2] * hx[2])
                c += lcol[l] * sh * (0.35 + 0.65 * ao) * (tones[bs] * w * w + spec[bs] * (0.35 * nh ** 24 + 0.6 * nh ** 90) * (nl > 0))
            img[j, i] = c
    return img


@njit(cache=True, parallel=True, fastmath=True)
def apply_grid(S, D, xs, ys, zs, band=0.03):
    """Keep sculpting on top of an already sampled field."""
    out = np.empty_like(D)
    for i in prange(len(xs)):
        for j in range(len(ys)):
            for k in range(len(zs)):
                out[i, j, k] = field(S, xs[i], ys[j], zs[k], np.float64(D[i, j, k]))
    return out
