-- 0013: Chuẩn hoá sạch 204 tin nhà phố / biệt thự / đất nền đô thị bị gắn nhầm vào nhóm Nông nghiệp (LUC / CLN / DAT_NN)
-- Nguyên nhân trước đó: regex không dấu khớp nhầm chữ "lực / lúc / tên lửa" -> gắn nhầm thành LUC (Đất trồng lúa)!

-- 1. Tin có từ khoá Căn hộ / Chung cư bị gắn nhầm nn -> can_ho (CHCC)
UPDATE listings
SET land_group = 'can_ho', land_type = 'CHCC'
WHERE land_group = 'nn'
  AND (
    LOWER(title) LIKE '%căn hộ%' OR LOWER(title) LIKE '%chung cư%' OR LOWER(title) LIKE '%officetel%'
  );

-- 2. Tin có từ khoá Nhà / Biệt thự / Lầu / Tầng / BTCT bị gắn nhầm nn -> nha (NHA)
UPDATE listings
SET land_group = 'nha', land_type = 'NHA'
WHERE land_group = 'nn'
  AND (
    LOWER(title) LIKE '%biệt thự%'
    OR LOWER(title) LIKE '%bán nhà%'
    OR LOWER(title) LIKE '%nhà phố%'
    OR LOWER(title) LIKE '% lầu%'
    OR LOWER(title) LIKE '% tầng%'
    OR LOWER(title) LIKE '% trệt%'
    OR LOWER(title) LIKE '%btct%'
    OR LOWER(title) LIKE '%1t1l%'
    OR LOWER(title) LIKE '%1t2l%'
    OR LOWER(title) LIKE '%bán gấp bt %'
    OR LOWER(title) LIKE '%nhà cấp 4%'
  );

-- 3. Tin đất nền / thổ cư / khu Tên Lửa / mặt tiền đô thị nhỏ (<=300m²) giá cao (>=20 tr/m²) bị gắn nhầm LUC/CLN -> o (ODT)
UPDATE listings
SET land_group = 'o', land_type = 'ODT'
WHERE land_group = 'nn'
  AND price_per_m2 >= 20000000
  AND (area_m2 IS NULL OR area_m2 <= 400)
  AND LOWER(title) NOT LIKE '%đất vườn%'
  AND LOWER(title) NOT LIKE '%đất rẫy%'
  AND LOWER(title) NOT LIKE '%trồng cây%'
  AND LOWER(title) NOT LIKE '%cây lâu năm%'
  AND LOWER(title) NOT LIKE '%đất lúa%'
  AND LOWER(title) NOT LIKE '%đất ruộng%'
  AND LOWER(title) NOT LIKE '%nông nghiệp%';

-- 4. Sửa các tin đất vườn/rẫy bị lỗi diện tích quá nhỏ (<25m²) đẩy đơn giá lên >50 tr/m² (VD: 14x36m=504m² nhưng lưu 11m²)
UPDATE listings
SET land_group = 'khac'
WHERE land_group = 'nn'
  AND price_per_m2 >= 50000000
  AND area_m2 IS NOT NULL
  AND area_m2 < 30;
