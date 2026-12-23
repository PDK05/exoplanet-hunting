"""Bước 8: dựng dữ liệu cho web "Bản đồ loại trừ" (thư mục web/): mọi thiên thể đã khảo sát mà KHÔNG đạt tiêu chí
"hành tinh đá trong vùng có thể sống quanh sao song sinh Mặt Trời", cộng lớp "hoài nghi" SETI.

Các bước bên trong:
    1. Tải (hoặc đọc từ bộ nhớ đệm data/web_cache/) các nguồn:
       - NASA Exoplanet Archive: pscomppars (hành tinh đã xác nhận), q1_q17_dr25_koi (Kepler KOI), toi (TESS TOI)
       - Gaia DR4: gaia_exoplanet_candidates + nss_masses + vari_planetary_transit; Gaia DR3: binary_masses (đồng hành
         < 0,08 M☉) + vari_planetary_transit
       - Gaia DR3 + DR4: mọi sao không đơn (nss_two_body_orbit, nss_acceleration_astro, nss_multiple_orbits), ~9 triệu sao
       - Breakthrough Listen (Price et al. 2020): bảng mục tiêu trong mã nguồn arXiv 1906.07750
       - d3-celestial: sao sáng, tên sao, đường và tên chòm sao, Ngân Hà
       - Hành tinh bị bác: outputs/disputed/*_system.json (bước 7)
    2. Lọc từng thiên thể theo tiêu chí (giống bộ lọc đã dùng trong docs): sao song sinh Mặt Trời (Teff 5778 ± 100 K,
       M 0,95–1,05 M☉, R 0,9–1,1 R☉, [Fe/H] ±0,1, logg 4,34–4,54, tuổi 3–7 tỷ năm), hành tinh đá (R ≤ 1,5 R⊕ hoặc
       M ≤ 5 M⊕), vùng có thể sống bảo thủ (Kopparapu 2013). Ghi lý do không đạt cho từng thiên thể.
    3. Ghi web/data/*.json (thiên thể có tên, đủ thông tin) và web/data/nss/ (sao không đơn: lưới mật độ 0,5° +
       các ô 5° × 5° dạng nhị phân, chỉ tải khi phóng to).

Cách chạy (cần mạng ở lần đầu; tải sao không đơn mất khoảng 30–60 phút):
    .venv/Scripts/python scripts/08_sky_web.py            # dựng toàn bộ
    .venv/Scripts/python scripts/08_sky_web.py --no-nss   # bỏ qua 9 triệu sao không đơn
Xem web: .venv/Scripts/python -m http.server -d web 8000  rồi mở http://localhost:8000
"""

import argparse
import gzip
import io
import json
import math
import tarfile
import time
from pathlib import Path

import numpy as np
import pandas as pd
import requests

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "data" / "web_cache"
OUT = ROOT / "web" / "data"
NASA_TAP = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync"
GAIA_SYNC = "https://gea.esac.esa.int/tap-server/tap/sync"
GAIA_ASYNC = "https://gea.esac.esa.int/tap-server/tap/async"
D3C = "https://cdn.jsdelivr.net/gh/ofrohn/d3-celestial@master/data/"
ME_PER_MSUN = 332946.0
EARTH_RJ = 317.83

SUNLIKE = dict(teff=(5678, 5878), mass=(0.95, 1.05), rad=(0.9, 1.1), met=(-0.1, 0.1), logg=(4.34, 4.54), age=(3, 7))
HZ_IN = (1.0385, 1.2456e-4, 1.4612e-8, -7.6345e-12, -1.7511e-15)
HZ_OUT = (0.3507, 5.9578e-5, 1.6707e-9, -3.0058e-12, -5.1925e-16)


# ---------------------------------------------------------------- tải dữ liệu
def cached(name, fetch):
    path = CACHE / name
    if not path.exists():
        print(f"  tải {name} ...", flush=True)
        data = fetch()
        path.write_bytes(data if isinstance(data, bytes) else data.encode("utf-8"))
    return path


def nasa(query):
    return lambda: requests.get(NASA_TAP, params={"query": query, "format": "csv"}, timeout=600).text


