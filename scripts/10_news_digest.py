"""Bước 10: viết bản tin tiếng Việt hằng ngày từ web/data/updates.json (bước 9) vào web/data/news.json.

Dùng GitHub Models (miễn phí, gọi bằng GITHUB_TOKEN trong GitHub Actions, quyền `models: read`) để tóm tắt. Không phụ
thuộc gói AI nào khác. Nếu không gọi được mô hình (thiếu token, hết hạn mức, lỗi mạng), vẫn ghi bản tin dạng liệt kê
(tiêu đề bài + dữ liệu mới) để không mất ngày nào.

AI chỉ được tóm tắt những gì có trong dữ liệu đưa vào (tiêu đề, tóm tắt arXiv, số liệu NASA); mỗi mục giữ link nguồn
gốc. Chủ repo duyệt bản tin qua Pull Request trước khi lên web.

Biến môi trường (đều tùy chọn):
    GITHUB_TOKEN   token gọi GitHub Models (Actions tự có)
    NEWS_MODEL     tên mô hình, vd. openai/gpt-4.1-mini; bỏ trống thì tự chọn trong danh mục hiện có
    PR_BODY_PATH   nếu có: ghi nội dung Pull Request (kèm "Closes #…" cho các yêu cầu quét) vào tệp này
Cách chạy: python scripts/10_news_digest.py
"""

import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "web" / "data"
API = "https://models.github.ai"
PREFERRED = ["openai/gpt-4.1-mini", "openai/gpt-4o-mini", "openai/gpt-4.1", "meta/llama-3.3-70b-instruct", "mistral-ai/mistral-small-2503"]


def headers(token):
    return {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "Content-Type": "application/json"}


def pick_model(token):
    if os.environ.get("NEWS_MODEL"):
        return os.environ["NEWS_MODEL"]
    try:
        cat = requests.get(f"{API}/catalog/models", headers=headers(token), timeout=60).json()
        ids = [m.get("id") for m in cat if isinstance(m, dict)]
        for m in PREFERRED:
            if m in ids:
                return m
        return next((i for i in ids if i and "mini" in i), ids[0] if ids else PREFERRED[0])
    except Exception:
        return PREFERRED[0]


def facts(scan):
    """Phần dữ liệu đưa cho AI (và dùng làm bản tin dự phòng)."""
    out = []
    for p in scan["new_planets"][:40]:
        out.append({"kind": "hành tinh mới (NASA)", "objects": [p["name"]], "text": f"{p['name']} quanh {p['host']}: {p['method']}, "
                    f"R={p.get('rade')} R⊕, M={p.get('masse')} M⊕, P={p.get('period_d')} ngày, bức xạ {p.get('insol')} lần Trái Đất",
                    "url": f"https://exoplanetarchive.ipac.caltech.edu/overview/{p['host'].replace(' ', '%20')}"})
    for t in scan["toi_changed"][:40]:
        out.append({"kind": "TOI đổi phân loại", "objects": [t["name"]], "text": f"{t['name']}: {t['note']}",
                    "url": f"https://exofop.ipac.caltech.edu/tess/target.php?id={t['tic']}"})
    for t in scan["toi_new"][:40]:
        out.append({"kind": "TOI mới", "objects": [t["name"]], "text": f"{t['name']} (TIC {t['tic']}): R={t.get('rade')} R⊕, P={t.get('period_d')} ngày",
                    "url": f"https://exofop.ipac.caltech.edu/tess/target.php?id={t['tic']}"})
    for p in scan["papers"][:30]:
        out.append({"kind": "bài báo arXiv", "objects": p["objects"], "text": f"{p['title']}. Tóm tắt: {p['abstract']}", "url": p["url"]})
    for q in scan.get("requests", []):
        objs = [q["target"]] if q["kind"] == "object" else [p["pl_name"] for p in q.get("planets", [])][:8]
        out.append({"kind": f"theo yêu cầu #{q['issue']}", "objects": objs,
                    "text": f"Yêu cầu quét {q['target']}: {len(q.get('planets', []))} hành tinh NASA "
                            f"({', '.join(p['pl_name'] for p in q.get('planets', [])[:8])}), {len(q.get('tois', []))} TOI, {len(q['papers'])} bài arXiv",
                    "url": f"https://github.com/PDK05/exoplanet-hunting/issues/{q['issue']}"})
        for p in q["papers"][:6]:
            out.append({"kind": f"bài báo (yêu cầu #{q['issue']})", "objects": p["objects"], "text": f"{p['title']} ({p['date']}). Tóm tắt: {p['abstract']}", "url": p["url"]})
    return out


