# DEPLOY PLAYBOOK — Định Giá Đất

Mục tiêu: từ **VPS trắng** đến **app chạy thật có HTTPS + dữ liệu + tài khoản quản trị**, chỉ copy-paste.
Thời gian: ~25 phút (chưa tính thời gian tải/cài).

> **Đã được chạy thật khi soạn tài liệu** (PocketBase 0.23.12): `init-collections.py` → `make-admin.py` → `push.py` (60 tin, có auth) → phục vụ `dist` bằng `--publicDir` → `tools/verify-live.sh` = **VERIFY_OK 15/15**, chạy lại 3 script đều idempotent (`[bỏ qua]`, `sẽ đẩy: 0`).
> **Chưa chạy trong môi trường soạn tài liệu**: `systemd`, `Caddy/HTTPS`, `docker compose` (máy soạn không có Docker). Phần này là cấu hình chuẩn, nếu lỗi xem §11.

---

## 0. Chọn đường

| Đường | Khi nào dùng | Cần gì | Ghi chú |
|---|---|---|---|
| **A. PocketBase + Caddy** (khuyến nghị) | VPS Ubuntu thường, muốn 1 cổng duy nhất | 1 vCPU / 1 GB RAM / 20 GB | Đơn giản nhất, đã test phần app |
| **B. Docker compose** | Cloud đã có Docker, muốn mô tả hạ tầng bằng file | Docker + compose | Có sẵn load balancer thì không cần Caddy |
| **C. Chỉ công khai (tĩnh)** | Chỉ cần tra cứu cho khách, không cần kho dữ liệu | bất kỳ host tĩnh | Mất 4 tab quản trị |

Đường A dùng cho phần còn lại của tài liệu; B và C ở §3, §4.

---

## 1. Chuẩn bị chung (dán 1 lần, dùng cho mọi lệnh sau)

```bash
# ===== SỬA 5 DÒNG NÀY =====
export DOMAIN="dinhgia.ten-cua-ban.com"          # domain đã trỏ A record về IP VPS
export SU_EMAIL="admin@ten-cua-ban.com"          # superuser PocketBase (quản trị hạ tầng)
export SU_PASS="DoiMatKhauNay-2026"              # >= 12 ký tự, đổi ngay
export ADMIN_EMAIL="quantri@ten-cua-ban.com"     # tài khoản quản trị app
export ADMIN_PASS="DoiMatKhauNay-2026"           # >= 8 ký tự (PocketBase yêu cầu)
# ==========================

export APP="https://$DOMAIN"
export PB_VERSION="0.23.12"
export KIT="$HOME/giadat-kit"                     # nơi giải nén gói
```

Kiểm tra DNS trước khi đi tiếp (phải ra đúng IP VPS):

```bash
dig +short "$DOMAIN"
```

Nếu chưa ra IP → dừng, sửa DNS trước. Caddy sẽ không cấp được chứng chỉ nếu DNS sai.

---

## 2. ĐƯỜNG A — PocketBase + Caddy (1 cổng)

### 2.1 Cài hệ thống

```bash
sudo apt update && sudo apt install -y curl unzip ca-certificates python3 ufw dnsutils
sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw --force enable
sudo useradd --system --create-home --home-dir /opt/giadat --shell /usr/sbin/nologin giadat || true
```

### 2.2 Lấy PocketBase + frontend

```bash
# Đổi amd64 -> arm64 nếu VPS ARM (uname -m xem kiến trúc)
curl -fsSL -o /tmp/pb.zip \
  "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_amd64.zip"
sudo unzip -o /tmp/pb.zip -d /opt/giadat && sudo chmod +x /opt/giadat/pocketbase

# Frontend: dùng dist có sẵn trong gói (không cần Node trên server)
sudo rm -rf /opt/giadat/pb_public
sudo cp -r "$KIT/frontend/dist" /opt/giadat/pb_public
sudo mkdir -p /opt/giadat/pb_data
sudo chown -R giadat:giadat /opt/giadat
```

### 2.3 systemd

