# PRD — Định Giá Đất (Nền tảng định giá & tra cứu giá đất Việt Nam)

| | |
|---|---|
| **Phiên bản** | 1.0 |
| **Ngày** | 2026-12-09 |
| **Chủ dự án** | a (chủ tài khoản) |
| **Trạng thái** | Đã có bản chạy thật (v3) — tài liệu này là chuẩn để triển khai lại độc lập trên cloud riêng |
| **Bản tham chiếu** | https://dinhgia-m6q2.web.zaka.live |
| **Gói kèm theo** | `giadat-deploy-kit.zip` (source + dist + collector + schema + scripts + docs) |

---

## 0. Cách dùng tài liệu này

- **Người đọc (chủ dự án)**: đọc §1–§6 để nắm sản phẩm làm được gì, §12 để biết thứ tự làm tiếp.
- **Agent/dev nhận bàn giao**: đọc `AGENT-PROMPT.md` (khối dán) → `DEPLOY-PLAYBOOK.md` (lệnh copy-paste) → tài liệu này (§7–§15 là hợp đồng kỹ thuật và ràng buộc).
- Mọi yêu cầu trong tài liệu này đều **kiểm chứng được bằng lệnh hoặc bằng mắt**. Không có yêu cầu dạng "chạy tốt", "ổn định", "thân thiện" mà không kèm cách nghiệm thu.

Ba tài liệu đi kèm, phân vai rõ:

| File | Dùng cho ai | Nội dung |
|---|---|---|
| `PRD.md` | người + agent | Sản phẩm là gì, phải đạt gì, cấm gì |
| `DEPLOY-PLAYBOOK.md` | người triển khai / agent | Lệnh copy-paste từ VPS trắng → chạy |
| `AGENT-PROMPT.md` | agent AI | Khối dán nguyên văn, chia 6 nhiệm vụ có cổng nghiệm thu |

---

## 1. Tóm tắt sản phẩm

Web app tra cứu và định giá đất Việt Nam. Người dùng nhập **một địa điểm bằng bất kỳ cách nào** (toạ độ GPS, link Google Maps, toạ độ VN-2000 trên sổ đỏ, hoặc gõ địa chỉ / tên dự án) và nhận về:

1. **Địa chính 2 lớp**: phường/xã + tỉnh theo đơn vị hành chính **mới** (sau sáp nhập 2025), kèm đơn vị **cũ** (quận/huyện, tỉnh trước sáp nhập).
2. **Giá nhà nước**: giá đất theo bảng giá do UBND tỉnh ban hành — kèm số quyết định, ngày hiệu lực, link nguồn.
3. **Giá thị trường**: trung vị + P25–P75 + số tin, tính từ tin rao bán thật, có danh sách tin để đối chiếu.
4. **Biên chênh** giữa giá thị trường và giá nhà nước (%).
5. **Hồ sơ dự án** (nếu nhập là dự án): chủ đầu tư, quy mô, pháp lý, tiến độ, ranh dự án trên bản đồ.
6. **Video báo cáo** xuất ngay trên trình duyệt, không giới hạn số lần, không cần API trả phí.
7. **Bản đồ quy hoạch**: nền Google thật + lớp quy hoạch (XYZ/WMS/GeoJSON) bật/tắt/đổi độ mờ.

---

## 2. Vấn đề & cơ hội

| Vấn đề của người mua/bán/đầu tư đất | Hệ quả |
|---|---|
| Giá nhà nước nằm rải rác trong hàng trăm quyết định PDF của 34 tỉnh, mỗi tỉnh một biểu mẫu | Không ai tra được nhanh; môi giới nói giá miệng |
| Giá thị trường chỉ có trong tin đăng, không ai tổng hợp thành phân phối | Không biết tin đang rao là cao hay thấp so với khu vực |
| Địa chính vừa sáp nhập tỉnh/xã (2025) | Cùng một thửa đất có 2 tên; tra sai đơn vị là lệch giá |
| Bản đồ quy hoạch khoá sau đăng nhập | Người mua không tự kiểm được thửa có bị quy hoạch hay không |

Cơ hội: gộp cả 4 lớp dữ liệu trên vào **một điểm tra**, xuất được báo cáo/video để dùng ngay trong tư vấn khách hàng.

---

## 3. Mục tiêu & phi mục tiêu

### 3.1 Mục tiêu (đo được)

| # | Mục tiêu | Chỉ số | Hạn |
|---|---|---|---|
| G1 | Tra 1 điểm ra kết quả đầy đủ | ≤ 3 giây từ lúc nhập đến lúc có 3 thẻ số | 100% điểm thuộc 45 tỉnh có dữ liệu |
| G2 | Không bao giờ hiển thị số sai bản chất | 0 trường hợp giá toàn tỉnh bị trình bày như giá tại thửa | kiểm bằng test I11 |
| G3 | Bảng giá nhà nước có nguồn | 100% dòng có `source_url` + `decision_no` | trước go-live |
| G4 | Xuất video | ≥ 1 video 16:9 và 1 video 9:16 xuất thành công trên Chrome desktop + mobile | trước go-live |
| G5 | Triển khai độc lập | Agent lạ dựng lại từ gói này trên VPS trắng trong ≤ 30 phút, không hỏi lại | 1 lần chạy thử |