def pr_body(scan, entry):
    lines = [f"Bản tin và dữ liệu quét ngày {scan['date']} (tự động bởi GitHub Actions; duyệt rồi merge để lên web).", "",
             f"- Hành tinh mới: {len(scan['new_planets'])}; TOI mới: {len(scan['toi_new'])}; TOI đổi phân loại: {len(scan['toi_changed'])}",
             f"- Bài arXiv liên quan: {len(scan['papers'])}",
             f"- Tóm tắt: {'AI ' + entry['model'] + ' (GitHub Models)' if entry.get('model') else 'không dùng AI (dạng liệt kê)'}", "",
             f"**{entry['headline']}**", ""]
    lines += [f"- {i['title']}: {i['summary']} ({i['url']})" for i in entry.get("items", [])[:20]]
    reqs = scan.get("requests", [])
    if reqs:
        lines += ["", "Yêu cầu quét đã xử lý (merge sẽ đóng các issue này):"] + [f"Closes #{q['issue']}" for q in reqs]
    lines += ["", "Kiểm tra trước khi merge: số liệu khớp nguồn, không có câu phóng đại, link nguồn mở được."]
    return "\n".join(lines)


PROMPT = """Bạn là biên tập viên bản tin thiên văn tiếng Việt cho web "Bản đồ loại trừ" (săn hành tinh giống Trái Đất).
Dưới đây là các mục dữ liệu MỚI hôm nay (JSON). Viết bản tin ngắn, chính xác, dễ hiểu cho người không chuyên.

Quy tắc bắt buộc:
- CHỈ dùng thông tin có trong dữ liệu. Không thêm số liệu, tên, kết luận nào không có trong đó. Không phóng đại ("phát hiện sự sống"…).
- Mỗi mục bản tin giữ nguyên "objects" và "url" của mục dữ liệu gốc tương ứng.
- Ghi rõ mức độ chắc chắn nếu dữ liệu cho biết (ứng viên, tạm thời, bị bác…).
- Thuật ngữ: transit, vận tốc xuyên tâm, vùng có thể sống, sub-Neptune… giữ như cách dùng trong tiếng Việt khoa học phổ thông.

Trả về DUY NHẤT một JSON: {"headline": "<một câu tóm tắt cả ngày>", "items": [{"title": "<tiêu đề ngắn>", "summary": "<1–3 câu>",
"objects": [...], "url": "..."}]}

Dữ liệu:
"""


def ask_model(token, model, data):
    r = requests.post(f"{API}/inference/chat/completions", headers=headers(token), timeout=180, json={
        "model": model, "temperature": 0.2,
        "messages": [{"role": "user", "content": PROMPT + json.dumps(data, ensure_ascii=False)}]})
    r.raise_for_status()
    text = r.json()["choices"][0]["message"]["content"]
    m = re.search(r"\{.*\}", text, re.S)
    out = json.loads(m.group(0))
    known = {d["url"] for d in data}
    out["items"] = [i for i in out.get("items", []) if i.get("url") in known]  # bỏ mục AI tự bịa nguồn
    return out


def main():
    upd = json.loads((DATA / "updates.json").read_text(encoding="utf-8"))
    scan = upd["latest"]
    data = facts(scan)
    path = DATA / "news.json"
    news = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"items": []}
    entry = {"date": scan["date"], "written_at": datetime.now(timezone.utc).isoformat(timespec="minutes")}
    if not data:
        entry.update(headline="Hôm nay không có dữ liệu hay bài báo mới liên quan tới các thiên thể trên bản đồ.", items=[], model=None)
    else:
        token = os.environ.get("GITHUB_TOKEN")
        try:
            if not token:
                raise RuntimeError("không có GITHUB_TOKEN")
            model = pick_model(token)
            entry.update(ask_model(token, model, data), model=model)
            print(f"Đã tóm tắt bằng {model}: {len(entry['items'])} mục")
        except Exception as exc:  # dự phòng: bản tin liệt kê, không AI
            print(f"Không gọi được AI ({exc}); ghi bản tin dạng liệt kê")
            entry.update(headline=f"{len(data)} mục mới (chưa tóm tắt bằng AI).", model=None,
                         items=[{"title": d["kind"], "summary": d["text"][:300], "objects": d["objects"], "url": d["url"]} for d in data])
    news["items"] = [e for e in news.get("items", []) if e.get("date") != entry["date"]][-59:] + [entry]
    path.write_text(json.dumps(news, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Đã ghi {path.relative_to(ROOT)}")
    if os.environ.get("PR_BODY_PATH"):  # nội dung Pull Request cho GitHub Actions
        Path(os.environ["PR_BODY_PATH"]).write_text(pr_body(scan, entry), encoding="utf-8")


if __name__ == "__main__":
    main()
