# AGENT BRIEF — Định Giá Đất (bàn giao kỹ thuật)

Tài liệu này viết cho agent/AI hoặc dev tiếp nhận repo. Đọc hết trước khi sửa dòng đầu tiên.
Không có thông tin nội bộ nào bị lược bỏ ở đây: mọi thứ cần để vận hành đều nằm trong repo này.

## 0. Thứ tự đọc

1. `README.md` — tổng quan + dựng thử 5 phút
2. `docs/DATA-MODEL.md` — 4 collection, field, khoá dedupe, nguồn dữ liệu
3. `docs/OPERATIONS.md` — nạp bảng giá thật, cron cào, backup
4. `docs/DEPLOY-VPS.md` hoặc `docs/DEPLOY-DOCKER.md` — tuỳ hạ tầng
5. File này — hợp đồng + bất biến + backlog

## 1. Repo map

| Đường dẫn | Vai trò | Ai ghi vào |
|---|---|---|
| `frontend/` | React 19 + Vite + Tailwind, build ra `dist/` | dev |
| `frontend/src/lib/api.ts` | toàn bộ truy cập dữ liệu, base `/api` (tương đối) | dev |
| `frontend/src/lib/geo.ts` | parse toạ độ, chuyển VN-2000 → WGS84 | dev |
| `frontend/src/lib/geocode.ts` | địa chỉ → toạ độ (Nominatim + fallback đọc link Maps) | dev |
| `frontend/src/lib/ai.ts` | 5 provider AI, chạy hoàn toàn client-side | dev |
| `frontend/public/data/` | 3 file JSON hành chính, **bắt buộc giữ đường dẫn `/data/...`** | sinh tự động |
| `collector/` | Python 3.9+, chỉ thư viện chuẩn | dev |
| `schema/pb_collections.json` | nguồn sự thật của 4 collection | sửa bằng tay khi đổi schema |
| `scripts/` | init collection, export dữ liệu, backup | dev/ops |

## 2. Luồng dữ liệu

```
collect_mogi.py  →  data/listings.json  →  push.py  →  POST /api/collections/listings/records
import_landprice.py → data/bang-gia-dat.json → push.py → POST /api/collections/land_prices/records

GET /api/collections/listings/records?perPage=500&page=N   (frontend, mỗi collection 1 lần, cache trong store)
GET /data/provinces_new.json · provinces_old.json · old_to_new.json   (fetch tĩnh)
POST /api/collections/agent_runs/records                    (lưu 1 lần chạy AI)
POST|DELETE /api/collections/land_prices/records            (tab "Kho bảng giá": import CSV / xoá tay)
```

## 3. Hợp đồng dữ liệu

Chi tiết field: `docs/DATA-MODEL.md`. Tóm tắt khoá:

- `listings.url` — khoá dedupe duy nhất. Cào lại cùng tin → không tạo bản ghi mới.
- `land_prices` — khoá dedupe ghép:
  `province + province_old + ward + district_old + road + segment + land_type + effective_date`
  (đúng thứ tự này trong `collector/push.py:price_key`).
- `price_per_m2` **luôn là đồng/m²**, không phải nghìn đồng. `import_landprice.py` tự ×1000
  khi giá < 100.000.
- `land_prices.is_sample = true` → dữ liệu mẫu, UI hiện nhãn "MẪU".
  `decision_no` phải ghi số quyết định thật (ví dụ `45/2025/QĐ-UBND`), **không để chữ "MẪU"**
  trong bản ghi thật.
- `listings.kind` ∈ `dat | nha | khac`; `price_kind` ∈ `total | per_m2`.

## 4. Hợp đồng API mà frontend phụ thuộc

Đổi 4 thứ dưới đây = vỡ app, phải sửa cả frontend:

