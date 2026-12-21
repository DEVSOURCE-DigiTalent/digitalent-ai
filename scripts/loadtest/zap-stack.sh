#!/usr/bin/env bash
# Dựng nginx cục bộ từ ĐÚNG file docker/nginx/conf.d/default.conf để quét bảo mật qua lớp proxy thật (header, giới hạn tần suất).
# Chỉ đổi bốn thứ, bằng sed trên một bản sao: địa chỉ API và MinIO (host.docker.internal), tên máy chủ (localhost),
# đường dẫn chứng chỉ (tự ký, dùng một lần, xóa khi gỡ). Không sửa file trong repo.
#
#   scripts/loadtest/zap-stack.sh up      # nginx ở https://localhost:8443, tĩnh lấy từ FRONTEND_DIST
#   scripts/loadtest/zap-stack.sh down    # xóa container, chứng chỉ, bản sao cấu hình
#
# Biến: FRONTEND_DIST (mặc định frontend/dist, đã dựng sẵn bằng `npm run build`), API_ADDR (mặc định host.docker.internal:5000),
#       HTTPS_PORT (8443). API phải đang chạy ở máy này. Chỉ nghe trên 127.0.0.1.
set -euo pipefail
cd "$(dirname "$0")/../.."

NAME=dt-zap-nginx
WORK="${TMPDIR:-/tmp}/dt-zap-stack"
FRONTEND_DIST="${FRONTEND_DIST:-frontend/dist}"
API_ADDR="${API_ADDR:-host.docker.internal:5000}"
HTTPS_PORT="${HTTPS_PORT:-8443}"
winpath() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }

case "${1:-}" in
  up)
    [ -f "$FRONTEND_DIST/index.html" ] || { echo "Không thấy $FRONTEND_DIST/index.html: chạy npm run build trước." >&2; exit 1; }
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    rm -rf "$WORK"; mkdir -p "$WORK/conf" "$WORK/certs"
    openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "//CN=localhost" \
      -keyout "$WORK/certs/key.pem" -out "$WORK/certs/cert.pem" >/dev/null 2>&1
    sed -e "s#backend-api:8080#${API_ADDR}#g" \
        -e "s#minio:9000#${API_ADDR%%:*}:9000#g" \
        -e "s#server_name nanglucso.pro.vn www.nanglucso.pro.vn;#server_name localhost;#" \
        -e "s#/etc/letsencrypt/live/nanglucso.pro.vn/fullchain.pem#/etc/ssl/zap/cert.pem#" \
        -e "s#/etc/letsencrypt/live/nanglucso.pro.vn/privkey.pem#/etc/ssl/zap/key.pem#" \
        docker/nginx/conf.d/default.conf > "$WORK/conf/default.conf"
    MSYS_NO_PATHCONV=1 docker run -d --name "$NAME" -p "127.0.0.1:${HTTPS_PORT}:443" \
      -v "$(winpath "$WORK/conf"):/etc/nginx/conf.d:ro" \
      -v "$(winpath "$WORK/certs"):/etc/ssl/zap:ro" \
      -v "$(winpath "$FRONTEND_DIST"):/usr/share/nginx/html:ro" \
      nginx:1.27-alpine >/dev/null
    sleep 2
    docker exec "$NAME" nginx -t
    echo "nginx sẵn sàng: https://localhost:${HTTPS_PORT} (chứng chỉ tự ký)"
    ;;
  down)
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    rm -rf "$WORK"
    echo "đã gỡ $NAME và dữ liệu tạm"
    ;;
  *)
    echo "Cách dùng: $0 up|down" >&2; exit 2
    ;;
esac
