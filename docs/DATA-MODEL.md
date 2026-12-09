# Mô hình dữ liệu

Backend: **PocketBase** (SQLite nhúng). 4 collection, schema ở `schema/pb_collections.json`.

## 1. `listings` — tin rao bán (giá thị trường)

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| `source` | text | `mogi.vn` (hiện tại) |
| `url` | text | **khoá dedupe**, duy nhất theo tin |
| `title` | text | tiêu đề tin |
| `addr` | text | địa chỉ thô từ trang nguồn |
| `district` | text | quận/huyện (cấp cũ) |
| `province` | text | tỉnh/thành |
| `area_m2` | number | diện tích m² |
| `price_vnd` | number | giá rao (đồng) — theo `price_kind` |
| `price_per_m2` | number | **đồng/m²**, null nếu không chuẩn hoá được |
| `price_kind` | text | `total` (tổng lô) hoặc `per_m2` |
| `posted_text` | text | ngày đăng dạng thô |
| `image` | text | URL ảnh |
| `kind` | text | `dat` / `nha` / `khac` |
| `collected_at` | text | thời điểm cào (ISO) |
| `lat`, `lng` | number | toạ độ nếu nguồn có (thường 0) |

Đọc: công khai. Ghi: qua `push.py`.

## 2. `land_prices` — bảng giá đất nhà nước

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| `province` | text | tỉnh **mới** (sau sáp nhập 2025), ví dụ "Tỉnh Lâm Đồng" |
| `province_old` | text | tỉnh cũ, ví dụ "Tỉnh Bình Thuận" |
| `ward` | text | phường/xã mới |
| `district_old` | text | quận/huyện cũ, ví dụ "TP. Phan Thiết" |
| `road` | text | tên đường |
| `segment` | text | đoạn đường (nếu quyết định có chia đoạn) |
| `land_type` | text | "Đất ở đô thị", "Đất nông nghiệp"... |
| `price_per_m2` | number | **đồng/m²** (bảng giá ghi 1.000đ/m² thì đã ×1000) |
| `decision_no` | text | số quyết định, ví dụ `45/2025/QĐ-UBND` |
| `effective_date` | text | ngày hiệu lực `YYYY-MM-DD` |
| `source_url` | text | link PDF/công báo |
| `note` | text | ghi chú |
| `is_sample` | bool | `true` = dữ liệu mẫu, UI hiện nhãn MẪU |

Khoá dedupe: `province + province_old + ward + district_old + road + segment + land_type + effective_date`.

## 3. `agent_runs` — nhật ký chạy dàn AI

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| `query` | text | câu hỏi / toạ độ người dùng tra |
| `provider` | text | `gemini` / `openai` / `perplexity` / `openrouter` / `custom` |
| `model` | text | tên model người dùng nhập |
| `status` | text | `ok` / `error` |
| `duration_ms` | number | thời gian chạy |
| `result` | text | **JSON dạng string** (parse có try/catch) |

Không chứa key. Không chứa prompt hệ thống.

## 4. `saved_points` — điểm tra cứu đã lưu

`name`, `lat`, `lng`, `addr`, `province`, `note`.

## 5. Dữ liệu hành chính (file tĩnh, không qua DB)

| File | Nội dung | Số lượng |
|---|---|---|
| `frontend/public/data/provinces_new.json` | 34 tỉnh/thành mới, 2 cấp (tỉnh → phường/xã) | ~3.321 phường/xã |
| `frontend/public/data/provinces_old.json` | 63 tỉnh cũ, 3 cấp (tỉnh → huyện → xã) | ~696 quận/huyện |
| `frontend/public/data/old_to_new.json` | bảng ghép đơn vị cũ → mới kèm `score`, `total` | — |

Được fetch lúc runtime từ `/data/...` và cache trong `admin.ts`. **Đổi tên file = vỡ app.**

Nguồn: `provinces.open-api.vn`, ghép cũ→mới bằng so khớp tên đã chuẩn hoá (bỏ dấu, bỏ
tiền tố `tỉnh/quận/huyện/phường/xã`). Ví dụ đã kiểm chứng: Bình Thuận → **Lâm Đồng**
(sáp nhập 1/7/2025), Phan Thiết/Mũi Né tra ra "Tỉnh Lâm Đồng".

## 6. Cách app tính giá

1. Toạ độ/địa chỉ → phường/xã + tỉnh (mới) và đơn vị cũ tương ứng.
2. **Giá nhà nước**: chọn dòng `land_prices` khớp `province` + `ward` + `road` (và `land_type`
   nếu người dùng chọn); lấy `price_per_m2` mới nhất theo `effective_date`.
   Không khớp → hiện "chưa có bảng giá", không nội suy bừa.
3. **Giá thị trường**: lọc `listings` quanh khu vực (tỉnh + quận/huyện), bỏ outlier,
   tính **trung vị** và **P25–P75** trên `price_per_m2`.
4. **Biên chênh**: `(thị trường − nhà nước) / nhà nước`.
5. Nếu bật dàn AI: 3 agent (pháp lý & bảng giá → thị trường → rủi ro) + 1 tổng hợp,
   kết quả ghi vào `agent_runs`.

## 7. Quy ước chuẩn hoá

- Tên đơn vị hành chính khi so khớp: bỏ dấu tiếng Việt, lowercase, bỏ tiền tố hành chính
  (`normalize()` trong `admin.ts`).
- Giá: luôn đồng/m². Bảng giá nhà nước ghi đơn vị nghìn đồng → ×1000 khi < 100.000.
- Thời gian: ISO 8601, timezone `Asia/Ho_Chi_Minh`.