### 3.2 Phi mục tiêu (không làm trong v1)

- Không định giá tự động từng thửa đất (không có dữ liệu đường biên thửa).
- Không phải sàn giao dịch, không đăng tin, không liên hệ người bán.
- Không dự báo giá tương lai bằng mô hình ML.
- Không cung cấp giá "realtime" cho giá nhà nước — giá nhà nước theo quyết định, có ngày hiệu lực.
- Không lưu key AI trên server.

---

## 4. Người dùng & hành trình

| Persona | Việc cần làm | Điểm chạm |
|---|---|---|
| **Môi giới bán đất** | Khách hỏi "đất này giá bao nhiêu", cần con số + dẫn chứng trong 1 phút | Tra cứu → Hồ sơ dự án → Xuất video gửi khách |
| **Nhà đầu tư cá nhân** | So sánh 3–5 khu vực trước khi xuống tiền | Toàn cảnh → Bảng giá thị trường → Tra cứu |
| **Người mua để ở** | Kiểm tra thửa có nằm trong quy hoạch không, giá có bị hét không | Quy hoạch → Tra cứu (danh sách tin) |
| **Chủ dự án / chủ shop BĐS** | Tạo hồ sơ dự án + video marketing | Hồ sơ dự án → Xuất video |
| **Quản trị nội bộ** | Nạp bảng giá nhà nước, chạy agent deep-research, khoá quyền ghi | Bảng giá nhà nước, Kho bảng giá, Hệ thống |

**Hành trình chính (J1) — tra 1 thửa từ link Google Maps**
1. Mở tab **Tra cứu**, dán link Maps dài.
2. App đọc toạ độ → geocode → ra `Phường Mũi Né · Tỉnh Lâm Đồng` (+ địa chính cũ nếu có).
3. Ba thẻ: giá nhà nước / giá thị trường (trung vị, P25–P75) / biên chênh.
4. Nếu khu vực < 3 tin: banner đỏ "chưa có tin tại khu vực — số liệu toàn tỉnh (tham chiếu)".
5. Danh sách tin rao bán cùng khu vực, bấm ra bài gốc.

**J2 — hồ sơ dự án + video**: nhập tên dự án → hồ sơ + ranh trên bản đồ → Xuất video 9:16 → tải `.webm` (đổi MP4 bằng 1 lệnh ffmpeg).

**J3 — quản trị nạp bảng giá**: đăng nhập → tab **Bảng giá nhà nước** → chọn tỉnh, chạy 3 agent → soi từng dòng có `source_url` → nạp vào kho → xoá dòng mẫu.

---

## 5. Phạm vi phát hành

| Hạng mục | v1 (bản này) | Ghi chú |
|---|---|---|
| Tra cứu 4 dạng toạ độ | ✅ | toạ độ, link Maps, VN-2000, địa chỉ |
| Giá thị trường (trung vị/P25–P75) | ✅ | 764 tin thật, 45 tỉnh, 330 xã/phường |
| Toàn cảnh xếp hạng tỉnh | ✅ | ưu tiên nhóm đất ở khi đủ mẫu |
| Hồ sơ dự án | ✅ | 4 dạng nhập, trường thiếu để trống |
| Xuất video | ✅ | canvas + MediaRecorder, `.webm` |
| Bản đồ quy hoạch | ✅ khung + nền Google thật | lớp quy hoạch thật cần collector IP VN |
| Bảng giá nhà nước | ✅ luồng + agent | dữ liệu thật phải nạp theo quyết định |
| Quản trị + khoá ghi | ✅ | rule phía server, không chỉ ẩn UI |
| Đa ngôn ngữ | ❌ | tiếng Việt |
| App mobile native | ❌ | responsive web, thêm được vào màn hình chính |

---

## 6. Yêu cầu chức năng

Mỗi mục: **Mục đích → Đầu vào → Đầu ra → Quy tắc → Nghiệm thu (binary) → Trạng thái**.

### F1 — Tra cứu theo 4 dạng đầu vào

- **Đầu vào**: (a) `lat,lng`; (b) link Google Maps (dài/rút); (c) cặp toạ độ VN-2000 + chọn kinh tuyến trục; (d) chuỗi địa chỉ / tên dự án.
- **Đầu ra**: toạ độ WGS84, phường/xã, tỉnh mới, quận/huyện + tỉnh cũ, 3 thẻ giá, danh sách tin.
- **Quy tắc**:
  - VN-2000 → WGS84 dùng kinh tuyến trục 102°–108°, múi chiếu 3°, datum Ellipsoid Hoàng Quốc Việt (đã cài trong `src/lib/geo.ts`).
  - Không nhận diện được → báo lỗi rõ ràng, không đoán.
  - Bấm trực tiếp lên bản đồ cũng phải ra kết quả.
