# Bộ thu thập dữ liệu — Định Giá Đất

Ba script, không cần cài thêm gì ngoài Python 3.9+ (chỉ dùng thư viện chuẩn).

| File | Việc |
|---|---|
| `collect_mogi.py` | Cào tin bán đất/nhà từ mogi.vn, chuẩn hoá giá về đ/m² |
| `import_landprice.py` | Chuyển bảng giá đất của tỉnh (CSV) sang JSON đúng schema |
| `push.py` | Đẩy dữ liệu lên app, tự bỏ qua tin đã có |

## 1. Cào tin thị trường

```bash
python3 collect_mogi.py --out ../data/listings.json --pages 6
# đổi danh sách tỉnh: --provinces ha-noi,tphcm,khanh-hoa
```

Mỗi tỉnh lấy `--pages` trang, mỗi trang ~15 tin. `--pages 6` × 16 tỉnh ≈ 700 tin.
Script có delay 0,6s/trang và 4 luồng — đừng tăng lên vài chục luồng, dễ bị chặn.

## 2. Đẩy lên app

```bash
python3 push.py --app https://dinhgia-m6q2.web.zaka.live --listings ../data/listings.json
```

Chạy lại nhiều lần không bị trùng: script đọc danh sách url đang có trên app rồi bỏ qua
(bảng giá so theo bộ khoá province+ward+road+segment+land_type+effective_date).

Nếu instance đã khoá quyền ghi (khuyến nghị — xem `CHECKLIST.md`), truyền tài khoản superuser:

```bash
python3 push.py --app https://dinhgia.example.com --listings ../data/listings.json \
  --email admin@example.com --password 'mat-khau'
```
Hoặc dùng token có sẵn: `--token "<token>"` (biến môi trường `PB_ADMIN_EMAIL` /
`PB_ADMIN_PASSWORD` / `PB_TOKEN` cũng được). Không truyền gì thì script đẩy kiểu ẩn danh
(chỉ chạy được khi rules vẫn để mở).

## 3. Nạp bảng giá đất nhà nước

1. Vào cổng thông tin tỉnh / `vbpl.vn`, tải quyết định ban hành bảng giá đất (Excel/PDF).
2. Xuất phần bảng ra CSV. Cột nào có cũng được — script tự nhận diện tên tiếng Việt
   (`đường`, `đoạn`, `phường`, `quận`, `loại đất`, `giá`...).
3. Chuyển sang JSON:

```bash
python3 import_landprice.py \
  --in bang_gia_dat_lam_dong.csv \
  --province "Tỉnh Lâm Đồng" --province-old "Tỉnh Bình Thuận" \
  --decision "xx/2025/QĐ-UBND" --effective 2025-04-10 \
  --source "https://congbao.../quyet-dinh.pdf" \
  --out ../data/bang-gia-dat.json
```

4. Đẩy lên:

```bash
python3 push.py --app https://dinhgia-m6q2.web.zaka.live --prices ../data/bang-gia-dat.json
```

Lưu ý đơn vị: bảng giá nhà nước thường ghi **1.000 đ/m²** (ví dụ `12.500`).
Script tự nhân 1.000 nếu giá < 100.000. Nếu file đã ghi đ/m² đầy đủ thì giữ nguyên.

## 4. Chạy tự động

VPS (cron, 6h sáng mỗi ngày):

```cron
0 6 * * * cd /home/you/giadat/collector && python3 collect_mogi.py --out ../data/listings.json --pages 6 && python3 push.py --app https://dinhgia-m6q2.web.zaka.live --listings ../data/listings.json >> /var/log/giadat.log 2>&1
```

Windows (Task Scheduler): tạo task chạy `python` với 2 tham số trên, trigger hằng ngày.

## 5. Vì sao cào từ máy bạn, không cào từ máy chủ app

Máy chủ app nằm ở datacenter nước ngoài — các trang rao bán Việt Nam chặn IP datacenter
(batdongsan.com.vn và nhatot.com trả 403 ngay). Máy bạn / VPS Việt Nam có IP dân cư nên tỉ lệ
thành công cao hơn nhiều. App chỉ đọc kho dữ liệu, không tự đi cào.

## 6. Thêm nguồn mới

`collect_mogi.py` có hàm `crawl_province()` trả về list dict theo schema:

```
id, source, url, title, addr, district, province, area_m2, price_vnd,
price_per_m2, price_kind, posted_text, image, kind, collected_at
```

Muốn thêm trang khác (homedy, alonhadat, nhatot...) thì viết thêm 1 hàm trả về đúng dict đó,
gộp vào `all_rows` là xong — phần còn lại (chuẩn hoá, đẩy lên, thống kê) không phải sửa.
