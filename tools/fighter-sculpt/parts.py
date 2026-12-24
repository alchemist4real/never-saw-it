import numpy as np
import body, head, kit
from grid import Grid, tri_pts
from sdf import apply_grid


def closing(p):
    return 0.021 - 0.013 * p.get('cut', 0.6) + 0.010 * max(p.get('mass', 0.0), 0)


def skin_body(p, h=0.004):
    s = body.foot(body.body(p))
    g = Grid((-0.012, -0.03, -0.24), (0.66, 1.70, 0.26), h).sample(s.pack())
    crisp = g.d.copy()
    g.close(closing(p)).blur(0.0045)
    g.d = g.d * 0.8 + crisp * 0.2
    return g


def skull(p):
    m = Grid((-0.02, 1.52, -0.15), (0.14, 1.86, 0.16), 0.0025).sample(head.mask(p).pack())
    return m.close(0.015 + 0.008 * p.get('fem', 0)).blur(0.0038)


def skin_head(p, h=0.00125):
    """Neck muscles get the same skin as the body; the face is added on top, only lightly softened."""
    lo, hi = (-0.012, 1.47, -0.125), (0.105, 1.815, 0.13)
    g = Grid(lo, hi, h)
    n = Grid((-0.02, 1.42, -0.17), (0.20, 1.74, 0.16), 0.0025).sample(body.body(p).pack())
    n.close(closing(p) * 0.8).blur(0.005)
    X, Y, Z = np.meshgrid(*g.ax, indexing='ij')
    pts = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)
    neck = tri_pts(n.d, n.lo, n.h, True, pts).reshape(X.shape)
    m = skull(p)
    k = 0.022
    face = tri_pts(m.d, m.lo, m.h, True, pts).reshape(X.shape)
    q = np.maximum(k - np.abs(neck - face), 0) / k
    base = (np.minimum(neck, face) - q ** 3 * k / 6).astype(np.float32)
    g.d = apply_grid(head.features(p).pack(), base, *g.ax)
    g.blur(0.0008)
    return g


def eyes():
    return Grid((-0.012, 1.665, 0.05), (0.05, 1.705, 0.09), 0.001).sample(head.eyeball().pack())


def mouthguard():
    from sdf import Sculpt
    s = Sculpt().at(head.F)
    s.mus((-1, -61, 82), (13, -61, 78), (22, -61, 64), 6, 6, 5, n=(0, 0, 1), h=0.45, k=2)
    return Grid((-0.012, 1.60, 0.04), (0.04, 1.64, 0.10), 0.0012).sample(s.pack())


def top(p, flesh):
    """Ring top for the women's frame: the body, 4 mm out, bridged and trimmed."""
    g = Grid((-0.014, 1.18, -0.20), (0.22, 1.54, 0.20), 0.003)
    X, Y, Z = np.meshgrid(*g.ax, indexing='ij')
    b = tri_pts(flesh.d, flesh.lo, flesh.h, True, np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)).reshape(X.shape)
    c = Grid((-0.014, 1.18, -0.20), (0.22, 1.54, 0.20), 0.003); c.d = b.astype(np.float32); c.redistance(); c.close(0.035).blur(0.004)
    sm = kit.smooth
    d = np.where(Y > 1.41, b, np.minimum(c.d, b)) * 1.0
    t = sm(1.36, 1.41, Y); d = np.minimum(c.d, b) * (1 - t) + b * t - 0.0042
    ax = np.abs(X)
    front = 1.375 + 0.0 * ax
    strap = np.abs(ax - (0.098 - 0.012 * sm(0.02, -0.06, Z))) - 0.020
    strap = np.maximum(strap, 0.076 - ax)
    low = np.maximum(Y - (front - 0.02 * np.cos(ax / 0.08 * 1.5) * (Z > 0)), ax - (0.150 - 0.30 * np.clip(Y - 1.33, 0, 1)))
    region = np.minimum(low, strap)
    region = np.maximum(region, 1.232 - Y)
    region = np.maximum(region, ax - 0.172)
    hemline = np.exp(-((Y - 1.238) / 0.010) ** 2)
    g.d = np.maximum(d - 0.0018 * hemline, region).astype(np.float32)
    g.blur(0.0013)
    return g


def build(p, what='body'):
    if what == 'body':
        return [(skin_body(p), 0.55, 0.5)]
    if what == 'head':
        return [(skin_head(p), 0.5, 0.45), (eyes(), 0.8, 1.2)]
    if what == 'glove':
        return [(kit.glove(p), 0.3, 1.0)]
    if what == 'kit':
        b = skin_body(p)
        return [(b, 0.5, 0.5), (kit.trunks(p, b), 0.6, 0.7), (kit.boot(p), 0.1, 0.8), (kit.glove(p), 0.2, 1.0)]