- **Nghiệm thu**:
  1. Dán `10.9333,108.2833` → ra Phường Mũi Né, Tỉnh Lâm Đồng.
  2. Dán link `https://maps.app.goo.gl/...` → cùng kết quả với (1).
  3. Nhập cặp VN-2000 hợp lệ → lệch < 30 m so với toạ độ GPS tương ứng.
  4. Gõ "Mũi Né, Phan Thiết" → ra đúng tỉnh **Lâm Đồng** (không phải Bình Thuận / Khánh Hòa).
- **Trạng thái**: ✅ (4 dạng chạy; VN-2000 cần đúng kinh tuyến trục).

### F2 — Giá thị trường theo khu vực

- **Đầu ra mỗi khu vực**: `n` (số tin), `median`, `p25`, `p75`, `min/max`, tách theo nhóm đất (ở / nông nghiệp / khác).
- **Quy tắc (bắt buộc)**:
  - Ưu tiên cấp **phường/xã**; < 3 tin thì tụt xuống **quận/huyện**; vẫn < 3 tin thì tụt **tỉnh** — nhưng khi tụt cấp phải trả cờ `local = false`.
  - `local = false` ⇒ **bắt buộc** banner cảnh báo + đổi tiêu đề bảng thành "tin toàn tỉnh (tham chiếu)".
  - Luôn hiện danh sách tin gốc (giá, diện tích, đ/m², loại đất, link).
  - Loại outlier đã xử lý ở tầng dữ liệu; không lọc thêm ở UI.
- **Nghiệm thu**:
  1. Một phường có ≥ 3 tin → hiện đúng số tin + trung vị, không banner.
  2. Một phường 0 tin → banner đỏ + tiêu đề "(tham chiếu)", **không** hiện giá như giá tại chỗ.
  3. Trung vị toàn quốc trên tab Toàn cảnh khớp `/data/v2/index.json` (sai số 0).
- **Trạng thái**: ✅.

### F3 — Toàn cảnh thị trường

- **Nội dung**: bảng xếp hạng 45 tỉnh theo trung vị giá/m² đất ở, KPI toàn quốc (số tin, số tỉnh, số xã/phường), phân bố theo quận.
- **Quy tắc**: ưu tiên `by_group.o` khi `n_o ≥ 2`, nếu không dùng trung vị tổng; hiện rõ đang xếp theo nhóm nào.
- **Nghiệm thu**: mở tab, mọi tỉnh bấm được → nhảy sang bảng giá tỉnh đó; không có tỉnh nào ra `NaN` hoặc `0`.
- **Trạng thái**: ✅.

### F4 — Bảng giá thị trường theo địa chính

- **Nội dung**: bảng theo phường/xã, lọc 3 cấp (tỉnh → quận cũ → xã), lọc loại đất (ODT/ONT/CLN/HNK/LUC/…).
- **Nghiệm thu**: đổi filter → số dòng và trung vị đổi theo; tổng dòng khi bỏ filter = số tin của tỉnh.
- **Trạng thái**: ✅ (8 loại đất).

### F5 — Hồ sơ dự án

- **Đầu vào**: tên dự án / link Maps / `lat,lng` / link trang dự án (batdongsan, guland, web CĐT). Tự nhận diện loại.
- **Đầu ra**: chủ đầu tư, diện tích, quy mô (block/căn), mật độ xây dựng, tầng cao, khởi công–bàn giao, pháp lý, tiện ích, toạ độ, địa chính cũ+mới, ranh dự án, giá NN / thị trường (trung vị, P25–P75) / biên chênh %, giá theo từng loại đất, danh sách tin trong dự án.
- **Quy tắc (I13)**: trường không tìm được thì **để trống** và ghi vào `missing[]`. Cấm điền "đang cập nhật", cấm suy diễn diện tích/quy mô/pháp lý. AI điền hồ sơ phải kèm nguồn, không nguồn thì bỏ.
- **Nghiệm thu**:
  1. Nhập 1 dự án có thật → có ít nhất 6 trường khác rỗng.
  2. Nhập 1 chuỗi vô nghĩa ("abcxyz123") → app báo không nhận diện được, không tạo hồ sơ rác.
  3. Hồ sơ không có số nào không truy được về dữ liệu (đối chiếu `missing[]`).
  4. Lưu/xoá dự án, mở lại vẫn còn.
- **Trạng thái**: ✅ (nhập + hồ sơ + lưu); ranh dự án hiện vẽ/suy từ dữ liệu, chưa lấy từ CĐT.

