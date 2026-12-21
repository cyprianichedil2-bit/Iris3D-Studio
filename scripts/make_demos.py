"""Génère les iris de démonstration de public/demo (synthétiques : aucune donnée biométrique réelle).

Chaque iris est dessiné fibre par fibre dans un repère polaire « déroulé » (colonnes = angle, lignes = rayon) :
des couches de fibres fines se superposent, s'écartent autour des cryptes et se rejoignent à la collerette.

Usage : pip install numpy pillow && python scripts/make_demos.py
"""
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "public" / "demo"
W, H = 7200, 1000  # repère polaire
SIZE = 2200  # image finale


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def lattice(rng, nx, ny):
    return rng.random((nx, ny + 2)) * 2 - 1


def noise(rng, nx, ny, x, y):
    return sample(lattice(rng, nx, ny), x, y)


def sample(grid, x, y):
    """Bruit de valeur périodique en x (0..1), borné en y (0..1). Résultat entre -1 et 1."""
    nx, ny = grid.shape[0], grid.shape[1] - 2
    x, y = (x % 1) * nx, np.clip(y, 0, 1) * ny
    i, j = np.floor(x).astype(int) % nx, np.floor(y).astype(int)
    u, v = smooth(0, 1, x - np.floor(x)), smooth(0, 1, y - j)
    a = grid[i, j] * (1 - v) + grid[i, j + 1] * v
    b = grid[(i + 1) % nx, j] * (1 - v) + grid[(i + 1) % nx, j + 1] * v
    return a * (1 - u) + b * u


def field(rng, nx, ny):
    """Même bruit sur toute l'image déroulée, interpolé un axe après l'autre : bien plus rapide."""
    grid = lattice(rng, nx, ny).astype(np.float32)
    y, x = np.linspace(0, ny, H, dtype=np.float32), np.arange(W, dtype=np.float32) / W * nx
    j, i = np.minimum(y.astype(int), ny), x.astype(int)
    v, u = smooth(0, 1, y - j), smooth(0, 1, x - i)[:, None]
    rows = grid[:, j] * (1 - v) + grid[:, j + 1] * v
    return (rows[i] * (1 - u) + rows[(i + 1) % nx] * u).T


def blur_x(img, r):
    pad = np.concatenate([img[:, -r - 1:], img, img[:, :r]], axis=1)
    c = np.cumsum(pad, axis=1)
    return (c[:, 2 * r + 1:] - c[:, : -2 * r - 1]) / (2 * r + 1)


