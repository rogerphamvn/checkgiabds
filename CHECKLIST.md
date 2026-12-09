# Checklist trước khi mở cho người dùng thật

Đi từ trên xuống, mỗi ô tick được bằng một lệnh hoặc một hành động cụ thể.

## Hạ tầng

- [ ] Domain trỏ đúng IP, HTTPS bật (Caddy/LB), `curl -sI https://<domain>/` → `200`
- [ ] `curl -s https://<domain>/api/health` → `API is healthy`
- [ ] Port 8090 **không** mở ra Internet (`ss -lntp | grep 8090` chỉ thấy `127.0.0.1`)
- [ ] Firewall chỉ mở 22/80/443
- [ ] `systemctl status giadat` (hoặc `docker compose ps`) → `active (running)`
- [ ] `TZ=Asia/Ho_Chi_Minh` đã set

## Dữ liệu

- [ ] `listings` có dữ liệu thật: `totalItems` = 705 (hoặc số bạn đã nạp)
- [ ] `land_prices` có ≥1 tỉnh **thật**, `decision_no` là số quyết định, không phải chữ "MẪU"
- [ ] Đã xoá hết dòng mẫu: `GET .../land_prices/records?filter=is_sample=true` → `totalItems: 0`
- [ ] 3 file `/data/provinces_new.json`, `/data/provinces_old.json`, `/data/old_to_new.json` trả 200
- [ ] Tra thử 1 địa chỉ đã biết (ví dụ "Mũi Né, Phan Thiết") → ra đúng tỉnh mới (Lâm Đồng) và giá khớp bảng giá đã nạp
- [ ] Tra 1 địa chỉ không có trong bảng giá → app nói "chưa có bảng giá", **không** bịa số

## Bảo mật

- [x] D1 đã áp: `listings`/`land_prices`/`agent_runs` chỉ tài khoản quản trị ghi được (xem `AGENT-BRIEF.md` §6)
- [ ] `curl -X POST https://<domain>/api/collections/listings/records -H 'Content-Type: application/json' -d '{"url":"https://x/1"}'` → **400/403** kèm `"message":"Failed to create record."` (PocketBase chặn guest bằng 400, không phải 403). Và `totalItems` không tăng.
- [ ] Tài khoản quản trị mạnh + đã đổi mật khẩu cấp lần đầu (tab `Hệ thống` → Mật khẩu quản trị), lưu ở nơi an toàn
- [ ] `users` không cho người lạ tự đăng ký (thử đăng ký mới từ trình duyệt khác → phải bị chặn)
- [ ] Mật khẩu superuser mạnh, đã đổi khỏi mặc định
- [ ] Không có key/token nào trong repo (`grep -r "AIza\|sk-" .` → rỗng)
- [ ] Key AI chỉ nằm ở localStorage (mở DevTools → Application → xem không có key trong network request body tới server mình)

## Vận hành

- [ ] Backup hằng ngày chạy được: `bash scripts/backup.sh <pb_data> ./backups` ra file > 0 byte
- [ ] Backup được đẩy ra ngoài máy (S3/B2/rclone) hoặc ít nhất khác ổ
- [ ] Cron cào dữ liệu đã set và đã chạy thử 1 lần thành công
- [ ] Có cảnh báo khi app chết (uptime check 5 phút)
- [ ] Đã ghi lại: domain, nơi lưu backup, tài khoản superuser để ở đâu, ai chịu trách nhiệm

## Trước khi công bố

- [ ] Mở trên mobile thật (iOS + Android): sidebar thành thanh dưới, bảng không tràn ngang
- [ ] 5 tab đều mở được, console không có lỗi đỏ
- [ ] Dàn AI: chạy thử với 1 key thật → có `agent_runs.status = ok`
- [ ] Ghi rõ trên UI (hoặc trang giới thiệu) rằng **giá nhà nước theo quyết định, có ngày hiệu lực** —
      không phải giá realtime; realtime chỉ có ở phần tin rao bán
- [ ] Có kênh nhận phản hồi sai số (form/Telegram) để người dùng báo giá lệch

## v3 — trước khi mở public
- [ ] Hồ sơ dự án: thử 4 kiểu nhập (toạ độ, link Maps dài, tên, link trang dự án)
- [ ] Kiểm tra banner "chưa có tin tại khu vực" hiện đúng khi tỉnh không có tin cho phường đó
- [ ] Xuất video 16:9 và 9:16 trên Chrome + Safari điện thoại
- [ ] Cắm API key → chạy thử 1 tỉnh ở tab Bảng giá nhà nước → soi từng dòng có source_url thật
- [ ] Đã nạp xong bảng giá nhà nước thật, xoá hết dòng MẪU
- [ ] Đã điền `config/app-config.json` (provider/model/collector endpoint)
- [ ] Chạy `probe_layers.py` trên VPS VN, dán ít nhất 1 lớp quy hoạch thật vào tab Quy hoạch
