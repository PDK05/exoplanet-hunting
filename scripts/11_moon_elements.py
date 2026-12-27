"""Bước 11: quỹ đạo các vệ tinh lớn cho tab "Hệ Mặt Trời" (đứng trên hành tinh khác nhìn trời).

Lấy vị trí vệ tinh so với hành tinh mẹ từ JPL Horizons (2024–2034), rồi khớp một elip tiến động đều trong mặt phẳng
xích đạo của hành tinh: a, e, i, kinh độ trung bình L0 + n·t, cận điểm w0 + dw·t, nút lên O0 + dO·t (t: ngày TDB kể từ J2000).
Nhờ vậy trình duyệt tự tính được vị trí mà không phải gọi mạng. Sai số khớp ghi ở cột err_deg (độ, nhìn từ tâm hành tinh).

Cách chạy:  .venv/Scripts/python scripts/11_moon_elements.py      → web/data/moons.json
"""

import json
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import requests
from scipy.optimize import least_squares

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "data" / "moons.json"
CACHE = ROOT / "data" / "web_cache" / "horizons"
START, STOP, STEPS = "2024-01-01", "2034-01-01", 500

# hành tinh: mã Horizons của tâm, cực Bắc IAU (RA, Dec J2000), J2, bán kính xích đạo km
PLANETS = {
    "mars": (499, 317.681, 52.887, 0.00196, 3396.2),
    "jupiter": (599, 268.057, 64.495, 0.01474, 71492.0),
    "saturn": (699, 40.589, 83.537, 0.01629, 60268.0),
    "uranus": (799, 257.311, -15.175, 0.00334, 25559.0),
    "neptune": (899, 299.36, 43.46, 0.00341, 24764.0),
}
# vệ tinh: mẹ, mã, tên, chu kỳ (ngày), a (km), e, i (°), bán kính km, độ sáng V(1,0)
MOONS = [
    ("mars", 401, "Phobos", 0.31891023, 9376, 0.0151, 1.1, 11.1, 11.8),
    ("mars", 402, "Deimos", 1.2624407, 23458, 0.0002, 1.8, 6.2, 12.89),
    ("jupiter", 501, "Io", 1.769137786, 421800, 0.0041, 0.04, 1821.5, -1.68),
    ("jupiter", 502, "Europa", 3.551181, 671100, 0.0094, 0.47, 1560.8, -1.41),
    ("jupiter", 503, "Ganymede", 7.15455296, 1070400, 0.0013, 0.2, 2631.2, -2.09),
    ("jupiter", 504, "Callisto", 16.6890184, 1882700, 0.0074, 0.2, 2410.3, -1.05),
    ("saturn", 602, "Enceladus", 1.370218, 238040, 0.0047, 0.01, 252.1, 2.1),
    ("saturn", 603, "Tethys", 1.887802, 294670, 0.0001, 1.1, 531.0, 0.6),
    ("saturn", 604, "Dione", 2.736915, 377420, 0.0022, 0.02, 561.4, 0.8),
    ("saturn", 605, "Rhea", 4.517503, 527070, 0.0010, 0.35, 763.5, 0.1),
    ("saturn", 606, "Titan", 15.945421, 1221870, 0.0288, 0.35, 2574.7, -1.28),
    ("uranus", 705, "Miranda", 1.413479, 129900, 0.0013, 4.3, 235.8, 3.6),
    ("uranus", 701, "Ariel", 2.520379, 190900, 0.0012, 0.05, 578.9, 1.45),
    ("uranus", 702, "Umbriel", 4.144177, 266000, 0.0039, 0.13, 584.7, 2.1),
    ("uranus", 703, "Titania", 8.705869, 436300, 0.0011, 0.08, 788.9, 1.02),
    ("uranus", 704, "Oberon", 13.463237, 583500, 0.0014, 0.07, 761.4, 1.23),
    ("neptune", 801, "Triton", 5.876854, 354760, 0.0001, 157.0, 1353.4, -1.24),
]


def horizons(moon, center):
    """→ (t ngày TDB từ J2000, vị trí km trong hệ xích đạo J2000)"""
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / f"{moon}_{center}.txt"
    if not f.exists():
        r = requests.get("https://ssd.jpl.nasa.gov/api/horizons.api", timeout=60, params={
            "format": "text", "COMMAND": f"'{moon}'", "OBJ_DATA": "NO", "EPHEM_TYPE": "VECTORS", "CENTER": f"'500@{center}'",
            "START_TIME": f"'{START}'", "STOP_TIME": f"'{STOP}'", "STEP_SIZE": f"'{STEPS}'", "VEC_TABLE": "1",
            "REF_PLANE": "FRAME", "OUT_UNITS": "KM-S", "CSV_FORMAT": "YES"})
        r.raise_for_status()
        if "$$SOE" not in r.text:
            raise SystemExit(f"Horizons lỗi cho {moon}: {r.text[:400]}")
        f.write_text(r.text, encoding="utf-8")
    body = re.search(r"\$\$SOE\n(.*?)\$\$EOE", f.read_text(encoding="utf-8"), re.S).group(1)
    rows = [ln.split(",") for ln in body.strip().splitlines()]
    return np.array([float(r[0]) for r in rows]) - 2451545.0, np.array([[float(x) for x in r[2:5]] for r in rows])


