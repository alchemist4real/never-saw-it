"""Everything he wears. Authored in millimetres in local frames, detailed with procedural displacement."""
import numpy as np
from scipy.ndimage import gaussian_filter
from sdf import Sculpt, Frame, SUB, nrm
from body import J, UO, FA, FF, WRI
from grid import Grid, tri_pts

GLOVE = Frame(WRI, np.stack([UO, FA, FF], 1), 0.001)      # x back of the hand, y toward the target, z thumb side


def local(g, f):
    X, Y, Z = np.meshgrid(*g.ax, indexing='ij')
    P = np.stack([X - f.o[0], Y - f.o[1], Z - f.o[2]], -1)
    L = P @ f.R / f.s
    return L[..., 0], L[..., 1], L[..., 2]


def bump(t, w):
    return np.exp(-(t / w) ** 2)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def glove(p, h=0.0016):
    """Eight-ounce horsehair, laced on the inside of the wrist."""
    s = Sculpt(sym=False).at(GLOVE)
    s.cone((1, -72, 0), (0, 10, 0), 37, 37, k=10)
    s.ell((6, 66, -6), (42, 62, 51), k=26)
    s.mus((4, 94, -34), (13, 106, -4), (4, 94, 28), 30, 37, 29, n=(1, 0, 0), h=0.95, k=26)
    s.ell((-27, 88, -6), (25, 33, 45), k=9)                     # fingers folded into the palm
    s.ell((-17, 30, -8), (25, 34, 40), k=16)
    s.mus((-2, 14, 38), (-10, 56, 59), (-22, 101, 41), 19, 21.5, 17, k=7)      # thumb, laid along the fist
    s.groove((-46, 58, -44), (-52, 58, -4), (-44, 60, 34), 7, 7)               # where the fingertips meet the heel of the hand
    c = GLOVE.p((0, 25, 5))
    r = 0.155
    g = Grid(c - r, c + r, h, sym=False).sample(s.pack())
    g.redistance()
    x, y, z = local(g, GLOVE)
    a = np.arctan2(z, x)
    d = np.maximum(g.d * 1000, -78 - y)
    d += 1.6 * bump(y - 4, 2.2) - 2.2 * bump(y + 1.5, 3.0) - 1.8 * bump(y + 70, 4.0)     # welt at the wrist, bound cuff
    d += 1.1 * bump(z - 27 - 0.05 * y, 1.8) * smooth(0, 12, x) * smooth(6, 20, y)      # panel seams
    d += 1.1 * bump(z + 40 + 0.03 * y, 1.8) * smooth(6, 20, y) * smooth(-10, 5, x)
    w = np.sin(a * 5 + y * 0.09) * np.sin(y * 0.21 + 2.0 * np.sin(a * 2)) + 0.6 * np.sin(a * 9 - y * 0.16 + 1)
    d += w * (0.75 * bump(y - 22, 20) + 0.55 * bump(y + 38, 26) + 0.16)                  # leather creases at the wrist
    # laces: eyelet rows and crossed cord on the palm side
    inner = smooth(-20, -30, x) * smooth(-68, -60, y) * smooth(34, 24, y)
    ph = (y + 66) / 15.0
    tri = np.abs((ph % 2) - 1) * 2 - 1
    cord = np.minimum(np.abs(z - 10 * tri), np.abs(z + 10 * tri))
    d += 2.0 * bump(z, 7.0) * inner
    d -= 2.4 * np.sqrt(np.clip(1 - (cord / 2.4) ** 2, 0, 1)) * inner * (np.abs(z) < 12)
    g.d = gaussian_filter((d / 1000).astype(np.float32), 0.5)
    g.lace = (cord < 2.6) & (np.abs(z) < 12) & (inner > 0.5)
    return g


def noise3(shape, sig, seed):
    r = np.random.default_rng(seed).standard_normal(shape).astype(np.float32)
    f = gaussian_filter(r, sig, mode='wrap')
    return f / f.std()


