#!/usr/bin/env bash
# Sao lưu PocketBase (dữ liệu + thiết lập). Chạy trên VPS hoặc bằng docker exec.
#   bash scripts/backup.sh /opt/giadat/pb_data ./backups
# Giữ 14 bản gần nhất. Không cần PocketBase đang chạy, nhưng nên chạy lúc ít ghi.
set -euo pipefail

DATA_DIR="${1:-/opt/giadat/pb_data}"
OUT_DIR="${2:-./backups}"
KEEP="${KEEP:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"

if [ ! -d "$DATA_DIR" ]; then
  echo "Không thấy thư mục dữ liệu: $DATA_DIR" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
TARGET="$OUT_DIR/pb_data-$STAMP.tar.gz"
tar -czf "$TARGET" -C "$(dirname "$DATA_DIR")" "$(basename "$DATA_DIR")"
echo "Đã sao lưu: $TARGET ($(du -h "$TARGET" | cut -f1))"

# Xoay vòng: giữ $KEEP bản mới nhất
ls -1t "$OUT_DIR"/pb_data-*.tar.gz 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do
  rm -f "$old"
  echo "Đã xoá bản cũ: $old"
done
