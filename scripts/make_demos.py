"""Génère les iris de démonstration de public/demo (synthétiques : aucune donnée biométrique réelle).

Usage : pip install numpy pillow && python scripts/make_demos.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "public" / "demo"


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(rng, n_theta, n_r, theta, t):
    """Bruit de valeur périodique en angle, évalué en polaire (theta en tours, t de 0 à 1)."""
    grid = rng.random((n_theta, n_r + 2))
    x, y = (theta % 1) * n_theta, np.clip(t, 0, 1) * n_r
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    u, v = smooth(0, 1, x - i), smooth(0, 1, y - j)
    a = grid[i % n_theta, j] * (1 - v) + grid[i % n_theta, j + 1] * v
    b = grid[(i + 1) % n_theta, j] * (1 - v) + grid[(i + 1) % n_theta, j + 1] * v
    return a * (1 - u) + b * u


def iris(name, seed, inner, outer, dark, size=1400, center=(0.5, 0.5), radius=0.46, pupil=0.26, sclera=False):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:size, 0:size] / size
    dx, dy = xx - center[0], yy - center[1]
    rho = np.hypot(dx, dy) / radius
    theta = np.arctan2(dy, dx) / (2 * np.pi)
    # Bord pupillaire et collerette légèrement irréguliers, comme sur un œil réel.
    edge = pupil * (1 + 0.025 * (noise(rng, 40, 1, theta, 0 * rho) - 0.5))
    t = (rho - edge) / (1 - edge)
    collar = 0.27 + 0.10 * (noise(rng, 26, 1, theta, 0 * rho) - 0.5)
    # Les fibres ondulent : l'angle est déformé par un bruit basse fréquence.
    warp = theta + 0.007 * (noise(rng, 30, 6, theta, t) - 0.5) + 0.004 * (noise(rng, 90, 14, theta, t) - 0.5)
    fibres = sum(w * np.abs(2 * noise(rng, n, m, warp, t) - 1) for n, m, w in [(110, 4, .42), (230, 7, .34), (520, 12, .24)])
    fibres = 1 - smooth(0.05, 0.75, fibres)
    crypts = 0.8 * smooth(0.56, 0.95, noise(rng, 34, 5, warp, t)) * smooth(collar - 0.02, collar + 0.08, t) * (1 - smooth(0.62, 0.85, t))
    furrows = 0.10 * smooth(0.55, 0.7, t) * (np.sin(t * 62 + 3 * noise(rng, 14, 2, theta, t)) * 0.5 + 0.5)
    ruff = np.exp(-((t - collar) / 0.035) ** 2)

    light = 0.30 + 0.85 * fibres + 0.35 * ruff - 0.60 * crypts - furrows
    light *= 1 - 0.75 * smooth(0.80, 1.0, t)
    light = np.clip(light, 0.03, 1.5)[..., None]
    mix = smooth(collar - 0.10, collar + 0.22, t)[..., None]
    rgb = (np.array(inner) * (1 - mix) + np.array(outer) * mix) * light
    rgb = rgb * (1 - 0.55 * crypts[..., None]) + np.array(dark) * 0.55 * crypts[..., None]
    rgb *= smooth(-0.01, 0.03, t)[..., None]

    around = np.zeros(3)
    if sclera:
        veins = smooth(0.90, 1.0, 1 - np.abs(2 * noise(rng, 22, 9, theta, (rho - 1) / 1.2) - 1))
        around = np.array([232, 224, 218]) * (0.92 - 0.30 * np.clip(rho - 1, 0, 1))[..., None]
        around = around * (1 - 0.07 * veins[..., None] * np.array([0.3, 1, 1]))
        lid = smooth(0.0, 0.05, yy - (0.03 + 0.55 * (xx - center[0]) ** 2))[..., None]
        around, rgb = around * lid + np.array([96, 66, 54]) * (1 - lid), rgb * lid + np.array([96, 66, 54]) * (1 - lid)
    limb = smooth(0.985, 1.02 if sclera else 1.0, rho)[..., None]
    img = rgb * (1 - limb) + around * limb
    # Reflet de flash dans la pupille, cas courant qui piège les détecteurs naïfs.
    flash = smooth(0.045, 0.03, np.hypot(dx / radius + 0.09, dy / radius + 0.10))[..., None]
    img = img * (1 - flash) + 250 * flash
    img += rng.normal(0, 2.2, img.shape)
    Image.fromarray(np.clip(img, 0, 255).astype("uint8")).save(OUT / f"{name}.jpg", quality=88)


OUT.mkdir(parents=True, exist_ok=True)
iris("ambre", 7, inner=(214, 120, 40), outer=(196, 146, 66), dark=(60, 26, 8))
iris("azur", 21, inner=(206, 176, 120), outer=(112, 150, 182), dark=(18, 40, 66), center=(0.55, 0.47), radius=0.36, pupil=0.31, sclera=True)
iris("emeraude", 42, inner=(202, 138, 58), outer=(122, 150, 104), dark=(22, 46, 30), center=(0.46, 0.53), radius=0.39, pupil=0.22, sclera=True)
