# DEPLOY-CLOUDFLARE — Định Giá Đất trên Cloudflare Workers + D1

Đường triển khai **D** (bổ sung cho A/B/C trong DEPLOY-PLAYBOOK.md). Không cần VPS.

```
Trình duyệt ──HTTPS──▶ Cloudflare Worker "checkgiabds"
                        ├─ /api/*  → worker/src/index.ts  (API tương thích PocketBase 0.23)
                        │             └─ D1 "checkgiabds"  (listings, land_prices, agent_runs, saved_points, users)
                        └─ còn lại → Static Assets (frontend/dist, SPA fallback)
```

Vì sao không chạy PocketBase thật: Workers/Containers không có ổ đĩa bền → SQLite của PocketBase mất khi container khởi động lại.
Worker giữ **nguyên hợp đồng API PRD §7.2** (`/api/health`, `/api/collections/<c>/records`, `users/auth-with-password`,
`auth-refresh`, đổi mật khẩu) → frontend, `collector/push.py`, `tools/verify-live.sh` dùng nguyên, không sửa.

| PocketBase | Bản Cloudflare |
|---|---|
| `schema/pb_collections.json` | `worker/migrations/*.sql` (đổi schema phải sửa CẢ HAI — I9) |
| `scripts/init-collections.py` | `npx wrangler d1 migrations apply checkgiabds --remote` |
| `scripts/make-admin.py` | `node scripts/make-admin.mjs --email <ADMIN_EMAIL>` |
| rule `@request.auth.email = "..."` | secret `ADMIN_EMAIL` của Worker |
| superuser `/_/` | Cloudflare dashboard → D1 (không có trang `/_/`) |
| `backup.sh` | D1 Time Travel (30 ngày) + `wrangler d1 export` |

## 1. Lần đầu (máy có Node 20+)

```powershell
cd worker
npm ci
npx wrangler login                                  # hoặc $env:CLOUDFLARE_API_TOKEN="<token>"
npx wrangler d1 create checkgiabds                  # chép database_id vào wrangler.jsonc
npx wrangler d1 migrations apply checkgiabds --remote
npx wrangler secret put AUTH_SECRET                 # chuỗi ngẫu nhiên >= 32 ký tự
npx wrangler secret put ADMIN_EMAIL                 # email quản trị
node scripts/make-admin.mjs --email <ADMIN_EMAIL>   # tự sinh mật khẩu, in 1 lần
npx wrangler deploy
```

Nạp dữ liệu (idempotent, chạy lại → "sẽ đẩy: 0"):

```powershell
cd ../collector
python push.py --app https://<domain> --listings ../data/listings.json --email <ADMIN_EMAIL> --password <MK>
```

**KHÔNG** nạp `data/landprice-sample.json` (30 dòng MẪU) lên bản production.

## 2. Nghiệm thu

```bash
bash tools/verify-live.sh https://<domain>     # phải VERIFY_OK 15/15
```

## 3. Cập nhật

- Sửa frontend → `cd frontend; npm run build` → `cd ../worker; npx wrangler deploy`.
- Sửa `config/app-config.json` → sửa `frontend/public/config/app-config.json` + build + deploy (Static Assets là bất biến theo bản deploy).
- Đổi mật khẩu quản trị: trong app (tab Cài đặt) hoặc chạy lại `make-admin.mjs` (vô hiệu mọi token cũ).

## 4. Domain riêng

Dashboard → Workers & Pages → checkgiabds → Settings → Domains & Routes → Add Custom Domain
(domain phải nằm trong zone Cloudflare của cùng account). HTTPS + HSTS tự có.

## 5. Sao lưu / khôi phục

```powershell
npx wrangler d1 export checkgiabds --remote --output backups/giadat-$(Get-Date -f yyyyMMdd).sql
npx wrangler d1 time-travel restore checkgiabds --timestamp <ISO>      # quay lại thời điểm bất kỳ trong 30 ngày
```