def to_equator(v, ra, dec):
    """J2000 → hệ xích đạo hành tinh (x: nút lên trên xích đạo Trái Đất, z: cực Bắc)"""
    a, d = np.radians(ra), np.radians(dec)
    x = np.array([-np.sin(a), np.cos(a), 0])
    z = np.array([np.cos(d) * np.cos(a), np.cos(d) * np.sin(a), np.sin(d)])
    return v @ np.array([x, np.cross(z, x), z]).T


def model(p, t):
    a, L0, n, e, w0, dw, i, O0, dO = p
    L, w, O = L0 + n * t, w0 + dw * t, O0 + dO * t
    m = L - w
    E = m + e * np.sin(m)
    for _ in range(5):
        E = m + e * np.sin(E)
    x, y = a * (np.cos(E) - e), a * np.sqrt(max(1 - e * e, 1e-6)) * np.sin(E)
    u = w - O
    X, Y = x * np.cos(u) - y * np.sin(u), x * np.sin(u) + y * np.cos(u)
    return np.stack([X * np.cos(O) - Y * np.cos(i) * np.sin(O), X * np.sin(O) + Y * np.cos(i) * np.cos(O), Y * np.sin(i)], 1)


def fit(t, v, period, a, e, inc, j2, radius):
    n, i = 2 * np.pi / period, np.radians(inc)
    rate = 1.5 * n * j2 * (radius / a) ** 2
    best = None
    h = np.cross(v[0], v[1] if abs(np.dot(v[0], v[1])) < 0.99 * a * a else v[2])
    retro = -1 if inc > 90 else 1
    for O0 in np.arange(4) * np.pi / 2:
        for w0 in np.arange(4) * np.pi / 2:
            # chỉnh L0 theo điểm đầu, rồi nới dần khoảng thời gian để không nhảy vòng
            c, s = np.cos(O0 - rate * retro * t[0]), np.sin(O0 - rate * retro * t[0])
            lat_arg = np.arctan2((-v[0, 0] * s + v[0, 1] * c) * np.cos(i) + v[0, 2] * np.sin(i), v[0, 0] * c + v[0, 1] * s)
            p = np.array([a, lat_arg + O0 - rate * retro * t[0] - n * t[0], n, e, w0, rate, i, O0, -rate * retro])
            scale = np.array([a, 1, 1e-4, 0.1, 1, 1e-4, 1, 1, 1e-4])
            for k in (20, 80, len(t)):
                r = least_squares(lambda q: ((model(q, t[:k]) - v[:k]) / a).ravel(), p, x_scale=scale, max_nfev=60)
                p = r.x
            if best is None or r.cost < best.cost:
                best = r
            if np.degrees(np.sqrt(2 * best.cost / len(t))) < 0.05:
                return best
    return best


def fit_moon(row):
    planet, code, name, period, a, e, inc, rad, h0 = row
    center, ra, dec, j2, radius = PLANETS[planet]
    t, v = horizons(code, center)
    v = to_equator(v, ra, dec)
    if planet == "uranus":
        inc = 180 - inc                        # cực Bắc IAU của Sao Thiên Vương ngược chiều quay của hệ vệ tinh
    p = fit(t, v, period, a, e, inc, j2, radius).x
    q = model(p, t)
    cos = np.sum(q * v, 1) / np.linalg.norm(q, axis=1) / np.linalg.norm(v, axis=1)
    err = float(np.degrees(np.arccos(np.clip(cos, -1, 1))).max())
    two_pi = 2 * np.pi
    return {"planet": planet, "name": name, "r": rad, "h": h0, "a": round(p[0], 1), "L0": p[1] % two_pi, "n": p[2], "e": p[3],
            "w0": p[4] % two_pi, "dw": p[5], "i": p[6], "O0": p[7] % two_pi, "dO": p[8], "err_deg": round(err, 3)}


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    for row in MOONS:                          # tải lần lượt (Horizons không cho gọi song song), có bộ nhớ đệm
        horizons(row[1], PLANETS[row[0]][0])
    out = {"epoch": "J2000 TDB", "source": "JPL Horizons", "span": [START, STOP], "moons": []}
    with ProcessPoolExecutor(6) as ex:
        for m in ex.map(fit_moon, MOONS):
            print(f"{m['name']:10s} a = {m['a']:10.0f} km  e = {m['e']:.4f}  i = {np.degrees(m['i']):7.2f}°  sai số lớn nhất {m['err_deg']:.3f}°", flush=True)
            out["moons"].append(m)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print("→", OUT)


if __name__ == "__main__":
    main()
