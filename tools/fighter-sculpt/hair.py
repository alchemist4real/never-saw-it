"""Hair as sculpted masses over the skull. Strand texture is added in the shader."""
import hashlib
import numpy as np
from scipy.ndimage import gaussian_filter
import head
from grid import Grid, tri_pts
from kit import bump, noise3, smooth as sm

STYLES = dict(crop=1100, flat=1300, afro=1900, braids=2600, mohawk=900, bun=1900, slick=1700)
version = lambda: hashlib.md5(open('hair.py', 'rb').read()).hexdigest()[:8]
AZ = [0, 22, 36, 48, 58, 66, 74, 84, 96, 108, 122, 145, 180]
LINE = [68, 71, 64, 46, 22, -4, -14, 24, 24, 0, -26, -44, -48]


def hairline(x, y, z, lift=0.0):
    """Millimetres above the hairline, along the scalp. Negative = bare skin."""
    a = np.degrees(np.arctan2(np.abs(x), z + 5))
    return y - np.interp(a, AZ, LINE) - lift


def build(style, _):
    import parts
    sk = parts.skull(dict(mass=0, cut=0.75, brow=0.5, nose=0))
    big = style in ('afro', 'bun', 'braids')
    g = Grid((-0.012, 1.50, -0.19), (0.15, 1.90, 0.14), 0.0024 if big else 0.0021)
    X, Y, Z = np.meshgrid(*g.ax, indexing='ij')
    d = tri_pts(sk.d, sk.lo, sk.h, True, np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)).reshape(X.shape) * 1000
    x, y, z = X * 1000, (Y - head.EYE_Y) * 1000, Z * 1000
    H = hairline(x, y, z)
    n1, n2 = noise3(d.shape, 3, 1), noise3(d.shape, 1.3, 2)
    edge = lambda w: sm(3, w + 7, H)   # the painted hairline shows first, the mass rises behind it
    a = np.arctan2(x, z + 5)
    if style == 'crop':
        d = d - (-3 + 8.0 * edge(9) + 0.35 * n1)
    elif style == 'flat':
        side = d - (-3 + 8.5 * edge(9) + 2.5 * sm(30, 80, y))
        box = np.maximum(np.maximum(np.abs(x) - (61 + 0.05 * (y - 60)), y - (115 - 0.07 * (z + 20))), np.maximum(z - 70 - 0.12 * (y - 70), -z - 98))
        box = np.maximum(box, 62 - y)
        box = gaussian_filter(box, 3.2)
        k = np.maximum(14 - np.abs(box - side), 0) / 14
        d = np.minimum(side, np.maximum(box, d - 40)) - k ** 3 * 14 / 6 + 0.5 * n1
    elif style == 'afro':
        t = -3 + (12 + 30 * sm(0, 60, H)) * edge(7)
        ball = (np.sqrt((x / 116) ** 2 + ((y - 52) / 104) ** 2 + ((z + 22) / 118) ** 2) - 1) * 108
        d = np.maximum(d - t - 14, ball) - 1.8 * n1 - 0.9 * n2
        d = np.maximum(d, -H * 0.8 - 8)
    elif style == 'mohawk':
        w = 17 - 0.02 * (z - 40)
        crest = np.maximum(np.abs(x) - w * (1 - 0.35 * sm(10, 45, d)), d - (34 + 6 * np.sin(z * 0.22) + 2.0 * n1))
        d = np.maximum(crest, -H * 0.9 - 2) + 0.7 * np.sin(z * 0.9 + n1)
    elif style == 'braids':
        rows = 9.5
        u = np.arctan2(x, np.maximum(y + 30, 5)) * 92
        r = np.abs(((u / rows + 0.5) % 1) - 0.5) * 2
        s = z + 0.6 * y
        plait = 0.5 + 0.5 * np.abs(np.sin(s * 0.33 + np.where(((u / rows + 0.5) // 1) % 2 > 0, 0.8, 0)))
        d = d - (-3 + edge(5) * (3.2 + 6.4 * np.sqrt(np.clip(1 - r ** 2, 0, 1)) * (0.72 + 0.28 * plait)))
        for i, (bx, ln) in enumerate(((6, 1.0), (20, 0.95), (34, 0.86), (47, 0.74))):
            y0, y1 = -34, -34 - 88 * ln
            cz = -104 + 0.14 * (y + 34) + 0.45 * bx * bx / 47
            rr = 5.4 * (1 + 0.16 * np.sin(y * 0.62 + i)) * sm(y1 - 4, y1 + 12, y)
            tail = np.maximum(np.hypot(x - bx, z - cz) - rr, np.maximum(y - y0 - 14, y1 - y))
            k = np.maximum(4 - np.abs(tail - d), 0) / 4
            d = np.minimum(tail, d) - k ** 3 * 4 / 6
    else:
        part = bump(x + 0.0, 1) * 0
        comb = np.sin((np.arctan2(x, np.maximum(y + 20, 4)) * 92) * (0.78 if style == 'slick' else 0.62) + 1.5 * n1)
        t = -3 + edge(10) * (9.5 if style == 'slick' else 7.0) + (4.5 * bump(z - 58, 26) * sm(40, 70, y) if style == 'slick' else 0)
        d = d - t + 0.75 * comb * edge(12)
        if style == 'bun':
            c = np.sqrt((x / 31) ** 2 + ((y - 76) / 29) ** 2 + ((z + 104) / 27) ** 2)
            tw = np.sin(np.arctan2(y - 76, x) * 5 + c * 9)
            bun = (c - 1) * 28 + 1.1 * tw
            k = np.maximum(8 - np.abs(bun - d), 0) / 8
            d = np.minimum(bun, d) - k ** 3 * 8 / 6
            d += 2.0 * bump(c - 1.05, 0.10) * (z > -92)
    # keep clear of the ears
    ear = np.sqrt(((y + 9) / 31) ** 2 + ((z + 12) / 21) ** 2) - 1
    if style not in ('afro',):
        d = np.maximum(d, np.where(np.abs(x) > 60, -ear * 20, -20))
    d = np.maximum(d, np.where(z > 5, -(H + 8), -50))   # nothing grows out of the face
    g.d = gaussian_filter(np.clip(d / 1000, -0.05, 0.05).astype(np.float32), 0.6)
    return g