def trunks(p, flesh, h=0.0028):
    """High-waisted satin, cut full in the leg."""
    big, thin, fem = max(p.get('mass', 0), 0), max(-p.get('mass', 0), 0), p.get('fem', 0)
    W = 1 + 0.12 * big - 0.05 * thin - 0.03 * fem
    s = Sculpt()
    s.ell((0, 1.085, -0.004), (0.137 * W + 0.02 * big, 0.10, 0.093 * W + 0.025 * big), k=0.03)
    s.ell((0, 0.955, -0.012), (0.172 * W + 0.01 * fem, 0.125, 0.122 * W), k=0.05)
    s.ell((0.074, 0.925, -0.062), (0.092, 0.094, 0.084), k=0.03)
    s.cone((0.098, 0.90, 0.000), (0.134, 0.615, 0.010), 0.094 * W, 0.107 * W, k=0.03)
    g = Grid((-0.012, 0.50, -0.20), (0.30, 1.16, 0.20), h).sample(s.pack())
    g.redistance()
    X, Y, Z = np.meshgrid(*g.ax, indexing='ij')
    # never let the body through
    fl = tri_pts(flesh.d, flesh.lo, flesh.h, True, np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)).reshape(X.shape) - 0.0045
    fl = fl + 0.05 * smooth(0.90, 0.84, Y)
    q = np.maximum(0.02 - np.abs(fl - g.d), 0) / 0.02
    g.d = np.minimum(fl, g.d) - q ** 3 * 0.02 / 6
    # Satin bridges what is under it: no seam up the seat.
    m = 34   # room to grow and shrink without touching the walls
    c = Grid(g.lo, g.lo + (g.n - 1) * h, h); c.d = np.pad(g.d, ((0, 0), (0, 0), (m, m)), mode='reflect', reflect_type='odd'); c.close(0.075); c.d = c.d[:, :, m:-m]
    w = smooth(0.865, 0.925, Y)
    g.d = g.d * (1 - w) + np.minimum(c.d, g.d) * w
    cx, cz = 0.098 + (0.90 - Y) * 0.126, 0.002
    leg = smooth(0.93, 0.80, Y)
    th = np.arctan2(X - cx * leg, Z - cz)
    n1, n2 = noise3(g.d.shape, 16, 3), noise3(g.d.shape, 9, 5)
    wave = np.sin(th * 7 + 1.3 * n1 + 5 * (Y - 0.6)) + 0.55 * np.sin(th * 13 + 1.8 * n1 - 9 * (Y - 0.6) + 2)
    g.d = g.d - 0.0055 * leg * wave * smooth(0.90, 0.62, Y) - 0.0016 * n2 * smooth(1.06, 0.98, Y)
    gather = np.sin(th * 26 + 1.5 * n1) * bump(Y - 1.035, 0.035)
    g.d -= 0.0016 * gather
    # drag lines from hip to crotch
    diag = np.sin((Y + 0.9 * np.abs(X)) * 95 + 1.6 * n1) * bump(Y - 0.90, 0.07) * smooth(0.02, 0.08, X) * smooth(-0.02, 0.05, Z)
    g.d -= 0.0022 * diag
    side = bump(np.abs(th) - np.pi / 2, 0.05) * leg
    g.d += 0.0016 * side
    band = smooth(1.056, 1.060, Y)
    g.d -= 0.0035 * band * (1 + 0.28 * np.sin(np.arctan2(X, Z) * 60)) - 0.002 * bump(Y - 1.054, 0.003)
    # a tube, cut off at waist and hem; hollow from below so the thigh moves inside it
    g.d = np.maximum(g.d, Y - 1.108)
    hem = 0.622 + 0.012 * np.sin(th * 2 + 0.6) * 0.6
    g.d = np.maximum(g.d, hem - Y)
    inner = Sculpt().cone((0.100, 0.86, 0.000), (0.1345, 0.60, 0.010), 0.070 * W, 0.103 * W, k=0.01)
    ig = Grid((-0.012, 0.50, -0.20), (0.30, 1.16, 0.20), h).sample(inner.pack())
    g.d = np.maximum(g.d, -(ig.d - 0.0055 * leg * wave * smooth(0.90, 0.62, Y))).astype(np.float32)
    g.blur(0.0014)
    return g


def boot(p, h=0.0022):
    """High lace-ups, thin sole, a wool sock turned over the top."""
    An, To = np.array(J['ankle']), np.array(J['toe'])
    ax = nrm((To[0] - An[0], 0, To[2] - An[2]))
    f = Frame((An[0], 0, An[2]), np.stack([np.cross((0, 1, 0), ax), (0, 1, 0), ax], 1), 0.001)
    big = max(p.get('mass', 0), 0)
    s = Sculpt(sym=False).at(f)
    s.cone((-1, 250, 2), (0, 92, -2), 52 + 5 * big, 37, k=18)
    s.ell((0, 52, -16), (33, 48, 38), k=20)
    s.cone((0, 92, 10), (0, 44, 92), 36, 27, k=24)
    s.ell((3, 32, 142), (46, 31, 62), k=26)
    s.ell((1, 26, 40), (36, 26, 70), k=20)
    c = f.p((0, 125, 45))
    g = Grid(c - np.array([0.085, 0.145, 0.165]), c + np.array([0.085, 0.165, 0.165]), h, sym=False).sample(s.pack())
    g.redistance()
    x, y, z = local(g, f)
    d = g.d * 1000
    n1 = noise3(d.shape, 9, 11)
    d += 1.8 * np.sin(y * 0.22 + z * 0.10 + 1.4 * n1) * bump(np.hypot(y - 88, z - 14), 46)
    d += 1.1 * bump(np.hypot(y - 30, (z - 160)) - 52, 2.2) * (y > 12)                      # toe cap
    d += 1.0 * bump(z + 22 - 0.05 * y, 2.0) * smooth(18, 26, y) * smooth(205, 195, y)     # quarter seam
    front = smooth(12, 24, z + (y - 70) * 0.25) * smooth(38, 52, y) * smooth(226, 218, y)
    v = np.where(y > 95, y, 95 + (y - 95) * 1.0 - (z - 40) * 0.5)
    ph = v / 13.0
    tri = np.abs((ph % 2) - 1) * 2 - 1
    cord = np.minimum(np.abs(x - 12 * tri), np.abs(x + 12 * tri))
    d += 2.4 * bump(x, 9.0) * front
    d -= 2.4 * np.sqrt(np.clip(1 - (cord / 2.6) ** 2, 0, 1)) * front * (np.abs(x) < 14)
    d = np.maximum(d, 4 - y)
    sole = smooth(13, 11, y)
    d -= 3.0 * sole
    d = np.maximum(d, 2 - y)
    # sock roll
    d -= (6.5 + 0.8 * np.sin(np.arctan2(x, z) * 34)) * bump(y - 238, 15) * (y > 222)
    d = np.maximum(d, y - 256)
    g.d = gaussian_filter((d / 1000).astype(np.float32), 0.5)
    g.lace = (cord < 2.8) & (np.abs(x) < 14) & (front > 0.5)
    return g
