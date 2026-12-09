ĐỊNH GIÁ ĐẤT — BỘ TRIỂN KHAI (v4)
=================================

Đọc file này trước (2 phút), rồi mới mở file khác.


1) TRONG GÓI CÓ GÌ
------------------
PRD.md                  Sản phẩm là gì, phải đạt gì, cấm gì (đọc mục 6 và 14 là đủ để làm việc)
DEPLOY-PLAYBOOK.md      Lệnh copy-paste từ VPS trắng -> app chạy có HTTPS (3 đường: PocketBase+Caddy / Docker / tĩnh)
AGENT-PROMPT.md         Khối dán nguyên văn cho agent AI (6 block: deploy, bảng giá, nguồn tin, quy hoạch, video)
AGENT-BRIEF.md          Hợp đồng kỹ thuật chi tiết + 14 bất biến
README.md               Tổng quan gói
CHECKLIST.md            Checklist trước khi mở cho người dùng thật

frontend/               React 19 + Vite + Tailwind (source + dist build sẵn — deploy không cần Node)
collector/              Bộ thu thập tin (Python 3.9+, chỉ thư viện chuẩn) + import bảng giá + push
schema/                 4 collection PocketBase
scripts/                init-collections.py · make-admin.py · pull-from-live.py · backup.sh
tools/verify-live.sh    Nghiệm thu 15 điểm bằng curl (không cần cài gì)
data/                   705 tin (v1) + 810 bản ghi thô v2 (764 dùng được) + 30 dòng bảng giá MẪU
docs/                   DATA-MODEL · OPERATIONS · DEPLOY-VPS · DEPLOY-DOCKER · VIDEO-STACK
docker/                 Dockerfile.pb, Dockerfile.web, nginx.conf, Caddyfile


2) ĐƯỜNG NHANH NHẤT (VPS Ubuntu, ~25 phút)
------------------------------------------
Dán nguyên khối "1. Chuẩn bị chung" trong DEPLOY-PLAYBOOK.md (sửa 5 dòng đầu),
rồi dán lần lượt §2.1 -> §2.7. Cuối cùng:

    bash tools/verify-live.sh "https://$DOMAIN"

Đạt khi dòng cuối là:  VERIFY_OK 15/15


3) CÁI GÌ ĐÃ CHẠY THẬT (đừng tin lời khai, chạy lại được)
---------------------------------------------------------
Đã test với PocketBase 0.23.12 trên máy sạch:
  - init-collections.py  -> tạo 4 collection; chạy lại: [bỏ qua] cả 4  (idempotent)
  - make-admin.py        -> tạo users + tài khoản quản trị + khoá create/update/delete;
                            kiểm chứng: POST ẩn danh -> HTTP 400
  - push.py --listings   -> 60/60 tin; chạy lại: "sẽ đẩy: 0"  (dedupe đúng)
  - PocketBase --publicDir -> phục vụ dist; tools/verify-live.sh -> VERIFY_OK 15/15
  - tools/verify-live.sh trên bản live công khai -> VERIFY_OK 15/15

Chưa chạy trong môi trường soạn tài liệu (cần VPS/Docker thật):
  systemd · Caddy cấp chứng chỉ · docker compose build · collector trên IP Việt Nam.
Bảng "đã/chưa kiểm chứng" đầy đủ ở DEPLOY-PLAYBOOK.md §10.


4) 4 CHỖ PHẢI SỬA TRƯỚC KHI DÙNG THẬT
-------------------------------------
1. schema/pb_collections.json — email placeholder quantri@example.com
   (playbook §2.6 có lệnh sed thay tự động; quên bước này = không ai ghi được dữ liệu)
2. Mật khẩu superuser + mật khẩu quản trị (không dùng giá trị mẫu trong tài liệu)
3. config/app-config.json — admin_email, brand.name (để trống ai.api_key)
4. Bảng giá nhà nước: 30 dòng hiện tại là MẪU, phải thay bằng quyết định thật rồi xoá sạch dòng mẫu


5) DỮ LIỆU: THẬT HAY MẪU
------------------------
THẬT   764 tin thị trường (45 tỉnh, 330 xã/phường, 8 loại đất) — nằm trong frontend/dist/data/v2/
THẬT   Danh mục hành chính 34 tỉnh mới + 63 tỉnh cũ + map cũ->mới
THẬT   Kho PocketBase: 705 tin bản v1 (data/listings.json)
MẪU    30 dòng bảng giá nhà nước (is_sample=true) — UI đã ẩn với khách
TRỐNG  Lớp quy hoạch thật (mới có khung + nền Google)
TRỐNG  Key AI (người dùng nhập trong tab Cài đặt)


6) BA CÂU KHÔNG ĐƯỢC NÓI SAI
----------------------------
- Giá nhà nước KHÔNG phải realtime: nó theo quyết định, có ngày hiệu lực.
- Khi khu vực không có tin, app phải hiện banner "số liệu toàn tỉnh (tham chiếu)" —
  không được trình bày giá toàn tỉnh như giá tại thửa.
- Không có "bản đồ quy hoạch nằm sẵn trong source" của qhviet/guland: dữ liệu đó sau login
  hoặc chặn IP datacenter. Đường đúng là collector bắt request thật trên IP Việt Nam.
