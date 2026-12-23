"""Đưa web/ (bản đồ loại trừ, bước 8) lên GitHub Pages qua nhánh gh-pages.

Nhánh gh-pages chỉ chứa nội dung của web/, kể cả các ô sao không đơn Gaia (web/data/nss/, bị .gitignore trên main
vì nặng). Mỗi lần chạy tạo MỘT commit mới và đẩy đè (force) lên gh-pages, nên dữ liệu nhị phân cũ không tích tụ
trong lịch sử repo.

Cách chạy (sau scripts/08_sky_web.py):
    .venv/Scripts/python scripts/deploy_pages.py
Trang: https://<tài khoản>.github.io/exoplanet-hunting/ (bật Pages: Settings → Pages → nhánh gh-pages, thư mục /)
"""

import shutil
import subprocess
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"


def git(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def main():
    if not (WEB / "data" / "meta.json").exists():
        raise SystemExit("Chưa có web/data: chạy scripts/08_sky_web.py trước.")
    remote = git("remote", "get-url", "origin", cwd=ROOT)
    source = git("rev-parse", "--short", "HEAD", cwd=ROOT)
    with tempfile.TemporaryDirectory() as tmp:
        site = Path(tmp) / "site"
        shutil.copytree(WEB, site)
        (site / ".nojekyll").write_text("")  # tắt Jekyll: phục vụ nguyên các tệp tĩnh
        nss = site / "data" / "nss"
        print(f"Ô sao không đơn: {'có, ' + str(len(list(nss.glob('*.bin')))) + ' ô' if nss.exists() else 'CHƯA có (lớp này sẽ báo chưa dựng)'}")
        git("init", "-q", "-b", "gh-pages", cwd=site)
        git("add", "-A", cwd=site)
        git("-c", "core.autocrlf=false", "commit", "-q", "-m",
            f"Deploy web/ from {source} ({time.strftime('%Y-%m-%d %H:%M')})\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>", cwd=site)
        print("Đẩy lên gh-pages …")
        subprocess.run(["git", "push", "-f", remote, "gh-pages:gh-pages"], cwd=site, check=True)
    print("Xong.")


if __name__ == "__main__":
    main()