class Crypts:
    """Cryptes : ouvertures en losange. Les fibres voisines sont repoussées, ce qui laisse voir le fond."""

    def __init__(self, rng, collar, count, small):
        n = count + small
        # Elles se groupent par deux ou trois autour de la collerette, comme sur un œil réel.
        seeds = rng.random(max(3, count // 3))
        self.x = np.r_[rng.choice(seeds, count) + rng.normal(0, 0.016, count), rng.random(small)] % 1 * W
        self.half = np.r_[rng.gamma(5, 9, count), rng.gamma(4, 4, small)]
        self.t = np.r_[collar + rng.uniform(0.05, 0.30, count), rng.uniform(0.62, 0.9, small)]
        self.long = np.r_[rng.uniform(0.07, 0.17, count), rng.uniform(0.02, 0.06, small)]
        self.skew = np.r_[rng.normal(0, 40, count), rng.normal(0, 8, small)]

    def push(self, x, home, t, strength):
        """`home` est la position d'origine de la fibre : elle fixe de quel côté de la crypte elle passe."""
        on = np.abs(t - self.t) < self.long
        if not on.any():
            return 0
        u = (t - self.t[on]) / self.long[on]
        wrap = lambda v: (v[:, None] - self.x[on] + W / 2) % W - W / 2
        near = np.exp(-np.abs(wrap(x)) / (2.6 * self.half[on] + 12))
        # (1 - u²)^1.6 : pointe effilée aux deux bouts ; un exposant 0.5 donnerait une bulle ronde.
        bell = (1 - u * u) ** 1.6
        return ((np.sign(wrap(home)) * self.half[on] * strength[:, None] + self.skew[on] * u) * bell * near).sum(1)


def fibres(rng, crypts, count, width, start, end, wander, push, clump=0.5):
    """Dessine `count` fibres ; renvoie (couverture 0..1, éclat moyen) dans le repère polaire."""
    x0 = rng.random(count) * W
    x0 += clump * (34 * noise(rng, 210, 1, x0 / W, 0 * x0) + 60 * noise(rng, 64, 1, x0 / W, 0 * x0))  # faisceaux
    w = width * rng.lognormal(0, 0.35, count)
    light = np.clip(rng.normal(0.62, 0.2, count), 0.15, 1.1)
    a, b = start(x0) + rng.normal(0, 0.012, count), end(x0) + rng.normal(0, 0.03, count)
    big, mid = lattice(rng, 34, 3), lattice(rng, 130, 7)
    # Chaque fibre a sa pente et sa sensibilité aux cryptes : elles se croisent, certaines traversent les ouvertures.
    slope, yielding = rng.standard_t(4, count) * 26 * wander, push * np.clip(rng.normal(0.95, 0.28, count), 0, 1.5)
    own, freq = rng.random(count) * 6.28, rng.uniform(4, 13, count)
    life = rng.random((count, 14))
    cover, glow = np.zeros((H, W), np.float32), np.zeros((H, W), np.float32)
    k = np.arange(-6, 7)
    for row in range(H):
        t = row / (H - 1)
        on = smooth(a - 0.015, a + 0.02, t) * (1 - smooth(b - 0.05, b + 0.01, t))
        live = on > 0.01
        if not live.any():
            continue
        x = x0[live]
        tt = np.full(x.shape, t)
        x = x + slope[live] * t + wander * t * (46 * sample(big, x / W, tt) + 16 * sample(mid, x / W, tt))
        x = x + 2.5 * np.sin(own[live] + freq[live] * t * 3)
        x = x + crypts.push(x % W, x0[live] % W, t, yielding[live])
        j = t * 12.99
        f = life[live, int(j)] * (1 - j % 1) + life[live, int(j) + 1] * (j % 1)
        base = np.floor(x).astype(int)
        d = (base[:, None] + k) - x[:, None]
        p = np.exp(-((d / w[live, None]) ** 2)) * on[live, None] * (0.45 + 0.75 * f[:, None])
        idx = ((base[:, None] + k) % W).ravel()
        # Un flanc éclairé, l'autre dans l'ombre : chaque fibre a du volume.
        lit = light[live, None] * (1 + 0.35 * np.clip(d / w[live, None], -1, 1))
        cover[row] = np.bincount(idx, p.ravel(), W)
        glow[row] = np.bincount(idx, (p * lit).ravel(), W)
    return 1 - np.exp(-1.5 * cover), glow / np.maximum(cover, 1e-4)


def iris(job):
    name, seed, o = job
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    t, x = yy / (H - 1), xx / W
    n = lambda a, b: field(rng, a, b)
    palette = {k: np.array(v, np.float32) for k, v in o["palette"].items()}

    collar_grid = np.random.default_rng(seed + 1)
    g1, g2 = lattice(collar_grid, 19, 1), lattice(collar_grid, 71, 1)
    collar_at = lambda u: 0.27 + 0.035 * sample(g1, u, 0 * u) + 0.030 * sample(g2, u, 0 * u)
    collar = collar_at(x)
    crypts = Crypts(rng, 0.27, o["crypts"], 26)

    # Teinte : anneau central chaud, puis couleur dominante, avec des plages irrégulières.
    warm = np.clip(1 - smooth(-0.04, o["warm"], t - collar + 0.12 * n(24, 3) + 0.07 * n(110, 8) + 0.05 * n(500, 12)), 0, 1)
    warm = np.clip(warm + o["patches"] * smooth(0.35, 0.9, n(13, 4) + 0.35 * n(60, 14)), 0, 1)[..., None]
    ramp = lambda level: palette["deep"] * (1 - level) + palette["mid"] * level
    tone = lambda c, core: c * (1 - warm) + palette[core] * warm

    img = tone(palette["deep"], "coredeep") * (0.75 + 0.35 * n(300, 40))[..., None]
    zero, one = lambda u: np.zeros(len(u)) - 0.02, lambda u: np.full(len(u), 1.02)
    from_collar, to_collar = lambda u: collar_at(u / W) - 0.03, lambda u: collar_at(u / W) + 0.02
    layers = [  # (nombre, largeur, début, fin, ondulation, écartement, teinte claire 0..1, opacité)
        (2600, 3.2, zero, one, 1.0, 0.45, 0.10, 0.75),
        (2600, 2.6, zero, one, 1.0, 0.75, 0.32, 0.80),
        (3200, 1.7, zero, to_collar, 0.3, 0.3, 0.55, 0.85),
        (2300, 2.3, from_collar, one, 1.0, 1.0, 0.55, 0.85),
        (2600, 1.3, zero, to_collar, 0.3, 0.3, 0.95, 0.80),
        (1500, 2.0, from_collar, one, 1.1, 1.1, 0.85, 0.85),
        (800, 1.6, from_collar, one, 1.2, 1.2, 1.15, 0.90),
    ]
    for count, width, start, end, wander, push, level, opacity in layers:
        cover, glow = fibres(rng, crypts, count, width, start, end, wander, push)
        img *= (1 - 0.45 * blur_x(cover, 7))[..., None]  # ombre portée sur la couche du dessous
        lo, hi = tone(palette["mid"], "coremid"), tone(palette["top"], "coretop")
        color = lo * (1 - min(level, 1)) + hi * min(level, 1)
        c = (cover * opacity)[..., None]
        img = img * (1 - c) + color * (glow * (0.5 + 0.75 * level))[..., None] * c

    # Collerette : liseré irrégulier où les deux réseaux de fibres se nouent.
    ridge = np.exp(-(((t - collar - 0.012 * n(260, 30)) / 0.014) ** 2)) * np.clip(0.55 + 0.7 * n(120, 6), 0, 1)
    img = img * (1 - 0.35 * ridge[..., None]) + tone(palette["top"], "coretop") * 0.95 * 0.35 * ridge[..., None]

    light = 1.08 + 0.14 * n(48, 1) + 0.16 * n(1500, 260) + 0.12 * n(700, 120) + 0.10 * n(60, 10)
    for at in (0.60, 0.71, 0.82):  # sillons de contraction
        light -= 0.13 * np.exp(-(((t - at - 0.02 * n(9, 1)) / 0.012) ** 2)) * np.clip(n(16, 2) + 0.4, 0, 1)
    light *= 1 - 0.80 * smooth(0.80, 1.0, t + 0.03 * n(80, 4))
    img *= np.clip(light, 0, 2)[..., None]
    edge = n(400, 60)
    for _ in range(o["spots"]):  # taches de pigment
        d = np.hypot(((xx - rng.random() * W + W / 2) % W - W / 2) / rng.uniform(25, 80), (t - rng.uniform(0.35, 0.85)) / rng.uniform(0.012, 0.035))
        img = img * (1 - 0.7 * (1 - smooth(0.5, 1.3, d + 0.3 * edge)))[..., None] + np.array([44, 22, 8], np.float32) * 0.7 * (1 - smooth(0.5, 1.3, d))[..., None]
    ruff = 1 - smooth(0.006, 0.022, t + 0.004 * n(90, 1) + 0.0015 * n(330, 1) + 0.001 * n(900, 1))
    img = img * (1 - ruff[..., None]) + np.array([26, 12, 6], np.float32) * ruff[..., None]

    # Retour en cartésien. La somme cumulée permet de moyenner l'angle vu par chaque pixel, donc sans crénelage.
    cum = np.concatenate([np.zeros((H, 1, 3)), np.cumsum(img.astype(np.float64), axis=1)], axis=1)
    total = cum[:, -1:]

    def integral(row, pos):
        turns, pos = np.divmod(pos, W)
        i = pos.astype(int)
        f = (pos - i)[..., None]
        return cum[row, i] * (1 - f) + cum[row, i + 1] * f + turns[..., None] * total[row, 0]

    py, px = (np.mgrid[0:SIZE, 0:SIZE] + 0.5) / SIZE
    dx, dy = px - o["center"][0], py - o["center"][1]
    rho = np.hypot(dx, dy) / o["radius"]
    ang = (np.arctan2(dy, dx) / (2 * np.pi) % 1) * W
    s = (rho - o["pupil"]) / (1 - o["pupil"]) * (H - 1)
    span = np.maximum(1.0, W / (2 * np.pi * np.maximum(rho, 0.05) * o["radius"] * SIZE))
    r0 = np.clip(np.floor(s).astype(int), 0, H - 2)
    f = np.clip(s - r0, 0, 1)[..., None]
    rows = [(integral(r, ang + span / 2) - integral(r, ang - span / 2)) / span[..., None] for r in (r0, r0 + 1)]
    out = rows[0] * (1 - f) + rows[1] * f

    aa = 1.5 / (o["radius"] * SIZE)
    out *= smooth(o["pupil"] - aa, o["pupil"] + aa, rho)[..., None]
    around = np.zeros(3)
    if o["sclera"]:
        around = np.array([222, 212, 206]) * (0.86 - 0.35 * np.clip(rho - 1, 0, 1.2))[..., None]
        around = around * (1 + 0.03 * noise(rng, 40, 12, ang / W, (rho - 1) / 1.5))[..., None]
    limb = smooth(0.985, 1.03 if o["sclera"] else 1.0, rho)[..., None]
    out = out * (1 - limb) + around * limb
    # Reflet du flash annulaire, laissé dans la pupille : l'application doit savoir l'effacer.
    ring = np.hypot(dx, dy) / o["radius"]
    flash = (smooth(0.060, 0.066, ring) * (1 - smooth(0.082, 0.088, ring)))[..., None]
    out = out * (1 - flash) + 235 * flash
    out += rng.normal(0, 1.2, out.shape)
    image = Image.fromarray(np.clip(out, 0, 255).astype("uint8"))
    image.save(OUT / f"{name}.webp", quality=90, method=4)
    image.resize((160, 160), Image.LANCZOS).save(OUT / f"{name}-mini.webp", quality=85)


DEMOS = [
    ("azur", 21, dict(
        palette=dict(deep=(8, 20, 38), mid=(42, 96, 148), top=(186, 222, 244), coredeep=(48, 26, 10), coremid=(150, 96, 40), coretop=(236, 196, 124)),
        warm=0.10, patches=0.25, crypts=26, spots=3, pupil=0.27, center=(0.53, 0.48), radius=0.42, sclera=True)),
    ("ambre", 7, dict(
        palette=dict(deep=(28, 9, 3), mid=(150, 72, 18), top=(255, 194, 100), coredeep=(34, 10, 4), coremid=(120, 46, 14), coretop=(222, 122, 48)),
        warm=0.16, patches=0.35, crypts=34, spots=5, pupil=0.24, center=(0.5, 0.5), radius=0.46, sclera=False)),
    ("emeraude", 42, dict(
        palette=dict(deep=(16, 26, 20), mid=(76, 112, 70), top=(208, 222, 158), coredeep=(44, 22, 8), coremid=(152, 88, 32), coretop=(228, 164, 80)),
        warm=0.20, patches=0.55, crypts=22, spots=6, pupil=0.22, center=(0.47, 0.52), radius=0.42, sclera=True)),
]

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(3) as pool:
        list(pool.map(iris, DEMOS))
