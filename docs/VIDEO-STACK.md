# Video stack — cái nào dùng được ngay, cái nào cần thêm hạ tầng

Mục tiêu: xuất video hồ sơ dự án **không giới hạn số lần, không phụ thuộc API trả phí**.

## 1. Đang chạy sẵn trong app (không cần cài gì)

`frontend/src/lib/video.ts` — render bằng **canvas + MediaRecorder ngay trong trình duyệt**:

| Thông số | Giá trị |
|---|---|
| Khung | 16:9 (1920×1080) hoặc 9:16 (1080×1920) |
| Thời lượng | 42s (ngang) / 48s (dọc) |
| 6 cảnh | tiêu đề → bản đồ (tile Google) → thông tin dự án → mặt bằng giá → tin đang bán → kết luận |
| Định dạng | `.webm` (VP9, fallback VP8) |
| Chi phí | 0đ, không key, không server render |
| Kiểm chứng | Chromium headless render thật: 42s → ~24,7 MB, không lỗi console |

Hạn chế của đường này: chỉ WebM (Safari iOS không phát trực tiếp), không có nhạc nền, không có hiệu ứng 3D.

Muốn MP4: `ffmpeg -i video.webm -c:v libx264 -pix_fmt yuv420p video.mp4` (chạy ở đâu cũng được).

## 2. Bộ skill agent bạn gửi — dùng thế nào cho đúng

Điểm chung: **phần lớn là "skill pack" cho agent (markdown + hướng dẫn), không phải engine render**.
Engine thật bên dưới là Remotion / HTML-to-video (puppeteer + ffmpeg) → **cần Node + Chromium trên máy render**.
Máy chủ tĩnh + PocketBase hiện tại **không chạy được** các engine đó; phải dựng thêm 1 VPS render (2GB RAM là đủ).

| Repo | Thực chất là gì | Cắm vào app này thế nào |
|---|---|---|
| `remotion-dev/skills` | Skill pack chính thức của Remotion (`/remotion-create`, `/remotion-render`, `/remotion-maps`, `/remotion-captions`…). Cài: `npx skills add remotion-dev/skills` | Đường nâng cấp chuẩn: dựng project Remotion riêng, lấy `profile.json` từ app (`localStorage dinhgiadat.projects.v1`) làm props, render MP4 bằng `npx remotion render` |
| `heygen-com/hyperframes` | Editor video AI mã nguồn mở: viết HTML → render MP4 (puppeteer + ffmpeg), có skill cho Claude Code/Codex | Thay thế tốt nếu muốn dựng cảnh bằng HTML/CSS thay vì canvas; cần VPS render |
| `remotion` (map skills) | Chuyên map animation: Mapbox/MapLibre/MapTiler/GeoJSON, flyover 3D Cesium | Dùng cho cảnh "bay quanh ranh dự án" đẹp hơn cảnh map hiện tại (đang là tile tĩnh zoom) |
| `askeditor/ai-video-editing-skills` | Skill pack cho agent dựng/sửa video (timeline, cắt ghép) | Dùng khi cần hậu kỳ nhiều clip; không thay được engine |
| `MakeMyClip/editor` | Auto cut & timeline | Hậu kỳ clip dài |
| `kmilo93sd/agent-video-editor` | Tư duy dựng phim cho agent | Prompt/storyboard, không render |
| `imtamiliniyan/claude-video-skills` | Tự động hoá hậu kỳ | Hậu kỳ |
| `nateherkai/herk-edit-kit` | Motion graphics + short video | Template motion |
| `appariciojunior/video-editor-skills` | Skill cho DaVinci Resolve | Cần DaVinci cài trên máy |
| `voidash/claudepipe` | Pipeline edit bằng AI | Pipeline |
| `iamaanahmad/agents-video-editing-skills` | Skill pack tổng hợp | Tham khảo prompt |

**Kết luận thực dụng:**
- Muốn xuất video **ngay, miễn phí, vô hạn** → dùng `video.ts` đang có.
- Muốn video **đẹp hơn (MP4, nhạc, hiệu ứng, map 3D)** → dựng VPS render + Remotion, cắm `profile.json` của app vào. Đây là việc của agent, có sẵn dữ liệu để làm.

## 3. Hợp đồng dữ liệu cho agent render (Remotion/HyperFrames)

App lưu dự án ở `localStorage['dinhgiadat.projects.v1']` (mảng `ProjectProfile`).
Xuất ra file để agent dùng:

```js
const list = JSON.parse(localStorage.getItem('dinhgiadat.projects.v1') || '[]');
const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
```

Các trường agent cần: `name`, `point {lat,lng}`, `boundary[]`, `ward/district/province`,
`price_state_m2`, `price_market_m2/p25/p75`, `land_types[]`, `listings[]`, `sources[]`.

Bất biến khi render: **không bịa số** — cảnh nào không có dữ liệu thì hiện "chưa nạp",
không nội suy, không làm tròn cho đẹp.
