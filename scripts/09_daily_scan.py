"""Bước 9: quét hằng ngày, ghi web/data/updates.json (dữ liệu và bài báo mới) để web hiển thị lớp "Mới cập nhật".

Không dùng AI: chỉ so sánh dữ liệu và lọc bài báo theo tên thiên thể. Phần bản tin tiếng Việt (web/data/news.json) do
tác vụ AI hằng ngày viết rồi mở Pull Request để chủ repo duyệt (xem docs/cap-nhat-hang-ngay.md).

Các bước bên trong:
    1. NASA Exoplanet Archive: tải danh sách hành tinh đã xác nhận (pscomppars) và TOI hiện tại; so với web/data/nasa.json,
       web/data/toi.json để tìm hành tinh mới, TOI mới, TOI đổi phân loại (vd. ứng viên → dương tính giả).
    2. arXiv (API công khai export.arxiv.org): bài mới mục astro-ph.EP trong N ngày gần nhất; giữ bài có nhắc tên một
       thiên thể trên bản đồ (hệ NASA, hành tinh, TOI-…, KOI-…, Kepler-…, K2-…, HIP …, TIC …).
    3. Yêu cầu quét (tùy chọn, --requests): issue GitHub có tiêu đề "[Yêu cầu quét]" do trợ lý trên web soạn sẵn. Chỉ đọc
       khối JSON ```yeu-cau-quet``` (tên một thiên thể, hoặc tâm + bán kính một vùng trời); tìm NASA / TOI trong vùng
       (truy vấn chỉ chứa số) và bài báo theo tên ở MỌI thời điểm: arXiv (mới nhất) + OpenAlex (tạp chí và arXiv,
       bài được trích dẫn nhiều nhất và bài mới nhất).
    4. Ghi web/data/updates.json: lần quét mới nhất + lịch sử 30 lần gần nhất. Tạo web/data/news.json rỗng nếu chưa có.

Cách chạy:
    .venv/Scripts/python scripts/09_daily_scan.py              # mặc định xét bài arXiv 3 ngày gần nhất
    .venv/Scripts/python scripts/09_daily_scan.py --days 7
"""

import argparse
import io
import json
import math
import re
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import requests

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "web" / "data"
NASA_TAP = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync"
ARXIV = "https://export.arxiv.org/api/query"
ATOM = {"a": "http://www.w3.org/2005/Atom", "x": "http://arxiv.org/schemas/atom"}


def arxiv_extra(e):
    """journal_ref và comment của arXiv: dấu hiệu bài đã qua bình duyệt (vd. "Accepted to ApJ", "Nature 2026")."""
    jr = e.find("x:journal_ref", ATOM); cm = e.find("x:comment", ATOM)
    jr = " ".join(jr.text.split()) if jr is not None and jr.text else None
    cm = " ".join(cm.text.split()) if cm is not None and cm.text else None
    refereed = bool(jr) or bool(cm and re.search(r"\b(accepted|published|in press)\b", cm, re.I))
    return {"journal_ref": jr, "comment": cm, "refereed": refereed}
TOI_DISP = {"PC": "ứng viên", "CP": "đã xác nhận", "KP": "hành tinh đã biết", "FP": "dương tính giả", "FA": "báo động giả", "APC": "ứng viên mơ hồ"}


def nasa(query):
    r = requests.get(NASA_TAP, params={"query": query, "format": "csv"}, timeout=600)
    r.raise_for_status()
    return pd.read_csv(io.StringIO(r.text))


