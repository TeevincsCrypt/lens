"""Procedural copperplate-style landscape for the LENS brand.

Renders a heightfield (dunes, ridges, one large peak on the right) with a
voxel-style visibility pass, then shades it with engraving marks: depth-row
lines whose weight follows the light, diagonal hatching and cross-hatching in
shadow, stipple grain, silhouette outlines, hand-drawn grass in the foreground
and a small figure with a spyglass. Sky is flat ink. Deterministic (seeded).

usage: python3 engrave.py OUT.png WIDTH HEIGHT [horizon_frac] [peak_angle]
"""
import sys
import numpy as np
from PIL import Image, ImageDraw

OUT = sys.argv[1]
WF, HF = int(sys.argv[2]), int(sys.argv[3])
HORIZON = float(sys.argv[4]) if len(sys.argv) > 4 else 0.58
PEAK_A = float(sys.argv[5]) if len(sys.argv) > 5 else 0.55
SS = 2
W, H = WF * SS, HF * SS
rng = np.random.default_rng(int(sys.argv[6]) if len(sys.argv) > 6 else 7)

perm = rng.permutation(256)
perm = np.concatenate([perm, perm]).astype(np.int32)
vals = rng.random(256).astype(np.float32)


def vnoise(x, y):
    xi = np.floor(x).astype(np.int32)
    yi = np.floor(y).astype(np.int32)
    xf = (x - xi).astype(np.float32)
    yf = (y - yi).astype(np.float32)
    xi &= 255
    yi &= 255
    u = xf * xf * (3 - 2 * xf)
    v = yf * yf * (3 - 2 * yf)
    a = vals[perm[perm[xi] + yi]]
    b = vals[perm[perm[xi + 1] + yi]]
    c = vals[perm[perm[xi] + yi + 1]]
    d = vals[perm[perm[xi + 1] + yi + 1]]
    return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v


def fbm(x, y, oct=5):
    s, amp, f, norm = 0.0, 1.0, 1.0, 0.0
    for i in range(oct):
        s = s + amp * vnoise(x * f + 17.3 * i, y * f - 9.1 * i)
        norm += amp
        amp *= 0.5
        f *= 2.03
    return s / norm


def ridged(x, y, oct=6):
    s, amp, f, norm = 0.0, 1.0, 1.0, 0.0
    for i in range(oct):
        n = 1.0 - np.abs(vnoise(x * f + 5.7 * i, y * f + 3.3 * i) * 2 - 1)
        s = s + amp * n * n
        norm += amp
        amp *= 0.5
        f *= 2.1
    return s / norm


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


CAM = 1.0
F = W * 0.42
CX = W * 0.5
YH = H * HORIZON


def height(X, Z):
    a = X / Z
    dunes = 2.4 * (fbm(X * 0.055 + 3, Z * 0.07, 4) - 0.35) + 0.10 * fbm(X * 0.4, Z * 0.4, 3)
    dunes = dunes * (0.25 + 0.9 * smooth(3, 18, Z))
    mid = smooth(16, 40, Z) * 3.2 * ridged(X * 0.045 + 11, Z * 0.045)
    far = smooth(55, 90, Z) * 6.0 * ridged(X * 0.02 - 4, Z * 0.02 + 8, 5)
    pk = np.exp(-(((a - PEAK_A) / 0.30) ** 2)) * np.exp(-(((Z - 48) / 16) ** 2))
    peak = 13.0 * pk * (0.7 + 0.45 * ridged(X * 0.06, Z * 0.06))
    # keep the left/centre low so a headline can sit over the sky
    calm = 1 - 0.30 * np.exp(-(((a + 0.35) / 0.5) ** 2))
    return dunes + (mid + far) * calm + peak


# ---- visibility pass -------------------------------------------------------
K = 3600
u_near, u_far = 1 / 0.7, 1 / 160
U = np.linspace(u_near, u_far, K).astype(np.float32)
cols = np.arange(W, dtype=np.float32)
A = (cols - CX) / F
Y = np.empty((K, W), dtype=np.float32)
for k0 in range(0, K, 200):
    zz = (1 / U[k0:k0 + 200])[:, None]
    X = A[None, :] * zz
    h = height(X, zz)
    Y[k0:k0 + 200] = YH + F * (CAM - h) / zz
Ymin = np.minimum.accumulate(Y, axis=0)