1. Base path `/api` (tương đối, cùng origin).
2. Tên 4 collection: `listings`, `land_prices`, `agent_runs`, `saved_points`.
3. Đường dẫn 3 file tĩnh `/data/provinces_new.json`, `/data/provinces_old.json`, `/data/old_to_new.json`.
4. Response dạng `{items: [...], page, perPage, totalItems, totalPages}` (mặc định PocketBase).

## 5. Bất biến — không được phá

- **I1.** Không hardcode domain, key, token trong source. App phải chạy được ở bất kỳ domain nào.
- **I2.** Key AI chỉ nằm ở `localStorage`; không gửi lên server, không log ra.
- **I3.** Không đổi đơn vị `price_per_m2` (đồng/m²) và không đổi nghĩa `price_kind`.
- **I4.** Bản ghi mẫu phải mang `is_sample=true`; không trộn số liệu mẫu vào bảng giá thật.
- **I5.** Collector chỉ dùng thư viện chuẩn của Python (không pip install) để chạy được trên máy sạch.
- **I6.** `push.py` phải idempotent: chạy lại N lần không sinh bản ghi trùng.
- **I7.** Bộ cào chạy ở nơi có IP Việt Nam; không chuyển sang chạy trên server app rồi kết luận "bị chặn".
- **I8.** Không thêm router/SSR vào frontend nếu không cần: hiện là SPA 1 trang, 5 tab bằng state.
- **I9.** Mọi thay đổi schema phải đi kèm cập nhật `schema/pb_collections.json` (để lần dựng sau tái lập được).
- **I10.** Mọi thay đổi phải qua mục 8 (nghiệm thu) trước khi báo xong.

## 6. Quyết định còn mở (chặn go-live)

**D1 — Quyền ghi: ĐÃ XỬ LÝ (cách B + C gộp).**
Bản đang chạy không còn để `createRule = ""`. Trạng thái hiện tại:

- `listings`, `land_prices`, `agent_runs`: `createRule = updateRule = deleteRule =
  @request.auth.email = "<email quản trị>"`, `listRule = viewRule = ""` (đọc vẫn mở).
- Có collection `users` (auth) với **một** tài khoản quản trị do người triển khai cấp;
  `createRule` của `users` đóng nên người lạ **không** tự đăng ký được.
- Frontend: tab `Kho bảng giá`, `AI Agent`, `Hệ thống` nằm sau màn đăng nhập
  (`components/AdminGate.tsx` + `lib/auth.tsx` + `lib/session.ts`). `Tra cứu` và `Toàn cảnh`
  vẫn mở cho khách. Token để trong `sessionStorage`, có `auth-refresh` khi mở tab mới,
  `lib/api.ts` tự gắn `Authorization` cho mọi request nên không phải sửa từng chỗ gọi.
- Đổi mật khẩu ngay trong tab `Hệ thống` (PATCH `users/records/{id}` với `oldPassword`),
  không cần vào admin UI của PocketBase.
- `push.py` đăng nhập theo thứ tự `users` → `_superusers` → `admins`, nên sau khi khoá ghi
  thì collector dùng chính tài khoản quản trị:

```
python3 collector/push.py --app https://<domain> --listings data/listings.json \
  --email <email quản trị> --password '<mật khẩu>'
```

Đã kiểm chứng trên bản live: POST ẩn danh → 400 `Failed to create record.`;
POST kèm token quản trị → 200 rồi xoá được; `totalItems` của `listings`/`land_prices`
giữ nguyên 705/30; đổi mật khẩu sai → 400, đúng → 200, mật khẩu cũ hết hiệu lực.

Nếu muốn **nhiều người cùng nhập liệu**: đổi rule thành `@request.auth.id != ""`
hoặc thêm danh sách email, rồi cấp thêm tài khoản trong `users` — không phải sửa frontend
(vì frontend chỉ quan tâm đã đăng nhập hay chưa). Áp rules bằng:
`python3 scripts/init-collections.py --app ... --email ... --password ... --force-rules`.