def gaia(query):
    return lambda: requests.post(GAIA_SYNC, data={"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "QUERY": query},
                                 timeout=900).text


def url(u):
    return lambda: requests.get(u, timeout=300).content


def gaia_async(query):
    """Truy vấn async. Người dùng ẩn danh bị giới hạn ~60 s mỗi truy vấn và mặc định chỉ trả 50.000 dòng
    (phải đặt MAXREC, nếu không kết quả bị cắt mà không báo lỗi)."""
    r = requests.post(GAIA_ASYNC, data={"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "PHASE": "RUN", "QUERY": query,
                                        "MAXREC": 3000000}, allow_redirects=False, timeout=120)
    job = r.headers.get("Location") or r.url
    for _ in range(720):
        phase = requests.get(job + "/phase", timeout=60).text.strip()
        if phase == "COMPLETED":
            return pd.read_csv(io.StringIO(requests.get(job + "/results/result", timeout=1800).text))
        if phase in ("ERROR", "ABORTED"):
            raise RuntimeError(f"Gaia từ chối truy vấn: {query}")
        time.sleep(5)
    raise TimeoutError(query)


# (tên tệp, bảng, số phần chia theo xích kinh để mỗi truy vấn < 60 s, nhãn)
NSS_JOBS = [("dr3_two_body", "gaiadr3.nss_two_body_orbit", 12, "DR3 quỹ đạo sao đôi"),
            ("dr3_accel", "gaiadr3.nss_acceleration_astro", 12, "DR3 gia tốc (vật thể ẩn kéo)"),
            ("dr4_two_body", "gaiadr4.nss_two_body_orbit", 90, "DR4 quỹ đạo sao đôi"),
            ("dr4_accel", "gaiadr4.nss_acceleration_astro", 60, "DR4 gia tốc (vật thể ẩn kéo)"),
            ("dr4_multiple", "gaiadr4.nss_multiple_orbits", 1, "DR4 hệ nhiều thiên thể")]


def fetch_nss():
    from concurrent.futures import ThreadPoolExecutor
    (CACHE / "nss").mkdir(parents=True, exist_ok=True)

    from astropy_healpix import HEALPix
    hp12 = HEALPix(nside=2**12, order="nested")
    SID_MAX = 6917528997577384320  # source_id lớn nhất có thể (12·4¹² ô HEALPix mức 12 × 2³⁵)

    def run(q, label):
        for attempt in range(5):
            try:
                return gaia_async(q)
            except Exception as exc:  # mạng chập chờn hoặc Gaia quá tải: chờ rồi thử lại
                print(f"  {label} lỗi {exc.__class__.__name__}, thử lại", flush=True); time.sleep(30 * (attempt + 1))
        raise SystemExit(f"Không tải được {label}")

    def chunk(job):
        name, table, nchunk, k = job
        lo, hi = 360 * k / nchunk, 360 * (k + 1) / nchunk
        q = f"SELECT source_id, ra, dec FROM {table} WHERE ra IS NOT NULL" + (f" AND ra >= {lo} AND ra < {hi}" if nchunk > 1 else "")
        return run(q, f"{name} [{k + 1}/{nchunk}]")

    def null_chunk(job):
        # lời giải chỉ có quang phổ (SB1, SB2…) để trống ra/dec: lấy source_id rồi suy vị trí từ ô HEALPix mức 12 mã hóa trong đó
        name, table, k, n = job
        a, b = SID_MAX * k // n, SID_MAX * (k + 1) // n
        return run(f"SELECT source_id FROM {table} WHERE ra IS NULL AND source_id >= {a} AND source_id < {b}", f"{name} (không tọa độ) [{k + 1}/{n}]")

    for name, table, nchunk, _ in NSS_JOBS:
        path = CACHE / "nss" / f"{name}.csv.gz"
        if path.exists():
            continue
        t0 = time.time()
        with ThreadPoolExecutor(2) as pool:  # 2 truy vấn song song (nhiều hơn thì Gaia trả lỗi)
            parts = list(pool.map(chunk, [(name, table, nchunk, k) for k in range(nchunk)]))
            nulls = pd.concat(list(pool.map(null_chunk, [(name, table, k, 16) for k in range(16)])))
        df = pd.concat(parts); df["approx"] = 0
        if len(nulls):
            lon, lat = hp12.healpix_to_lonlat(nulls.source_id.to_numpy(np.int64) >> 35)
            nulls = nulls.assign(ra=lon.deg, dec=lat.deg, approx=1)
            df = pd.concat([df, nulls])
        df = df.drop_duplicates("source_id")
        expect = pd.read_csv(io.StringIO(gaia(f"SELECT COUNT(DISTINCT source_id) AS n FROM {table}")())).n.iloc[0]
        print(f"  {name}: {len(df):,} sao (Gaia đếm {expect:,}; {int(df.approx.sum()):,} vị trí suy từ source_id), {time.time() - t0:.0f}s", flush=True)
        if len(df) < 0.999 * expect:
            raise SystemExit(f"{name}: thiếu dữ liệu ({len(df):,} / {expect:,}), không ghi tệp")
        df.to_csv(path, index=False)


# Sao có thể biến quang (Gaia): DR3 từng sao (vari_summary + phân loại), DR4 chỉ mật độ (403 triệu sao, quá lớn cho web)
VARI_CLASSES = {  # mã DR3 best_class_name → (số, tên tiếng Việt)
    "ECL": (1, "sao đôi che nhau"), "ELL": (2, "sao đôi hình elip"), "RS": (3, "RS CVn (sao hoạt động từ trường)"),
    "SOLAR_LIKE": (4, "biến quang kiểu Mặt Trời (vết sao, tự quay)"), "LPV": (5, "biến quang chu kỳ dài"), "RR": (6, "RR Lyrae"),
    "CEP": (7, "Cepheid"), "DSCT|GDOR|SXPHE": (8, "dao động δ Scuti / γ Dor"), "YSO": (9, "sao trẻ (tiền dãy chính)"),
    "S": (10, "biến quang thời gian ngắn"), "WD": (11, "sao lùn trắng biến quang"), "CV": (12, "sao biến quang tai biến"),
    "BE|GCAS|SDOR|WR": (13, "sao nóng phát xạ (Be, γ Cas…)"), "SPB": (14, "dao động SPB"), "BCEP": (15, "dao động β Cep"),
    "RCB": (16, "R CrB"), "SDB": (17, "sao lùn xanh dưới"), "AGN": (18, "nhân thiên hà hoạt động (không phải sao)"),
    "MICROLENSING": (19, "vi thấu kính hấp dẫn"), "EP": (20, "transit hành tinh"),
}
SID_MAX = 6917528997577384320  # source_id lớn nhất có thể (12·4¹² ô HEALPix mức 12 × 2³⁵)


def fetch_vari():
    from concurrent.futures import ThreadPoolExecutor
    (CACHE / "vari").mkdir(parents=True, exist_ok=True)

    def run(q, label):
        for attempt in range(5):
            try:
                return gaia_async(q)
            except Exception as exc:
                print(f"  {label} lỗi {exc.__class__.__name__}, thử lại", flush=True); time.sleep(30 * (attempt + 1))
        raise SystemExit(f"Không tải được {label}")

    jobs = [  # (tệp, câu truy vấn có {a} {b} = dải source_id, số phần, bảng để đếm kiểm tra)
        ("dr3_vari.csv.gz", "SELECT s.source_id, c.best_class_name FROM gaiadr3.vari_summary AS s LEFT JOIN gaiadr3.vari_classifier_result AS c "
                            "ON c.source_id = s.source_id WHERE s.source_id >= {a} AND s.source_id < {b}", 240, "gaiadr3.vari_summary"),
        # DR4: KHÔNG dùng vari_summary (đó là mọi sao được phân tích chuỗi thời gian, ~403 triệu, không phải sao biến quang);
        # dùng cờ chính thức phot_variable_flag = VARIABLE hoặc POSSIBLE trong gaia_source, đếm sẵn theo ô HEALPix mức 7
        ("dr4_varflag_hpx7.csv.gz", "SELECT GAIA_HEALPIX_INDEX(7, source_id) AS hpx, phot_variable_flag AS f, COUNT(*) AS n "
                                    "FROM gaiadr4.gaia_source WHERE source_id >= {a} AND source_id < {b} "
                                    "AND phot_variable_flag IN ('VARIABLE','POSSIBLE') GROUP BY hpx, f", 400, None),
    ]
    for name, tpl, n, table in jobs:
        path = CACHE / "vari" / name
        if path.exists():
            continue
        t0 = time.time()
        qs = [(tpl.format(a=SID_MAX * k // n, b=SID_MAX * (k + 1) // n), f"{name} [{k + 1}/{n}]") for k in range(n)]
        with ThreadPoolExecutor(2) as pool:
            parts = list(pool.map(lambda x: run(*x), qs))
        df = pd.concat(parts)
        got = df.n.sum() if "n" in df else df.source_id.nunique()
        if "hpx" in df:
            df = df.groupby(["hpx", "f"], as_index=False).n.sum()  # ô bị cắt giữa hai phần: cộng lại
        if table:  # bảng nhỏ đếm được cả bảng để kiểm tra; bảng 2,5 tỷ dòng thì dựa vào việc mọi phần đều chạy xong
            expect = pd.read_csv(io.StringIO(gaia(f"SELECT COUNT(*) AS n FROM {table}")())).n.iloc[0]
            print(f"  {name}: {got:,} sao (Gaia đếm {expect:,}), {time.time() - t0:.0f}s", flush=True)
            if got < 0.999 * expect:
                raise SystemExit(f"{name}: thiếu dữ liệu ({got:,} / {expect:,}), không ghi tệp")
        else:
            print(f"  {name}: {got:,} sao (đủ {n}/{n} phần), {time.time() - t0:.0f}s", flush=True)
        df.to_csv(path, index=False)
    # cờ biến quang cho các sao trong 50 pc (lọc danh sách "chưa được theo dõi")
    path = CACHE / "vari" / "varflags_50pc.csv"
    if not path.exists():
        a = gaia_async("SELECT g.source_id, g.phot_variable_flag AS flag FROM gaiadr3.gaia_source AS g "
                       "WHERE g.parallax > 20 AND g.phot_variable_flag = 'VARIABLE'")
        # DR4: nối cả bảng 403 triệu dòng thì quá 60 s; hỏi theo danh sách source_id của các sao 50 pc (DR3, đa số trùng DR4)
        # (async từ chối danh sách dài; sync chạy được ~500 mã mỗi truy vấn trong < 60 s)
        ids = pd.read_csv(CACHE / "gaia_dr3_50pc.csv", usecols=["source_id"]).source_id.astype(np.int64).tolist()

        def by_ids(k):  # cờ + lớp + biên độ (trimmed range G) của DR4 cho từng sao 50 pc
            q = ("SELECT g.source_id, g.phot_variable_flag AS flag, g.phot_variable_best_class AS best_class, "
                 "v.trimmed_range_mag_g_fov AS amp FROM gaiadr4.gaia_source AS g LEFT JOIN gaiadr4.vari_summary AS v "
                 "ON v.source_id = g.source_id WHERE g.source_id IN (" + ",".join(map(str, ids[k:k + 500])) + ")")
            for attempt in range(4):
                try:
                    return pd.read_csv(io.StringIO(gaia(q)()))
                except Exception:
                    time.sleep(20 * (attempt + 1))
            raise SystemExit(f"Không tải được cờ biến quang DR4 (nhóm {k})")
        with ThreadPoolExecutor(3) as pool:
            b = pd.concat(list(pool.map(by_ids, range(0, len(ids), 500))))
        a["release"] = "DR3"; b["release"] = "DR4"
        pd.concat([a, b]).to_csv(path, index=False)
        print(f"  cờ biến quang 50 pc: DR3 VARIABLE {len(a):,}; DR4 {b.flag.value_counts().to_dict()}", flush=True)


# Sao biến quang ĐÃ XÁC NHẬN: AAVSO VSX (V = 0: đã xác nhận) và GCVS (sao biến quang kinh điển có tên), qua bản sao VizieR ở CfA
VIZ_CFA = "https://vizier.cfa.harvard.edu/viz-bin/asu-tsv"
VSX_GROUPS = [  # (mã, tên tiếng Việt, tiền tố kiểu VSX/GCVS)
    (1, "sao đôi che nhau", ("EA", "EB", "EW", "E", "EP")), (2, "sao đôi elip / phản xạ", ("ELL", "R")),
    (3, "RR Lyrae", ("RR",)), (4, "Cepheid", ("DCEP", "CEP", "CW", "ACEP", "BLBOO")),
    (5, "biến quang chu kỳ dài (Mira, bán đều)", ("M", "SR", "L", "LB", "LC", "LPV", "SRA", "SRB", "SRC", "SRD")),
    (6, "quay có vết sao / hoạt động từ trường", ("BY", "RS", "ROT", "SXARI", "ACV", "FKCOM")),
    (7, "dao động δ Scuti / γ Dor", ("DSCT", "GDOR", "SXPHE", "HADS")), (8, "sao lóe", ("UV", "FLARE")),
    (9, "sao trẻ (T Tauri, tiền dãy chính)", ("INS", "IN", "TTS", "CTTS", "WTTS", "YSO", "FU", "UXOR")),
    (10, "sao tai biến / nova", ("CV", "N", "NA", "NB", "NL", "UG", "ZAND", "AM", "DQ")),
    (11, "sao nóng biến quang (Be, β Cep, SPB…)", ("BE", "GCAS", "BCEP", "SPB", "LBV", "SDOR", "WR")),
    (12, "khác", ())]


def vsx_group(t):
    t = str(t or "").upper().replace(":", "").split("|")[0].split("+")[0].strip()
    for code, _, prefixes in VSX_GROUPS:
        if any(t == p or t.startswith(p) for p in prefixes):
            return code
    return 12 if t else 0


def fetch_known_vari():
    from concurrent.futures import ThreadPoolExecutor
    (CACHE / "vari").mkdir(parents=True, exist_ok=True)
    path = CACHE / "vari" / "vsx.csv.gz"
    if not path.exists():
        def chunk(k):
            q = f"{VIZ_CFA}?-source=B/vsx/vsx&-out=OID,Name,V,RAJ2000,DEJ2000,Type,max,min,Period&-out.max=unlimited&RAJ2000={2*k}..{2*k+2}"
            for attempt in range(5):
                try:
                    lines = [ln for ln in requests.get(q, timeout=600).text.splitlines() if ln and not ln.startswith("#")]
                    rows = [ln.split("\t") for ln in lines[3:]]
                    return pd.DataFrame(rows, columns=lines[0].split("\t")[:len(rows[0])] if rows else None)
                except Exception as exc:
                    print(f"  VSX dải {2*k}° lỗi {exc.__class__.__name__}, thử lại", flush=True); time.sleep(20 * (attempt + 1))
            raise SystemExit(f"Không tải được VSX dải {2*k}°")
        t0 = time.time()
        with ThreadPoolExecutor(3) as pool:
            df = pd.concat([d for d in pool.map(chunk, range(180)) if d is not None and len(d)])
        df = df.apply(lambda s: s.str.strip())
        df = df[df.RAJ2000 != str(360)].drop_duplicates("OID")  # dải biên 2k..2k+2 có thể lặp ở mép
        print(f"  VSX: {len(df):,} sao ({(df.V == '0').sum():,} đã xác nhận), {time.time() - t0:.0f}s", flush=True)
        df.to_csv(path, index=False)
    gpath = CACHE / "vari" / "gcvs.tsv"
    if not gpath.exists():
        gpath.write_bytes(requests.get(f"{VIZ_CFA}?-source=B/gcvs/gcvs_cat&-out=GCVS,RAJ2000,DEJ2000,VarType,magMax,Min1,Period"
                                       f"&-out.max=unlimited", timeout=600).content)


def fetch_all(with_nss):
    CACHE.mkdir(parents=True, exist_ok=True)
    p = {}
    p["ps"] = cached("ps.csv", nasa(
        "select pl_name,hostname,sy_snum,sy_pnum,discoverymethod,disc_year,disc_facility,pl_orbper,pl_orbsmax,pl_rade,pl_bmasse,"
        "pl_bmassprov,pl_orbeccen,pl_insol,pl_eqt,st_spectype,st_teff,st_rad,st_mass,st_met,st_logg,st_age,st_lum,sy_dist,"
        "sy_vmag,ra,dec from pscomppars"))
    p["spectra"] = cached("spectra.csv", nasa("select pl_name,spec_type,facility,instrument from spectra"))
    p["koi"] = cached("koi.csv", nasa(
        "select kepoi_name,kepid,kepler_name,ra,dec,koi_disposition,koi_pdisposition,koi_score,koi_period,koi_prad,koi_insol,"
        "koi_teq,koi_steff,koi_slogg,koi_srad,koi_smet,koi_kepmag from q1_q17_dr25_koi"))
    p["toi"] = cached("toi.csv", nasa(
        "select toi,tid,ra,dec,tfopwg_disp,pl_orbper,pl_rade,pl_insol,pl_eqt,st_teff,st_logg,st_rad,st_dist,st_tmag from toi"))
    p["dr4_mass"] = cached("dr4_mass.csv", gaia(
        "SELECT c.source_id, c.origin, c.solution_type, c.known_system, m.m1, m.m2, m.m2_lower, m.m2_upper, "
        "m.exoplanet_candidate_hrd_proba FROM gaiadr4.gaia_exoplanet_candidates AS c "
        "JOIN gaiadr4.nss_masses AS m ON c.source_id = m.source_id"))
    p["dr4_transit"] = cached("dr4_transit.csv", gaia(
        "SELECT c.source_id, t.transit_period, t.transit_depth, t.transit_duration, t.num_in_transit "
        "FROM gaiadr4.gaia_exoplanet_candidates AS c JOIN gaiadr4.vari_planetary_transit AS t ON c.source_id = t.source_id"))
    p["dr4_all"] = cached("dr4_all.csv", gaia(
        "SELECT c.source_id, c.origin, c.solution_type, c.known_system, c.comments, g.ra, g.dec, g.phot_g_mean_mag, g.parallax "
        "FROM gaiadr4.gaia_exoplanet_candidates AS c JOIN gaiadr4.gaia_source AS g ON c.source_id = g.source_id"))
    p["dr3_mass"] = cached("dr3_mass.csv", gaia(
        "SELECT b.source_id, g.ra, g.dec, g.phot_g_mean_mag, g.parallax, b.m1, b.m2, b.m2_lower, b.m2_upper, b.combination_method "
        "FROM gaiadr3.binary_masses AS b JOIN gaiadr3.gaia_source AS g ON b.source_id = g.source_id "
        "WHERE (b.m2 < 0.08 OR (b.m2 IS NULL AND b.m2_lower < 0.08))"))
    p["dr3_transit"] = cached("dr3_transit.csv", gaia(
        "SELECT t.source_id, g.ra, g.dec, g.phot_g_mean_mag, g.parallax, t.transit_period, t.transit_depth "
        "FROM gaiadr3.vari_planetary_transit AS t JOIN gaiadr3.gaia_source AS g ON t.source_id = g.source_id"))
    p["seti_tar"] = cached("price2020_src.tgz", url("https://arxiv.org/e-print/1906.07750"))
    for f in ["constellations.lines.json", "constellations.json", "stars.6.json", "starnames.json", "mw.json"]:
        p[f] = cached(f, url(D3C + f))
    # lớp "chưa được theo dõi": mọi sao Gaia DR3 trong 50 pc + danh sách mục tiêu của các chương trình săn hành tinh
    p["gaia50"] = cached("gaia_dr3_50pc.csv", lambda: gaia_async(
        "SELECT source_id, ra, dec, parallax, pmra, pmdec, phot_g_mean_mag, bp_rp, ruwe, non_single_star, teff_gspphot "
        "FROM gaiadr3.gaia_source WHERE parallax > 20 AND parallax_over_error > 10").to_csv(index=False))
    p["kepler_targets"] = cached("kepler_targets.csv", nasa("select kepid,ra,dec from keplerstellar"))
    p["k2_targets"] = cached("k2_targets.csv", nasa("select epic_number,ra,dec from k2targets"))
    viz = "https://vizier.cfa.harvard.edu/viz-bin/asu-tsv"  # bản sao VizieR ở CfA (trang chính CDS hay chặn truy cập tự động)
    p["harps"] = cached("harps_rvbank.tsv", url(f"{viz}?-source=J/A%2BA/636/A74/list&-out=Name,RAJ2000,DEJ2000,Nrv&-out.max=unlimited&-oc.form=d"))
    p["hires"] = cached("hires_butler2017.tsv", url(f"{viz}?-source=J/AJ/153/208/targets&-out=Name,_RA,_DE,Nrv&-out.max=unlimited"))
    p["lick"] = cached("lick_fischer2014.tsv", url(f"{viz}?-source=J/ApJS/210/5/table1&-out=Name,RAJ2000,DEJ2000,Time&-out.max=unlimited"))
    p["hip50"] = cached("gaia_dr3_50pc_hip.csv", lambda: gaia_async(
        "SELECT h.source_id, h.original_ext_source_id AS hip FROM gaiadr3.hipparcos2_best_neighbour AS h "
        "JOIN gaiadr3.gaia_source AS g ON h.source_id = g.source_id WHERE g.parallax > 20").to_csv(index=False))
    if with_nss:
        fetch_nss()
        fetch_vari()
        fetch_known_vari()
    return p


# ---------------------------------------------------------------- tiêu chí
def seff(teff, coef):
    t = np.clip(teff, 2600, 7200) - 5780
    return sum(c * t**i for i, c in enumerate(coef))


def in_hz(S, teff):
    return (S <= seff(teff, HZ_IN)) & (S >= seff(teff, HZ_OUT))


def between(x, lo_hi):
    return x.between(*lo_hi)


def r(x, nd=3):
    """Số → JSON gọn (NaN → None)."""
    if x is None or (isinstance(x, float) and math.isnan(x)):
        return None
    if isinstance(x, (np.floating, float)):
        return round(float(x), nd)
    if isinstance(x, (np.integer,)):
        return int(x)
    return x


def s(x):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else str(x)


# ---------------------------------------------------------------- dựng từng lớp
def build_nasa(p):
    ps = pd.read_csv(p["ps"])
    spec = set(pd.read_csv(p["spectra"]).pl_name)
    S = ps.pl_insol.fillna(10**ps.st_lum / ps.pl_orbsmax**2)
    ps["S"] = S
    ps["hz"] = in_hz(S, ps.st_teff)
    ps["rocky"] = (ps.pl_rade <= 1.5) | (ps.pl_rade.isna() & (ps.pl_bmasse <= 5))
    ps["sunlike"] = (between(ps.st_teff, SUNLIKE["teff"]) & between(ps.st_mass, SUNLIKE["mass"]) & between(ps.st_rad, SUNLIKE["rad"])
                     & between(ps.st_met, SUNLIKE["met"]) & between(ps.st_logg, SUNLIKE["logg"]) & between(ps.st_age, SUNLIKE["age"]))
    hosts = []
    for host, g in ps.groupby("hostname"):
        g = g.sort_values("pl_orbsmax")
        f = g.iloc[0]
        planets = []
        for q in g.itertuples():
            # liệt kê MỌI lý do không đạt (vùng sống, kích thước, sao mẹ, số sao trong hệ)
            reasons = []
            if not q.hz:
                reasons.append("ngoài vùng có thể sống" + (" (quá nóng)" if q.S > seff(q.st_teff, HZ_IN) else " (quá lạnh)" if pd.notna(q.S) else " (thiếu số liệu bức xạ)"))
            if not q.rocky:
                reasons.append(f"R = {q.pl_rade:.2f} R⊕ > 1,5 (không chắc là đá)" if pd.notna(q.pl_rade) else
                               f"M = {q.pl_bmasse:.1f} M⊕ > 5" if pd.notna(q.pl_bmasse) else "thiếu bán kính và khối lượng")
            if not q.sunlike:
                sw = star_why(q.st_teff, q.st_logg, q.st_rad, q.st_met)
                if pd.notna(q.st_mass) and not between(pd.Series([q.st_mass]), SUNLIKE["mass"]).iloc[0]: sw.append(f"M sao {q.st_mass:.2f} M☉")
                if pd.isna(q.st_age): sw.append("thiếu tuổi")
                elif not (SUNLIKE["age"][0] <= q.st_age <= SUNLIKE["age"][1]): sw.append(f"tuổi {q.st_age:.1f} tỷ năm")
                reasons.append("sao không phải song sinh Mặt Trời (" + ", ".join(sw or ["thiếu thông số"]) + ")")
            if q.sy_snum and q.sy_snum > 1:
                reasons.append(f"hệ có {q.sy_snum} sao")
            why = ("; ".join(reasons)[0].upper() + "; ".join(reasons)[1:]) if reasons else "ĐẠT tiêu chí"
            planets.append([q.pl_name, q.discoverymethod, r(q.disc_year), s(q.disc_facility), r(q.pl_orbper, 4), r(q.pl_orbsmax, 4),
                            r(q.pl_rade, 3), r(q.pl_bmasse, 3), s(q.pl_bmassprov), r(q.pl_orbeccen, 3), r(q.S, 3), r(q.pl_eqt, 0),
                            int(bool(q.hz)), int(bool(q.rocky)), int(q.pl_name in spec), why])
        cat = "rock_hz" if (g.hz & g.rocky).any() else "giant_hz" if g.hz.any() else "no_hz"
        hosts.append([host, r(f.ra, 5), r(f.dec, 5), cat, r(f.sy_dist, 2), s(f.st_spectype), r(f.st_teff, 0), r(f.st_rad, 3),
                      r(f.st_mass, 3), r(f.st_met, 2), r(f.st_logg, 2), r(f.st_age, 2), r(f.sy_vmag, 2), r(f.sy_snum), int(bool(f.sunlike)), planets])
    cols = ["name", "ra", "dec", "cat", "dist_pc", "sptype", "teff", "st_rad", "st_mass", "met", "logg", "age_gyr", "vmag", "n_stars", "sunlike", "planets"]
    pcols = ["name", "method", "year", "facility", "period_d", "a_au", "rade", "masse", "mass_kind", "ecc", "insol", "teq", "hz", "rocky", "spectrum", "why"]
    return {"cols": cols, "planet_cols": pcols, "rows": hosts}


def star_why(teff, logg, rad, met):
    out = []
    if pd.isna(teff) or not (SUNLIKE["teff"][0] <= teff <= SUNLIKE["teff"][1]): out.append(f"Teff {teff:.0f} K" if pd.notna(teff) else "thiếu Teff")
    if pd.notna(logg) and not (SUNLIKE["logg"][0] <= logg <= SUNLIKE["logg"][1]): out.append(f"logg {logg:.2f}")
    if pd.notna(rad) and not (SUNLIKE["rad"][0] <= rad <= SUNLIKE["rad"][1]): out.append(f"R sao {rad:.2f} R☉")
    if met is not None and pd.notna(met) and not (SUNLIKE["met"][0] <= met <= SUNLIKE["met"][1]): out.append(f"[Fe/H] {met:+.2f}")
    return out


def candidate_why(fp, prad, insol, teff, logg, rad, met=None):
    if fp:
        return "Dương tính giả (không phải hành tinh)"
    reasons = []
    if pd.isna(insol) or not in_hz(pd.Series([insol]), pd.Series([teff])).iloc[0]:
        reasons.append("ngoài vùng có thể sống" if pd.notna(insol) else "thiếu số liệu bức xạ")
    if pd.isna(prad) or prad > 1.5:
        reasons.append(f"R = {prad:.2f} R⊕ > 1,5" if pd.notna(prad) else "thiếu bán kính")
    sw = star_why(teff, logg, rad, met)
    if sw:
        reasons.append("sao không giống Mặt Trời (" + ", ".join(sw) + ")")
    if not reasons:
        return "ĐẠT tiêu chí"
    text = "; ".join(reasons)
    return text[0].upper() + text[1:]


def build_koi(p):
    k = pd.read_csv(p["koi"])
    rows = []
    for q in k.itertuples():
        fp = q.koi_pdisposition != "CANDIDATE"
        rows.append([q.kepoi_name, int(q.kepid), s(q.kepler_name), r(q.ra, 5), r(q.dec, 5), q.koi_disposition, int(fp), r(q.koi_score, 3),
                     r(q.koi_period, 5), r(q.koi_prad, 2), r(q.koi_insol, 3), r(q.koi_teq, 0), r(q.koi_steff, 0), r(q.koi_slogg, 3),
                     r(q.koi_srad, 3), r(q.koi_smet, 2), r(q.koi_kepmag, 2),
                     candidate_why(fp, q.koi_prad, q.koi_insol, q.koi_steff, q.koi_slogg, q.koi_srad, q.koi_smet)])
    return {"cols": ["name", "kepid", "kepler_name", "ra", "dec", "disposition", "fp", "score", "period_d", "rade", "insol", "teq",
                     "teff", "logg", "st_rad", "met", "kepmag", "why"], "rows": rows}


def build_toi(p):
    t = pd.read_csv(p["toi"])
    rows = []
    for q in t.itertuples():
        fp = q.tfopwg_disp in ("FP", "FA")
        rows.append([f"TOI-{q.toi}", int(q.tid), r(q.ra, 5), r(q.dec, 5), s(q.tfopwg_disp), int(fp), r(q.pl_orbper, 5), r(q.pl_rade, 2),
                     r(q.pl_insol, 3), r(q.pl_eqt, 0), r(q.st_teff, 0), r(q.st_logg, 3), r(q.st_rad, 3), r(q.st_dist, 1), r(q.st_tmag, 2),
                     candidate_why(fp, q.pl_rade, q.pl_insol, q.st_teff, q.st_logg, q.st_rad)])
    return {"cols": ["name", "tic", "ra", "dec", "disposition", "fp", "period_d", "rade", "insol", "teq", "teff", "logg", "st_rad",
                     "dist_pc", "tmag", "why"], "rows": rows}


def build_gaia(p):
    a = pd.read_csv(p["dr4_all"]).drop_duplicates("source_id")
    m = pd.read_csv(p["dr4_mass"]).sort_values("m2").drop_duplicates("source_id")
    t = pd.read_csv(p["dr4_transit"]).drop_duplicates("source_id")
    a = a.merge(m[["source_id", "m1", "m2", "m2_lower", "m2_upper", "exoplanet_candidate_hrd_proba"]], on="source_id", how="left")
    a = a.merge(t, on="source_id", how="left")
    rows = []
    for q in a.itertuples():
        mm = q.m2 if pd.notna(q.m2) else q.m2_lower
        kind = "khối lượng" if pd.notna(q.m2) else "khối lượng tối thiểu" if pd.notna(q.m2_lower) else None
        if pd.notna(mm):
            why = f"Đồng hành {mm * ME_PER_MSUN:,.0f} M⊕ ({mm * ME_PER_MSUN / EARTH_RJ:.1f} M_Jup): quá nặng, không phải hành tinh đá"
        elif pd.notna(q.transit_depth):
            why = f"Transit sâu {q.transit_depth:.1f} mmag: cỡ khí khổng lồ (Trái Đất quanh sao như Mặt Trời chỉ ~0,09 mmag)"
        else:
            why = "Ứng viên quỹ đạo khí khổng lồ / sao lùn nâu (Gaia không nhạy với hành tinh cỡ Trái Đất)"
        rows.append([str(q.source_id), r(q.ra, 5), r(q.dec, 5), s(q.origin), s(q.solution_type), s(q.known_system), s(q.comments),
                     r(q.phot_g_mean_mag, 2), r(q.parallax, 3), r(q.m1, 3), r(mm * ME_PER_MSUN if pd.notna(mm) else None, 1), kind,
                     r(q.m2_upper * ME_PER_MSUN if pd.notna(q.m2_upper) else None, 1), r(q.exoplanet_candidate_hrd_proba, 3),
                     r(q.transit_period, 5), r(q.transit_depth, 2), why])
    dr4 = {"cols": ["source_id", "ra", "dec", "origin", "solution_type", "known_system", "comments", "gmag", "parallax_mas", "m1_msun",
                    "m2_mearth", "m2_kind", "m2_upper_mearth", "exo_proba", "transit_period_d", "transit_depth_mmag", "why"], "rows": rows}
    known = set(a.source_id)
    b = pd.read_csv(p["dr3_mass"]); t3 = pd.read_csv(p["dr3_transit"])
    rows = []
    for q in b.itertuples():
        if q.source_id in known: continue
        mm = q.m2 if pd.notna(q.m2) else q.m2_lower
        rows.append([str(q.source_id), r(q.ra, 5), r(q.dec, 5), "binary_masses", r(q.phot_g_mean_mag, 2), r(q.parallax, 3), r(q.m1, 3),
                     r(mm * ME_PER_MSUN, 1), "khối lượng" if pd.notna(q.m2) else "khối lượng tối thiểu", None, None,
                     f"Đồng hành {mm * ME_PER_MSUN:,.0f} M⊕ ({mm * ME_PER_MSUN / EARTH_RJ:.1f} M_Jup): quá nặng"])
        known.add(q.source_id)
    for q in t3.itertuples():
        if q.source_id in known: continue
        rows.append([str(q.source_id), r(q.ra, 5), r(q.dec, 5), "vari_planetary_transit", r(q.phot_g_mean_mag, 2), r(q.parallax, 3), None,
                     None, None, r(q.transit_period, 5), r(q.transit_depth, 2),
                     f"Transit sâu {q.transit_depth:.1f} mmag: cỡ khí khổng lồ"])
        known.add(q.source_id)
    dr3 = {"cols": ["source_id", "ra", "dec", "table", "gmag", "parallax_mas", "m1_msun", "m2_mearth", "m2_kind", "transit_period_d",
                    "transit_depth_mmag", "why"], "rows": rows}
    return dr4, dr3, known


def build_seti(p):
    tar = tarfile.open(p["seti_tar"])
    bands = {"TABLE_l_band.out": "GBT L 1,1–1,9 GHz", "TABLE_s_band.out": "GBT S 1,8–2,8 GHz", "TABLE_parkes1050.out": "Parkes 2,6–3,45 GHz"}
    rows = {}
    for f, band in bands.items():
        for line in tar.extractfile(f).read().decode("utf-8").splitlines():
            q = [x.strip() for x in line.replace("\\\\", "").split("&")]
            if len(q) < 6 or not q[0].startswith("HIP"):
                continue
            hh, mm, ss = map(float, q[2].split(":")); sg = -1 if q[3].startswith("-") else 1
            dd, dm, ds = map(float, q[3].lstrip("+-").split(":"))
            d = rows.setdefault(q[0], {"ra": 15 * (hh + mm / 60 + ss / 3600), "dec": sg * (dd + dm / 60 + ds / 3600), "sp": q[4],
                                       "dist": float(q[5]) if q[5] else None, "bands": []})
            if band not in d["bands"]:
                d["bands"].append(band)
    out = []
    for hip, d in rows.items():
        # EIRP tối thiểu ∝ khoảng cách²: 2,1×10¹² W (GBT) hoặc 9,1×10¹² W (Parkes) ở 50 pc
        e0 = 9.1e12 if all(b.startswith("Parkes") for b in d["bands"]) else 2.1e12
        eirp = e0 * (d["dist"] / 50) ** 2 if d["dist"] else None
        out.append([hip, r(d["ra"], 5), r(d["dec"], 5), d["sp"], r(d["dist"], 1), d["bands"], r(eirp, -9) if eirp else None])
    return {"cols": ["name", "ra", "dec", "sptype", "dist_pc", "bands", "eirp_min_w"], "rows": out}


def build_refuted(nasa_rows):
    pos = {h[0]: (h[1], h[2]) for h in nasa_rows}
    extra = {"Alpha Centauri A": (219.9021, -60.8340), "Alpha Centauri B": (219.8961, -60.8375), "Fomalhaut": (344.4127, -29.6222)}
    out = []
    for f in sorted((ROOT / "outputs" / "disputed").glob("*_system.json")):
        sysj = json.loads(f.read_text(encoding="utf-8"))
        title = sysj.get("target", f.stem)
        host = sysj.get("star", {}).get("name") or title
        ra_dec = None
        for key in (host, title):
            if key in pos: ra_dec = pos[key]
        if ra_dec is None:
            ra_dec = extra.get(title)
        if ra_dec is None:
            for name, (ra, dec) in pos.items():
                if name.replace(" ", "").lower().startswith(title.replace(" ", "").replace("'s", "").lower()[:6]): ra_dec = (ra, dec); break
        for pl in sysj.get("planets", []):
            if pl.get("status") in ("refuted", "candidate") and ra_dec:
                out.append([pl["name"], ra_dec[0], ra_dec[1], pl["status"], title, r(pl.get("period_days"), 2), r(pl.get("a_au"), 3),
                            r(pl.get("mass_earth"), 2), r(pl.get("radius_earth"), 2), sysj.get("notes", [])])
    return {"cols": ["name", "ra", "dec", "status", "system", "period_d", "a_au", "masse", "rade", "notes"], "rows": out}


def read_vizier_tsv(path, ra_col, dec_col):
    lines = [ln for ln in Path(path).read_text(encoding="utf-8", errors="replace").splitlines() if ln and not ln.startswith("#")]
    head = lines[0].split("\t")
    rows = [ln.split("\t") for ln in lines[3:]]  # bỏ dòng tên cột, dòng đơn vị, dòng gạch
    df = pd.DataFrame(rows, columns=head[:len(rows[0])])
    df["ra"] = pd.to_numeric(df[ra_col], errors="coerce"); df["dec"] = pd.to_numeric(df[dec_col], errors="coerce")
    if df.ra.isna().all():  # VizieR đôi khi trả giờ–phút–giây dù đã xin độ thập phân
        from astropy.coordinates import SkyCoord
        import astropy.units as u
        ok = df[ra_col].str.strip().str.len() > 0
        c = SkyCoord(df.loc[ok, ra_col].str.strip().to_list(), df.loc[ok, dec_col].str.strip().to_list(), unit=(u.hourangle, u.deg))
        df.loc[ok, "ra"] = c.ra.deg; df.loc[ok, "dec"] = c.dec.deg
    return df.dropna(subset=["ra", "dec"])


def star_kind(bp_rp, abs_g):
    """Phân loại thô theo biểu đồ màu – cấp sao tuyệt đối (Gaia)."""
    if pd.isna(bp_rp) or pd.isna(abs_g):
        return "chưa rõ (thiếu màu)"
    if abs_g > 2.8 * bp_rp + 9:
        return "sao lùn trắng"
    if abs_g < 2.5 and bp_rp > 0.8:
        return "sao khổng lồ"
    if bp_rp < 0.5: return "sao A hoặc nóng hơn"
    if bp_rp < 0.75: return "sao F"
    if bp_rp < 1.0: return "sao G"
    if bp_rp < 1.8: return "sao K"
    return "sao lùn M"


def build_untracked(p, layers):
    """Sao Gaia DR3 trong 50 pc chưa có trong chương trình săn hành tinh nào (khớp tọa độ, có lùi chuyển động riêng về J2000)."""
    from astropy.coordinates import SkyCoord
    import astropy.units as u
    g = pd.read_csv(p["gaia50"])
    dt = 16.0  # Gaia DR3 ở kỷ nguyên 2016.0 → J2000
    ra00 = g.ra - g.pmra.fillna(0) * dt / 3.6e6 / np.cos(np.radians(g.dec))
    de00 = g.dec - g.pmdec.fillna(0) * dt / 3.6e6
    c16 = SkyCoord(g.ra.to_numpy() * u.deg, g.dec.to_numpy() * u.deg)
    c00 = SkyCoord(ra00.to_numpy() * u.deg, de00.to_numpy() * u.deg)
    tracked = {}

    def mark(label, ra, dec, tol=10):
        if len(ra) == 0:
            return
        cat = SkyCoord(np.asarray(ra, float) * u.deg, np.asarray(dec, float) * u.deg)
        hit = np.zeros(len(g), bool)
        for c in (c16, c00):
            _, d, _ = c.match_to_catalog_sky(cat)
            hit |= d.arcsec < tol
        for i in np.flatnonzero(hit):
            tracked.setdefault(i, []).append(label)

    col = lambda name, c: [r[layers[name]["cols"].index(c)] for r in layers[name]["rows"]]
    mark("NASA (hệ có hành tinh)", col("nasa", "ra"), col("nasa", "dec"))
    kt = pd.read_csv(p["kepler_targets"]).dropna(); mark("Kepler (theo dõi transit 4 năm)", kt.ra, kt.dec, 5)
    k2 = pd.read_csv(p["k2_targets"]).dropna(); mark("K2 (theo dõi transit ~80 ngày)", k2.ra, k2.dec, 5)
    toi = pd.read_csv(p["toi"]).dropna(subset=["ra"]); mark("TESS TOI", toi.ra, toi.dec)
    mark("Breakthrough Listen (SETI)", col("seti", "ra"), col("seti", "dec"), 30)
    h = read_vizier_tsv(p["harps"], "RAJ2000", "DEJ2000"); mark("HARPS (vận tốc xuyên tâm)", h.ra, h.dec)
    k = read_vizier_tsv(p["hires"], "_RA", "_DE"); mark("HIRES/Keck (vận tốc xuyên tâm)", k.ra, k.dec, 20)
    lk = read_vizier_tsv(p["lick"], "RAJ2000", "DEJ2000"); mark("Lick (vận tốc xuyên tâm, 25 năm)", lk.ra, lk.dec, 30)
    hip = dict(pd.read_csv(p["hip50"]).astype({"hip": str}).itertuples(index=False, name=None))
    known_gaia = set(int(r[0]) for r in layers["gaia_dr4"]["rows"]) | set(int(r[0]) for r in layers["gaia_dr3"]["rows"])
    nss_ids = set()
    for f in (CACHE / "nss").glob("*.csv.gz"):
        nss_ids |= set(pd.read_csv(f, usecols=["source_id"]).source_id)
    # cờ biến quang: DR3 VARIABLE; DR4 VARIABLE / POSSIBLE kèm biên độ. DR4 rất nhạy (bắt cả dao động cỡ Mặt Trời), nên chỉ
    # loại khỏi "giống Mặt Trời" khi DR3 VARIABLE hoặc DR4 VARIABLE với biên độ ≥ 0,01 mag (~1%, gấp ~10 lần Mặt Trời)
    vari_path = CACHE / "vari" / "varflags_50pc.csv"
    vflags = pd.read_csv(vari_path) if vari_path.exists() else pd.DataFrame(columns=["source_id", "flag", "release", "amp", "best_class"])
    dr3_var = set(vflags[vflags.release == "DR3"].source_id)
    dr4 = vflags[vflags.release == "DR4"].set_index("source_id")
    rows, stats = [], {}
    for i, q in enumerate(g.itertuples()):
        why_tracked = tracked.get(i, [])
        if q.non_single_star and q.non_single_star > 0 or q.source_id in nss_ids:
            why_tracked = why_tracked + ["Gaia: sao không đơn"]
        if q.source_id in known_gaia:
            why_tracked = why_tracked + ["Gaia: ứng viên đồng hành"]
        dist = 1000 / q.parallax
        abs_g = q.phot_g_mean_mag + 5 * math.log10(q.parallax / 100) if pd.notna(q.phot_g_mean_mag) else None
        kind = star_kind(q.bp_rp, abs_g)
        key = "đã theo dõi" if why_tracked else "chưa"
        stats.setdefault(kind, {"đã theo dõi": 0, "chưa": 0})[key] += 1
        if why_tracked:
            continue
        sunlike = int(pd.notna(q.bp_rp) and 0.78 <= q.bp_rp <= 0.90 and abs_g is not None and 4.2 <= abs_g <= 5.3 and (pd.isna(q.ruwe) or q.ruwe < 1.4))
        h_id = hip.get(q.source_id)
        # chất lượng: "tốt" = có màu, RUWE < 1,4 (đo đơn sao sạch), đủ sáng để đo vận tốc xuyên tâm (G < 12), không phải sao lùn trắng
        flaws = []
        if pd.isna(q.bp_rp): flaws.append("Gaia thiếu số đo màu (có thể là sao nền đo nhầm thị sai)")
        if pd.notna(q.ruwe) and q.ruwe >= 1.4: flaws.append(f"RUWE {q.ruwe:.1f} ≥ 1,4 (đo kém hoặc có đồng hành)")
        if kind == "sao lùn trắng": flaws.append("sao lùn trắng")
        if pd.isna(q.phot_g_mean_mag) or q.phot_g_mean_mag >= 12: flaws.append("quá mờ để đo vận tốc xuyên tâm (G ≥ 12)")
        f4 = dr4.loc[q.source_id] if q.source_id in dr4.index else None
        amp = float(f4.amp) if f4 is not None and pd.notna(f4.amp) else None
        if q.source_id in dr3_var or (f4 is not None and f4.flag == "VARIABLE" and amp is not None and amp >= 0.01):
            flaws.append("biến quang (Gaia " + ("DR3" if q.source_id in dr3_var else f"DR4, biên độ {amp:.3f} mag ≈ {amp * 92:.1f}%, "
                         f"lớp {f4.best_class}") + "): không ổn định như Mặt Trời, dễ tạo tín hiệu giả")
            sunlike = 0
            rows_note = None
        elif f4 is not None and f4.flag in ("VARIABLE", "POSSIBLE"):
            note = f"Gaia DR4 gắn cờ {f4.flag}" + (f" (biên độ {amp:.3f} mag)" if amp is not None else "") + ": dao động nhỏ, chưa loại"
            rows_note = note
        else:
            rows_note = None
        rows.append([str(q.source_id), r(q.ra, 5), r(q.dec, 5), r(dist, 2), r(q.phot_g_mean_mag, 2), r(q.bp_rp, 3), r(abs_g, 2),
                     r(q.ruwe, 2), r(q.teff_gspphot, 0), kind, f"HIP {h_id}" if h_id else None, "; ".join(flaws) or None, rows_note, sunlike])
    print(f"  sao trong 50 pc: {len(g):,}; chưa được theo dõi: {len(rows):,}; trong đó giống Mặt Trời: {sum(x[-1] for x in rows):,}", flush=True)
    print(f"  trong đó tin được và đủ sáng (G < 12): {sum(1 for x in rows if not x[-3]):,}", flush=True)  # x[-3] = flaws
    return {"cols": ["source_id", "ra", "dec", "dist_pc", "gmag", "bp_rp", "abs_g", "ruwe", "teff", "kind", "hip", "flaws", "vari_note", "sunlike"], "rows": rows,
            "stats": stats, "programs": ["NASA (hệ có hành tinh)", "Kepler", "K2", "TESS TOI", "Breakthrough Listen", "HARPS", "HIRES/Keck", "Lick",
                                         "Gaia (sao không đơn, ứng viên đồng hành)"]}


def build_sky(p):
    lines = json.loads(Path(p["constellations.lines.json"]).read_text(encoding="utf-8"))
    names = json.loads(Path(p["constellations.json"]).read_text(encoding="utf-8"))
    stars = json.loads(Path(p["stars.6.json"]).read_text(encoding="utf-8"))
    starnames = json.loads(Path(p["starnames.json"]).read_text(encoding="utf-8"))
    mw = json.loads(Path(p["mw.json"]).read_text(encoding="utf-8"))
    vn = json.loads((ROOT / "web" / "constellations_vi.json").read_text(encoding="utf-8"))
    con_lines = [[[round(x % 360, 3), round(y, 3)] for x, y in seg] for f in lines["features"] for seg in f["geometry"]["coordinates"]]
    con_names = [[f["id"], f["properties"]["name"], vn.get(f["id"]), round(f["geometry"]["coordinates"][0] % 360, 2),
                  round(f["geometry"]["coordinates"][1], 2), int(f["properties"].get("rank", 3))] for f in names["features"]]
    st = []
    for f in stars["features"]:
        hip = f["id"]; nm = starnames.get(str(hip), {})
        desig = (nm.get("bayer") or nm.get("flam") or "").strip()
        desig = f"{desig} {nm.get('c', '')}".strip() if desig else None
        try:
            bv = round(float(f["properties"].get("bv")), 2)
        except (TypeError, ValueError):
            bv = None
        st.append([round(f["geometry"]["coordinates"][0] % 360, 4), round(f["geometry"]["coordinates"][1], 4), f["properties"]["mag"],
                   bv, hip, nm.get("name") or None, desig, nm.get("hd") or None])
    milky = []
    for f in mw["features"]:
        level = int(str(f["id"]).lstrip("ol"))
        for poly in f["geometry"]["coordinates"]:
            for ring in poly:
                pts = [[round(x % 360, 2), round(y, 2)] for x, y in ring[::2]]
                if len(pts) > 3: milky.append([level, pts])
    return {"con_lines": con_lines, "con_names": con_names, "stars": st, "milky_way": milky}


def density_grid(ra, dec, weights=None):
    """Lưới đếm 0,5° × 0,5° (360 hàng Dec × 720 cột RA)."""
    gi = np.clip((np.asarray(ra) % 360 / 0.5).astype(int), 0, 719); gj = np.clip(((np.asarray(dec) + 90) / 0.5).astype(int), 0, 359)
    grid = np.zeros((360, 720), np.uint64); np.add.at(grid, (gj, gi), 1 if weights is None else np.asarray(weights, np.uint64))
    return grid


def write_tiles(ra, dec, typ, folder, extra=None):
    """Ô 5° × 5°: mỗi sao 4 byte (uint16 lệch RA, uint16 lệch Dec trong ô) + 1 byte mã loại [+ 4 byte uint32 `extra`,
    vd. mã OID của VSX, nằm sau phần mã loại]. Trả {"j_i": số sao}."""
    ti = (ra // 5).astype(int); tj = ((dec + 90) // 5).astype(int)
    order = np.lexsort((ti, tj)); ra, dec, typ, ti, tj = ra[order], dec[order], typ[order], ti[order], tj[order]
    if extra is not None:
        extra = np.asarray(extra, "<u4")[order]
    key = tj * 72 + ti
    idx = {}
    bounds = np.flatnonzero(np.diff(key)) + 1
    for s0, s1 in zip(np.r_[0, bounds], np.r_[bounds, len(key)]):
        i, j = int(ti[s0]), int(tj[s0])
        x = np.round((ra[s0:s1] - i * 5) / 5 * 65535).astype("<u2")
        y = np.round((dec[s0:s1] + 90 - j * 5) / 5 * 65535).astype("<u2")
        buf = np.empty((s1 - s0, 2), "<u2"); buf[:, 0] = x; buf[:, 1] = y
        (folder / f"t{j:02d}_{i:02d}.bin").write_bytes(buf.tobytes() + typ[s0:s1].tobytes()
                                                       + (extra[s0:s1].tobytes() if extra is not None else b""))
        idx[f"{j}_{i}"] = int(s1 - s0)
    return idx


def build_vari(out_dir):
    """Sao có thể biến quang: DR3 từng sao (vị trí suy từ source_id, sai số ~1′; mã kiểu biến quang), DR4 lưới mật độ."""
    from astropy_healpix import HEALPix
    f3, f4 = CACHE / "vari" / "dr3_vari.csv.gz", CACHE / "vari" / "dr4_varflag_hpx7.csv.gz"
    if not (f3.exists() and f4.exists()):
        print("  (chưa có dữ liệu biến quang, bỏ qua)"); return None
    folder = out_dir / "vari"; folder.mkdir(parents=True, exist_ok=True)
    d3 = pd.read_csv(f3).drop_duplicates("source_id")
    lon, lat = HEALPix(nside=2**12, order="nested").healpix_to_lonlat(d3.source_id.to_numpy(np.int64) >> 35)
    code = d3.best_class_name.map(lambda c: VARI_CLASSES.get(c, (0, ""))[0] if isinstance(c, str) else 0).to_numpy(np.uint8)
    ra, dec = lon.deg % 360, np.clip(lat.deg, -90, 89.99999)
    idx = write_tiles(ra, dec, code, folder)
    d4 = pd.read_csv(f4)
    l4, b4 = HEALPix(nside=2**7, order="nested").healpix_to_lonlat(d4.hpx.to_numpy(np.int64))
    grid = density_grid(l4.deg, b4.deg, d4.n.to_numpy())
    grid.astype("<u4").tofile(folder / "density_dr4_0p5deg.u32")
    meta = {"count_dr3": int(len(d3)), "count_dr4": int(d4.n.sum()), "dr4_by_flag": {k: int(v) for k, v in d4.groupby("f").n.sum().items()},
            "tiles": idx, "tile_deg": 5, "grid_deg": 0.5,
            "classes": {str(v[0]): v[1] for v in VARI_CLASSES.values()} | {"0": "chưa phân loại"},
            "by_class": {VARI_CLASSES.get(k, (0, "chưa phân loại"))[1]: int(n) for k, n in d3.best_class_name.fillna("?").value_counts().items()}}
    (folder / "index.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return meta


def build_known_vari(out_dir):
    """Sao biến quang ĐÃ XÁC NHẬN: VSX (V = 0) dạng ô (kèm OID để mở trang VSX) và GCVS có tên (tìm được theo tên)."""
    from astropy.coordinates import SkyCoord
    import astropy.units as u
    fv, fg = CACHE / "vari" / "vsx.csv.gz", CACHE / "vari" / "gcvs.tsv"
    if not fv.exists():
        print("  (chưa có VSX, bỏ qua)"); return None, None
    v = pd.read_csv(fv, dtype={"Type": str, "Name": str})
    v = v[v.V == 0].dropna(subset=["RAJ2000", "DEJ2000"])
    folder = out_dir / "vsx"; folder.mkdir(parents=True, exist_ok=True)
    ra, dec = v.RAJ2000.to_numpy(float) % 360, np.clip(v.DEJ2000.to_numpy(float), -90, 89.99999)
    code = np.array([vsx_group(t) for t in v.Type], np.uint8)
    idx = write_tiles(ra, dec, code, folder, extra=v.OID.to_numpy(np.int64))
    np.minimum(density_grid(ra, dec), 65535).astype("<u2").tofile(folder / "density_0p5deg.u16")
    meta = {"count": int(len(v)), "tiles": idx, "tile_deg": 5, "grid_deg": 0.5, "extra": "oid",
            "classes": {"0": "chưa rõ kiểu"} | {str(c): n for c, n, _ in VSX_GROUPS},
            "by_class": {n: int((code == c).sum()) for c, n, _ in VSX_GROUPS}}
    (folder / "index.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    gcvs = None
    if fg.exists():
        g = read_vizier_tsv(fg, "RAJ2000", "DEJ2000")
        rows = [[" ".join(str(q.GCVS).split()), r(q.ra, 5), r(q.dec, 5), str(q.VarType).strip() or None,
                 r(pd.to_numeric(q.magMax, errors="coerce"), 2), r(pd.to_numeric(q.Min1, errors="coerce"), 2),
                 r(pd.to_numeric(q.Period, errors="coerce"), 6), vsx_group(q.VarType)] for q in g.itertuples()]
        gcvs = {"cols": ["name", "ra", "dec", "type", "mag_max", "mag_min", "period_d", "group"], "rows": rows,
                "groups": {str(c): n for c, n, _ in VSX_GROUPS}}
    return meta, gcvs


def build_nss(known, out_dir):
    """Lưới mật độ 0,5° (cho lúc nhìn rộng) + ô 5°×5° nhị phân: mỗi sao 4 byte (uint16 lệch RA, uint16 lệch Dec trong ô)
    + 1 byte loại (mã bảng 0–4, cộng 5 nếu vị trí chỉ suy từ source_id, sai số ~1′). Không giữ source_id để web nhẹ."""
    files = [(CACHE / "nss" / f"{n}.csv.gz", i, label) for i, (n, _, _, label) in enumerate(NSS_JOBS)]
    files = [f for f in files if f[0].exists()]
    if not files:
        print("  (chưa có dữ liệu sao không đơn, bỏ qua)"); return None
    parts = []
    for path, code, _ in files:
        d = pd.read_csv(path); d["t"] = code + 5 * d.get("approx", 0); parts.append(d)
    df = pd.concat(parts).drop_duplicates("source_id")
    df = df[~df.source_id.isin(known)]
    ra = df.ra.to_numpy() % 360; dec = np.clip(df.dec.to_numpy(), -90, 89.99999); typ = df.t.to_numpy().astype(np.uint8)
    (out_dir / "nss").mkdir(parents=True, exist_ok=True)
    np.minimum(density_grid(ra, dec), 65535).astype("<u2").tofile(out_dir / "nss" / "density_0p5deg.u16")
    idx = write_tiles(ra, dec, typ, out_dir / "nss")
    meta = {"count": int(len(df)), "tables": [label for _, _, label in files], "tile_deg": 5, "grid_deg": 0.5, "tiles": idx,
            "by_table": {label: int((df.t % 5 == code).sum()) for _, code, label in files}, "approx": int((df.t >= 5).sum())}
    (out_dir / "nss" / "index.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return meta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-nss", action="store_true", help="bỏ qua ~9 triệu sao không đơn của Gaia")
    args = ap.parse_args()
    print("1. Tải / đọc bộ nhớ đệm", flush=True)
    p = fetch_all(not args.no_nss)
    OUT.mkdir(parents=True, exist_ok=True)
    print("2. Dựng các lớp", flush=True)
    layers = {}
    layers["nasa"] = build_nasa(p)
    layers["koi"] = build_koi(p)
    layers["toi"] = build_toi(p)
    layers["gaia_dr4"], layers["gaia_dr3"], known = build_gaia(p)
    layers["seti"] = build_seti(p)
    layers["refuted"] = build_refuted(layers["nasa"]["rows"])
    layers["untracked"] = build_untracked(p, layers)
    for name, data in layers.items():
        (OUT / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"  {name}: {len(data['rows']):,} thiên thể", flush=True)
    (OUT / "sky.json").write_text(json.dumps(build_sky(p), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("3. Sao không đơn (Gaia NSS)", flush=True)
    nss = None if args.no_nss else build_nss(known, OUT)
    if nss: print(f"  {nss['count']:,} sao, {len(nss['tiles'])} ô", flush=True)
    print("4. Sao có thể biến quang (Gaia)", flush=True)
    vari = None if args.no_nss else build_vari(OUT)
    if vari: print(f"  DR3 {vari['count_dr3']:,} sao ({len(vari['tiles'])} ô), DR4 mật độ {vari['count_dr4']:,} sao", flush=True)
    print("5. Sao biến quang đã xác nhận (VSX, GCVS)", flush=True)
    vsx, gcvs = (None, None) if args.no_nss else build_known_vari(OUT)
    if vsx: print(f"  VSX {vsx['count']:,} sao ({len(vsx['tiles'])} ô)", flush=True)
    if gcvs:
        (OUT / "gcvs.json").write_text(json.dumps(gcvs, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"  GCVS {len(gcvs['rows']):,} sao có tên", flush=True)
    passed = sum(pl[-1] == "ĐẠT tiêu chí" for h in layers["nasa"]["rows"] for pl in h[-1])
    passed += sum(row[-1] == "ĐẠT tiêu chí" for k in ("koi", "toi") for row in layers[k]["rows"])
    meta = {"built": time.strftime("%Y-%m-%d %H:%M"), "criteria": SUNLIKE, "passed": passed,
            "counts": {k: len(v["rows"]) for k, v in layers.items()}, "nss": nss and {k: nss[k] for k in ("count", "by_table")}}
    (OUT / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Xong. Số thiên thể đạt tiêu chí: {passed}. Dữ liệu ở {OUT}", flush=True)


if __name__ == "__main__":
    main()