```bash
sudo tee /etc/systemd/system/giadat.service >/dev/null <<'EOF'
[Unit]
Description=Dinh Gia Dat (PocketBase)
After=network.target

[Service]
Type=simple
User=giadat
Group=giadat
WorkingDirectory=/opt/giadat
ExecStart=/opt/giadat/pocketbase serve --http=127.0.0.1:8090 --dir=/opt/giadat/pb_data --publicDir=/opt/giadat/pb_public
Restart=always
RestartSec=3
LimitNOFILE=4096

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload && sudo systemctl enable --now giadat
sleep 2
sudo systemctl status giadat --no-pager | head -6
curl -s http://127.0.0.1:8090/api/health
```

Mong đợi: `{"message":"API is healthy.","code":200,...}`

### 2.4 HTTPS bằng Caddy

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
  | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
  | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
sudo apt update && sudo apt install -y caddy

sudo tee /etc/caddy/Caddyfile >/dev/null <<EOF
$DOMAIN {
    encode gzip
    reverse_proxy 127.0.0.1:8090
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options "nosniff"
        Referrer-Policy "strict-origin-when-cross-origin"
    }
}
EOF

sudo systemctl reload caddy && sleep 3
curl -sI "$APP/" | head -1
```

Mong đợi: `HTTP/2 200`. Nếu 502 → PocketBase chưa lên, xem §11.

### 2.5 Tạo superuser

```bash
sudo -u giadat /opt/giadat/pocketbase superuser upsert "$SU_EMAIL" "$SU_PASS" --dir=/opt/giadat/pb_data
```

### 2.6 Tạo kho dữ liệu + tài khoản quản trị app + khoá quyền ghi

```bash
cd "$KIT"

# (1) Sửa email quản trị trong schema: schema mặc định để placeholder quantri@example.com
#     Bắt buộc sửa, nếu không sẽ KHÔNG AI ghi được dữ liệu (kể cả bạn)
sed -i "s/quantri@example.com/$ADMIN_EMAIL/g" schema/pb_collections.json

# (2) Tạo 4 collection (idempotent, chạy lại không sao)
python3 scripts/init-collections.py --app "$APP" --email "$SU_EMAIL" --password "$SU_PASS"

# (3) Tạo tài khoản quản trị app + khoá create/update/delete về đúng tài khoản đó
python3 scripts/make-admin.py --app "$APP" \
  --su-email "$SU_EMAIL" --su-password "$SU_PASS" \
  --admin-email "$ADMIN_EMAIL" --admin-password "$ADMIN_PASS"
```

Mong đợi dòng cuối: `[ok] POST ẩn danh bị chặn (HTTP 400) — đúng`

> Script này thay toàn bộ thao tác tay trong `/_/`: tạo `users`, tạo tài khoản, đặt rule.
> Nếu muốn nhiều người cùng nhập liệu: sửa rule thành `@request.auth.id != ""` hoặc danh sách email, rồi chạy lại `init-collections.py --force-rules`.

### 2.7 Điền cấu hình sau deploy (không cần build lại)

```bash
sudo -u giadat tee /opt/giadat/pb_public/config/app-config.json >/dev/null <<EOF
{
  "pocketbase_url": "",
  "admin_email": "$ADMIN_EMAIL",
  "ai": { "provider": "gemini", "model": "gemini-2.5-flash", "base_url": "", "api_key": "" },
  "map": { "google_api_key": "" },
  "collector": { "endpoint": "" },
  "brand": { "name": "Định Giá Đất", "video_watermark": "" }
}
EOF
curl -s "$APP/config/app-config.json" | head -c 120
```

Để trống `ai.api_key` là **cố ý**: người dùng nhập key trong tab **Cài đặt**, key chỉ nằm ở trình duyệt.

---

## 3. ĐƯỜNG B — Docker compose

```bash
cd "$KIT"
cp .env.example .env
sed -i "s|^PB_VERSION=.*|PB_VERSION=$PB_VERSION|" .env
sed -i "s|^PB_ADMIN_EMAIL=.*|PB_ADMIN_EMAIL=$SU_EMAIL|" .env
sed -i "s|^PB_ADMIN_PASSWORD=.*|PB_ADMIN_PASSWORD=$SU_PASS|" .env
sed -i "s|^DOMAIN=.*|DOMAIN=$DOMAIN|" .env
sed -i "s|^WEB_PORT=.*|WEB_PORT=8080|" .env

