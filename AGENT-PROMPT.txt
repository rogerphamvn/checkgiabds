# AGENT-PROMPT — khối dán cho agent

Cách dùng: dán **BLOCK 0** trước (một lần cho cả phiên), sau đó dán **BLOCK 1**. Các block sau (2–5) dán khi tới việc.
Mỗi block tự đứng một mình, không phụ thuộc block khác ngoài repo.

Thay các chỗ `<...>` bằng giá trị thật trước khi dán.

---

## BLOCK 0 — Luật chung (dán 1 lần)

```
Bạn nhận bàn giao dự án "Định Giá Đất": web app tra cứu/định giá đất Việt Nam.

REPO: thư mục đã giải nén từ giadat-deploy-kit.zip (gốc repo có PRD.md, DEPLOY-PLAYBOOK.md, README.md).

ĐỌC ĐÚNG THỨ TỰ, TRƯỚC KHI SỬA DÒNG ĐẦU TIÊN:
1) PRD.md           (sản phẩm phải đạt gì, cấm gì)
2) DEPLOY-PLAYBOOK.md (lệnh triển khai)
3) AGENT-BRIEF.md   (hợp đồng kỹ thuật, bất biến I1–I14)
4) docs/DATA-MODEL.md
5) docs/OPERATIONS.md

MƯỜI BỐN BẤT BIẾN KHÔNG ĐƯỢC PHÁ (PRD.md §14):
1. Không hardcode domain/key/token trong source.
2. Key AI chỉ nằm ở localStorage của người dùng; không gửi lên server, không log.
3. price_per_m2 luôn là đồng/m²; không đổi nghĩa price_kind.
4. Dữ liệu mẫu phải có is_sample=true; không trộn vào bảng giá thật.
5. Collector chỉ dùng thư viện chuẩn Python (không pip install).
6. push.py phải idempotent.
7. Collector chạy ở nơi có IP Việt Nam; không chạy trên server app rồi kết luận "bị chặn".
8. Frontend là SPA 1 trang; không thêm router/SSR khi chưa được yêu cầu.
9. Đổi schema phải cập nhật schema/pb_collections.json.
10. Không báo xong khi chưa chạy nghiệm thu.
11. Khi số liệu phải tụt cấp lên tỉnh (local=false), BẮT BUỘC hiện banner "số liệu toàn tỉnh (tham chiếu)".
12. Bảng giá nhà nước: dòng nào thiếu source_url http(s) hoặc decision_no thì LOẠI. Không nới khoảng giá để "cho đủ số".
13. Hồ sơ dự án: trường không tìm được thì để trống + ghi vào missing[]. Cấm bịa, cấm điền "đang cập nhật".
14. Video: cảnh nào thiếu dữ liệu thì in "chưa nạp"/"—". Cấm nội suy cho đẹp.

LUẬT LÀM VIỆC:
- Không tự đổi phạm vi, không làm phần dễ bỏ phần khó.
- Không đổi kiến trúc (không bỏ PocketBase, không thay bằng SQL khác) nếu chưa được duyệt.
- Không sửa data/*.json để làm đẹp số liệu.
- Không commit key/mật khẩu, kể cả vào .env mẫu.
- Gặp lỗi: đọc log, thử >= 3 hướng, mỗi hướng ghi 1 dòng; sau 3 hướng mới được nêu điểm nghẽn kèm triệu chứng chính xác.
- Không được nói "em thêm code rồi anh tự test". Mọi thứ bạn báo xong phải có output thật dán kèm.

BÁO CÁO (đúng mẫu, không diễn giải thay log):
=== TASK REPORT ===
Task: <việc được giao>
MÔI TRƯỜNG: <OS, phiên bản Python/Node/PocketBase, domain>
FILE ĐÃ SỬA
  - <file>:<hàm/khối> - <1 dòng>
VIỆC ĐÃ LÀM
  - <bước> -> <output thật copy nguyên văn>
BẰNG CHỨNG (copy nguyên văn, không tóm tắt)
  $ <lệnh>
  <output>
PHẦN CHƯA KIỂM CHỨNG
  - <...>
RỦI RO CÒN LẠI
  - <...>
=== END REPORT ===
```

