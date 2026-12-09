# Vận hành

## 1. Cập nhật tin rao bán (cron)

Bộ cào phải chạy ở nơi có **IP Việt Nam** (máy cá nhân, VPS VN, hoặc proxy dân cư).
Chạy thẳng trên server app sẽ bị 403 từ mogi/nhatot/batdongsan.

**Linux / VPS VN** — thêm vào crontab (`crontab -e`), 6h sáng mỗi ngày:

```cron
0 6 * * * cd /home/you/giadat/collector && \
  python3 collect_mogi.py --out ../data/listings.json --pages 6 && \
  python3 push.py --app https://dinhgia.example.com --listings ../data/listings.json \
    >> /var/log/giadat-collect.log 2>&1
```

Có khoá quyền ghi thì thêm `--email ... --password ...` (hoặc export `PB_ADMIN_EMAIL`/`PB_ADMIN_PASSWORD`).

**Windows** — Task Scheduler, chạy `python`, đối số:
`collect_mogi.py --out ..\data\listings.json --pages 6` rồi lệnh `push.py` tương tự.

Tham số cào: `--provinces ha-noi,tphcm,khanh-hoa` (mặc định 16 tỉnh), `--pages 6` (~90 tin/tỉnh).
Đừng tăng luồng lên vài chục — dễ bị chặn; script đã có delay 0,6s/trang và 4 luồng.

## 2. Nạp bảng giá đất nhà nước (việc quan trọng nhất còn lại)

Hiện chỉ có 30 dòng **mẫu**. Quy trình cho mỗi tỉnh:

1. Tìm quyết định ban hành bảng giá đất trên cổng tỉnh hoặc `vbpl.vn`
   (từ khóa: "Quyết định bảng giá đất <tên tỉnh> 2025").
2. Tải Excel/PDF → xuất phần bảng ra CSV. Tên cột nào cũng được, script tự nhận diện
   tiếng Việt: `đường`, `đoạn`, `phường`, `quận`, `loại đất`, `giá`...
3. Chuyển sang JSON:

```bash
python3 import_landprice.py \
  --in bang_gia_dat_lam_dong.csv \
  --province "Tỉnh Lâm Đồng" --province-old "Tỉnh Bình Thuận" \
  --decision "45/2025/QĐ-UBND" --effective 2025-04-10 \
  --source "https://congbao.lamdong.gov.vn/..." \
  --out ../data/bang-gia-lam-dong.json
```

4. Đẩy lên app:

```bash
python3 push.py --app https://dinhgia.example.com --prices ../data/bang-gia-lam-dong.json
```

5. Kiểm tra file có cột `is_sample` = false và `decision_no` là số quyết định thật.
6. Khi đã có ≥1 tỉnh thật: xoá toàn bộ dòng mẫu (xem mục 5).

**Không tự bịa số.** Không đặt `is_sample=false` cho dữ liệu chưa có quyết định.
Giá nhà nước không "real-time": nó theo quyết định, có ngày hiệu lực. Khi tỉnh ban hành
quyết định mới → nạp thêm bản ghi mới (khoá dedupe có `effective_date` nên bản cũ vẫn giữ,
UI lấy bản mới nhất).

## 3. Sao lưu

```bash
# VPS / bare metal
bash scripts/backup.sh /opt/giadat/pb_data ./backups

# Docker
bash scripts/backup.sh ./var/pb_data ./backups
```

Nên chạy hằng ngày (cron 2h sáng) và đẩy bản backup ra ngoài máy (S3/B2/rclone).
`pb_data` chứa toàn bộ dữ liệu + tài khoản — mất là mất hết.

**Phục hồi**: dừng service → giải nén đè `pb_data` → khởi động lại. Phải dùng đúng
phiên bản PocketBase đã tạo ra bản backup đó.

## 4. Nâng cấp PocketBase

```bash
bash scripts/backup.sh /opt/giadat/pb_data ./backups     # 1. backup
sudo systemctl stop giadat                               # 2. dừng
# 3. thay binary mới (cùng thư mục, giữ nguyên pb_data)
sudo systemctl start giadat                              # 4. chạy lại - PB tự migrate
journalctl -u giadat -n 50 --no-pager                    # 5. xem log migrate
```

PocketBase tự nâng schema, **không tự hạ**. Hạ version sau khi đã chạy bản mới = phải restore backup.
Pin version trong `.env` / Dockerfile để build lặp lại được.

## 5. Xoá dữ liệu mẫu trước khi go-live

```bash
APP=https://dinhgia.example.com
python3 - <<'EOF'
import json, urllib.request
APP = "https://dinhgia.example.com"
rows = []
page = 1
while True:
    d = json.load(urllib.request.urlopen(f"{APP}/api/collections/land_prices/records?perPage=200&page={page}&filter=is_sample=true"))
    rows += d["items"]
    if page >= d["totalPages"]: break
    page += 1
print("dòng mẫu:", len(rows))
for r in rows:
    req = urllib.request.Request(f"{APP}/api/collections/land_prices/records/{r['id']}", method="DELETE")
    urllib.request.urlopen(req)
print("đã xoá")
EOF
```

Nếu đã khoá quyền ghi (khuyến nghị) thì xoá trong admin UI `/_/` cho nhanh.

## 6. Giám sát tối thiểu

| Việc | Cách |
|---|---|
| App còn sống | `curl -f -s $APP/api/health` trong cron 5 phút, fail thì báo Telegram/email |
| Dữ liệu mới về | đếm `listings` hôm nay vs hôm qua; cron cào mà `totalItems` không tăng 3 ngày → kiểm tra selector của trang nguồn |
| Dung lượng | `du -sh /opt/giadat/pb_data` (ảnh không lưu local nên tăng rất chậm) |
| Log | `journalctl -u giadat -f` hoặc `docker compose logs -f pb` |

## 7. Bảo mật — việc phải làm trước khi mở public

Xem `AGENT-BRIEF.md` mục D1. Tóm tắt: schema hiện để **quyền ghi mở cho tất cả**. Chọn 1 trong 3:

- **A** — chặn cả site sau Basic Auth (nginx/Cloudflare Access): nhanh nhất, hợp app nội bộ.
- **B** — khoá ghi, chỉ superuser ghi được; collector dùng `--email/--password`.
  Tab "Kho bảng giá" trên UI sẽ không import/xoá được nữa.
- **C** — thêm đăng nhập cho tab "Kho bảng giá" rồi mới khoá ghi.

Ngoài ra: đổi mật khẩu superuser mặc định, không publish port 8090, bật HTTPS, cân nhắc
giới hạn rate ở nginx nếu mở công khai.

## 8. Sự cố thường gặp

| Triệu chứng | Kiểm tra |
|---|---|
| Trang trắng | `dist` copy sai chỗ (`pb_public` phải chứa `index.html`), hoặc build lỗi |
| `502` / API lỗi | service `giadat` chết: `systemctl status giadat` |
| API trả `totalItems: 0` | chưa nạp dữ liệu, hoặc rules chặn đọc |
| `push.py` trả 403 | đã khoá quyền ghi nhưng thiếu `--email/--password` |
| `push.py` trả 400 "batch" | đang đi qua Cloudflare — script đã POST từng record, kiểm tra lại cấu hình proxy |
| Ảnh bản đồ không hiện | tile OSM bị chặn mạng — kiểm tra `MapPanel.tsx` |
| Geocode sai địa chỉ | Nominatim rate limit (1 req/s) — thử lại sau vài giây |
| Múi giờ lệch | `TZ=Asia/Ho_Chi_Minh` |
