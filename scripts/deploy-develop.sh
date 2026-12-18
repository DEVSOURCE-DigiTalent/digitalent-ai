#!/bin/bash
# Triển khai nhánh develop lên VPS (gọi từ .github/workflows/deploy.yml qua SSH).
#
# Khác bản cũ: bước kiểm tra sức khỏe không còn "in thành công dù API chết".
#   - chờ /health/ready (DB trả lời + ổ đĩa còn chỗ), không chỉ /health (chỉ cho biết tiến trình còn sống);
#   - hết số lần thử mà vẫn không sẵn sàng → quay về commit đã chạy trước đó, dựng lại, kiểm tra lại;
#   - thoát khác 0 để job GitHub Actions đỏ:   0 = ổn,  1 = lỗi nhưng đã quay về bản cũ chạy được,
#                                               2 = lỗi và cả bản cũ cũng không sẵn sàng (cần người vào xem).
# Quay về chỉ trả MÃ NGUỒN lại. Migration cơ sở dữ liệu chỉ tiến lên, nên migration kèm bản lỗi phải tương thích ngược
# với bản cũ (xem docs/operations/deploy-rollback.md).
#
# Toàn bộ chạy trong main() để việc `git reset --hard` ở giữa chừng không làm bash đọc nhầm nửa file mới.
# Cho phép `source` file này để thử từng hàm (scripts/tests/deploy-develop.test.sh).
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/digitalent-ai}"
LOCKFILE="${LOCKFILE:-/tmp/digitalent-deploy.lock}"
BACKUP_DIR="${BACKUP_DIR:-/tmp}"
HEALTH_ATTEMPTS="${HEALTH_ATTEMPTS:-15}"
HEALTH_SLEEP_SECONDS="${HEALTH_SLEEP_SECONDS:-4}"
HEALTH_PATH="${HEALTH_PATH:-/health/ready}"

# Giữ cấu hình riêng của máy chủ (khóa, SSL, appsettings) qua lần `git reset --hard`.
backup_server_files() {
    [ -f .env ] && cp .env "$BACKUP_DIR/.env.digitalent.bak"
    [ -f docker/.env ] && cp docker/.env "$BACKUP_DIR/.env.docker.bak"
    [ -f docker/nginx/conf.d/default.conf ] && cp docker/nginx/conf.d/default.conf "$BACKUP_DIR/default.conf.bak"
    [ -f scripts/deploy-develop.sh ] && cp scripts/deploy-develop.sh "$BACKUP_DIR/deploy-develop.sh.bak"
    [ -f backend/src/DigiTalent.Api/appsettings.json ] && cp backend/src/DigiTalent.Api/appsettings.json "$BACKUP_DIR/appsettings.json.bak"
    return 0
}

restore_server_files() {
    [ -f "$BACKUP_DIR/.env.digitalent.bak" ] && cp "$BACKUP_DIR/.env.digitalent.bak" .env
    [ -f "$BACKUP_DIR/.env.docker.bak" ] && cp "$BACKUP_DIR/.env.docker.bak" docker/.env
    [ -f "$BACKUP_DIR/default.conf.bak" ] && cp "$BACKUP_DIR/default.conf.bak" docker/nginx/conf.d/default.conf
    if [ -f "$BACKUP_DIR/deploy-develop.sh.bak" ]; then
        cp "$BACKUP_DIR/deploy-develop.sh.bak" scripts/deploy-develop.sh
        chmod +x scripts/deploy-develop.sh
    fi
    [ -f "$BACKUP_DIR/appsettings.json.bak" ] && cp "$BACKUP_DIR/appsettings.json.bak" backend/src/DigiTalent.Api/appsettings.json
    return 0
}