---

## BLOCK 1 — Triển khai lên cloud (nhiệm vụ chính)

```
NHIỆM VỤ: triển khai app Định Giá Đất lên server của tôi, chạy thật, có HTTPS, có dữ liệu, có tài khoản quản trị.

THÔNG TIN TÔI CẤP:
- Domain: <DOMAIN>
- VPS: <IP> · Ubuntu <22.04/24.04> · <RAM> · quyền root
- Email quản trị app: <ADMIN_EMAIL>
- Mật khẩu tôi muốn dùng: <ADMIN_PASS>   (nếu để trống, tự sinh và báo lại tôi)
- Đường triển khai: <A: PocketBase+Caddy | B: Docker compose | C: chỉ tĩnh>

LÀM ĐÚNG THEO DEPLOY-PLAYBOOK.md, không tự nghĩ lệnh khác. Các bước:
1. Kiểm tra DNS: dig +short <DOMAIN> phải ra <IP>. Nếu sai thì DỪNG và báo tôi, không đi tiếp.
2. Cài PocketBase 0.23.12 + copy frontend/dist vào pb_public + systemd (hoặc docker compose nếu chọn B).
3. Tạo superuser, tạo 4 collection, chạy scripts/make-admin.py để tạo tài khoản quản trị và khoá quyền ghi.
4. Nạp dữ liệu: data/listings.json (705 tin) + bảng giá (nếu tôi có file CSV).
5. Điền config/app-config.json (admin_email, brand.name; ĐỂ TRỐNG ai.api_key).
6. Bật HTTPS (Caddy), HSTS.
7. Nghiệm thu: bash tools/verify-live.sh https://<DOMAIN> -> phải VERIFY_OK.

ĐỊNH NGHĨA "XONG" — nhị phân, không diễn giải. Phải có đủ 6 output thật:
  a) bash tools/verify-live.sh https://<DOMAIN>   -> VERIFY_OK 15/15
  b) curl -s https://<DOMAIN>/api/health          -> {"message":"API is healthy.","code":200,...}
  c) curl -sI https://<DOMAIN>/ | head -1         -> HTTP/2 200
  d) POST ẩn danh vào listings                    -> 400 hoặc 403 (bị chặn)
  e) curl .../land_prices/records?filter=is_sample=true -> totalItems: 0   (nếu tôi chưa có bảng giá thật thì ghi rõ "chưa nạp", không được để dòng MẪU)
  f) ảnh chụp màn hình 4 tab công khai + 1 tab quản trị sau khi đăng nhập

CẤM:
- Báo xong khi verify-live.sh chưa VERIFY_OK.
- Để mật khẩu mẫu trong tài liệu (DoiMatKhauNay-2026) làm mật khẩu thật.
- Mở port 8090 ra Internet.
- Đặt collector lên server app rồi nói "bị chặn" (collector phải chạy IP Việt Nam).
- Nói "chưa cần HTTPS khi test".

NẾU FAIL: dán đúng dòng FAIL, nói rõ nguyên nhân đã xác định (không đoán), nêu 2 cách sửa, sửa cách an toàn hơn, chạy lại toàn bộ nghiệm thu.
```

---

## BLOCK 2 — Nạp bảng giá đất nhà nước thật (sau khi deploy xong)