### F6 — Xuất video

- **Cơ chế**: render 6 cảnh bằng canvas trong trình duyệt → `MediaRecorder` → `.webm`. Không gọi server, không key, không giới hạn số lần.
- **Cảnh**: tiêu đề → bản đồ (vị trí dự án) → thẻ thông tin → mặt bằng giá (biểu đồ) → tin đang bán → kết luận.
- **Tuỳ chọn**: 16:9 hoặc 9:16, tên/watermark.
- **Quy tắc (I14)**: cảnh nào thiếu dữ liệu thì in "chưa nạp"/"—", cấm nội suy để video đẹp.
- **Nghiệm thu**: xuất 1 video 16:9 và 1 video 9:16; mở được bằng VLC/Chrome; thời lượng ≥ 20 s; không có cảnh trắng; `ffmpeg -i out.webm` đọc được.
- **Trạng thái**: ✅ (test live 42 s → ~25 MB).

### F7 — Bản đồ quy hoạch

- **Nền**: Google thật 3 kiểu (đường phố `lyrs=m`, vệ tinh `lyrs=s`, vệ tinh+nhãn `lyrs=y`), đổi ngay trên bản đồ.
- **Lớp phủ**: 3 kiểu nguồn — XYZ tile, WMS (GeoServer/ArcGIS), GeoJSON (tô màu theo `fill_field`). Mỗi lớp bật/tắt + kéo độ mờ; xếp theo nhóm SDĐ / Xây dựng / Phân khu; thêm lớp thủ công bằng URL, lưu ở máy người dùng.
- **Danh mục nguồn**: `public/data/layers.json` khai báo nguồn + trạng thái thật (`open` / `needs-account` / `blocked` / `needs-vn-ip`).
- **Nghiệm thu**: nền Google tải được ảnh tile; bật/tắt 1 lớp XYZ công khai thấy thay đổi; F5 không lỗi console.
- **Trạng thái**: ✅ khung + nền; ⏳ chưa có lớp quy hoạch thật (xem §15 GAP-2).

### F8 — Bảng giá nhà nước (kho + agent deep research)

- **Kho**: CRUD bảng giá, import CSV (có file mẫu tải về), mỗi dòng có tỉnh/tỉnh cũ/xã/quận cũ/đường/đoạn/loại đất/giá đ/m²/số QĐ/ngày hiệu lực/link nguồn/`is_sample`.
- **Agent (3 bước)**: ① tìm quyết định (tối đa 3 URL thật) → ② bóc bảng → ③ kiểm chứng, loại dòng thiếu nguồn / giá vô lý / trùng.
- **Quy tắc (I12)**: không có `source_url` http(s) + `decision_no` ⇒ **loại dòng**. Giá ngoài khoảng 50.000 – 1.500.000.000 đ/m² ⇒ loại (lỗi đơn vị). Cấm nới lỏng "cho đủ số". Dòng `is_sample=true` phải hiện nhãn MẪU và **không** được tính vào giá nhà nước hiển thị cho khách.
- **Nghiệm thu**:
  1. Import CSV 10 dòng → `totalItems` tăng 10, chạy lại → 0 trùng.
  2. Chạy agent khi chưa có key → báo thiếu key, **không** sinh dữ liệu.
  3. Chạy agent có key → mọi dòng còn lại đều có `source_url` bấm được.
  4. Xoá hết dòng mẫu → filter `is_sample=true` trả `totalItems: 0`.
- **Trạng thái**: ✅ luồng; ⏳ dữ liệu thật = 0 dòng (đúng thiết kế: từ chối số mẫu).

### F9 — Quản trị & khoá ghi

- **Đăng nhập**: 4 tab quản trị (Bảng giá NN, Kho bảng giá, AI Agent, Hệ thống) nằm sau màn đăng nhập; 5 tab tra cứu công khai.
- **Khoá phía server**: `listings`, `land_prices`, `agent_runs` — `create/update/delete` chỉ tài khoản quản trị; `list/view` mở cho khách.
- **Đổi mật khẩu**: trong tab Hệ thống, không cần vào `/_/`.
- **Nghiệm thu**:
  1. `POST` ẩn danh vào `listings` → 400/403 kèm `"Failed to create record."`, `totalItems` không tăng.
  2. `POST` kèm token quản trị → 200.
  3. Đổi mật khẩu: mật khẩu cũ hết hiệu lực, mật khẩu mới đăng nhập được.
  4. Người lạ không tự đăng ký được tài khoản có quyền ghi.
- **Trạng thái**: ✅ (2 chỗ hở nhỏ: `users.createRule`, `saved_points` — xem §15 GAP-3).

### F10 — Địa chính 2 lớp (cũ ↔ mới)

