#!/usr/bin/env bash
# Diễn tập khôi phục: nạp một bản dump vào cơ sở dữ liệu MỚI `digitalent_restore_check` (trong cùng container PostgreSQL,
# không đụng cơ sở dữ liệu thật), đối chiếu số dòng năm bảng khóa, số bảng, số chỉ mục và migration mới nhất, rồi xóa cơ sở dữ liệu thử.
#
#   scripts/restore-drill.sh /opt/digitalent-ai/backups/db-2026-12-17.dump
#
# Đối chiếu với tệp db-YYYY-MM-DD.counts cạnh bản dump (số dòng lúc sao lưu: bảng chỉ thêm phải nằm giữa số trước và sau khi dump).
# Không có tệp đó thì đối chiếu với cơ sở dữ liệu đang chạy và nói rõ: hệ thống đang ghi thì có thể lệch vì dữ liệu mới.
# Nếu có files-YYYY-MM-DD.tar.gz cạnh bản dump thì kiểm luôn tệp đó đọc được. Thoát 0 = OK; khác 0 = có chênh lệch hoặc lỗi.
#
# Biến: PG_CONTAINER, POSTGRES_USER / POSTGRES_DB (nguồn; lấy từ container nếu bỏ trống), CHECK_DB (digitalent_restore_check), TABLES.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/backup-lib.sh
source scripts/backup-lib.sh

DUMP="${1:-}"
[ -n "$DUMP" ] || die "Cách dùng: $0 <db-YYYY-MM-DD.dump>"
[ -s "$DUMP" ] || die "không thấy bản dump: $DUMP"
CHECK_DB="${CHECK_DB:-digitalent_restore_check}"
[[ "$CHECK_DB" =~ ^[a-z_][a-z0-9_]*$ ]] || die "tên cơ sở dữ liệu thử không hợp lệ"

require_container
resolve_pg_identity
[ "$CHECK_DB" != "$POSTGRES_DB" ] || die "CHECK_DB trùng cơ sở dữ liệu nguồn ($POSTGRES_DB): từ chối"

drop_check() { pg_query postgres "DROP DATABASE IF EXISTS $CHECK_DB" >/dev/null 2>&1 || true; }
trap drop_check EXIT

echo "==> Diễn tập khôi phục $(basename "$DUMP") vào $CHECK_DB (nguồn: $POSTGRES_DB)"
drop_check
pg_query postgres "CREATE DATABASE $CHECK_DB" >/dev/null

started=$(date +%s)
docker exec -i "$PG_CONTAINER" pg_restore -U "$POSTGRES_USER" -d "$CHECK_DB" --no-owner --exit-on-error < "$DUMP"
restore_seconds=$(( $(date +%s) - started ))
echo "    khôi phục xong sau $restore_seconds giây"

restored=$(snapshot "$CHECK_DB")
counts="${DUMP%.dump}.counts"
if [ -f "$counts" ]; then
  reference_label="bản sao lưu (trước | sau khi dump)"
  reference=$(cat "$counts")
else
  reference_label="cơ sở dữ liệu đang chạy (có thể lệch nếu hệ thống đang ghi)"
  reference=$(snapshot "$POSTGRES_DB" | awk -F '|' '{print $1 "|" $2 "|" $2}')
fi
echo "    đối chiếu với: $reference_label"

problems=0
printf '    %-28s %12s %22s  %s\n' "mục" "khôi phục" "nguồn (nhỏ|lớn)" "kết quả"
while IFS='|' read -r key low high; do
  got=$(printf '%s\n' "$restored" | awk -F '|' -v k="$key" '$1 == k {print $2}')
  if [ "$key" = "_migration" ]; then
    verdict=OK; [ "$got" = "$low" ] || { verdict="LỆCH"; problems=$((problems + 1)); }
    printf "    %s: restored=%s source=%s  %s\n" "$key" "$got" "$low" "$verdict"
    continue
  fi
  lo=$low; hi=$high
  [ "$lo" -le "$hi" ] || { lo=$high; hi=$low; }
  case "$key" in _tables|_indexes) lo=$low; hi=$low ;; esac   # cấu trúc phải giống hệt
  verdict=OK
  if [ -z "$got" ] || [ "$got" -lt "$lo" ] || [ "$got" -gt "$hi" ]; then verdict="LỆCH"; problems=$((problems + 1)); fi
  printf '    %-28s %12s %22s  %s\n' "$key" "${got:-?}" "$lo|$hi" "$verdict"
done <<< "$reference"

files_archive="$(dirname "$DUMP")/files-$(basename "$DUMP" | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}').tar.gz"
if [ -f "$files_archive" ]; then
  if entries=$(tar -tzf - < "$files_archive" | grep -c .); then
    echo "    tệp: $(basename "$files_archive") đọc được, $entries mục"
  else
    echo "    tệp: $(basename "$files_archive") BỊ HỎNG" >&2; problems=$((problems + 1))
  fi
else
  echo "    tệp: không có files-*.tar.gz cạnh bản dump, không kiểm"
fi

if [ "$problems" -eq 0 ]; then
  echo "==> OK: bản khôi phục khớp ($restore_seconds giây). Đã xóa $CHECK_DB."
else
  echo "==> CÓ $problems CHÊNH LỆCH. Đã xóa $CHECK_DB." >&2
  exit 1
fi