```
NHIỆM VỤ: nạp bảng giá đất nhà nước THẬT vào kho của app, xoá sạch dữ liệu mẫu.

ĐIỀU KIỆN VÀO: tôi đã deploy xong, verify-live.sh đang VERIFY_OK, tôi đã đăng nhập được tab quản trị.

PHẠM VI: tỉnh/thành <TÊN TỈNH> (làm xong 1 tỉnh rồi mới sang tỉnh khác).

CÁCH LÀM (chọn 1 trong 2, ghi rõ đã chọn cái nào):
A) Tôi có file quyết định (PDF/Excel): tôi sẽ đưa file. Bạn chuyển sang CSV đúng cột mà
   collector/import_landprice.py nhận (đọc file đó để biết cột), chạy import -> JSON -> push.
B) Tôi không có file: chạy 3 agent trong tab "Bảng giá nhà nước" (cần API key có web grounding:
   Gemini google_search hoặc Perplexity sonar-deep-research). Trước khi chạy, in ra kế hoạch 3 bước
   và loại dữ liệu mỗi bước sẽ trả về. Chạy xong, soi TỪNG dòng: mở source_url bằng trình duyệt,
   đối chiếu số quyết định + ngày hiệu lực + mức giá.

RÀNG BUỘC CỨNG (không được nới):
- Mỗi dòng còn lại phải có: province, land_type, price_per_m2, decision_no (số QĐ thật), effective_date, source_url (http/https mở được).
- Giá ngoài khoảng 50.000 – 1.500.000.000 đ/m² => loại (lỗi đơn vị).
- Dòng trùng (cùng tỉnh + đường + đoạn + loại đất + ngày hiệu lực) => giữ 1.
- Không suy diễn, không nội suy, không điền "đang cập nhật".
- Sau khi nạp: xoá hết is_sample=true.

ĐỊNH NGHĨA "XONG":
  a) curl .../land_prices/records?filter=is_sample=true -> totalItems: 0
  b) curl .../land_prices/records?filter=province="<TÊN TỈNH>" -> totalItems > 0
  c) Bảng liệt kê từng dòng đã nạp: đường | loại đất | giá đ/m² | số QĐ | ngày hiệu lực | URL (URL bấm được)
  d) Câu trả lời cho tôi: "dòng nào tôi nên kiểm tra lại bằng mắt" (tối đa 5 dòng, kèm lý do)

CẤM: tự sinh số cho đủ bảng; giữ dòng không mở được source_url; đổi đơn vị giá để "khớp" bảng cũ.
```

---

## BLOCK 3 — Mở rộng nguồn tin thị trường

```
NHIỆM VỤ: thêm nguồn tin rao bán đất ngoài mogi.vn, ưu tiên khu vực đang thiếu tin.

HIỆN TRẠNG (kiểm tra lại bằng lệnh trước khi tin): dataset tĩnh 764 tin/45 tỉnh; TP. Phan Thiết chỉ có 2 tin.
NGUỒN CẦN THÊM, theo thứ tự thử: alonhadat.com.vn -> homedy.com -> nhatot.com -> batdongsan.com.vn

CÁCH LÀM:
1. Đọc collector/dg/sources/mogi.py để lấy ĐÚNG hợp đồng dict mà dg.run mong đợi.
2. Viết collector/dg/sources/<nguồn>.py theo hợp đồng đó, cùng interface: list_page(...) trả list dict.
3. Đăng ký nguồn trong dg/run.py. Chạy thử 1 tỉnh, 1 trang, in 5 bản ghi mẫu TRƯỚC khi cào nhiều.
4. Soi 5 bản ghi: url mở được, area_m2 đúng (không có 7,5ha thành 8m²), price_per_m2 hợp lý, land_type đúng.
5. Cào thật -> build_dataset.py -> build frontend -> deploy -> kiểm tra số tin tăng và không trùng url.

RÀNG BUỘC:
- 1 nguồn = 1 file. Không sửa mogi.py.
- Delay ngẫu nhiên giữa request, <= 30 request/phút/IP, không tăng luồng khi bị 429/403.
- Không đặt collector lên server app (IP datacenter bị chặn).
- Không sửa số liệu bằng tay; nếu nguồn trả thiếu field thì để null.

ĐỊNH NGHĨA "XONG":
  a) 5 bản ghi mẫu dán nguyên văn từng nguồn mới
  b) totalItems của dataset tăng, số bản ghi trùng url = 0 (chứng minh bằng lệnh)
  c) Bảng: nguồn | số trang đã cào | số tin mới | lỗi gặp phải | thời gian chạy
  d) Nêu rõ nguồn nào bị chặn và bằng chứng (status code), không nói chung chung.
```