def load(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def clean(x):
    return None if x is None or (isinstance(x, float) and pd.isna(x)) else x


def scan_nasa(nasa_json):
    known = {p[0] for h in nasa_json["rows"] for p in h[-1]}
    ps = nasa("select pl_name,hostname,ra,dec,discoverymethod,disc_year,disc_facility,pl_rade,pl_bmasse,pl_orbper,pl_insol,sy_dist from pscomppars")
    new = ps[~ps.pl_name.isin(known)]
    return [{"name": q.pl_name, "host": q.hostname, "ra": round(q.ra, 5), "dec": round(q.dec, 5), "method": q.discoverymethod,
             "year": clean(q.disc_year), "facility": clean(q.disc_facility), "rade": clean(q.pl_rade), "masse": clean(q.pl_bmasse),
             "period_d": clean(q.pl_orbper), "insol": clean(q.pl_insol), "dist_pc": clean(q.sy_dist)} for q in new.itertuples()], len(ps)


def scan_toi(toi_json):
    cols = toi_json["cols"]
    old = {r[0]: r[cols.index("disposition")] for r in toi_json["rows"]}
    t = nasa("select toi,tid,ra,dec,tfopwg_disp,pl_rade,pl_orbper,pl_insol,st_teff from toi")
    new, changed = [], []
    for q in t.itertuples():
        name = f"TOI-{q.toi}"
        disp = clean(q.tfopwg_disp)
        item = {"name": name, "tic": int(q.tid), "ra": round(q.ra, 5), "dec": round(q.dec, 5), "disposition": disp,
                "rade": clean(q.pl_rade), "period_d": clean(q.pl_orbper), "insol": clean(q.pl_insol), "teff": clean(q.st_teff)}
        if name not in old:
            new.append(item)
        elif old[name] != disp:
            item["old_disposition"] = old[name]
            item["note"] = f"{TOI_DISP.get(old[name], old[name] or 'chưa phân loại')} → {TOI_DISP.get(disp, disp or 'chưa phân loại')}"
            changed.append(item)
    return new, changed, len(t)


def name_index():
    """Tên thiên thể trên bản đồ → (tên hiển thị, nguồn). Tên được chuẩn hóa: chữ thường, bỏ khoảng trắng và gạch."""
    norm = lambda s: re.sub(r"[\s\-_]", "", str(s).lower())
    idx = {}
    nasa_json = load("nasa.json")
    for h in nasa_json["rows"]:
        idx[norm(h[0])] = (h[0], "nasa")
        for p in h[-1]:
            idx[norm(p[0])] = (p[0], "nasa")
    for r in load("toi.json")["rows"]:
        idx[norm(r[0].split(".")[0])] = (r[0].split(".")[0], "toi")  # TOI-700.01 → TOI-700
    for r in load("koi.json")["rows"]:
        idx[norm("KOI" + r[0][1:].split(".")[0].lstrip("0"))] = ("KOI-" + r[0][1:].split(".")[0].lstrip("0"), "koi")
    for f, c in (("seti.json", 0), ("untracked.json", None)):
        if (DATA / f).exists():
            d = load(f)
            for r in d["rows"]:
                h = r[c] if c is not None else r[d["cols"].index("hip")]
                if h:
                    idx[norm(h)] = (h.replace("HIP", "HIP ").replace("  ", " "), f.split(".")[0])
    return idx, norm


TOKEN = re.compile(r"\b(?:TOI|KOI|Kepler|K2|HIP|TIC|HD|GJ|Gliese|WASP|HAT-P|TRAPPIST|LHS|LTT|Proxima|Barnard|Wolf|Teegarden|Ross|"
                   r"KELT|XO|CoRoT|Qatar|HATS|NGTS|GJ|TYC|LP|L)\s?[-\s]?\d[\w.\-]*(?:\s?[b-h])?\b|\b(?:Proxima Cen(?:tauri)?|Barnard's Star|"
                   r"Teegarden's Star|Alpha Cen(?:tauri)?\s?[AB]?|55 Cnc|tau Ceti|eps(?:ilon)? Eri(?:dani)?)\b", re.I)


def scan_arxiv(days):
    idx, norm = name_index()
    since = datetime.now(timezone.utc) - timedelta(days=days)
    papers, start = [], 0
    while start < 1000:
        r = requests.get(ARXIV, params={"search_query": "cat:astro-ph.EP", "sortBy": "submittedDate", "sortOrder": "descending",
                                        "start": start, "max_results": 200}, timeout=120)
        r.raise_for_status()
        entries = ET.fromstring(r.text).findall("a:entry", ATOM)
        if not entries:
            break
        stop = False
        for e in entries:
            pub = datetime.fromisoformat(e.find("a:published", ATOM).text.replace("Z", "+00:00"))
            if pub < since:
                stop = True; break
            title = " ".join(e.find("a:title", ATOM).text.split())
            summary = " ".join(e.find("a:summary", ATOM).text.split())
            hits = {}
            for m in TOKEN.finditer(title + " " + summary):
                key = norm(m.group(0))
                for k in (key, re.sub(r"[b-h]$", "", key), re.sub(r"\.\d+$", "", key)):
                    if k in idx:
                        hits[idx[k][0]] = idx[k][1]
                        break
            if hits:
                papers.append({"id": e.find("a:id", ATOM).text.rsplit("/", 1)[-1], "title": title, "date": pub.date().isoformat(),
                               "authors": [a.find("a:name", ATOM).text for a in e.findall("a:author", ATOM)][:6],
                               "url": e.find("a:id", ATOM).text, "objects": sorted(hits), "abstract": summary[:1200], **arxiv_extra(e)})
        if stop:
            break
        start += 200
        time.sleep(3)  # arXiv yêu cầu giãn cách giữa các truy vấn
    return papers


def arxiv_search(name, limit=8):
    """Bài arXiv (mọi thời điểm, mới nhất trước) có cụm tên này trong tiêu đề hoặc tóm tắt."""
    q = re.sub(r"[^\w\s\-+.']", " ", name).strip()
    r = requests.get(ARXIV, params={"search_query": f'all:"{q}"', "sortBy": "submittedDate", "sortOrder": "descending",
                                    "max_results": limit}, timeout=120)
    r.raise_for_status()
    time.sleep(3)
    return [{"id": e.find("a:id", ATOM).text.rsplit("/", 1)[-1], "title": " ".join(e.find("a:title", ATOM).text.split()),
             "date": e.find("a:published", ATOM).text[:10], "url": e.find("a:id", ATOM).text, "objects": [name],
             "authors": [a.find("a:name", ATOM).text for a in e.findall("a:author", ATOM)][:6],
             "abstract": " ".join(e.find("a:summary", ATOM).text.split())[:1200], **arxiv_extra(e)}
            for e in ET.fromstring(r.text).findall("a:entry", ATOM)]


OPENALEX = "https://api.openalex.org/works"


def openalex_search(name, limit=8):
    """Bài báo mọi thời điểm (tạp chí lẫn arXiv) từ OpenAlex, miễn phí, không cần khóa: vừa bài được trích dẫn nhiều nhất
    (thường là bài cũ, nền tảng) vừa bài mới nhất."""
    q = re.sub(r"[^\w\s\-+.']", " ", name).strip()
    out, seen = [], set()
    # tên phải nằm trong tiêu đề hoặc tóm tắt; chỉ bài trên tạp chí hoặc arXiv (loại Zenodo, OSF… chưa qua bình duyệt)
    flt = f'title_and_abstract.search:"{q}",primary_location.source.type:journal|repository,type:article|preprint|review|letter'
    for sort in ("cited_by_count:desc", "publication_date:desc"):
        try:
            r = requests.get(OPENALEX, params={"filter": flt, "sort": sort, "per-page": limit * 2,
                                               "select": "id,title,publication_date,doi,primary_location,authorships,abstract_inverted_index,cited_by_count"},
                             timeout=60)
            r.raise_for_status()
        except Exception as exc:  # hết hạn mức miễn phí trong ngày hoặc lỗi mạng: bỏ qua, vẫn còn arXiv
            print(f"   OpenAlex lỗi cho {name}: {exc}", flush=True); break
        kept = 0
        for w in r.json().get("results", []):
            src = ((w.get("primary_location") or {}).get("source") or {}).get("display_name") or ""
            stype = ((w.get("primary_location") or {}).get("source") or {}).get("type")
            if not w.get("title") or w["id"] in seen or kept >= limit:
                continue
            if stype == "repository" and "arxiv" not in src.lower():  # kho lưu trữ: chỉ nhận arXiv
                continue
            seen.add(w["id"]); kept += 1
            inv = w.get("abstract_inverted_index") or {}
            words = sorted(((pos, word) for word, ps in inv.items() for pos in ps))
            out.append({"id": "openalex:" + w["id"].rsplit("/", 1)[-1], "title": " ".join(w["title"].split()), "date": w.get("publication_date"),
                        "url": w.get("doi") or w["id"], "objects": [name], "venue": src, "cited_by": w.get("cited_by_count"),
                        "authors": [a["author"]["display_name"] for a in (w.get("authorships") or [])[:6]],
                        "abstract": " ".join(x for _, x in words)[:1200], "source": "OpenAlex",
                        "refereed": stype == "journal", "journal_ref": src if stype == "journal" else None})
        time.sleep(1)
    return out


def find_papers(name, n_arxiv=8, n_openalex=8):
    """arXiv (mới nhất) + OpenAlex (trích dẫn nhiều nhất và mới nhất), bỏ trùng theo tiêu đề."""
    papers, titles = [], set()
    for p in arxiv_search(name, n_arxiv) + openalex_search(name, n_openalex):
        key = re.sub(r"\W", "", p["title"].lower())[:80]
        if key not in titles:
            titles.add(key); papers.append(p)
    return papers


def locate(name):
    """Tọa độ của một tên trong dữ liệu web (NASA, TOI, KOI, SETI, chưa theo dõi). Trả (tên chuẩn, ra, dec) hoặc None."""
    key = re.sub(r"[\s\-_.]", "", name.lower())
    norm = lambda s: re.sub(r"[\s\-_.]", "", str(s).lower())
    for f, ncol in (("nasa.json", 0), ("toi.json", 0), ("koi.json", 0), ("seti.json", 0), ("untracked.json", None)):
        if not (DATA / f).exists():
            continue
        d = load(f); c = d["cols"]
        for row in d["rows"]:
            names = [row[0]] if ncol == 0 else []
            if f == "nasa.json": names += [p[0] for p in row[-1]]
            if f == "toi.json": names.append(row[0].split(".")[0])
            if f == "koi.json": names += [row[2] or "", "KOI" + row[0][1:].split(".")[0].lstrip("0")]
            if f == "untracked.json": names += [row[c.index("hip")] or "", "GaiaDR3" + row[0]]
            if any(norm(n) == key for n in names if n):
                return names[0] or name, row[c.index("ra")], row[c.index("dec")]
    return None


def cone(ra, dec, radius):
    """Hành tinh NASA và TOI trong hình nón (chỉ dùng số, không chèn chữ của người dùng vào truy vấn)."""
    ra, dec, radius = float(ra) % 360, max(-90.0, min(90.0, float(dec))), max(0.001, min(5.0, float(radius)))
    # tường lửa NASA chặn hàm hình học ADQL (contains/point/circle) gửi qua GET: lọc ô RA/Dec rồi tính khoảng cách ở đây
    d0, d1 = max(-90, dec - radius), min(90, dec + radius)
    dra = 180 if abs(dec) + radius >= 89 else radius / math.cos(math.radians(abs(dec) + radius))
    lo, hi = ra - dra, ra + dra
    ra_cond = (f"(ra >= {lo % 360:.5f} or ra <= {hi % 360:.5f})" if lo < 0 or hi > 360 else f"ra between {lo:.5f} and {hi:.5f}") if dra < 180 else "1=1"
    where = f"dec between {d0:.5f} and {d1:.5f} and {ra_cond}"

    def within(df):
        if df.empty:
            return df
        a, b = np.radians(df.ra.to_numpy()), np.radians(df.dec.to_numpy())
        cosd = np.sin(b) * math.sin(math.radians(dec)) + np.cos(b) * math.cos(math.radians(dec)) * np.cos(a - math.radians(ra))
        return df[np.degrees(np.arccos(np.clip(cosd, -1, 1))) <= radius]

    ps = within(nasa(f"select pl_name,hostname,discoverymethod,disc_year,pl_rade,pl_orbper,pl_insol,ra,dec from pscomppars where {where}"))
    toi = within(nasa(f"select toi,tid,tfopwg_disp,pl_rade,pl_orbper,ra,dec from toi where {where}"))
    ps = ps.drop(columns=["ra", "dec"])
    return ([{k: clean(v) for k, v in r._asdict().items() if k != "Index"} for r in ps.itertuples()],
            [{"name": f"TOI-{r.toi}", "tic": int(r.tid), "disposition": clean(r.tfopwg_disp), "rade": clean(r.pl_rade), "period_d": clean(r.pl_orbper)}
             for r in toi.itertuples()])


REQ_BLOCK = re.compile(r"```yeu-cau-quet\s*(\{.*?\})\s*```", re.S)


def process_requests(path):
    """Yêu cầu quét từ GitHub Issue (tiêu đề bắt đầu "[Yêu cầu quét]"). Chỉ đọc khối JSON ```yeu-cau-quet```;
    phần chữ tự do của issue không được dùng."""
    issues = json.loads(Path(path).read_text(encoding="utf-8")) if path and Path(path).exists() else []
    out = []
    for iss in issues[:10]:
        m = REQ_BLOCK.search(iss.get("body") or "")
        if not m:
            continue
        try:
            req = json.loads(m.group(1))
            item = {"issue": int(iss["number"]), "kind": req.get("kind")}
            if req.get("kind") == "object":
                name = str(req["name"])[:60]
                loc = locate(name)
                item.update(target=name, found=bool(loc))
                if loc:
                    item.update(ra=loc[1], dec=loc[2])
                    item["planets"], item["tois"] = cone(loc[1], loc[2], 0.02)
                item["papers"] = find_papers(name)
            elif req.get("kind") == "region":
                ra, dec, rad = float(req["ra"]), float(req["dec"]), min(5.0, float(req.get("radius_deg", 1)))
                item.update(target=f"RA {ra:.3f}°, Dec {dec:+.3f}°, bán kính {rad:.2f}°", ra=ra, dec=dec, radius_deg=rad)
                item["planets"], item["tois"] = cone(ra, dec, rad)
                hosts = list(dict.fromkeys(p["hostname"] for p in item["planets"]))[:6]
                item["papers"] = [p for h in hosts for p in find_papers(h, 3, 3)]
            else:
                continue
            print(f"   yêu cầu #{item['issue']} ({item['kind']}): {item['target']} → {len(item.get('planets', []))} hành tinh, "
                  f"{len(item.get('tois', []))} TOI, {len(item['papers'])} bài", flush=True)
            out.append(item)
        except Exception as exc:  # yêu cầu sai định dạng: bỏ qua, không làm hỏng cả lần quét
            print(f"   bỏ qua issue #{iss.get('number')}: {exc}", flush=True)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=3, help="số ngày gần nhất để xét bài arXiv")
    ap.add_argument("--requests", help="JSON danh sách issue yêu cầu quét (gh issue list --json number,title,body)")
    args = ap.parse_args()
    today = datetime.now(timezone.utc).date().isoformat()
    print("1. NASA: hành tinh mới, TOI mới / đổi phân loại", flush=True)
    new_planets, n_ps = scan_nasa(load("nasa.json"))
    toi_new, toi_changed, n_toi = scan_toi(load("toi.json"))
    print(f"   hành tinh mới {len(new_planets)}, TOI mới {len(toi_new)}, TOI đổi phân loại {len(toi_changed)}", flush=True)
    print(f"2. arXiv astro-ph.EP {args.days} ngày gần nhất", flush=True)
    papers = scan_arxiv(args.days)
    print(f"   {len(papers)} bài nhắc tới thiên thể trên bản đồ", flush=True)
    print("3. Yêu cầu quét từ GitHub Issue", flush=True)
    reqs = process_requests(args.requests)
    scan = {"date": today, "scanned_at": datetime.now(timezone.utc).isoformat(timespec="minutes"),
            "counts": {"nasa_planets": n_ps, "toi": n_toi}, "new_planets": new_planets, "toi_new": toi_new,
            "toi_changed": toi_changed, "papers": papers, "requests": reqs}
    path = DATA / "updates.json"
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"history": []}
    history = [h for h in old.get("history", []) if h["date"] != today][-29:] + [scan]
    path.write_text(json.dumps({"latest": scan, "history": history}, ensure_ascii=False, indent=1), encoding="utf-8")
    news = DATA / "news.json"
    if not news.exists():
        news.write_text(json.dumps({"items": []}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"4. Đã ghi {path.relative_to(ROOT)}", flush=True)


if __name__ == "__main__":
    main()
