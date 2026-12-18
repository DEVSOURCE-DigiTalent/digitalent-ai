#!/usr/bin/env bash
# Sao lưu hằng ngày: cơ sở dữ liệu PostgreSQL (pg_dump -Fc) và các volume tệp (tải lên, MinIO, tài nguyên nền tảng).
#
#   scripts/backup-daily.sh               sao lưu hôm nay, kiểm bản vừa tạo, rồi xóa bản quá hạn
#   scripts/backup-daily.sh --prune-only  chỉ xóa bản quá hạn (để thử quy tắc giữ bản)
#
# Kết quả trong BACKUP_DIR (mặc định /opt/digitalent-ai/backups, quyền 700, tệp 600 vì có băm mật khẩu và dữ liệu cá nhân):
#   db-YYYY-MM-DD.dump       pg_dump -Fc (đã kiểm bằng pg_restore --list)
#   db-YYYY-MM-DD.counts     số dòng các bảng khóa trước và sau khi dump, để restore-drill.sh đối chiếu
#   files-YYYY-MM-DD.tar.gz  các volume tệp (đã kiểm bằng tar -tzf)
# Giữ 7 bản hằng ngày và 4 bản hằng tuần (bản của Chủ nhật, tối đa 28 ngày). Thoát khác 0 khi có lỗi; không để lại tệp dở dang.
#
# Biến: BACKUP_DIR, PG_CONTAINER (digitalent-postgres), POSTGRES_DB / POSTGRES_USER (lấy từ container nếu bỏ trống),
#       FILE_VOLUMES (mặc định "docker_backend_uploads docker_minio_data digitalent-platform-assets"; volume không có thì bỏ qua và báo),
#       HELPER_IMAGE (postgres:16-alpine: image đã có sẵn trên máy chủ vì compose dùng nó, không phải tải thêm),
#       KEEP_DAILY (7), KEEP_WEEKLY (4), TODAY (YYYY-MM-DD, chỉ để thử),
#       OFFSITE_REMOTE (bỏ trống = không chép ra ngoài; ví dụ "backup-crypt:digitalent", một remote của rclone, NÊN là remote kiểu crypt vì
#       bản sao lưu có băm mật khẩu và dữ liệu cá nhân). Chép xong kiểm lại bằng rclone check; chép lỗi thì bản trên máy vẫn giữ, script thoát 1.
# Lịch chạy (cron của máy chủ, 02:15 mỗi đêm): xem docs/operations/backup-restore.md.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
# shellcheck source=scripts/backup-lib.sh
source scripts/backup-lib.sh

