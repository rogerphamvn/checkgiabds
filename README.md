# Định Giá Đất — gói bàn giao

Web app tra cứu giá đất: nhập toạ độ / link Google Maps / toạ độ VN-2000 / địa chỉ →
ra **giá nhà nước**, **giá thị trường (trung vị, P25–P75)**, **biên chênh**, kèm danh sách
tin rao bán thật để đối chiếu.

Bản đang chạy tham chiếu: https://dinhgia-m6q2.web.zaka.live

Gói này đủ để đội của bạn dựng lại **độc lập trên cloud riêng**, không phụ thuộc hạ tầng cũ.

---

## 0. Bộ triển khai v4 — đọc theo thứ tự này

| File | Dùng để |
|---|---|
| `README-START.txt` | Định hướng 2 phút: trong gói có gì, 4 chỗ phải sửa, cái gì đã test |
| `PRD.md` | Yêu cầu sản phẩm: F1–F10 + tiêu chí nghiệm thu + 14 bất biến + known gaps |
| `DEPLOY-PLAYBOOK.md` | Lệnh copy-paste VPS trắng → chạy (PocketBase+Caddy / Docker / tĩnh) |
| `AGENT-PROMPT.md` | Khối dán cho agent AI (6 block, mỗi block có cổng nghiệm thu) |
| `tools/verify-live.sh` | Nghiệm thu 15 điểm bằng curl: `bash tools/verify-live.sh https://domain` |
| `scripts/make-admin.py` | Tạo tài khoản quản trị app + khoá quyền ghi (thay thao tác tay trong `/_/`) |

Thay đổi so với v3:

- Thêm `scripts/make-admin.py` — tạo `users` + tài khoản quản trị + áp rule ghi trong 1 lệnh, idempotent,
  tự kiểm chứng bằng POST ẩn danh (phải bị chặn).
- Thêm `tools/verify-live.sh` — 15 check, chạy được với mọi domain, không cần cài gì.
- Thêm `frontend/package-lock.json` — **bắt buộc** cho `docker compose build` (Dockerfile dùng `npm ci`);
  v3 thiếu file này nên build Docker sẽ fail ở bước COPY.
- Thêm `frontend/scripts/verify-ui.mjs` — kiểm giao diện bằng chromium (đã được AGENT-BRIEF §F nhắc tới).
- Thêm `data/listings-v2.json` — 810 bản ghi thô (764 dùng được); muốn đưa vào kho phải thêm field
  `ward`, `district_old`, `land_type`, `province_new` vào schema trước.
- Sửa `README` mục 1 cho khớp file thật trong gói.

## 1. Trong gói có gì

```
giadat-handover/
├── frontend/                 # React 19 + Vite + Tailwind (source + dist build sẵn)
├── collector/                # bộ cào dữ liệu (Python 3.9+, chỉ thư viện chuẩn)
│   ├── collect_mogi.py       # cào tin rao bán -> listings.json
│   ├── import_landprice.py   # CSV bảng giá đất của tỉnh -> JSON đúng schema
│   ├── push.py               # đẩy dữ liệu lên app (có dedupe, có auth)
│   └── README.md
├── schema/pb_collections.json  # 4 collection + rules, chuẩn PocketBase
├── data/
│   ├── listings.json           # 705 tin rao bán thật (mogi.vn, 14 tỉnh) — khớp schema v1
│   ├── listings-v2.json        # 810 bản ghi thô (764 dùng được) — cần thêm field vào schema trước khi push
│   └── landprice-sample.json   # 30 dòng bảng giá NHÀ NƯỚC — DỮ LIỆU MẪU
├── scripts/
│   ├── init-collections.py   # tạo collection từ schema (idempotent)
│   ├── make-admin.py         # tạo tài khoản quản trị + khoá quyền ghi (idempotent)
│   ├── pull-from-live.py     # kéo dữ liệu từ instance đang chạy (di trú)
│   └── backup.sh             # sao lưu pb_data, giữ 14 bản
├── tools/verify-live.sh      # nghiệm thu 15 điểm bằng curl (không cần cài gì)
├── docker/                   # Dockerfile.pb, Dockerfile.web, nginx.conf, Caddyfile
├── docker-compose.yml
├── .env.example
├── docs/
│   ├── DEPLOY-VPS.md         # dựng tay trên Ubuntu (PocketBase + Caddy) — 15 phút
│   ├── DEPLOY-DOCKER.md      # dựng bằng docker compose
│   ├── DATA-MODEL.md         # 4 collection, field, rules, nguồn dữ liệu
│   └── OPERATIONS.md         # cron cào dữ liệu, backup, nâng cấp, log
├── AGENT-BRIEF.md            # brief kỹ thuật cho agent/AI nhận bàn giao
├── AGENT-PROMPT.md           # khối dán cho agent (6 nhiệm vụ có cổng nghiệm thu)
├── PRD.md                    # yêu cầu sản phẩm + tiêu chí nghiệm thu
├── DEPLOY-PLAYBOOK.md        # lệnh copy-paste triển khai
├── README-START.txt          # đọc đầu tiên
└── CHECKLIST.md              # checklist trước khi mở cho người dùng thật
```