- **Dữ liệu**: 34 tỉnh/thành mới (3.321 phường/xã), 63 tỉnh cũ (696 quận/huyện), map cũ→mới suy từ dữ liệu.
- **Quy tắc**: mọi nơi hiển thị địa danh phải theo đơn vị **mới** làm chuẩn, đơn vị cũ hiện kèm trong ngoặc khi có. Bình Thuận ⇒ **Lâm Đồng** (không phải Khánh Hòa).
- **Nghiệm thu**: tra "Phan Thiết" → `Tỉnh Lâm Đồng`; tra "Bà Rịa" → `Tỉnh Hồ Chí Minh` (theo map sáp nhập); không tỉnh nào trả rỗng.
- **Trạng thái**: ✅.

---

## 7. Kiến trúc & hợp đồng kỹ thuật

### 7.1 Sơ đồ

```
[Máy/VPS có IP Việt Nam]                 [Cloud riêng của chủ dự án]              [Trình duyệt người dùng]
 collect_*  →  data/*.json  ──push──▶   PocketBase 0.23.12                        React SPA (dist/)
                                        ├ listings / land_prices                  ├ đọc /api (cùng origin)
                                        ├ agent_runs / saved_points               ├ đọc /data/*.json (tĩnh)
                                        └ phục vụ luôn dist (--publicDir)         └ gọi thẳng provider AI (key localStorage)
```

- **1 cổng duy nhất** (PocketBase `--publicDir` hoặc nginx/Caddy proxy) → không CORS, không cấu hình domain trong code.
- **Frontend tĩnh**: React 19 + Vite + Tailwind + Leaflet. Build ra `dist/` (55 file, ~2,1 MB; JS 506 KB, CSS 38 KB).
- **Dữ liệu thị trường** phục vụ dạng file tĩnh `data/v2/index.json` (10 KB) + `data/v2/prov/<slug>.json` (lớn nhất 44 KB) → tải nhanh, không cần query DB cho phần đọc.
- **Kho PocketBase** dùng cho: bảng giá nhà nước, agent runs, CRUD quản trị.

### 7.2 Hợp đồng API (không được đổi nếu không sửa cả 2 phía)

| Hạng mục | Giá trị |
|---|---|
| Base | `/api` (tương đối, cùng origin) |
| Collections | `listings`, `land_prices`, `agent_runs`, `saved_points`, `users` |
| Response | `{items, page, perPage, totalItems, totalPages}` (mặc định PocketBase) |
| File tĩnh bắt buộc | `/data/provinces_new.json`, `/data/provinces_old.json`, `/data/old_to_new.json`, `/data/v2/index.json`, `/data/v2/prov/*.json`, `/data/layers.json`, `/config/app-config.json` |
| Giới hạn | `perPage` ≤ 500 (frontend tự phân trang) |

### 7.3 Schema 4 collection

| Collection | Field chính |
|---|---|
| `listings` | source, url (khoá dedupe), title, addr, district, province, area_m2, price_vnd, price_per_m2, price_kind, posted_text, image, kind, collected_at, lat, lng |
| `land_prices` | province, province_old, ward, district_old, road, segment, land_type, price_per_m2, decision_no, effective_date, source_url, note, is_sample |
| `agent_runs` | query, provider, model, status, duration_ms, result (JSON string) |
| `saved_points` | name, lat, lng, addr, province, note |

Đơn vị: `price_per_m2` **luôn là đồng/m²**. `listings.kind` ∈ `dat|nha|khac`; `price_kind` ∈ `total|per_m2`.

### 7.4 Cấu hình sau deploy — `config/app-config.json`

Không cần build lại. Ưu tiên: `localStorage` (người dùng nhập trong app) > `config/app-config.json` > default.

```json
{
  "pocketbase_url": "",
  "admin_email": "",
  "ai": { "provider": "gemini", "model": "gemini-2.5-flash", "base_url": "", "api_key": "" },
  "map": { "google_api_key": "" },
  "collector": { "endpoint": "" },
  "brand": { "name": "Định Giá Đất", "video_watermark": "" }
}
```

Khuyến nghị: **để trống `ai.api_key`** — người dùng nhập trong tab Cài đặt, key nằm ở trình duyệt.

---

## 8. Yêu cầu phi chức năng