BACKUP_DIR="${BACKUP_DIR:-/opt/digitalent-ai/backups}"
FILE_VOLUMES="${FILE_VOLUMES:-docker_backend_uploads docker_minio_data digitalent-platform-assets}"
HELPER_IMAGE="${HELPER_IMAGE:-postgres:16-alpine}"
KEEP_DAILY="${KEEP_DAILY:-7}"
KEEP_WEEKLY="${KEEP_WEEKLY:-4}"
OFFSITE_REMOTE="${OFFSITE_REMOTE:-}"
TODAY="${TODAY:-$(date +%F)}"
[[ "$TODAY" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || die "TODAY phải có dạng YYYY-MM-DD"

prune() {
  local today_epoch file day day_epoch age_days weekday keep
  today_epoch=$(date -d "$TODAY" +%s)
  for file in "$BACKUP_DIR"/db-????-??-??.dump "$BACKUP_DIR"/db-????-??-??.counts "$BACKUP_DIR"/files-????-??-??.tar.gz; do
    [ -e "$file" ] || continue
    day=$(basename "$file" | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}')
    day_epoch=$(date -d "$day" +%s)
    age_days=$(( (today_epoch - day_epoch) / 86400 ))
    weekday=$(date -d "$day" +%u)
    keep=no
    [ "$age_days" -lt "$KEEP_DAILY" ] && keep=yes
    [ "$weekday" = 7 ] && [ "$age_days" -lt $((KEEP_WEEKLY * 7)) ] && keep=yes
    [ "$age_days" -lt 0 ] && keep=yes   # bản có ngày ở tương lai: không động tới
    if [ "$keep" = no ]; then
      rm -f -- "$file"
      echo "  xóa $(basename "$file") (cũ $age_days ngày)"
    fi
  done
}

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

if [ "${1:-}" = "--prune-only" ]; then
  echo "==> Chỉ xóa bản quá hạn (giữ $KEEP_DAILY hằng ngày + $KEEP_WEEKLY hằng tuần), hôm nay = $TODAY"
  prune
  exit 0
fi

started=$(date +%s)
DB_FILE="$BACKUP_DIR/db-$TODAY.dump"
COUNTS_FILE="$BACKUP_DIR/db-$TODAY.counts"
FILES_FILE="$BACKUP_DIR/files-$TODAY.tar.gz"
cleanup() { rm -f -- "$DB_FILE.partial" "$COUNTS_FILE.partial" "$FILES_FILE.partial"; }
trap cleanup EXIT

require_container
resolve_pg_identity
echo "==> Sao lưu $TODAY: cơ sở dữ liệu $POSTGRES_DB trong $PG_CONTAINER"

before=$(snapshot "$POSTGRES_DB")
docker exec "$PG_CONTAINER" pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB" > "$DB_FILE.partial"
[ -s "$DB_FILE.partial" ] || die "pg_dump tạo tệp rỗng"
entries=$(docker exec -i "$PG_CONTAINER" pg_restore --list < "$DB_FILE.partial" | grep -c . || true)
[ "$entries" -gt 0 ] || die "pg_restore --list không đọc được bản dump"
after=$(snapshot "$POSTGRES_DB")

# Mỗi dòng: khóa|nhỏ nhất|lớn nhất (số dòng trước / sau khi dump; bảng chỉ thêm thì nằm trong khoảng này)
paste -d '|' <(printf '%s\n' "$before") <(printf '%s\n' "$after" | cut -d '|' -f 2) > "$COUNTS_FILE.partial"
mv -f "$DB_FILE.partial" "$DB_FILE"
mv -f "$COUNTS_FILE.partial" "$COUNTS_FILE"
echo "    dump: $(du -h "$DB_FILE" | cut -f1), $entries mục trong danh mục"

found=()
for volume in $FILE_VOLUMES; do
  if docker volume inspect "$volume" >/dev/null 2>&1; then
    found+=("$volume")
  else
    echo "    CẢNH BÁO: không có volume $volume, bỏ qua" >&2
  fi
done
if [ "${#found[@]}" -gt 0 ]; then
  mounts=()
  for volume in "${found[@]}"; do mounts+=(-v "$volume:/source/$volume:ro"); done
  docker run --rm "${mounts[@]}" "$HELPER_IMAGE" tar -czf - -C /source . > "$FILES_FILE.partial"
  tar -tzf - < "$FILES_FILE.partial" >/dev/null || die "tệp lưu trữ các volume bị hỏng"
  mv -f "$FILES_FILE.partial" "$FILES_FILE"
  echo "    tệp: $(du -h "$FILES_FILE" | cut -f1) từ ${#found[@]} volume (${found[*]})"
else
  echo "    CẢNH BÁO: không có volume tệp nào, chỉ sao lưu cơ sở dữ liệu" >&2
fi

# Chép bản của hôm nay ra ngoài máy chủ. Lỗi ở đây KHÔNG được làm mất bản trên máy: vẫn dọn bản cũ, rồi mới báo lỗi.
offsite_failed=no
offsite_copy() {
  command -v rclone >/dev/null 2>&1 || { echo "    LỖI: OFFSITE_REMOTE đã đặt nhưng không có lệnh rclone" >&2; return 1; }
  local file
  for file in "$DB_FILE" "$COUNTS_FILE" "$FILES_FILE"; do
    [ -f "$file" ] || continue
    rclone copy --checksum "$file" "$OFFSITE_REMOTE" || return 1
  done
  # Chỉ so các tệp của hôm nay: bản cũ ở nơi lưu ngoài do chính nơi đó giữ và dọn.
  rclone check --one-way --size-only --include "*-$TODAY.*" "$BACKUP_DIR" "$OFFSITE_REMOTE" || return 1
}
if [ -n "$OFFSITE_REMOTE" ]; then
  echo "==> Chép ra ngoài máy chủ: $OFFSITE_REMOTE"
  if offsite_copy; then
    echo "    đã chép và đối chiếu kích thước"
  else
    offsite_failed=yes
    echo "    LỖI: chép ra ngoài không thành công; bản trên máy chủ vẫn còn" >&2
  fi
else
  echo "    (OFFSITE_REMOTE chưa đặt: bản sao lưu chỉ nằm trên máy chủ này)"
fi

echo "==> Xóa bản quá hạn"
prune
echo "==> Xong sau $(( $(date +%s) - started )) giây; còn trong $BACKUP_DIR:"
ls -l "$BACKUP_DIR" | sed 's/^/    /'
[ "$offsite_failed" = no ] || exit 1