docker compose up -d --build
docker compose ps

# superuser trong container
docker compose exec pb /pb/pocketbase superuser upsert "$SU_EMAIL" "$SU_PASS"

# kho dữ liệu + admin app (trỏ vào cổng nginx)
export APP="http://127.0.0.1:8080"
sed -i "s/quantri@example.com/$ADMIN_EMAIL/g" schema/pb_collections.json
python3 scripts/init-collections.py --app "$APP" --email "$SU_EMAIL" --password "$SU_PASS"
python3 scripts/make-admin.py --app "$APP" --su-email "$SU_EMAIL" --su-password "$SU_PASS" \
  --admin-email "$ADMIN_EMAIL" --admin-password "$ADMIN_PASS"
```

HTTPS: có load balancer → trỏ LB vào `8080`; không có → sửa domain trong `docker/Caddyfile` rồi `docker compose --profile tls up -d`.

---

## 4. ĐƯỜNG C — chỉ công khai (host tĩnh)

Dùng khi chỉ cần tab Tra cứu / Toàn cảnh / Bảng giá thị trường / Hồ sơ dự án cho khách.

```bash
# Nội dung cần đưa lên host tĩnh: toàn bộ frontend/dist
cd "$KIT/frontend" && npm ci && npm run build     # hoặc dùng dist có sẵn
# Upload dist/ lên Netlify / Vercel / Cloudflare Pages / nginx bất kỳ
```

Giới hạn (phải nói rõ với người dùng cuối): không có kho bảng giá, không có AI agent, không có đăng nhập, không lưu dữ liệu mới. Phần tra cứu vẫn đủ vì dữ liệu thị trường là file tĩnh.

---

## 5. Nạp dữ liệu

### 5.1 Dữ liệu thị trường (file tĩnh — bắt buộc để Tra cứu/Toàn cảnh có số)

`frontend/dist/data/v2/` đã có sẵn 764 tin. Nếu thay dữ liệu mới:

```bash
cd "$KIT"
python3 collector/dg/run.py --provinces all --pages 2 --detail --workers 4 --out data/listings-v2.json
python3 collector/build_dataset.py                       # sinh lại frontend/public/data/v2
cd frontend && npm run build                             # build lại dist
```

Rồi copy `dist` sang nơi phục vụ:

```bash
# Đường A
sudo rm -rf /opt/giadat/pb_public && sudo cp -r frontend/dist /opt/giadat/pb_public
sudo chown -R giadat:giadat /opt/giadat/pb_public
```

### 5.2 Kho PocketBase

```bash
cd "$KIT"

# 705 tin (schema v1 — khớp field hiện có của collection listings)
python3 collector/push.py --app "$APP" --listings data/listings.json \
  --email "$ADMIN_EMAIL" --password "$ADMIN_PASS"

# Bảng giá: CSV -> JSON -> push (file mẫu chỉ để xem luồng; XOÁ trước khi go-live)
python3 collector/import_landprice.py --csv data/bang-gia-dat.csv --out data/bang-gia-dat.json
python3 collector/push.py --app "$APP" --prices data/bang-gia-dat.json \
  --email "$ADMIN_EMAIL" --password "$ADMIN_PASS"
```

`push.py` idempotent: chạy lại → `sẽ đẩy: 0`.

> `data/listings-v2.json` (810 bản ghi thô, 764 dùng được) có thêm field `ward`, `land_type`, `land_group`, `province_new` mà **schema hiện tại chưa khai**. Muốn đưa vào kho: thêm 4 field đó vào `schema/pb_collections.json` → `init-collections.py` → push. Chưa thêm thì cứ dùng `data/listings.json`.

---

## 6. Collector chạy ở máy có IP Việt Nam (không đặt trên server app)

```bash
# trên máy/VPS Việt Nam, chỉ cần Python 3.9+ (không pip install)
cd "$KIT"
python3 -m dg.run --provinces lam-dong,dong-nai --pages 3 --detail --workers 4
python3 collector/push.py --app "$APP" --listings data/listings.json \
  --email "$ADMIN_EMAIL" --password "$ADMIN_PASS"