| Nhóm | Yêu cầu | Cách nghiệm thu |
|---|---|---|
| Hiệu năng | TTFB < 400 ms; bảng giá tỉnh render < 1,5 s trên 4G; bundle JS ≤ 600 KB | Lighthouse / Network tab |
| Dung lượng | Toàn bộ `dist` ≤ 5 MB | `du -sh dist` |
| Mobile | 360 px không tràn ngang; sidebar thành thanh dưới | Chrome device toolbar + máy thật |
| Trình duyệt | Chrome/Edge/Safari/Firefox bản hiện hành; Safari iOS hỗ trợ `MediaRecorder` từ 14.1 | mở thật 4 trình duyệt |
| Khả dụng | Uptime ≥ 99,5%; health check 5 phút/lần | uptime monitor |
| Sao lưu | RPO ≤ 24 h; giữ 14 bản; backup **ra ngoài máy** | `scripts/backup.sh` + cron |
| Khôi phục | RTO ≤ 30 phút từ backup | diễn tập 1 lần |
| Log | Log ứng dụng có timestamp, không chứa key/token | `journalctl -u giadat` |
| Ngôn ngữ | Tiếng Việt, dấu đầy đủ, UTF-8 | soát UI |
| Truy cập | Không có màn hình nào bắt buộc đăng nhập để tra cứu | mở ẩn danh |

---

## 9. Bảo mật

| Hạng mục | Yêu cầu |
|---|---|
| Quyền ghi | Chỉ tài khoản quản trị (rule phía server, không chỉ ẩn UI) |
| Mật khẩu | ≥ 12 ký tự, đổi ngay sau khi cấp; không dùng mật khẩu mẫu trong tài liệu |
| Key AI | Chỉ `localStorage`; không gửi lên server; không log; không commit |
| Port nội bộ | `8090` chỉ bind `127.0.0.1`; firewall mở 22/80/443 |
| HTTPS | Bắt buộc, HSTS bật |
| Superuser | Tách khỏi tài khoản quản trị app; mật khẩu riêng |
| Dữ liệu cá nhân | Không thu thập thông tin người dùng; `saved_points` chỉ là điểm tra cứu |
| Nguồn dữ liệu | Chỉ dùng nguồn công khai; ghi link nguồn từng dòng bảng giá |

---

## 10. Chỉ số thành công (sau 30 ngày vận hành)

| Chỉ số | Mục tiêu |
|---|---|
| Số điểm tra / tuần | ≥ 50 |
| Tỉ lệ tra ra kết quả (không rỗng) | ≥ 85% |
| Số tỉnh có bảng giá nhà nước thật | ≥ 5 trong 30 ngày đầu |
| Số video xuất | ≥ 10 |
| Tỉ lệ dòng bảng giá có nguồn | 100% |

---

## 11. Roadmap

| Ưu tiên | Việc | Điều kiện xong |
|---|---|---|
| **P0** | Triển khai lên cloud riêng | `/api/health` OK, dữ liệu nạp đủ, HTTPS, đăng nhập quản trị chạy |
| **P1** | Nạp bảng giá nhà nước thật ≥ 1 tỉnh, xoá dòng mẫu | 0 dòng `is_sample=true`; mọi dòng có `decision_no` thật |
| **P1** | Đồng bộ kho `listings` với dataset v2 (764 tin) | schema có `ward`, `district_old`, `land_type`, `province_new`; `totalItems` = số đã nạp |
| **P1** | Cắm key AI, chạy thử 1 tỉnh | mọi dòng còn lại có `source_url` |
| **P2** | Thêm nguồn tin: homedy / alonhadat / nhatot / batdongsan | cùng hợp đồng dict, dedupe theo `url` |
| **P2** | Tăng mật độ tin Phan Thiết – Mũi Né | ≥ 20 tin trong bán kính 10 km |
| **P3** | Lớp quy hoạch thật | ≥ 1 lớp GeoJSON/WMS hiện trên bản đồ, có link nguồn |
| **P3** | Video nâng cao (Remotion trên VPS render, nhạc, map 3D) | xuất MP4 1080p, không cần key AI |
| **P4** | Tự suy quận từ geocode (bỏ dropdown) | nhập địa chỉ bất kỳ → quận đúng |
| **P4** | Test tự động: smoke API + push idempotent | pipeline xanh |

---

## 12. Rủi ro & giảm thiểu

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Nguồn tin chặn IP datacenter (403/Cloudflare) | Cao | Collector chạy IP Việt Nam; proxy dân cư; không đặt trên server app |
| Bảng giá nhà nước mỗi tỉnh một mẫu PDF | Cao | Agent 3 bước + import tay CSV; không tự bịa; mỗi dòng có nguồn |
| Địa chính sáp nhập tiếp tục thay đổi | Trung bình | Dữ liệu cũ/mới tách rời, map cũ→mới sinh tự động, có ngày `generated_at` |
| VN-2000 sai kinh tuyến trục → lệch hàng trăm mét | Trung bình | Bắt buộc chọn kinh tuyến trục; hiện toạ độ đã chuyển để người dùng đối chiếu |
| AI provider chặn CORS | Trung bình | 5 provider + endpoint riêng; có thể thêm proxy `/api/ai` (key vẫn không lưu server) |
| Quy hoạch khoá sau login | Cao | Chấp nhận: nhập URL lớp thủ công; collector bắt request thật trên IP VN |
| Dữ liệu mẫu bị dùng như thật | Cao | `is_sample` + nhãn MẪU + UI không hiển thị dòng mẫu cho khách |
| Người dùng hiểu "realtime" cho giá nhà nước | Trung bình | Ghi rõ ngày hiệu lực trên UI; không dùng chữ realtime cho giá NN |