---

## BLOCK 4 — Lớp quy hoạch thật

```
NHIỆM VỤ: lấy được ít nhất 1 lớp quy hoạch thật (GeoJSON/WMS/XYZ) và hiển thị trên tab Bản đồ quy hoạch.

ĐIỀU KIỆN: máy chạy phải có IP Việt Nam (VPS VN hoặc máy cá nhân ở VN). IP datacenter nước ngoài bị chặn.

CÁCH LÀM:
1. Chạy collector/zoning/probe_layers.py trên trang có quy hoạch (ví dụ qhviet.com), đăng nhập bằng
   tài khoản của tôi nếu trang yêu cầu: python probe_layers.py --url <URL> --wait 30 --out layers-found.json
2. Đọc layers-found.json, xác định URL tile/WMS/GeoJSON thật (không phải URL trang).
3. Kiểm tra URL đó trả dữ liệu thật: với XYZ -> tải 1 tile thấy ảnh; với WMS -> GetCapabilities;
   với GeoJSON -> JSON có features.
4. Thêm lớp vào frontend/public/data/layers.json (đúng schema đang dùng), build, deploy.
5. Mở app, bật lớp, chụp màn hình có lớp hiển thị + ghi rõ nguồn.

RÀNG BUỘC:
- Không reverse/crack chữ ký hay token của trang. Mở trang thật, để JS của trang tự ký, chỉ đọc response.
- Không đưa tài khoản/mật khẩu của tôi vào repo hay file layers.json.
- Không bịa lớp "demo" rồi báo xong.

ĐỊNH NGHĨA "XONG": ảnh chụp tab quy hoạch có lớp thật + URL nguồn + loại (xyz/wms/geojson) + toạ độ 1 điểm
mà lớp đó phủ, để tôi tự kiểm tra lại.

NẾU KHÔNG LẤY ĐƯỢC: dán log probe (đã lọc) + nói rõ chặn ở bước nào (login? captcha? trả rỗng?) + 2 hướng thay thế.
Không được nói "nguồn này không có dữ liệu" khi chưa thử >= 3 hướng.
```

---

## BLOCK 5 — Video nâng cao (tuỳ chọn, sau cùng)

```
NHIỆM VỤ: nâng chất lượng video báo cáo dự án từ canvas/MediaRecorder (webm 6 cảnh) lên MP4 1080p.

HIỆN TRẠNG: frontend/src/lib/video.ts render 6 cảnh bằng canvas, xuất .webm, chạy 100% trong trình duyệt,
không key, không giới hạn số lần. Đây là bản phải GIỮ làm mặc định.

MỤC TIÊU: thêm đường render phía server (tuỳ chọn) để ra MP4 1080p, có nhạc nền và chuyển cảnh mượt.
Cách làm: dựng dịch vụ render bằng Remotion (Node) trên VPS riêng; frontend gọi endpoint render,
nhận URL file MP4. Hợp đồng dữ liệu vào/ra ghi trong docs/VIDEO-STACK.md — đọc trước.

RÀNG BUỘC:
- Không thay đường render trong trình duyệt; chỉ thêm.
- Không dùng API video AI trả phí; mọi số liệu trong video lấy từ hồ sơ dự án (không bịa).
- Job render phải có timeout + giới hạn 1 job/người, xoá file sau 24h.

ĐỊNH NGHĨA "XONG": 1 file MP4 1080p thật (dán ffprobe), 1 video 9:16, thời gian render, và hướng dẫn
1 lệnh để tôi tự render trên VPS của mình.
```

---

## Ghi chú khi ghép block

- BLOCK 1 phải xong trước BLOCK 2/3/4 (cần app đang chạy + tài khoản).
- BLOCK 2 và BLOCK 3 độc lập nhau, có thể giao 2 agent khác nhau.
- BLOCK 4 cần IP Việt Nam — nếu agent chạy trên cloud nước ngoài thì nó sẽ fail; đưa cho máy ở VN.
- BLOCK 5 chỉ làm khi 1–4 đã ổn định.