## 2. Kiến trúc — 3 khối, không có gì ẩn

```
[collector chạy ở máy có IP Việt Nam]      [cloud riêng của bạn]              [trình duyệt user]
  collect_mogi.py ──┐                    ┌──────────────────────┐
  import_landprice.py├─ push.py ───POST──▶│ PocketBase           │◀── /api ──── frontend tĩnh
                    │  (dedupe + auth)   │  listings            │              (nginx / Caddy)
                    └────────────────────│  land_prices         │
                                         │  agent_runs          │◀── gọi thẳng provider AI
                                         │  saved_points        │    (key ở localStorage)
                                         └──────────────────────┘
```

Ba điểm cần nhớ:

1. **Frontend gọi `/api` tương đối** → phải cùng domain với PocketBase (nginx/Caddy proxy).
   Đổi domain không cần sửa code, không cần build lại.
2. **Backend không giữ key AI.** Key nằm trong `localStorage` của người dùng; app gọi
   trực tiếp Gemini / OpenAI / Perplexity / OpenRouter / endpoint riêng.
3. **Bộ cào không chạy trên server app.** IP datacenter bị mogi/batdongsan/nhatot chặn 403.
   Cào ở máy/VPS Việt Nam rồi đẩy lên.

## 3. Dựng thử trong 5 phút (máy local)

```bash
docker compose up -d --build

# tạo superuser (chỉ lần đầu)
docker compose exec pb /pb/pocketbase superuser upsert admin@example.com 'MatKhauManh123'

# tạo 4 collection
python3 scripts/init-collections.py --app http://127.0.0.1:8080 \
  --email admin@example.com --password 'MatKhauManh123'

# nạp 705 tin thật
python3 collector/push.py --app http://127.0.0.1:8080 \
  --listings data/listings.json --email admin@example.com --password 'MatKhauManh123'
```

Mở http://127.0.0.1:8080 — tab **Tra cứu**, gõ `Mũi Né, Phan Thiết` là ra kết quả.

Lên production: xem `docs/DEPLOY-VPS.md` (không dùng docker) hoặc `docs/DEPLOY-DOCKER.md`.

## 4. Dữ liệu: cái nào thật, cái nào mẫu

| Dữ liệu | Trạng thái | Ghi chú |
|---|---|---|
| 705 tin rao bán | **THẬT** | cào từ mogi.vn, 694 tin chuẩn hoá được đ/m² |
| Danh mục hành chính | **THẬT** | 34 tỉnh mới (3.321 phường/xã) + 63 tỉnh cũ (696 quận/huyện), ghép cũ→mới tự động |
| Bảng giá đất nhà nước | **MẪU** (30 dòng) | `is_sample=true`, `decision_no = "MẪU - không phải quyết định thật"`. Phải nạp quyết định thật của từng tỉnh |
| `agent_runs`, `saved_points` | rỗng | do người dùng tạo khi chạy AI / lưu điểm tra cứu |

Nạp bảng giá thật: xem `docs/OPERATIONS.md` mục 2. Xoá dòng mẫu trước khi mở cho người dùng
thật — xem `CHECKLIST.md`.

## 5. Nghiệm thu (chạy đúng 4 lệnh này)

```bash
curl -s $APP/api/health
curl -s "$APP/api/collections/listings/records?perPage=1" | head -c 200
curl -s "$APP/api/collections/land_prices/records?perPage=1" | head -c 200
curl -sI $APP/ | head -1
```

Đạt khi: `API is healthy` · `totalItems` = 705 (hoặc số bạn đã nạp) · `200 OK`.

## 6. Đã kiểm chứng trên môi trường sạch (PocketBase 0.23.12)

Chạy thật, không phải "viết ra rồi để bạn tự thử":