---

## 13. Definition of Done (toàn dự án)

Chỉ được coi là **XONG** khi tất cả đúng, không diễn giải:

```bash
# 1. Hạ tầng
curl -s  https://<domain>/api/health                 # → {"message":"API is healthy.","code":200,...}
curl -sI https://<domain>/ | head -1                 # → HTTP/2 200
# 2. Dữ liệu
curl -s "https://<domain>/api/collections/listings/records?perPage=1" | grep -o '"totalItems":[0-9]*'
curl -s "https://<domain>/api/collections/land_prices/records?perPage=1" | grep -o '"totalItems":[0-9]*'
curl -s "https://<domain>/api/collections/land_prices/records?filter=is_sample=true" | grep -o '"totalItems":[0-9]*'   # → 0
# 3. Tĩnh
for f in data/provinces_new.json data/provinces_old.json data/old_to_new.json data/v2/index.json data/layers.json config/app-config.json; do
  printf "%-30s %s\n" "$f" "$(curl -s -o /dev/null -w '%{http_code}' https://<domain>/$f)"; done
# 4. Ghi ẩn danh phải bị chặn
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<domain>/api/collections/listings/records \
  -H 'Content-Type: application/json' -d '{"url":"https://x/1"}'   # → 400 hoặc 403
# 5. Build lại được (nếu có sửa frontend)
cd frontend && npm ci && npm run build && test -f dist/index.html && echo BUILD_OK
```

Và bằng mắt: 9 tab mở được, console không lỗi đỏ, mobile 360 px không tràn, tra "Mũi Né, Phan Thiết" ra `Tỉnh Lâm Đồng`, xuất được 1 video.

---

## 14. Cấm (bất biến — vi phạm là hỏng sản phẩm)

| # | Cấm |
|---|---|
| I1 | Hardcode domain / key / token trong source |
| I2 | Gửi key AI lên server hoặc log ra |
| I3 | Đổi đơn vị `price_per_m2` (đồng/m²) hoặc nghĩa `price_kind` |
| I4 | Trộn số liệu mẫu vào bảng giá thật, hoặc để `is_sample=false` cho dữ liệu chưa có quyết định |
| I5 | Collector phụ thuộc thư viện ngoài (phải chạy bằng Python chuẩn) |
| I6 | `push.py` không idempotent (chạy lại sinh bản ghi trùng) |
| I7 | Chạy collector trên server app rồi kết luận "bị chặn" |
| I8 | Thêm router/SSR khi chưa cần (đang là SPA 1 trang, state-based) |
| I9 | Đổi schema mà không cập nhật `schema/pb_collections.json` |
| I10 | Báo xong khi chưa chạy §13 |
| I11 | Hiển thị giá toàn tỉnh như giá tại thửa (khi `local=false` phải có banner) |
| I12 | Giữ dòng bảng giá thiếu `source_url` / `decision_no`; nới khoảng giá để "cho đủ số" |
| I13 | Bịa trường hồ sơ dự án; điền "đang cập nhật" vào dữ liệu |
| I14 | Video tự nội suy số khi thiếu dữ liệu |

Bổ sung cấm về vận hành:
- Không sửa `data/*.json` để làm đẹp thống kê.
- Không publish port 8090 ra Internet.
- Không đổi kiến trúc (bỏ PocketBase) trong lúc bàn giao khi chưa có quyết định của chủ dự án.
- Không đưa mật khẩu/key thật vào repo, kể cả file mẫu.

---

## 15. Khoảng trống đã biết (known gaps — nói thật, không giấu)

| # | Gap | Ảnh hưởng | Cách xử lý |
|---|---|---|---|
| GAP-1 | Bảng giá nhà nước thật = **0 dòng** (30 dòng mẫu đã bị UI loại) | Người dùng chưa thấy giá NN thật | P1: nạp theo quyết định từng tỉnh, hoặc chạy agent 3 bước |
| GAP-2 | Chưa có lớp quy hoạch thật | Tab quy hoạch mới có nền + khung lớp | Collector bắt request trên IP VN → `layers.json` |
| GAP-3 | `users.createRule` và `saved_points` còn mở | Người lạ tạo được tài khoản rỗng / spam collection không dùng | Đóng trong `/_/` (2 phút) |
| GAP-4 | Kho `listings` (705 tin, schema v1) lệch với dataset tĩnh v2 (764 tin, có `land_type`, `ward`, `province_new`) | Tab Kho dữ liệu hiện số cũ; vài dòng diện tích sai (7,5 ha → 8 m²) | P1: thêm field vào schema rồi push `data/listings-v2.json` |
| GAP-5 | Mật độ tin Phan Thiết – Mũi Né rất thấp (2 tin) | Tra Mũi Né phải hiện banner tham chiếu | P2: thêm nguồn + cào khu vực |
| GAP-6 | Chọn quận vẫn là dropdown tay | Thêm 1 bước cho người dùng | P4: suy quận từ geocode |
| GAP-7 | Video là `.webm` | Một số nơi cần MP4 | 1 lệnh ffmpeg, hoặc P3 Remotion |

