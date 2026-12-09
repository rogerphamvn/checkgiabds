# Dựng bằng Docker Compose

Phù hợp khi cloud của bạn đã có Docker, hoặc muốn 1 file mô tả toàn bộ hạ tầng.
Stack: `pb` (PocketBase) + `web` (nginx phục vụ build tĩnh, proxy `/api`).

```bash
cp .env.example .env
# sửa .env: PB_VERSION (nếu cần), WEB_PORT, DOMAIN, PB_ADMIN_EMAIL/PASSWORD

docker compose up -d --build
docker compose ps
```

Lần đầu, tạo superuser (bên trong container):

```bash
docker compose exec pb /pb/pocketbase superuser upsert admin@example.com 'MatKhauManh123'
```

Tạo collection + nạp dữ liệu (chạy từ host, trỏ vào cổng public của nginx):

```bash
APP=http://127.0.0.1:8080

python3 scripts/init-collections.py --app $APP \
  --email admin@example.com --password 'MatKhauManh123'

python3 collector/push.py --app $APP --listings data/listings.json \
  --email admin@example.com --password 'MatKhauManh123'
```

## HTTPS

Hai lựa chọn:

**A. Cloud có load balancer** (AWS ALB / GCP LB / Cloudflare) → trỏ LB vào cổng `WEB_PORT`
(8080), bật TLS ở LB. Không cần Caddy.

**B. Không có LB** → bật profile `tls` để Caddy tự cấp chứng chỉ:

```bash
# sửa domain trong docker/Caddyfile trước
docker compose --profile tls up -d
```

Caddy sẽ chiếm 80/443 và proxy vào service `web`.

## Vị trí dữ liệu

| Host | Trong container | Nội dung |
|---|---|---|
| `./var/pb_data` | `/pb/pb_data` | toàn bộ dữ liệu PocketBase — **phải backup** |
| `./var/pb_hooks` | `/pb/pb_hooks` | JS hook mở rộng (tuỳ chọn) |
| `./backups` | `/pb/backups` | nơi `scripts/backup.sh` ghi ra |

## Cập nhật

```bash
# sau khi sửa frontend/
docker compose build web && docker compose up -d web

# đổi phiên bản PocketBase: sửa PB_VERSION trong .env
bash scripts/backup.sh ./var/pb_data ./backups
docker compose build pb && docker compose up -d pb
docker compose logs -f pb    # xem migration của PocketBase chạy xong chưa
```

## Kiểm tra nhanh

```bash
docker compose logs --tail=50 pb
curl -s http://127.0.0.1:8080/api/health
curl -s http://127.0.0.1:8080/api/collections/listings/records?perPage=1 | head -c 120
docker compose exec pb wget -qO- http://127.0.0.1:8090/api/health
```

## Lỗi thường gặp

| Triệu chứng | Nguyên nhân |
|---|---|
| `web` trả 502 | `pb` chưa healthy — `docker compose logs pb` |
| Trang trắng | build frontend lỗi — `docker compose build web` xem log |
| `totalItems: 0` | chưa chạy `push.py`, hoặc rules chặn đọc |
| PocketBase không lên sau khi đổi version | `pb_data` do bản mới hơn tạo ra — quay lại đúng version cũ, restore backup |