> ⚠️ Trong `schema/pb_collections.json` của gói này, email trong rule đang là placeholder
> `quantri@example.com`. **Thay bằng email quản trị của bạn** trước khi áp luật, nếu không
> sẽ không ai ghi được dữ liệu (kể cả bạn).

**Còn mở (không nghiêm trọng, đóng được trong 2 phút):**

| Chỗ hở | Hệ quả thực tế | Cách đóng |
|---|---|---|
| `users.createRule` vẫn mở | người lạ tạo được tài khoản trong `users`, **nhưng tài khoản đó không ghi được gì** (rule ghi gắn với email quản trị). Chỉ là rác trong DB | `/_/` → Collections → `users` → API Rules → để trống ô **Create** (chỉ superuser tạo được) |
| `saved_points` 3 rule ghi còn mở | collection này **frontend không dùng**; ai biết API cũng POST được rác | `/_/` → Collections → `saved_points` → Create/Update/Delete để trống, rồi xoá các bản ghi rác nếu có |

Cả hai đều không ảnh hưởng `listings` / `land_prices` / `agent_runs` — phần đã khoá đúng.

**D2 — Bảng giá nhà nước thật.** 30 dòng hiện tại là mẫu. Cần file quyết định (Excel/PDF) của
từng tỉnh → `import_landprice.py` → `push.py`. Không tự bịa số.

**D3 — Nơi đặt collector.** Máy cá nhân / VPS Việt Nam / proxy dân cư. Không đặt trên server app.

**D4 — Phiên bản PocketBase.** Mặc định trong `docker/Dockerfile.pb`: `0.23.12`.
Nếu di trú `pb_data` từ instance cũ, **phải dùng đúng phiên bản đã tạo ra nó**
(PocketBase tự nâng schema, không tự hạ). Sao lưu trước: `scripts/backup.sh`.

**D5 — Domain + TLS.** Caddy tự cấp Let's Encrypt, hoặc dùng LB của cloud.

## 7. Backlog (làm theo thứ tự, mỗi việc một commit)

| # | Việc | Nghiệm thu |
|---|---|---|
| B1 | Bật D1 (chọn A hoặc B) | POST ẩn danh vào `listings` trả 400/403 kèm `Failed to create record.` và `totalItems` không tăng; UI vẫn đọc/xem bình thường; `push.py --email/--password` vẫn đẩy được |
| B2 | Nạp bảng giá thật ≥ 1 tỉnh, xoá hết dòng `is_sample=true` | `curl -s "$APP/api/collections/land_prices/records?filter=is_sample=true"` → `totalItems: 0` |
| B3 | Thêm nguồn tin: homedy / alonhadat / nhatot | chạy `collect_*.py` mới → `push.py` → `totalItems` tăng, không trùng `url` |
| B4 | Proxy AI phía server (tuỳ chọn) | nếu provider chặn CORS: thêm route `/api/ai` bằng PocketBase JS hook, key vẫn không lưu server |
| B5 | Tự động lọc quận/huyện từ geocode (hiện chọn tay) | nhập 1 địa chỉ bất kỳ → dropdown quận tự đúng |
| B6 | Test tự động: 1 smoke test API + 1 test `push.py` idempotent | `python3 -m pytest` (hoặc unittest) xanh, chạy được offline trừ smoke test |

## 8. Nghiệm thu (bắt buộc trước khi báo xong)

```bash
# 1. API sống
curl -s $APP/api/health

# 2. Dữ liệu vào đủ
curl -s "$APP/api/collections/listings/records?perPage=1" | python3 -c "import json,sys;print(json.load(sys.stdin)['totalItems'])"

# 3. Bảng giá đọc được
curl -s "$APP/api/collections/land_prices/records?perPage=1" | python3 -c "import json,sys;print(json.load(sys.stdin)['totalItems'])"

# 4. Trang chủ + asset
curl -sI $APP/ | head -1
curl -s $APP/data/provinces_new.json | head -c 80

# 5. Build lại frontend không lỗi (nếu có sửa code)
cd frontend && npm ci && npm run build
```

