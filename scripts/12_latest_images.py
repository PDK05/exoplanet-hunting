"""Bước 12: ảnh mới nhất của Mặt Trăng và các hành tinh chụp từ Trái Đất → web/data/latest.json (tab Hệ Mặt Trời).

Các nguồn này không cho trình duyệt đọc danh sách (thiếu CORS), nên dò sẵn ở đây. Chỉ lưu ĐỊA CHỈ ảnh, tên người chụp và
trang nguồn; không chép ảnh về repo (ảnh thuộc về người chụp).
- Hành tinh: ALPO-Japan Latest, ảnh kính thiên văn nghiệp dư gửi hằng ngày. Giờ chụp (UT) in trên ảnh, trang nguồn chỉ ghi ngày.
- Mặt Trăng: Kevin M. Gill (Flickr, CC BY), ảnh có tiêu đề "Moon - <ngày>".

Cách chạy:  .venv/Scripts/python scripts/12_latest_images.py      (GitHub Actions: .github/workflows/latest-images.yml)
"""

import html
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urljoin

import requests

OUT = Path(__file__).resolve().parents[1] / "web" / "data" / "latest.json"
ALPO = "https://alpo-j.sakura.ne.jp/Latest/"
PLANETS = {"mercury": "Mercury", "venus": "Venus", "mars": "Mars", "jupiter": "Jupiter", "saturn": "Saturn", "uranus": "Uranus", "neptune": "Neptune"}
S = requests.Session()
S.headers["User-Agent"] = "exoplanet-hunting-site/1.0"


def get(url, **kw):
    time.sleep(0.7)  # nhẹ tay với máy chủ của hội
    r = S.get(url, timeout=25, **kw)
    r.raise_for_status()
    return r


def planet(name):
    """ngày quan sát mới nhất có ảnh → ngày, trang nguồn, mọi ảnh trong ngày (gửi sau đứng trước)"""
    rows = get(f"{ALPO}obsList/{name}-list.html").content.decode("utf-8", "replace")
    days = re.findall(r'href="([^"]+)">\s*(\d{4})/(\d\d)/(\d\d)\s*<', rows)
    for href, y, m, d in sorted(days, key=lambda x: x[1:], reverse=True)[:4]:
        page = urljoin(ALPO, href)
        text = get(page).content.decode("utf-8", "replace")
        found = []
        for block in re.split(r"<!--IMG:", text)[1:]:
            block = block.split("<!--IMAGE_SECTION_END-->")[0]
            who = re.search(r'data-member-id="([^"]*)"', block)
            sent = re.search(r'data-submitted-at="([^"]*)"', block)
            who = re.sub(r"\(\d+\)$", "", html.unescape(who.group(1))) if who else ""
            for src in re.findall(r'<IMG\s+SRC="([^"]+\.(?:jpe?g|png|gif))"', block, re.I):
                found.append((sent.group(1) if sent else "", {"url": urljoin(page, quote(html.unescape(src), safe="/()%")), "by": who}))
        if found:
            found.sort(key=lambda x: x[0], reverse=True)
            return {"date": f"{y}-{m}-{d}", "page": page, "images": [f[1] for f in found]}
    raise ValueError("không thấy ảnh")


def moon():
    items = get("https://www.flickr.com/services/feeds/photos_public.gne",
                params={"id": "53460575@N03", "tags": "moon", "format": "json", "nojsoncallback": 1}).json()["items"]
    best = {}
    for i in items:
        m = re.match(r"Moon - ([A-Z][a-z]+)\.? (\d{1,2}),? (\d{4})", i["title"])
        if not m:
            continue
        day = datetime.strptime(f"{m[1][:3]} {m[2]} {m[3]}", "%b %d %Y").strftime("%Y-%m-%d")
        best.setdefault(day, []).append({"url": i["media"]["m"].replace("_m.", "_b."), "by": "Kevin M. Gill (CC BY)", "page": i["link"]})
    if not best:
        raise ValueError("không thấy ảnh")
    day = max(best)
    return {"date": day, "page": best[day][0]["page"], "images": best[day]}


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    old = json.loads(OUT.read_text(encoding="utf-8"))["bodies"] if OUT.exists() else {}
    bodies, ok = {}, 0
    for key, job in [("moon", moon), *((k, lambda n=n: planet(n)) for k, n in PLANETS.items())]:
        try:
            bodies[key] = job()
            ok += 1
            print(f"{key:8s} {bodies[key]['date']}  {len(bodies[key]['images'])} ảnh")
        except Exception as e:  # một nguồn hỏng thì giữ kết quả lần trước
            print(f"{key:8s} LỖI: {e}")
            if key in old:
                bodies[key] = old[key]
    if not ok:
        raise SystemExit("Không nguồn nào trả lời; giữ nguyên tệp cũ.")
    OUT.write_text(json.dumps({"checked": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "bodies": bodies}, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
