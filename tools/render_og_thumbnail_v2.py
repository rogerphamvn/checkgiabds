#!/usr/bin/env python3
"""
Renders the vibrant 1200x630 OpenGraph thumbnail (og-share-v2.jpg) using
Nano Banana 3 3D isometric diorama artwork + crisp 2x Retina Be Vietnam Pro typography.
"""
import base64
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image

ARTWORK = Path(r"C:\Users\admin\.gemini\antigravity\brain\9bb7e597-1e3e-4b9c-b655-06c5c83c2e42\checkgiabds_hero_backdrop_v2_1797017925558.jpg")
OUT_V2 = Path(r"d:\antigravity\app 27 - check giá đất\frontend\public\assets\og-share-v2.jpg")
OUT_V1 = Path(r"d:\antigravity\app 27 - check giá đất\frontend\public\assets\og-share.jpg")
TMP_PNG = Path(r"C:\Users\admin\.gemini\antigravity\brain\9bb7e597-1e3e-4b9c-b655-06c5c83c2e42\scratch\og_v2_2x.png")
TMP_PNG.parent.mkdir(parents=True, exist_ok=True)

b64_bg = base64.b64encode(ARTWORK.read_bytes()).decode("ascii")

HTML = f"""<!doctype html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@500;600;700;800&family=JetBrains+Mono:wght@600;700&display=swap" rel="stylesheet" />
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  html, body {{
    width: 1200px;
    height: 630px;
    overflow: hidden;
    background: #06130F;
    font-family: 'Be Vietnam Pro', system-ui, sans-serif;
    color: #F4F9F6;
    -webkit-font-smoothing: antialiased;
  }}
  .stage {{
    position: relative;
    width: 1200px;
    height: 630px;
    overflow: hidden;
  }}
  .bg {{
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 60% 52%;
    transform: scale(1.06);
    filter: contrast(1.06) saturate(1.12);
  }}
  /* Left-only subtle scrim so the right 3D diorama glows at 100% vividness */
  .scrim {{
    position: absolute;
    inset: 0;
    background:
      linear-gradient(95deg, rgba(5,16,12,0.92) 0%, rgba(6,19,14,0.82) 38%, rgba(6,19,14,0.22) 56%, rgba(6,19,14,0.0) 74%),
      radial-gradient(600px 420px at 14% 28%, rgba(242,196,90,0.12), transparent 70%);
  }}
  /* Subtle crisp framing border */
  .frame {{
    position: absolute;
    inset: 14px;
    border-radius: 22px;
    border: 1px solid rgba(242, 196, 90, 0.22);
    pointer-events: none;
  }}
  .content {{
    position: relative;
    z-index: 10;
    width: 640px;
    height: 100%;
    padding: 46px 0 46px 54px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }}
  .top-row {{
    display: flex;
    align-items: center;
    gap: 14px;
  }}
  .logo-box {{
    width: 46px;
    height: 46px;
    border-radius: 13px;
    background: rgba(11, 29, 22, 0.92);
    border: 1.5px solid rgba(242, 196, 90, 0.48);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 240, 179, 0.25);
    display: flex;
    align-items: center;
    justify-content: center;
  }}
  .brand-name {{
    font-size: 16px;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: #F4F9F6;
    text-transform: uppercase;
  }}
  .pill-live {{
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 13px;
    border-radius: 999px;
    background: rgba(61, 220, 151, 0.16);
    border: 1px solid rgba(61, 220, 151, 0.52);
    color: #7CF5BF;
    font-size: 12.5px;
    font-weight: 700;
    letter-spacing: 0.03em;
  }}
  .dot {{
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #3DDC97;
    box-shadow: 0 0 10px #3DDC97;
  }}
  .hero-copy {{
    margin-top: 6px;
  }}
  h1 {{
    font-size: 56px;
    line-height: 1.12;
    font-weight: 800;
    letter-spacing: -0.025em;
    color: #FFFFFF;
    text-shadow: 0 6px 26px rgba(0, 0, 0, 0.55);
  }}
  .gold-line {{
    display: block;
    background: linear-gradient(92deg, #FFF2B8 0%, #F5C75C 52%, #E5A93B 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }}
  .sub {{
    margin-top: 16px;
    max-width: 530px;
    font-size: 19px;
    line-height: 1.48;
    font-weight: 500;
    color: #D2E4DB;
  }}
  .sub strong {{
    color: #FFFFFF;
    font-weight: 700;
  }}
  .stats {{
    display: flex;
    gap: 12px;
    margin-top: 22px;
  }}
  .stat-card {{
    flex: 0 0 auto;
    min-width: 162px;
    padding: 13px 16px;
    border-radius: 15px;
    background: rgba(9, 25, 19, 0.84);
    border: 1px solid rgba(242, 196, 90, 0.30);
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.35);
    backdrop-filter: blur(10px);
  }}
  .stat-card.jade {{
    border-color: rgba(61, 220, 151, 0.36);
  }}
  .stat-val {{
    font-family: 'JetBrains Mono', monospace;
    font-size: 25px;
    font-weight: 700;
    color: #FFE492;
    letter-spacing: -0.02em;
  }}
  .stat-card.jade .stat-val {{
    color: #5CF0B0;
  }}
  .stat-lbl {{
    margin-top: 3px;
    font-size: 12.5px;
    font-weight: 600;
    color: #B4CDC1;
  }}
  .bottom-row {{
    display: flex;
    align-items: center;
    gap: 16px;
  }}
  .cta-pill {{
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 12px 24px;
    border-radius: 999px;
    background: linear-gradient(95deg, #F7CD67 0%, #E3AA3A 100%);
    color: #071510;
    font-family: 'JetBrains Mono', monospace;
    font-size: 16.5px;
    font-weight: 700;
    white-space: nowrap;
    flex-shrink: 0;
    box-shadow: 0 8px 26px rgba(245, 200, 94, 0.38);
  }}
  .cta-note {{
    font-size: 14px;
    font-weight: 600;
    color: #B9D4C7;
    white-space: nowrap;
  }}
</style>
</head>
<body>
  <div class="stage">
    <img class="bg" src="data:image/jpeg;base64,{b64_bg}" />
    <div class="scrim"></div>
    <div class="frame"></div>
    <div class="content">
      <div class="top-row">
        <div class="logo-box">
          <svg viewBox="0 0 64 64" width="32" height="32" fill="none">
            <path d="M32 14.5L49.5 25L32 35.5L14.5 25L32 14.5Z" stroke="#F5C75C" stroke-width="4.6" stroke-linejoin="round"/>
            <circle cx="32" cy="25" r="2.9" fill="#F5C75C"/>
            <path d="M15.5 38.5L32 48.5L48.5 38.5" stroke="#3DDC97" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <span class="brand-name">Định Giá Đất</span>
        <span class="pill-live"><span class="dot"></span>MIỄN PHÍ · 34 TỈNH/THÀNH</span>
      </div>

      <div class="hero-copy">
        <h1>
          Tra Giá Đất Nhanh
          <span class="gold-line">Từ Dữ Liệu Thật.</span>
        </h1>
        <p class="sub">
          Dán link Google Maps tham khảo nhanh <strong>giá thị trường chung</strong> &amp; <strong>Bảng giá đất công bố 2026</strong> tại một nơi duy nhất.
        </p>
        <div class="stats">
          <div class="stat-card jade">
            <div class="stat-val">110.765+</div>
            <div class="stat-lbl">Tin thị trường thật</div>
          </div>
          <div class="stat-card">
            <div class="stat-val">573.821</div>
            <div class="stat-lbl">Đoạn đường công bố</div>
          </div>
          <div class="stat-card">
            <div class="stat-val">34/34</div>
            <div class="stat-lbl">Tỉnh / thành mới</div>
          </div>
        </div>
      </div>

      <div class="bottom-row">
        <div class="cta-pill">checkgiabds.online &rarr;</div>
        <span class="cta-note">Miễn phí · Không cần cài app</span>
      </div>
    </div>
  </div>
</body>
</html>
"""

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 1200, "height": 630}, device_scale_factor=2)
    page = ctx.new_page()
    page.set_content(HTML, wait_until="networkidle")
    page.wait_for_timeout(800)
    page.screenshot(path=str(TMP_PNG), full_page=False)
    browser.close()

img = Image.open(TMP_PNG).convert("RGB").resize((1200, 630), Image.Resampling.LANCZOS)
img.save(OUT_V2, format="JPEG", quality=94, optimize=True, progressive=True)
img.save(OUT_V1, format="JPEG", quality=94, optimize=True, progressive=True)
print(f"SAVED_OK {OUT_V2} ({OUT_V2.stat().st_size // 1024} KB)")