rows = np.arange(H, dtype=np.float32)
Upix = np.full((H, W), np.nan, dtype=np.float32)
negY = -Ymin
for c in range(W):
    col = negY[:, c]
    k = np.searchsorted(col, -rows, side='left')
    vis = k < K
    kk = k[vis]
    r = rows[vis]
    km1 = np.maximum(kk - 1, 0)
    top = Ymin[kk, c]
    bot = np.where(kk > 0, Ymin[km1, c], H * 4)
    t = np.clip((bot - r) / np.maximum(bot - top, 1e-3), 0, 1)
    u = U[km1] + t * (U[kk] - U[km1])
    u = np.where(kk == 0, U[0], u)
    Upix[vis, c] = u
del Y, Ymin, negY

land = ~np.isnan(Upix)
Zp = np.where(land, 1 / np.where(land, Upix, 1), 1e9).astype(np.float32)
Xp = np.where(land, A[None, :] * Zp, 0).astype(np.float32)

# ---- lighting --------------------------------------------------------------
tone = np.zeros((H, W), dtype=np.float32)
L = np.array([-0.62, 0.55, -0.25], dtype=np.float32)
L /= np.linalg.norm(L)
for r0 in range(0, H, 128):
    sl = slice(r0, r0 + 128)
    m = land[sl]
    X = Xp[sl]
    Z = np.where(m, Zp[sl], 10)
    e = 0.02 * np.maximum(Z, 1) ** 0.6
    h0 = height(X, Z)
    hx = (height(X + e, Z) - h0) / e
    hz = (height(X, Z + e) - h0) / e
    n = np.stack([-hx, np.ones_like(hx), -hz])
    n /= np.linalg.norm(n, axis=0)
    shade = np.clip(L[0] * n[0] + L[1] * n[1] + L[2] * n[2], 0, 1)
    t = np.clip(0.14 + (0.64 - shade) * 2.1, 0, 1)
    fog = 1 - 0.7 * smooth(25, 150, Z)
    tone[sl] = np.where(m, t * fog, 0)

# ---- engraving marks -------------------------------------------------------
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
wob = (fbm(xx / 90, yy / 90, 3) - 0.5)
grain = rng.random((H, W)).astype(np.float32)

ink = np.zeros((H, W), dtype=bool)
# depth-row lines (follow the terrain)
G = 0.62
Ku = (1 / (4.2 * SS / (F * CAM))) * (1 / 30) ** (1 - G) / G
p = np.power(np.nan_to_num(Upix, nan=0.01), G) * Ku + wob * 0.35
fr = np.abs((p % 1.0) - 0.5) * 2  # 0 at line centre .. 1 between lines
wline = np.clip(0.07 + tone * 0.85, 0, 0.9)
breaks = fbm(xx / 40, yy / 5, 2) > (0.40 - tone * 0.8)
ink |= land & (fr < wline) & breaks
# hatching in shadow
P = 5.0 * SS
q1 = np.abs(((xx * 0.70 + yy * 0.71) / P + wob * 0.6) % 1.0 - 0.5) * 2
q2 = np.abs(((xx * 0.70 - yy * 0.71) / P + wob * 0.6) % 1.0 - 0.5) * 2
ink |= land & (tone > 0.50) & (q1 < (tone - 0.50) * 1.6)
ink |= land & (tone > 0.74) & (q2 < (tone - 0.74) * 1.8)
# stipple
ink |= land & (grain < tone * 0.10)
# silhouette outlines where depth jumps
du = np.zeros_like(Upix)
du[1:] = np.nan_to_num(Upix[1:] - Upix[:-1], nan=0)
edge = (du > 0.0035) & land
edge |= np.roll(edge, 1, 0) | np.roll(edge, -1, 0)
ink |= edge
# horizon line against the sky
sky_above = np.zeros_like(land)
sky_above[1:] = ~land[:-1]
ink |= land & (sky_above | np.roll(sky_above, 1, 0))

img = np.where(land, np.where(ink, 0, 255), 0).astype(np.uint8)
im = Image.fromarray(img, 'L')
dr = ImageDraw.Draw(im)


def ground_y(x, zmax):
    """First land row from the top in column x whose depth is <= zmax."""
    colz = Zp[:, x]
    idx = np.where(land[:, x] & (colz <= zmax))[0]
    return int(idx[0]) if len(idx) else None


# ---- grass ----------------------------------------------------------------
def blade(x, y, length, ang, curve, w0):
    pts = []
    n = 7
    for i in range(n + 1):
        t = i / n
        a = ang + curve * t * t
        pts.append((x + np.sin(a) * length * t, y - np.cos(a) * length * t))
    for i in range(n):
        w = max(1, int(round(w0 * (1 - i / n))))
        dr.line([pts[i], pts[i + 1]], fill=0, width=w)