`totalItems` phải bằng số bản ghi bạn đã nạp. `npm run build` phải exit 0 và sinh `dist/index.html`.

## 9. Bẫy đã biết (đừng mất thời gian phát hiện lại)

- **Cloudflare chặn POST batch** → `push.py` POST từng record, có delay. Đừng "tối ưu" thành batch.
- **Leaflet**: dùng tile OSM. CARTO dark cần API key, đã bỏ — đừng thêm lại.
- **`geocode.ts` gọi 2 dịch vụ ngoài**: Nominatim (rate limit ~1 req/s) và `r.jina.ai`
  (đọc link Google Maps). Cả hai đều có thể chết/đổi chính sách — nếu geocode hỏng, kiểm tra
  hai chỗ này trước khi sửa logic.
- **VN-2000**: hệ số chuyển đổi đã cài trong `geo.ts` (kinh tuyến trục 102→108). Sai kinh tuyến
  → lệch hàng trăm mét. Không tự đổi công thức nếu không có điểm khảo sát để đối chiếu.
- **Bình Thuận → Lâm Đồng** (sáp nhập 2025): dữ liệu hành chính đã ghép đúng. Đừng "sửa" về Khánh Hòa.
- **`agent_runs.result` là TEXT** chứa JSON string. Parse bằng `JSON.parse` có try/catch.
- **Đừng publish port 8090** ra ngoài; chỉ nginx/Caddy gọi nội bộ.
- **Đừng đổi `perPage` > 500** trong `api.ts`: PocketBase mặc định giới hạn, và frontend tự phân trang.

## 10. Cấm

- Không đưa key AI / token / mật khẩu vào repo, kể cả file `.env` mẫu.
- Không sửa `data/listings.json` để "làm đẹp" số liệu thống kê.
- Không đặt `is_sample=false` cho dữ liệu chưa có quyết định thật.
- Không thay kiến trúc (bỏ PocketBase, đổi sang SQL khác) trong lúc bàn giao — mọi thay đổi
  kiến trúc phải có quyết định của chủ dự án trước.
- Không báo "xong" khi chưa chạy mục 8.

---

# PHẦN V3 — bổ sung 2026-12-09 (Hồ sơ dự án + Video + Agent bảng giá NN)

## A. Module mới

| File | Vai trò | Hợp đồng |
|---|---|---|
| `frontend/src/lib/projects.ts` | Nhận diện đầu vào (toạ độ / link Maps / tên / link trang dự án), ghép hồ sơ, cắt dữ liệu thị trường theo địa chính | `resolveInput(raw, {aiFill})`, `buildProfile(raw, resolved, {aiFill})`, `marketAround({ward,district,province})`, `districtFromWard(province, ward)`, `loadProjects/saveProject/deleteProject` |
| `frontend/src/lib/projectsAi.ts` | Điền hồ sơ bằng AI, **bắt buộc có nguồn** | `makeAiFill(settings): AiFill` |
| `frontend/src/lib/video.ts` | Render video 6 cảnh trong trình duyệt | `renderProjectVideo({profile, aspect, brand, onProgress}): Promise<Blob>`, `downloadBlob` |
| `frontend/src/lib/landResearch.ts` | Chuỗi 3 agent tra bảng giá đất nhà nước | `runLandResearch({settings, province, area, landType, maxRows, onStep})` |
| `frontend/src/views/Project.tsx` | Tab "Hồ sơ dự án" | — |
| `frontend/src/views/LandResearch.tsx` | Tab "Bảng giá nhà nước" (admin) | — |
| `frontend/public/config/app-config.json` | Chỗ điền cấu hình sau khi deploy | xem §D |
| `collector/zoning/probe_layers.py` | Dò tile/WMS/GeoJSON thật của trang quy hoạch | `python probe_layers.py --url ... --out layers-found.json` |

