# Cập nhật hằng ngày: quét dữ liệu, bản tin, yêu cầu quét

Web (`web/`, https://pdk05.github.io/exoplanet-hunting/) có 2 tab: **Quan sát** (bản đồ loại trừ) và **Tin tức** (bản tin hằng ngày + trợ lý "Hỏi tình hình"). Phần cập nhật chạy hoàn toàn trên GitHub, không cần gói AI trả phí.

## Luồng làm việc

```
07:00 hằng ngày (GitHub Actions, .github/workflows/daily-scan.yml)
  ├─ lấy issue đang mở có tiêu đề "[Yêu cầu quét]"
  ├─ scripts/09_daily_scan.py   NASA (hành tinh mới, TOI mới / đổi phân loại), arXiv astro-ph.EP, yêu cầu quét
  │                             → web/data/updates.json
  ├─ scripts/10_news_digest.py  tóm tắt tiếng Việt bằng GitHub Models (miễn phí); lỗi thì bản tin dạng liệt kê
  │                             → web/data/news.json
  └─ mở / cập nhật Pull Request "Cập nhật hằng ngày YYYY-MM-DD"
        ↓ chủ repo duyệt và merge (merge cũng đóng các issue yêu cầu quét đã xử lý)
  .github/workflows/pages.yml  chép web/ lên nhánh gh-pages (giữ nguyên ô sao không đơn data/nss/)
```

## Trợ lý "Hỏi tình hình"

Chạy ngay trong trình duyệt, **không gọi AI**: trả lời theo quy tắc từ dữ liệu web và bản tin.

| Hỏi | Trả lời |
|---|---|
| "hôm nay có gì mới?" | Bản tin mới nhất + số hành tinh / TOI / bài báo mới |
| "tình hình Kepler-452" (tên hệ, hành tinh, KOI-…, TOI-…, HIP …) | Lớp dữ liệu, lý do không đạt tiêu chí, tin mới liên quan, nút xem trên bản đồ |
| "vùng đang xem có gì?" | Đếm vật thể theo lớp trong vùng đang xem ở tab Quan sát, vật thể đáng chú ý, tin liên quan |
| "tìm thêm tin vùng này", "bổ sung dữ liệu Kepler-186" | Soạn sẵn GitHub Issue "[Yêu cầu quét]" (người dùng bấm gửi, cần tài khoản GitHub) |
| "sao giống Mặt Trời chưa ai theo dõi", "có hành tinh nào đạt chuẩn chưa?" | Từ lớp "chưa được theo dõi" và kết quả lọc |

## Yêu cầu quét

Không chờ 07:00: workflow chạy ngay khi có issue "[Yêu cầu quét]" **do chủ repo tạo**, hoặc khi chủ repo gắn nhãn `duyet-quet` cho issue của người khác (chống spam làm tốn lượt chạy). Issue chưa được duyệt vẫn được xử lý ở lần quét 07:00. Mỗi lần chạy cập nhật cùng một Pull Request "Cập nhật hằng ngày".

Không có GitHub Actions (vd. tài khoản bị khóa Actions) thì chạy ở máy cá nhân:

```bash
gh issue list --state open --search '"[Yêu cầu quét]" in:title' --json number,title,body > requests.json
.venv/Scripts/python scripts/09_daily_scan.py --days 2 --requests requests.json
PR_BODY_PATH=pr_body.md .venv/Scripts/python scripts/10_news_digest.py
```

Issue do trợ lý soạn có một khối máy đọc:

````
```yeu-cau-quet
{"kind": "object", "name": "Kepler-186"}
```
````
hoặc `{"kind": "region", "ra": 346.62, "dec": -5.04, "radius_deg": 1.5}` (bán kính tối đa 5°).

An toàn: script **chỉ đọc khối JSON này**, không đưa chữ tự do của issue cho AI. Vùng trời được truy vấn NASA bằng số (ô RA/Dec, tính khoảng cách góc trong Python); tên thiên thể chỉ dùng để tìm trên arXiv và trong dữ liệu web. Yêu cầu sai định dạng bị bỏ qua. Tối đa 10 yêu cầu mỗi ngày.

## Nút "Tóm tắt" và bài báo cũ

- Mỗi bài báo trên web có nút **Tóm tắt**: hiện tóm tắt tiếng Việt do GitHub Models viết sẵn trong lần quét (`web/data/paper_summaries.json`, 8 bài mỗi lần gọi, chỉ dựa trên tiêu đề và tóm tắt gốc). Bài chưa có thì hiện tóm tắt gốc.
- Yêu cầu quét tìm bài báo **mọi thời điểm**: arXiv (mới nhất) + [OpenAlex](https://openalex.org) (miễn phí, không cần khóa): bài được trích dẫn nhiều nhất (thường là bài nền tảng) và bài mới nhất. Chỉ nhận bài có tên thiên thể trong tiêu đề hoặc tóm tắt, đăng tạp chí hoặc arXiv (loại Zenodo, OSF… chưa qua bình duyệt). Giới hạn: bài mà OpenAlex không có tóm tắt (vd. nhiều bài *Science*) và tiêu đề không nêu tên thì không tìm thấy.

## Tab "Đã xác nhận"

Chỉ dành cho kết quả **đã xác nhận và chưa từng có tiền lệ**. Ba lớp lọc:

1. Lọc cứng: bài đã qua bình duyệt (OpenAlex: nguồn là tạp chí; arXiv: có `journal_ref` hoặc comment "accepted / published / in press").
2. AI (nhiệt độ 0) chỉ chọn bài mà chính tóm tắt nói "lần đầu" VÀ "đã xác nhận" (≥ 5σ, xác nhận độc lập; loại "candidate, tentative, hint, possible, evidence for…"), kèm hai câu trích. Script kiểm tra hai câu trích **có thật trong tóm tắt**, không có thì loại.
3. Đề xuất được ghi vào `web/data/confirmed.json` và liệt kê riêng trong Pull Request; chủ repo xóa mục không đạt trước khi merge.

## AI tóm tắt

- GitHub Models qua `https://models.github.ai/inference/chat/completions`, token `GITHUB_TOKEN` của Actions với quyền `models: read`. Miễn phí, có giới hạn tốc độ.
- Mô hình tự chọn trong danh mục hiện có; muốn cố định thì đặt biến repo `NEWS_MODEL` (Settings → Secrets and variables → Actions → Variables).
- AI chỉ được tóm tắt dữ liệu đưa vào; mục nào có link nguồn không nằm trong dữ liệu gốc bị bỏ. Vẫn cần người duyệt: kiểm tra số liệu, câu phóng đại, link.

## Cài đặt một lần

1. Settings → Actions → General → Workflow permissions: bật **"Allow GitHub Actions to create and approve pull requests"** (để workflow mở được Pull Request).
2. Chạy thử: tab Actions → "Quét hằng ngày" → Run workflow.

## Chạy ở máy cá nhân

```bash
.venv/Scripts/python scripts/09_daily_scan.py --days 7
.venv/Scripts/python scripts/10_news_digest.py          # không có GITHUB_TOKEN thì ra bản tin dạng liệt kê
```

Dữ liệu chính (bước 8) không dựng lại hằng ngày: lần quét chỉ thêm lớp "Mới cập nhật" trên bản đồ. Thỉnh thoảng chạy lại `scripts/08_sky_web.py` rồi `scripts/deploy_pages.py` ở máy cá nhân để lọc các thiên thể mới theo tiêu chí và cập nhật ô sao không đơn.