def tuft(x, y, s):
    nb = int(18 + 30 * rng.random())
    for _ in range(nb):
        ang = rng.normal(0, 0.55)
        length = s * (0.35 + 0.75 * rng.random())
        curve = ang * (0.4 + 0.8 * rng.random())
        blade(x + rng.normal(0, s * 0.12), y, length, ang, curve, max(1.2, s / 70) * rng.uniform(0.6, 1.3))


base = HF / 500
clumps = []
for _ in range(int(38 * WF / 1500)):
    x = rng.uniform(0, W)
    fy = rng.uniform(0.80, 1.02)
    clumps.append((fy, x))
for fy, x in sorted(clumps):
    y = H * fy
    s = (40 + 120 * (fy - 0.78) / 0.24) * base * SS * rng.uniform(0.7, 1.2)
    tuft(x, y, s)
# a few sparse mid-ground tufts
for _ in range(int(40 * WF / 1500)):
    x = int(rng.uniform(0, W - 1))
    gy = ground_y(x, 9)
    if gy is None:
        continue
    y = gy + rng.uniform(10, 120) * SS * base
    if y < H * 0.95 and land[min(int(y), H - 1), x]:
        tuft(x, y, rng.uniform(10, 22) * SS * base)

# ---- figure with a spyglass on a rock ---------------------------------------
fx = int(W * (float(sys.argv[7]) if len(sys.argv) > 7 else 0.40))
fz = 11.0
gy = ground_y(fx, fz)
if gy is not None:
    s = H * 0.0011 * 52  # figure height in px
    by = gy + s * 0.08
    # rock outcrop
    rock = [(fx - s * 0.9, by + s * 0.22), (fx - s * 0.55, by - s * 0.05), (fx - s * 0.1, by - s * 0.12),
            (fx + s * 0.35, by - s * 0.06), (fx + s * 0.8, by + s * 0.1), (fx + s * 1.0, by + s * 0.25)]
    dr.polygon(rock, fill=255)
    for i in range(14):
        t = i / 13
        x0 = fx - s * 0.85 + t * s * 1.8
        dr.line([(x0, by - s * 0.05 + abs(t - 0.45) * s * 0.2), (x0 + s * 0.14, by + s * 0.24)], fill=0, width=max(1, SS))
    dr.line(rock, fill=0, width=2 * SS)
    top = by - s * 0.1
    # legs
    dr.polygon([(fx - s * 0.10, top), (fx - s * 0.02, top), (fx - s * 0.04, top - s * 0.42), (fx - s * 0.14, top - s * 0.42)], fill=0)
    dr.polygon([(fx + s * 0.04, top), (fx + s * 0.12, top), (fx + s * 0.06, top - s * 0.42), (fx - s * 0.03, top - s * 0.42)], fill=0)
    # long coat
    dr.polygon([(fx - s * 0.20, top - s * 0.30), (fx + s * 0.16, top - s * 0.30), (fx + s * 0.10, top - s * 0.78), (fx - s * 0.13, top - s * 0.78)], fill=0)
    # head and hat
    hx, hy = fx - s * 0.01, top - s * 0.87
    r = s * 0.075
    dr.ellipse([hx - r, hy - r, hx + r, hy + r], fill=0)
    dr.polygon([(hx - r * 2.0, hy - r * 0.55), (hx + r * 2.0, hy - r * 0.55), (hx + r * 1.9, hy - r * 0.85), (hx - r * 1.9, hy - r * 0.85)], fill=0)
    dr.polygon([(hx - r * 1.0, hy - r * 0.8), (hx + r * 1.0, hy - r * 0.8), (hx + r * 0.8, hy - r * 2.0), (hx - r * 0.8, hy - r * 2.0)], fill=0)
    # arm and spyglass, raised toward the right-hand ridges
    dr.line([(fx + s * 0.02, top - s * 0.70), (hx + s * 0.16, hy + r * 0.3)], fill=0, width=int(s * 0.07))
    gx0, gy0 = hx + r * 0.6, hy - r * 0.1
    ang = -0.17
    seg = [(0.0, s * 0.30, s * 0.034), (s * 0.30, s * 0.22, s * 0.045), (s * 0.52, s * 0.16, s * 0.058)]
    for off, ln, th in seg:
        x1 = gx0 + np.cos(ang) * off
        y1 = gy0 + np.sin(ang) * off
        x2 = gx0 + np.cos(ang) * (off + ln)
        y2 = gy0 + np.sin(ang) * (off + ln)
        dr.line([(x1, y1), (x2, y2)], fill=0, width=max(2, int(th * 2)))

im = im.resize((WF, HF), Image.LANCZOS)
im.save(OUT)
print('wrote', OUT, im.size)