## B. Bất biến mới (thêm vào §2, không được phá)

- **I11 — phạm vi giá phải trung thực.** `marketAround` trả `level` (`xa/phuong` | `quan/huyen` | `tinh`) và `local`.
  Khi `local = false` (khu vực chưa có tin, phải tụt lên tỉnh) **bắt buộc** hiện banner cảnh báo và đổi tiêu đề bảng
  thành "tin toàn tỉnh (tham chiếu)". Nghiêm cấm hiển thị giá toàn tỉnh như giá tại dự án.
- **I12 — không có nguồn = không có dòng.** Mọi dòng bảng giá nhà nước phải có `source_url` http(s) + `decision_no`;
  `landResearch.ts` loại dòng thiếu nguồn, loại giá ngoài khoảng 50.000 – 1.500.000.000 đ/m² (lỗi đơn vị).
  Không được nới lỏng để "cho đủ số".
- **I13 — hồ sơ không được bịa.** Trường không tìm thấy để trống và ghi vào `missing[]`. Không điền "đang cập nhật"
  vào dữ liệu, không suy diễn diện tích/quy mô/pháp lý.
- **I14 — video không tự thêm số.** Cảnh nào thiếu dữ liệu thì in "chưa nạp" / "—". Không nội suy để video đẹp.

## C. Hợp đồng 3 agent bảng giá (landResearch.ts)

```
Agent 1  pháp lý   -> {decisions:[{decision_no, effective, url}]}   chỉ giữ URL http(s) thật, tối đa 3
Agent 2  bóc bảng -> {rows:[...]}                                    mỗi dòng kèm source_url của quyết định
Agent 3  kiểm chứng-> loại: thiếu URL / giá vô lý / trùng dòng       giữ tối đa maxRows
```
Provider cần bật web: Gemini (`tools:[{google_search:{}}]`) hoặc Perplexity (`sonar-deep-research`).
Không có key → nút chạy báo thiếu key, **không** được tự sinh dữ liệu thay thế.

## D. Cấu hình sau khi deploy (`frontend/public/config/app-config.json`)

Sửa file này trên máy chủ, **không cần build lại**. Thứ tự ưu tiên: `localStorage` (người dùng nhập trong app)
> `config/app-config.json` > `DEFAULT_SETTINGS`.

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
Khuyến nghị: **để trống `ai.api_key`**, nhập trong tab Cài đặt (key nằm ở trình duyệt người dùng).

## E. Quy hoạch — trạng thái thật (không thay đổi so với v2)

- App đã có tab Bản đồ quy hoạch: nền Google 3 kiểu + lớp XYZ/WMS/GeoJSON bật-tắt-độ mờ + "Thêm lớp" thủ công.
- **Chưa có lớp quy hoạch thật** vì: qhviet trả dữ liệu sau đăng nhập; guland chặn IP datacenter (Cloudflare);
  cổng `.gov.vn` không phân giải từ ngoài VN. Không có "bản đồ nằm sẵn trong source code" của các trang đó.
- Đường đi đúng: `collector/zoning/probe_layers.py` chạy trên **IP Việt Nam**, đăng nhập 1 lần, bắt request thật
  → ra `layers-found.json` → dán URL vào tab Quy hoạch, hoặc lưu vào `public/data/layers.json`.

## F. Kiểm chứng đã chạy (đừng tin lời khai, chạy lại)

```bash
cd frontend && node scripts/verify-ui.mjs      # local: dựng dist + chromium, có xuất video thật
cd frontend && node scripts/peek.mjs           # đọc số liệu live (đổi BASE nếu cần)
```
Kết quả phiên 2026-12-09: build OK · video 42s = 24,7 MB · live 764 tin · 0 pageerror.
