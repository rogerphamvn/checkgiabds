-- Migration 0010: Chuẩn hóa triệt để phân loại Căn hộ chung cư (CHCC) / Nhà phố (NHA) / Đất ở (ODT/ONT) / Nông nghiệp (CLN/LUC/...)
-- Ngăn tuyệt đối việc căn hộ chung cư / nhà phố lọt vào nhóm Đất ở ('o') hoặc bị gắn nhãn 'KHAC' sai lệch!

-- 1) Chuẩn hóa nhóm 'dat' -> 'o'
UPDATE listings SET land_group = 'o', land_type = 'ODT' WHERE land_group = 'dat';

-- 2) Gắn chính xác Căn hộ / Chung cư -> land_group = 'can_ho', land_type = 'CHCC'
UPDATE listings
SET land_group = 'can_ho', land_type = 'CHCC'
WHERE (
  lower(title) LIKE '%căn hộ%'
  OR lower(title) LIKE '%can ho%'
  OR lower(title) LIKE '%chung cư%'
  OR lower(title) LIKE '%chung cu%'
  OR lower(title) LIKE '%chcc%'
  OR lower(title) LIKE '%2pn%'
  OR lower(title) LIKE '%3pn%'
  OR lower(title) LIKE '%1pn%'
  OR lower(title) LIKE '%2 phòng ngủ%'
  OR lower(title) LIKE '%3 phòng ngủ%'
  OR lower(title) LIKE '%1 phòng ngủ%'
  OR lower(title) LIKE '%studio%'
  OR lower(title) LIKE '%penthouse%'
  OR lower(title) LIKE '%duplex%'
  OR lower(title) LIKE '%officetel%'
  OR lower(title) LIKE '%akari%'
  OR lower(title) LIKE '%ehome%'
  OR lower(title) LIKE '%masteri%'
  OR lower(title) LIKE '%vinhomes grand park%'
  OR lower(title) LIKE '%vinhomes central park%'
  OR lower(title) LIKE '%vinhomes smart city%'
  OR lower(title) LIKE '%vinhomes ocean park%'
  OR lower(title) LIKE '%block %'
  OR lower(title) LIKE '%tháp %'
  OR lower(title) LIKE '%tầng %'
)
AND lower(title) NOT LIKE '%đất nền%'
AND lower(title) NOT LIKE '%bán đất%'
AND lower(title) NOT LIKE '%đất thổ cư%';

-- 3) Gắn chính xác Nhà phố / Biệt thự / Shophouse (còn lại trong nhóm 'nha' hoặc tiêu đề bán nhà) -> land_group = 'nha', land_type = 'NHA'
UPDATE listings
SET land_group = 'nha', land_type = 'NHA'
WHERE land_group = 'nha' AND (land_type = 'KHAC' OR land_type = 'Nhà ở' OR land_type IS NULL OR land_type = '');

UPDATE listings
SET land_group = 'nha', land_type = 'NHA'
WHERE land_group IN ('o', 'khac')
  AND (
    lower(title) LIKE '%bán nhà%'
    OR lower(title) LIKE '%nhà phố%'
    OR lower(title) LIKE '%nhà riêng%'
    OR lower(title) LIKE '%nhà mặt tiền%'
    OR lower(title) LIKE '%nhà hẻm%'
    OR lower(title) LIKE '%biệt thự%'
    OR lower(title) LIKE '%shophouse%'
    OR lower(title) LIKE '%1 trệt%'
    OR lower(title) LIKE '%2 lầu%'
    OR lower(title) LIKE '%3 lầu%'
    OR lower(title) LIKE '%3 tầng%'
    OR lower(title) LIKE '%4 tầng%'
    OR lower(title) LIKE '%5 tầng%'
  )
  AND lower(title) NOT LIKE '%bán đất%'
  AND lower(title) NOT LIKE '%đất nền%';

-- 4) Đánh index cho land_group để lọc cực nhanh trên 66.545 tin
CREATE INDEX IF NOT EXISTS idx_listings_prov_group_price ON listings(province_new, land_group, price_per_m2);
