#!/usr/bin/env bash
# Nghiệm thu bản deploy — chỉ dùng curl, không cần cài gì.
#
#   bash tools/verify-live.sh https://ten-mien-cua-ban.com
#
# Kết quả: từng dòng PASS/FAIL + dòng cuối VERIFY_OK n/n hoặc VERIFY_FAIL n/n.
# Mã thoát: 0 = tất cả PASS, 1 = có FAIL.
#
# Dùng được cho mọi domain; không hardcode domain nào.

set -u

APP="${1:-}"
if [ -z "$APP" ]; then
  echo "Cách dùng: bash tools/verify-live.sh https://ten-mien-cua-ban.com" >&2
  exit 2
fi
APP="${APP%/}"

PASS=0
FAIL=0
FAILED_NAMES=""

ok()   { PASS=$((PASS+1)); printf "PASS  %-34s %s\n" "$1" "$2"; }
bad()  { FAIL=$((FAIL+1)); FAILED_NAMES="$FAILED_NAMES $1"; printf "FAIL  %-34s %s\n" "$1" "$2"; }

code() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$1" 2>/dev/null || echo 000; }
body() { curl -s --max-time 25 "$1" 2>/dev/null; }

# 1. API sống
H="$(body "$APP/api/health")"
case "$H" in
  *'"code":200'*) ok "api-health" "200" ;;
  *)              bad "api-health" "${H:0:80}" ;;
esac

# 2. Trang chủ
C="$(code "$APP/")"
[ "$C" = "200" ] && ok "home-200" "200" || bad "home-200" "HTTP $C"

# 3. index.html có app root + asset
IDX="$(body "$APP/")"
case "$IDX" in
  *'<div id="root"'*|*'<div id=root'*) ok "spa-root" "có #root" ;;
  *) bad "spa-root" "không thấy #root trong HTML" ;;
esac

# 4. File tĩnh bắt buộc
for f in \
  "data/provinces_new.json" \
  "data/provinces_old.json" \
  "data/old_to_new.json" \
  "data/v2/index.json" \
  "data/layers.json" \
  "config/app-config.json"
do
  C="$(code "$APP/$f")"
  [ "$C" = "200" ] && ok "static:$f" "200" || bad "static:$f" "HTTP $C"
done

# 5. Dataset v2 có số
IDXJ="$(body "$APP/data/v2/index.json")"
NP="$(printf '%s' "$IDXJ" | grep -o '"n_posts"[[:space:]]*:[[:space:]]*[0-9]*' | head -1 | tr -cd '0-9')"
if [ -n "${NP:-}" ] && [ "$NP" -gt 0 ] 2>/dev/null; then
  ok "dataset-v2" "n_posts=$NP"
else
  bad "dataset-v2" "không đọc được n_posts"
fi

# 6. JS bundle tải được
ASSET="$(printf '%s' "$IDX" | grep -o '/assets/[A-Za-z0-9._-]*\.js' | head -1)"
if [ -n "$ASSET" ]; then
  C="$(code "$APP$ASSET")"
  [ "$C" = "200" ] && ok "asset-js" "200 $ASSET" || bad "asset-js" "HTTP $C $ASSET"
else
  bad "asset-js" "không tìm thấy /assets/*.js trong HTML"
fi

# 7. Kho listings
L="$(body "$APP/api/collections/listings/records?perPage=1")"
N="$(printf '%s' "$L" | grep -o '"totalItems"[[:space:]]*:[[:space:]]*[0-9]*' | head -1 | tr -cd '0-9')"
if [ -n "${N:-}" ] && [ "$N" -gt 0 ] 2>/dev/null; then
  ok "listings-records" "totalItems=$N"
else
  bad "listings-records" "totalItems=${N:-?} (cần >0; chưa chạy push.py?)"
fi

# 8. Kho land_prices đọc được (0 dòng vẫn PASS — chỉ cần collection tồn tại)
P="$(body "$APP/api/collections/land_prices/records?perPage=1")"
if printf '%s' "$P" | grep -q '"totalItems"'; then
  NP2="$(printf '%s' "$P" | grep -o '"totalItems"[[:space:]]*:[[:space:]]*[0-9]*' | head -1 | tr -cd '0-9')"
  ok "land_prices-records" "totalItems=$NP2"
else
  bad "land_prices-records" "collection chưa tồn tại (chạy init-collections.py)"
fi

# 9. Ghi ẩn danh phải bị chặn
GC="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -X POST \
  "$APP/api/collections/listings/records" \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://verify.invalid/anonymous-probe"}' 2>/dev/null || echo 000)"
case "$GC" in
  400|401|403) ok "write-locked" "ẩn danh bị chặn (HTTP $GC)" ;;
  *)           bad "write-locked" "ẩn danh POST trả HTTP $GC — phải là 400/401/403" ;;
esac

# 10. Dòng mẫu (cảnh báo, không tính FAIL)
S="$(body "$APP/api/collections/land_prices/records?filter=is_sample=true&perPage=1")"
NS="$(printf '%s' "$S" | grep -o '"totalItems"[[:space:]]*:[[:space:]]*[0-9]*' | head -1 | tr -cd '0-9')"
if [ "${NS:-x}" = "0" ]; then
  ok "no-sample-rows" "0 dòng mẫu"
else
  printf "WARN  %-34s %s\n" "no-sample-rows" "còn ${NS:-?} dòng MẪU — xoá trước khi mở public (không tính FAIL)"
  PASS=$((PASS+1))
fi

TOTAL=$((PASS+FAIL))
echo "------------------------------------------------------------"
if [ "$FAIL" -eq 0 ]; then
  echo "VERIFY_OK $PASS/$TOTAL"
  exit 0
fi
echo "VERIFY_FAIL $PASS/$TOTAL — lỗi:$FAILED_NAMES"
exit 1