```

Cron 6h sáng hằng ngày:

```bash
( crontab -l 2>/dev/null; echo "0 6 * * * cd $HOME/giadat-kit && /usr/bin/python3 collector/dg/run.py --provinces all --pages 2 --detail >> collector.log 2>&1 && /usr/bin/python3 collector/push.py --app $APP --listings data/listings.json >> collector.log 2>&1" ) | crontab -
```

Windows: Task Scheduler → chương trình `python.exe`, tham số như trên, chạy 6:00.

---

## 7. Nghiệm thu (bắt buộc trước khi báo xong)

```bash
cd "$KIT"
bash tools/verify-live.sh "$APP"
```

Mong đợi dòng cuối: `VERIFY_OK 15/15`. Có `WARN no-sample-rows` là bình thường khi còn dòng mẫu (chưa tính FAIL, nhưng phải xoá trước khi mở public).

Kiểm bằng mắt (không thay được bằng lệnh):

1. Mở `$APP` → tab **Tra cứu** → nhập `10.9333,108.2833` → phải ra `Phường Mũi Né · Tỉnh Lâm Đồng`.
2. Nhập chuỗi rác `abcxyz123` → báo không nhận diện được, không tạo hồ sơ rác.
3. Tab **Hồ sơ dự án** → nhập 1 dự án → có hồ sơ → bấm **Xuất video** 16:9 → tải về mở được.
4. Tab **Bản đồ quy hoạch** → đổi 3 nền Google → bật/tắt 1 lớp.
5. Đăng nhập quản trị → 4 tab quản trị mở được → đổi mật khẩu → logout → đăng nhập lại bằng mật khẩu mới.
6. Thu nhỏ cửa sổ 360 px → không tràn ngang, menu thành thanh dưới.
7. Console (F12) → không có lỗi đỏ.

---

## 8. Backup — restore — nâng cấp

```bash
# Backup (đặt cron 02:00 hằng ngày)
cd "$KIT" && bash scripts/backup.sh /opt/giadat/pb_data /opt/giadat/backups
( crontab -l 2>/dev/null; echo "0 2 * * * bash $KIT/scripts/backup.sh /opt/giadat/pb_data /opt/giadat/backups >> /var/log/giadat-backup.log 2>&1" ) | crontab -

# Đẩy backup ra ngoài máy (bắt buộc — backup cùng ổ không tính là backup)
sudo apt install -y rclone && rclone config     # cấu hình S3/B2/Drive
rclone copy /opt/giadat/backups remote:giadat-backups

# Restore
sudo systemctl stop giadat
sudo rm -rf /opt/giadat/pb_data && sudo tar -xzf /opt/giadat/backups/pb_data-<stamp>.tar.gz -C /opt/giadat
sudo chown -R giadat:giadat /opt/giadat/pb_data
sudo systemctl start giadat

# Nâng cấp frontend (không đụng dữ liệu)
sudo rm -rf /opt/giadat/pb_public && sudo cp -r "$KIT/frontend/dist" /opt/giadat/pb_public
sudo chown -R giadat:giadat /opt/giadat/pb_public