| Việc | Kết quả |
|---|---|
| `init-collections.py` lần 1 | tạo 4 collection (listings 16 field, land_prices 13, agent_runs 6, saved_points 6) |
| `init-collections.py` lần 2 | `[bỏ qua]` cả 4 → idempotent |
| `push.py --listings` | 705/705 tin trong 14,5s |
| `push.py --listings` lần 2 | `sẽ đẩy: 0` → dedupe theo `url` đúng |
| `push.py --prices` + lần 2 | 30/30 rồi `sẽ đẩy: 0` → dedupe theo bộ khoá đúng |
| Khoá quyền ghi (D1-B) | POST ẩn danh bị chặn (`Failed to create record.`, `totalItems` không tăng), `push.py` có auth vẫn đẩy được, đọc công khai vẫn 200 |
| Đăng nhập quản trị + khoá ghi theo tài khoản (D1-B+C) | Ẩn danh POST `land_prices`/`listings` → 400; token quản trị → 200, xoá được; `Tra cứu`/`Toàn cảnh` vẫn 200 cho khách; 3 tab quản trị hiện màn đăng nhập; đổi mật khẩu xong mật khẩu cũ hết hiệu lực |
| PocketBase phục vụ frontend | `GET /` → 200 `text/html`, `GET /data/provinces_new.json` → 200 |

Nghĩa là đường deploy 1 cổng (`--publicDir` trỏ vào `dist`) đã chạy đúng như `docs/DEPLOY-VPS.md` mô tả.

### 6.1 Tài khoản quản trị

- Tạo **một** tài khoản trong collection `users` (email + mật khẩu ≥ 8 ký tự). `createRule`
  của `users` để đóng sau khi tạo, để người lạ không tự đăng ký.
- Mật khẩu cấp một lần, đổi ngay trong tab `Hệ thống` → khối **Mật khẩu quản trị**.
- Quên mật khẩu: vào `/_/` của PocketBase (superuser) sửa trong `users`, hoặc
  `scripts/init-collections.py` cấp lại. Không có chức năng "quên mật khẩu" qua email vì
  app không cấu hình SMTP.
- Collector đẩy dữ liệu bằng chính tài khoản này (`--email/--password`), không cần superuser.

## 7. Cái gì KHÔNG nằm trong gói này

- Không có key AI nào, không có tài khoản, không có cookie.
- Không có `pb_data` của instance đang chạy (dữ liệu do người dùng tạo trên đó:
  `agent_runs`, `saved_points`, các dòng bảng giá đã sửa tay). Cần thì kéo về bằng
  `scripts/pull-from-live.py` rồi nạp sang instance mới.
- Không có bảng giá đất thật của các tỉnh (phải nạp theo quyết định — xem `docs/OPERATIONS.md`).

Chi tiết kỹ thuật cho agent nhận bàn giao: **`AGENT-BRIEF.md`**.

---

## Cập nhật v3 (2026-12-09)

### Tab mới: Hồ sơ dự án
- Nhập **tên dự án / link Google Maps / lat,lng / link trang dự án** — tự nhận diện.
- Ra hồ sơ: chủ đầu tư, diện tích, quy mô, mật độ, tầng cao, tiến độ, pháp lý, toạ độ, địa chính cũ+mới.
- Giá: **nhà nước** (theo quyết định) · **thị trường** (trung vị + P25–P75) · **biên chênh %** · giá theo từng loại đất.
- Trường nào chưa có nguồn thì để trống và liệt kê ở dòng "Thiếu" — **không bịa**.

### Xuất video (không giới hạn, không tốn phí)
- Nút **Xuất video** ngay trong tab, chọn 16:9 hoặc 9:16.
- Render trong trình duyệt (canvas → `.webm`), 6 cảnh: tiêu đề → bản đồ → thông tin → mặt bằng giá → tin đang bán → kết luận.
- Muốn MP4: `ffmpeg -i out.webm -c:v libx264 -pix_fmt yuv420p out.mp4`.
- Muốn video đẹp hơn (map 3D, nhạc, hiệu ứng): xem `docs/VIDEO-STACK.md`.

### Tab Bảng giá nhà nước (quản trị)
- Chọn tỉnh → **Chạy deep research**: 3 agent (tìm quyết định → trích bảng → kiểm chứng).
- Chỉ dòng có `source_url` + không sai đơn vị mới được giữ và nạp vào kho.
- Cần API key có web grounding: Gemini (`google_search`) hoặc Perplexity (`sonar-deep-research`).

### Cấu hình sau khi deploy
Sửa `frontend/dist/config/app-config.json` (hoặc `frontend/public/config/app-config.json` rồi build) —
điền provider/model/collector endpoint. Không cần build lại. Xem `AGENT-BRIEF.md` §D.

### Quy hoạch
`collector/zoning/probe_layers.py` — chạy trên IP Việt Nam để bắt tile/WMS/GeoJSON thật của trang quy hoạch:

```bash
pip install playwright && python -m playwright install chromium
python collector/zoning/probe_layers.py --url https://qhviet.com --wait 25 --out layers-found.json
```