---

## 16. Glossary

| Thuật ngữ | Nghĩa trong tài liệu này |
|---|---|
| **ODT / ONT / CLN / HNK / LUC** | Loại đất: ở đô thị / ở nông thôn / cây lâu năm / cây hằng năm / lúa |
| **Giá nhà nước** | Giá trong bảng giá đất do UBND tỉnh ban hành theo quyết định, có ngày hiệu lực |
| **Giá thị trường** | Trung vị đ/m² tính từ tin rao bán thật đã chuẩn hoá và loại outlier |
| **Biên chênh** | (giá thị trường − giá nhà nước) / giá nhà nước × 100% |
| **local** | Cờ cho biết số liệu là tại khu vực hay phải tụt cấp lên tỉnh (tham chiếu) |
| **is_sample** | Dòng dữ liệu mẫu, không phải quyết định thật; UI không hiển thị cho khách |
| **VN-2000** | Hệ toạ độ quốc gia dùng trên sổ đỏ; cần kinh tuyến trục để chuyển sang WGS84 |
| **Sweep** | Chạy cùng một phép tính với nhiều ngưỡng để chọn ngưỡng (dùng trong dự án khác, không thuộc app này) |

---

## Phụ lục A — Yêu cầu chức năng ↔ file code

| F | File chính |
|---|---|
| F1 Tra cứu | `src/views/Lookup.tsx`, `src/lib/geo.ts`, `src/lib/geocode.ts` |
| F2 Giá thị trường | `src/lib/market.ts`, `src/lib/stats.ts` |
| F3 Toàn cảnh | `src/views/Atlas.tsx` |
| F4 Bảng giá theo địa chính | `src/views/Market.tsx` |
| F5 Hồ sơ dự án | `src/views/Project.tsx`, `src/lib/projects.ts`, `src/lib/projectsAi.ts` |
| F6 Video | `src/lib/video.ts` |
| F7 Quy hoạch | `src/views/Zoning.tsx`, `src/components/MapPanel.tsx`, `src/lib/mapLayers.ts`, `public/data/layers.json` |
| F8 Bảng giá NN | `src/views/LandResearch.tsx`, `src/lib/landResearch.ts`, `collector/import_landprice.py` |
| F9 Quản trị | `src/components/AdminGate.tsx`, `src/lib/auth.tsx`, `src/lib/session.ts`, `src/lib/api.ts` |
| F10 Địa chính | `public/data/provinces_new.json`, `provinces_old.json`, `old_to_new.json`, `src/lib/market.ts` |

## Phụ lục B — Số liệu thật của bản đang chạy (đối chiếu khi nghiệm thu)

| Hạng mục | Giá trị |
|---|---|
| Tin thị trường (dataset tĩnh v2) | 764 tin / 810 thô / 782 giữ / 18 outlier |
| Tỉnh / xã-phường | 45 tỉnh · 330 xã-phường |
| Loại đất | 8 nhóm |
| Trung vị toàn quốc | ~14,87 triệu đ/m² (theo `index.json`) |
| Kho PocketBase `listings` | 705 tin (bản v1) |
| Kho `land_prices` | 30 dòng — **MẪU**, UI ẩn với khách |
| `dist` | 55 file · ~2,1 MB · JS 506 KB · CSS 38 KB |
| Video test | 42 s · ~25 MB `.webm` |

## Phụ lục C — Checklist nghiệm thu PRD (dán vào issue, tick từng dòng)

- [ ] §13 chạy đủ 5 nhóm lệnh, không lỗi
- [ ] F1: 4 dạng nhập đều ra kết quả; "Mũi Né, Phan Thiết" → Lâm Đồng
- [ ] F2: phường 0 tin → banner tham chiếu
- [ ] F3: không tỉnh nào NaN/0
- [ ] F5: hồ sơ có `missing[]`, không có số vô nguồn
- [ ] F6: xuất 16:9 + 9:16, mở được
- [ ] F7: đổi 3 nền Google, bật/tắt 1 lớp
- [ ] F8: import CSV, dedupe, chặn dòng thiếu nguồn
- [ ] F9: POST ẩn danh bị chặn, đổi mật khẩu OK
- [ ] §9 bảo mật: port 8090 không lộ, HTTPS + HSTS
- [ ] §8: mobile 360 px, 4 trình duyệt
- [ ] Backup chạy được và có bản ngoài máy