# Nâng cấp PocketBase: backup trước, rồi thay binary, GIỮ NGUYÊN pb_data
# Không hạ phiên bản: pb_data do bản mới tạo ra không đọc được bằng bản cũ
```

---

## 9. Bảng lỗi thường gặp

| Triệu chứng | Nguyên nhân | Cách xử lý |
|---|---|---|
| `curl $APP` treo / 502 | PocketBase chưa lên | `sudo systemctl status giadat` → `journalctl -u giadat -n 50` |
| Caddy báo không cấp được chứng chỉ | DNS chưa trỏ đúng, hoặc 80/443 bị chặn | `dig +short $DOMAIN` phải ra IP VPS; mở 80/443 |
| `totalItems: 0` sau khi push | Chưa push, hoặc rule chặn đọc | `bash tools/verify-live.sh $APP` xem dòng nào FAIL |
| Push báo `Không có quyền ghi` | Sai email/mật khẩu quản trị, hoặc rule trỏ email khác | chạy lại `make-admin.py` với đúng `--admin-email` |
| `POST` ẩn danh trả 200 | Chưa khoá rule | `make-admin.py` (không dùng `--no-lock`) |
| Trang trắng, `#root` rỗng | Thiếu asset hoặc `dist` cũ | `curl -sI $APP/assets/index-*.js` → 200; copy lại `dist` |
| Ảnh bản đồ không tải | Google tile bị chặn ở mạng của người xem | thử mạng khác; app vẫn chạy, chỉ mất nền bản đồ |
| `npm run build` lỗi `tsc` | Sửa code thiếu type | `cd frontend && npx tsc -b` xem dòng lỗi đầu tiên |
| `init-collections` lỗi 400 field | Schema và PocketBase lệch phiên bản | giữ `PB_VERSION=0.23.12`, hoặc cập nhật schema trước khi nâng |
| PocketBase không lên sau khi đổi version | `pb_data` do bản mới hơn tạo | quay lại version cũ + restore backup |
| Video xuất ra 0 KB | Trình duyệt chặn `MediaRecorder` | dùng Chrome/Edge mới; Safari iOS ≥ 14.1 |
| Đăng nhập quản trị 405 | Gọi API sai đường dẫn (bản tĩnh) | mở đúng domain có `/api` (đường A/B), không phải host tĩnh |

---

## 10. Cái gì đã / chưa kiểm chứng

| Việc | Trạng thái |
|---|---|
| `init-collections.py` tạo 4 collection, chạy lại `[bỏ qua]` | ✅ chạy thật (PB 0.23.12) |
| `make-admin.py` tạo `users` + admin + khoá rule + chặn POST ẩn danh | ✅ chạy thật |
| `push.py` có auth sau khi khoá ghi, dedupe (`sẽ đẩy: 0`) | ✅ chạy thật (60 tin) |
| PocketBase phục vụ `dist` bằng `--publicDir` | ✅ chạy thật (15/15 PASS) |
| `tools/verify-live.sh` trên bản live công khai | ✅ chạy thật (`VERIFY_OK 15/15`) |
| `systemd`, `Caddy` cấp chứng chỉ | ⏳ chưa chạy trong môi trường soạn tài liệu |
| `docker compose build` | ⏳ chưa chạy (máy soạn không có Docker) |
| Collector trên VPS Việt Nam | ⏳ cần IP Việt Nam |

---

## 11. Checklist go-live (tick từng dòng)

- [ ] `bash tools/verify-live.sh $APP` → `VERIFY_OK 15/15`
- [ ] HTTPS bật, `curl -sI $APP/` → `HTTP/2 200`
- [ ] Port 8090 **không** mở ra Internet (`ss -lntp | grep 8090` chỉ thấy `127.0.0.1`)
- [ ] Đổi mật khẩu superuser + mật khẩu quản trị app khỏi giá trị mẫu
- [ ] `users` không cho tự đăng ký (thử từ trình duyệt ẩn danh)
- [ ] `POST` ẩn danh vào `listings` → 400/403
- [ ] `land_prices` filter `is_sample=true` → `totalItems: 0`
- [ ] `config/app-config.json` đã điền `admin_email`, `brand.name`
- [ ] Backup chạy được + có bản ngoài máy
- [ ] Uptime monitor bật (5 phút/lần)
- [ ] Tra thử 3 địa chỉ thật (1 có dữ liệu dày, 1 thưa, 1 trống) → banner hiển thị đúng
- [ ] Xuất 1 video 16:9 và 1 video 9:16 trên cả desktop và mobile
- [ ] Ghi lại: domain, nơi lưu backup, ai giữ mật khẩu superuser
