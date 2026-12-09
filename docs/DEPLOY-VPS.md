# Dựng trên VPS Ubuntu (không dùng Docker) — ~15 phút

Giả định: Ubuntu 22.04 / 24.04, có quyền root, domain đã trỏ A record về IP VPS.
Kiến trúc sau khi xong: PocketBase phục vụ cả frontend tĩnh (`pb_public`) và `/api`, Caddy lo HTTPS.

Biến dùng trong cả bài (sửa 2 dòng đầu rồi `source` lại):

```bash
PB_VERSION=0.23.12
DOMAIN=dinhgia.example.com
APP="https://$DOMAIN"
```

---

## 1. Chuẩn bị hệ thống

```bash
sudo apt update && sudo apt install -y curl unzip ca-certificates python3 ufw
sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw --force enable
sudo useradd --system --create-home --home-dir /opt/giadat --shell /usr/sbin/nologin giadat || true
```

## 2. Lấy PocketBase + frontend build

```bash
# PocketBase (đổi amd64 -> arm64 nếu VPS ARM)
curl -fsSL -o /tmp/pb.zip \
  "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_amd64.zip"
sudo unzip -o /tmp/pb.zip -d /opt/giadat && sudo chmod +x /opt/giadat/pocketbase

# Frontend: dùng dist có sẵn trong gói (hoặc tự build: cd frontend && npm ci && npm run build)
sudo rm -rf /opt/giadat/pb_public
sudo cp -r frontend/dist /opt/giadat/pb_public
sudo mkdir -p /opt/giadat/pb_data
sudo chown -R giadat:giadat /opt/giadat
```

## 3. systemd service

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
sudo systemctl status giadat --no-pager | head -12
curl -s http://127.0.0.1:8090/api/health
```

`--http=127.0.0.1:8090` là cố ý: chỉ Caddy gọi được, không lộ port ra Internet.

## 4. Tạo superuser (bắt buộc, chỉ lần đầu)

```bash
sudo -u giadat /opt/giadat/pocketbase superuser upsert admin@example.com 'MatKhauManh123' \
  --dir=/opt/giadat/pb_data
```

Đổi mật khẩu mạnh. Tài khoản này dùng cho: admin UI (mở `https://$DOMAIN/_/`), `init-collections.py`, `push.py`.
Các lệnh `python3 scripts/...` bên dưới chạy trong thư mục gốc của gói bàn giao này.

## 5. Tạo collection + nạp dữ liệu

```bash
export PB_ADMIN_EMAIL='admin@example.com'
export PB_ADMIN_PASSWORD='MatKhauManh123'

python3 scripts/init-collections.py --app http://127.0.0.1:8090 \
  --email "$PB_ADMIN_EMAIL" --password "$PB_ADMIN_PASSWORD"

# 705 tin rao bán thật
python3 collector/push.py --app http://127.0.0.1:8090 \
  --listings data/listings.json --email "$PB_ADMIN_EMAIL" --password "$PB_ADMIN_PASSWORD"

# TUỲ CHỌN: 30 dòng bảng giá MẪU để xem luồng UI (xoá trước khi go-live — xem CHECKLIST.md)
python3 collector/push.py --app http://127.0.0.1:8090 \
  --prices data/landprice-sample.json --email "$PB_ADMIN_EMAIL" --password "$PB_ADMIN_PASSWORD"
```

Kiểm tra: `curl -s "http://127.0.0.1:8090/api/collections/listings/records?perPage=1"` → `"totalItems":705`.

## 6. HTTPS bằng Caddy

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

sudo systemctl reload caddy && sudo systemctl status caddy --no-pager | head -8
```

Caddy tự xin chứng chỉ (cần 80/443 mở và DNS đã trỏ đúng).

## 7. Nghiệm thu

```bash
curl -s $APP/api/health
curl -sI $APP/ | head -1
curl -s "$APP/api/collections/listings/records?perPage=1" | head -c 120
curl -s "$APP/data/provinces_new.json" | head -c 80
```

Mở `https://$DOMAIN` → tab **Tra cứu** → gõ `Mũi Né, Phan Thiết` → phải ra "Tỉnh Lâm Đồng",
3 thẻ số, danh sách tin. Mobile: thu nhỏ cửa sổ, sidebar chuyển thành thanh dưới.

## 8. Cập nhật về sau

```bash
# đổi frontend
sudo rm -rf /opt/giadat/pb_public && sudo cp -r frontend/dist /opt/giadat/pb_public
sudo chown -R giadat:giadat /opt/giadat/pb_public

# đổi PocketBase: backup trước, rồi thay binary, giữ nguyên pb_data
bash scripts/backup.sh /opt/giadat/pb_data ./backups
```

Chi tiết backup / cron / nâng cấp: `docs/OPERATIONS.md`.
