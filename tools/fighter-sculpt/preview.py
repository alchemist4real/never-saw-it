"""python preview.py out.png view[,view] [size=420] [what=body] [mass= cut= fem=]   ring-light render of the sculpt."""
import sys, time
import numpy as np
from numba.typed import List
from PIL import Image
from sdf import nrm
from grid import render

LIGHTS = np.array([nrm((0.35, 0.95, 0.55)), nrm((-0.95, 0.25, -0.55)), nrm((0.95, 0.15, -0.65)), nrm((-0.5, 0.1, 0.9))])
LCOL = np.array([1.15, 0.55, 0.5, 0.10])


def cam(yaw, pitch, target, half):
    y, p = np.radians([yaw, pitch])
    back = np.array([np.sin(y) * np.cos(p), np.sin(p), np.cos(y) * np.cos(p)])
    fwd = -back
    right = nrm(np.cross(fwd, (0, 1, 0)))
    up = np.cross(right, fwd)
    return np.asarray(target, float) + back * 2.5, right, up, fwd, half


import kit as _k
_g = _k.GLOVE.p((0, 25, 5))
VIEWS = {
    'g1': (0, 20, _g, 0.15), 'g2': (90, 10, _g, 0.15), 'g3': (-90, 10, _g, 0.15), 'g4': (180, 10, _g, 0.15), 'g5': (30, -50, _g, 0.15),
    'k1': (0, 3, (0.0, 0.62, 0), 0.62), 'k2': (50, 3, (0.0, 0.62, 0), 0.62), 'k3': (180, 3, (0.0, 0.62, 0), 0.62), 'b1': (0, 10, (0.15, 0.13, 0.04), 0.16), 'b2': (80, 5, (0.15, 0.13, 0.04), 0.16),
    'front': (0, 3, (0, 0.92, 0), 0.95), 'tq': (35, 5, (0, 0.92, 0), 0.95), 'side': (90, 3, (0, 0.92, 0), 0.95), 'back': (180, 3, (0, 0.92, 0), 0.95),
    'tf': (0, 0, (0, 1.32, 0), 0.34), 't3': (38, 6, (0.03, 1.32, 0), 0.34), 'tb': (180, 5, (0, 1.30, 0), 0.36), 'tb3': (145, 10, (0.03, 1.30, 0), 0.36), 'ts': (90, 3, (0, 1.32, 0), 0.34),
    'hf': (0, 0, (0, 1.665, 0), 0.165), 'h3': (35, 2, (0, 1.665, 0), 0.165), 'hs': (90, 0, (0, 1.665, 0), 0.165), 'hd': (20, 28, (0, 1.665, 0), 0.165), 'hu': (25, -20, (0, 1.655, 0.02), 0.165), 'hb': (150, 5, (0, 1.665, 0), 0.165),
    'arm': (0, 0, (0.34, 1.22, 0.05), 0.24), 'armb': (180, 0, (0.34, 1.22, 0.05), 0.24), 'arms': (70, 0, (0.34, 1.22, 0.05), 0.24),
    'leg': (0, 0, (0.13, 0.42, 0), 0.42), 'legs': (90, 0, (0.13, 0.42, 0), 0.42), 'legb': (180, 0, (0.13, 0.42, 0), 0.42),
}


def shots(parts, views, size=420, aspect=0.8):
    Ds, los = List(), List()
    for g, *_ in parts:
        Ds.append(np.ascontiguousarray(g.d.astype(np.float32))); los.append(g.lo)
    hs = np.array([q[0].h for q in parts]); sy = np.array([q[0].sym for q in parts])
    tones = np.array([q[1] for q in parts], float); spec = np.array([q[2] for q in parts], float)
    out = []
    for v in views:
        e, r, u, f, half = cam(*(VIEWS[v] if isinstance(v, str) else v))
        out.append(render(Ds, los, hs, sy, tones, spec, int(size * aspect), size, e, r, u, f, half, LIGHTS, LCOL))
    return (np.clip(np.concatenate(out, 1), 0, 1) ** (1 / 2.0) * 255).astype(np.uint8)


if __name__ == '__main__':
    import parts
    kw = dict(a.split('=') for a in sys.argv[3:])
    size, asp, what = int(kw.pop('size', 420)), float(kw.pop('asp', 0.8)), kw.pop('what', 'body')
    p = {k: float(v) for k, v in kw.items()}
    t = time.time()
    ps = parts.build(p, what)
    t1 = time.time()
    Image.fromarray(shots(ps, sys.argv[2].split(','), size, asp)).save(sys.argv[1])
    print('field', round(t1 - t, 1), 'render', round(time.time() - t1, 1))