# Sửa tương thích và SSL trong docker-compose.yml (cùng nội dung bản cũ).
patch_compose() {
    sed -i 's|image: minio/minio:latest|image: coollabsio/minio:latest|g' docker/docker-compose.yml
    if ! grep -q "443:443" docker/docker-compose.yml; then
        sed -i '/"80:80"/a \      - "443:443"' docker/docker-compose.yml
    fi
    if ! grep -q "/etc/letsencrypt" docker/docker-compose.yml; then
        sed -i '/html:ro/a \      - /etc/letsencrypt:/etc/letsencrypt:ro' docker/docker-compose.yml
    fi
    if ! grep -q "Gemini__ApiKey" docker/docker-compose.yml; then
        sed -i '/Assistant__ApiKey:/a \      Gemini__ApiKey: ${GEMINI_API_KEY:-}\n      Gemini__Model: ${GEMINI_MODEL:-gemini-3-flash-preview}' docker/docker-compose.yml
    fi
}

build_and_start() {
    echo "--> Building frontend assets with node container..."
    docker run --rm \
        -v "$APP_DIR/frontend:/app" \
        -w /app \
        node:20-alpine \
        sh -c "npm install react-is@^19.0.0 --save --legacy-peer-deps && npm install --include=dev --legacy-peer-deps && npx vite build"

    echo "--> Rebuilding and launching Docker containers..."
    (
        cd "$APP_DIR/docker"
        docker compose build backend-api
        docker compose stop backend-api || true
        docker compose rm -f backend-api || true
        docker compose up -d --remove-orphans
        docker exec digitalent-nginx nginx -s reload || true
    )
}

# 0 khi API trả 200 ở /health/ready (qua nginx), 1 khi hết số lần thử.
wait_for_ready() {
    local i
    for ((i = 1; i <= HEALTH_ATTEMPTS; i++)); do
        if curl -s -k -f "https://localhost:443${HEALTH_PATH}" > /dev/null || curl -s -f "http://localhost:80${HEALTH_PATH}" > /dev/null; then
            echo "API readiness check PASSED (${HEALTH_PATH})"
            return 0
        fi
        echo "Waiting for backend API to become ready... ($i/${HEALTH_ATTEMPTS})"
        sleep "$HEALTH_SLEEP_SECONDS"
    done
    return 1
}

rollback_to() { # rollback_to <sha>
    echo "!! Deploy failed its readiness check. Rolling back to $1"
    git reset --hard "$1"
    restore_server_files
    patch_compose
    build_and_start
}

main() {
    exec 200>"$LOCKFILE"
    if ! flock -n 200; then
        echo "--> Another deployment process is currently running. Waiting for it to finish..."
        flock 200
        echo "--> Previous deployment finished. Continuing..."
    fi

    echo "=========================================="
    echo "Starting Continuous Deployment to Develop"
    echo "Timestamp: $(date)"
    echo "=========================================="

    cd "$APP_DIR"
    local previous_sha
    previous_sha="$(git rev-parse HEAD)"
    echo "--> Version running now: $previous_sha"

    backup_server_files

    echo "--> Pulling latest code from develop branch..."
    git fetch origin develop
    git checkout -f develop
    git reset --hard origin/develop
    echo "--> Deploying: $(git rev-parse HEAD)"

    restore_server_files
    patch_compose
    build_and_start

    echo "--> Checking API readiness..."
    if ! wait_for_ready; then
        if [ "$(git rev-parse HEAD)" = "$previous_sha" ]; then
            echo "!! No new version was deployed and the API is still not ready."
            exit 2
        fi
        rollback_to "$previous_sha"
        if wait_for_ready; then
            echo "!! DEPLOY FAILED. The previous version ($previous_sha) is running again."
            exit 1
        fi
        echo "!! DEPLOY FAILED and the previous version is NOT ready either. Needs a person on the server."
        exit 2
    fi

    docker image prune -f

    echo "=========================================="
    echo "Continuous Deployment completed successfully!"
    echo "Timestamp: $(date)"
    echo "=========================================="
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
    main "$@"
fi
