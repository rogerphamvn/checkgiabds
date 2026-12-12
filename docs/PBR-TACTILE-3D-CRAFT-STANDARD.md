# Tactile PBR 3D & Dual-Theme Craft Standard — Định Giá Đất (`checkgiabds.online`)

Bản chuẩn kỹ thuật đúc kết từ tham chiếu 3D sản phẩm công nghiệp (`_regetni_nguyen / Pocket Arcade 2026`), đã được nạp đồng bộ vào 3 agent skill: `marketing-creative-director`, `ui-ux-pro-max` và `3dviz-pro-max` (`C:\Users\admin\.gemini\config\plugins\claude-hub\skills\3dviz-pro-max\references\tactile-pbr-industrial-craft.md`).

## Điểm nâng cấp áp dụng trực tiếp lên `checkgiabds.online`
1. **Nâng cấp toàn diện `ThreeLayerShowcase3D.tsx`**:
   - Nâng cấp từ Three.js ánh sáng cơ bản sang **PBR vật lý hoàn chỉnh**: `RoomEnvironment` IBL (`PMREMGenerator`) + `ACESFilmicToneMapping` + `PCFSoftShadowMap` + `2× DPR`.
   - Thiết kế lại vật thể trung tâm thành **Khối Thiết bị Định giá Địa chính 3D Phay Nhôm (Tactile Cadastral Instrument)** có vỏ nhôm phay xước procedural (`CanvasTexture` `bumpMap` + `roughnessMap`), cạnh vát bevel bắt sáng specular, khe tản nhiệt, núm xoay khía cạnh (knurled dial), 16 khối thửa đất bo tròn tactile (`ODT / ONT / CLN / TMD`) đặt trên mặt kính clearcoat, và 3 dải sóng giá 3D nổi (`P90 / Trung vị / P10`).
   - Tự động chuyển giữa **Light Studio Cyclorama** (nền bạc/kem ấm như ảnh tham chiếu) và **Dark Obsidian Studio** theo chế độ Sáng/Tối của người dùng!
2. **Bổ sung đầy đủ Light Version (`Chế độ Sáng / Tối`) trên toàn bộ Web App**:
   - Nút chuyển 1 chạm `Sáng / Tối` ở cả Sidebar Desktop, Topbar và Header Mobile, tự nhớ lựa chọn trong `localStorage`.
   - Bảng màu Light Mode chuẩn kiến trúc Thụy Sĩ (Alabaster Stone `#F4F3EE`, thẻ trắng nổi `#FFFFFF`, chữ sâu `#101E17`, điểm nhấn vàng đồng `#9C6D11` & ngọc bích `#0B7A4B`), đảm bảo rõ nét 100% khi mở ngoài trời đi thực địa xem đất!
