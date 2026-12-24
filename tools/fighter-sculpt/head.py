"""The face. Millimetres, origin between the eyes on the ear axis. y=0 is the eye line, z forward."""
import numpy as np
from sdf import Sculpt, Frame, rot, SUB

EYE_Y = 1.685
F = Frame((0, EYE_Y, 0), None, 0.001)
EYE = (32.0, 0.0, 70.0)
EYE_R = 12.2


def mask(p):
    """Bone and flesh masses. Gets 'skin' stretched over it before any feature is added."""
    brow, fem, big = p.get('brow', 0.5), p.get('fem', 0.0), p.get('mass', 0.0)
    male = 1 - fem
    s = Sculpt().at(F)
    j = 1 + 0.05 * big - 0.07 * fem
    # skull
    s.ell((0, 45, -14), (73, 66, 86), k=20)
    s.ell((0, -8, -46), (54, 42, 44), k=26)
    s.ell((52, -34, -14), (16, 26, 18), k=18)
    s.ell((0, 42, 36), (58, 47, 53), k=24)
    s.ell((86, 14, 52), (18, 30, 32), k=26, op=SUB)
    s.ell((0, -30, 36), (52, 46, 46), k=24)
    # jaw
    s.mus((55 * j, -66, 6), (40 * j, -89, 47), (12, -101, 76), 12, 11.5, 12.5, k=20)
    s.mus((63 * j, -20, 28), (60 * j, -48, 20), (54 * j, -72, 12), 9, 15, 11, n=(1, 0, 0.2), h=0.62, k=16)
    s.ell((0, -86, 40), (42, 18, 44), k=22)
    s.ell((0, -60, 62), (32, 32, 30), k=22)
    s.ell((0, -97, 79), (18 + 4 * male, 13, 14), k=16)
    s.ell((13, -101, 78), (9, 8, 9), k=10)
    s.ell((39, -50, 48), (21, 27, 30), k=22)
    # cheekbones
    s.mus((67, -10, 22), (59, -18, 50), (36, -27, 71), 8, 12, 11, k=18)
    s.mus((60, -12, 46), (69, -8, 22), (72, -4, 2), 7, 6.5, 6, k=14)
    # brow
    b = 0.7 + 0.5 * brow * male
    s.mus((5, 17, 85), (29, 22, 83), (54, 13, 65), 6.5 * b, 8.5 * b, 7, k=14)
    s.ell((0, 19, 83), (13, 11, 9 * b), k=16)
    return s


def features(p):
    nose, fem = p.get('nose', 0.2), p.get('fem', 0.0)
    s = Sculpt().at(F)
    lip = 1 + 0.12 * fem
    # sockets
    s.ell((33, 0, 95), (19, 12, 17), k=14, op=SUB)
    s.ell((15.5, 0, 93), (5, 10, 9), k=10, op=SUB)
    # nose
    nb = 1 + 0.18 * nose - 0.1 * fem
    s.mus((0, 10, 83), (0, -10, 93), (0, -28, 104), 5.5 * nb, 7.0 * nb, 8.0 * nb, k=12)
    s.mus((7, 0, 78), (12, -18, 84), (15, -35, 86), 6, 8, 8, k=14)
    s.ell((0, -6, 95), (6.5 * nb, 9, 6.5 * nose + 0.5), k=8)
    s.ell((0, -31, 106.5 - 2 * nose), (9.5 * nb, 8.5, 9.5), k=10)
    s.ell((12.5 * nb, -35, 93), (6.0, 7.2, 11), rot_=(0, 18, 0), k=11)
    s.cone((0, -36, 107), (0, -42, 96), 4.2, 5.0, k=6)
    s.ell((7.0, -41.5, 101), (3.6, 4.5, 6.5), rot_=(-20, 14, 14), k=2.5, op=SUB)
    s.groove((11, -27, 100), (18.5, -28, 94), (20.5, -38, 87), 3.0, 0.9)
    # mouth
    s.mus((0, -56.5, 93.5), (12, -57, 92), (26, -64, 83), 6, 5.5 * lip, 2.0, n=(0, 0.25, 1), h=0.85, k=8)
    s.mus((0, -70.5, 92.5), (12, -70.5, 90.5), (25, -65, 83), 7, 6.6 * lip, 2.0, n=(0, -0.2, 1), h=0.85, k=8)
    s.ell((5, -53, 97), (4, 3, 3), k=5)
    s.mus((-1, -64.2, 95), (12, -63.4, 93), (25.0, -64.6, 83.5), 9.0, 8.0, 2.0, n=(0, 1, 0), h=0.10, k=1.6, op=SUB)
    s.ell((0, -65, 66), (23, 9, 17), k=2, op=SUB)
    s.groove((0, -44, 97), (0, -49, 96), (0, -54, 98), 3.2, 1.5, side=1)
    s.groove((-2, -81.5, 92), (11, -80, 90), (24, -76, 82), 6.5, 2.2)
    s.groove((16, -30, 92), (28, -46, 84), (35, -62, 77), 5.0, 1.6)
    s.ell((31, -66, 85), (4, 5, 4), k=9, op=SUB)
    # eyes: lids are a shell around the ball, then the almond is cut out of them
    ex, ey, ez = EYE
    s.ell((ex, ey, ez), 14.4, k=7)
    s.mus((ex - 14, 7, 82), (ex + 2, 11.5, 82), (ex + 20, 2, 71), 3.0, 4.6, 3.8, k=10)
    s.groove((ex - 15, 4.5, 84), (ex, 8.4, 84), (ex + 17, 1.5, 75), 1.7, 1.6)
    s.groove((ex - 16, -7, 81), (ex - 1, -13.5, 81), (ex + 15, -10, 74), 3.0, 1.2)
    s.ell((ex, ey, ez), EYE_R, k=0.8, op=SUB)
    s.mus((ex - 15.5, -1.8, 83), (ex + 0.5, 0.7, 85), (ex + 15.5, 0.6, 76), 0.6, 3.7, 0.6, n=(0, 0, 1), h=3.0, e=0.75, k=1.6, op=SUB)
    # ears
    back, up = np.array([0.42, 0.0, -0.907]), np.array([0.05, 0.97, -0.22])
    out = np.cross(up, back); out = out / np.linalg.norm(out)
    if out[0] < 0: out = -out
    up = np.cross(back, out); up = up / np.linalg.norm(up); up = up if up[1] > 0 else -up
    s.at(Frame(F.p((70, -9, -5)), np.stack([back, up, out], 1), 0.001))
    s.ell((3, 3, 0), (15, 27, 4.5), k=6)
    s.ell((0, -3, 5), (8.5, 12, 6), k=4, op=SUB)
    s.mus((-8, 4, 2), (-3, 28, 3), (9, 27, 4), 2.4, 3.4, 3.2, k=3)
    s.mus((9, 27, 4), (20, 12, 5), (13, -10, 4), 3.2, 3.4, 2.8, k=3)
    s.mus((13, -10, 4), (6, -25, 3), (-6, -22, 2), 3.2, 5.5, 3.5, h=0.7, k=4)
    s.mus((3, 20, 3), (11, 4, 4), (3, -13, 4), 2.2, 2.8, 2.6, k=3.5)
    s.ell((-9, -6, 4), (3.2, 5.5, 3), k=3)
    s.at(None)
    return s


def eyeball():
    s = Sculpt()
    s.at(F).ell(EYE, EYE_R - 0.35, k=0.1)
    s.ell((EYE[0] + 0.6, EYE[1], EYE[2] + 4.3), 8.0, k=1.0)
    return s
