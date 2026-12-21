#!/usr/bin/env bash
# Hàm dùng chung cho scripts/backup-daily.sh và scripts/restore-drill.sh (được `source`, không chạy riêng).
# Cả hai script phải đếm CÙNG một cách, nếu không bản khôi phục sẽ báo lệch giả.
# Không chứa mật khẩu: psql / pg_dump chạy BÊN TRONG container PostgreSQL (docker exec) qua socket cục bộ của container.

export MSYS_NO_PATHCONV=1   # Git Bash trên Windows (chỉ dùng khi thử cục bộ): không đổi /source/... thành đường dẫn Windows

PG_CONTAINER="${PG_CONTAINER:-digitalent-postgres}"
# Năm bảng khóa: tổ chức, người dùng, nhật ký, đăng ký học, lần làm bài. Đổi bằng biến TABLES (chữ thường và dấu gạch dưới).
TABLES="${TABLES:-organizations users audit_logs enrollments assessment_attempts}"

die() { echo "LỖI: $*" >&2; exit 1; }

require_container() {
  docker ps --format '{{.Names}}' | grep -qx "$PG_CONTAINER" || die "container $PG_CONTAINER không chạy"
}

# Tên người dùng và cơ sở dữ liệu lấy từ chính container nếu chưa đặt biến.
resolve_pg_identity() {
  POSTGRES_USER="${POSTGRES_USER:-$(docker exec "$PG_CONTAINER" printenv POSTGRES_USER)}"
  POSTGRES_DB="${POSTGRES_DB:-$(docker exec "$PG_CONTAINER" printenv POSTGRES_DB)}"
  [ -n "$POSTGRES_USER" ] && [ -n "$POSTGRES_DB" ] || die "không xác định được POSTGRES_USER / POSTGRES_DB"
}

pg_query() { # pg_query <database> <sql> -> dòng phân cách bằng |
  docker exec "$PG_CONTAINER" psql -U "$POSTGRES_USER" -d "$1" -v ON_ERROR_STOP=1 -At -F '|' -c "$2"
}

# In "khóa|giá trị" cho từng bảng khóa, số bảng và chỉ mục của schema public, và migration EF mới nhất.
snapshot() { # snapshot <database>
  local table sql=""
  for table in $TABLES; do
    [[ "$table" =~ ^[a-z_][a-z0-9_]*$ ]] || die "tên bảng không hợp lệ: $table"
    sql+="select 'table:$table', count(*)::text from public.$table union all "
  done
  sql+="select '_tables', count(*)::text from information_schema.tables where table_schema='public' and table_type='BASE TABLE' union all "
  sql+="select '_indexes', count(*)::text from pg_indexes where schemaname='public' union all "
  sql+="select '_migration', coalesce(max(migration_id), '') from public.\"__EFMigrationsHistory\""
  pg_query "$1" "$sql"
}
