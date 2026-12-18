#!/usr/bin/env bash
# Thử scripts/deploy-develop.sh với git / docker / curl giả: đúng thứ tự, đúng mã thoát, đúng lúc quay về bản cũ.
# Không chạm máy chủ hay Docker thật.   Chạy: bash scripts/tests/deploy-develop.test.sh
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$HERE/../deploy-develop.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
failures=0

OLD_SHA=aaaaaaaa
NEW_SHA=bbbbbbbb

setup() { # setup <curl_mode>   ok | never | rollback_heals
    rm -rf "$WORK/app" "$WORK/state" "$WORK/backup"
    mkdir -p "$WORK/app/docker" "$WORK/app/scripts" "$WORK/state" "$WORK/backup"
    printf '    ports:\n      - "80:80"\n    volumes:\n      - ./html:ro\n    environment:\n      Assistant__ApiKey: x\n' > "$WORK/app/docker/docker-compose.yml"
    echo "$OLD_SHA" > "$WORK/state/head"
    : > "$WORK/state/calls"
    echo "$1" > "$WORK/state/mode"
}

# --- giả lập: ghi mọi lệnh vào state/calls ---
flock() { return 0; }
sleep() { return 0; }
docker() { echo "docker $*" >> "$WORK/state/calls"; return 0; }
git() {
    echo "git $*" >> "$WORK/state/calls"
    case "$1 $2" in
        "rev-parse HEAD") cat "$WORK/state/head" ;;
        "reset --hard") if [ "$3" = "origin/develop" ]; then echo "$NEW_SHA" > "$WORK/state/head"; else echo "$3" > "$WORK/state/head"; fi ;;
    esac
    return 0
}
curl() {
    echo "curl $*" >> "$WORK/state/calls"
    case "$(cat "$WORK/state/mode")" in
        ok) return 0 ;;
        never) return 22 ;;
        rollback_heals) [ "$(cat "$WORK/state/head")" = "$OLD_SHA" ] && return 0 || return 22 ;;
    esac
}

run_main() {
    ( APP_DIR="$WORK/app" LOCKFILE="$WORK/lock" BACKUP_DIR="$WORK/backup" HEALTH_ATTEMPTS=3 HEALTH_SLEEP_SECONDS=0 main ) > "$WORK/state/out" 2>&1
    echo $?
}

check() { # check <name> <condition...>
    local name="$1"; shift
    if "$@"; then echo "  ok   $name"; else echo "  FAIL $name"; failures=$((failures + 1)); fi
}
called() { grep -q -- "$1" "$WORK/state/calls"; }
not_called() { ! called "$1"; }
index_of() { grep -n -- "$1" "$WORK/state/calls" | head -1 | cut -d: -f1; }
not() { ! "$@"; }
last_index_of() { grep -n -- "$1" "$WORK/state/calls" | tail -1 | cut -d: -f1; }
# true when the LAST line matching $2 comes after the first line matching $1
after_first() { local a b; a="$(index_of "$1")"; b="$(last_index_of "$2")"; [ -n "$a" ] && [ -n "$b" ] && [ "$b" -gt "$a" ]; }

# shellcheck source=../deploy-develop.sh
source "$SCRIPT"
set +e

echo "1. Bản mới sẵn sàng ngay"
setup ok; code="$(run_main)"
check "thoát 0" test "$code" = 0
check "không quay về bản cũ" not_called "reset --hard $OLD_SHA"
check "đã dọn image cũ" called "image prune"
check "hỏi /health/ready, không phải /health" called "/health/ready"
check "báo thành công" grep -q "completed successfully" "$WORK/state/out"

echo "2. Bản mới không sẵn sàng, bản cũ chạy lại được"
setup rollback_heals; code="$(run_main)"
check "thoát 1" test "$code" = 1
check "quay về đúng commit đã chạy trước đó" called "reset --hard $OLD_SHA"
check "dựng lại (docker compose up) sau khi quay về" after_first "reset --hard $OLD_SHA" "compose up"
check "frontend được dựng lại sau khi quay về" after_first "reset --hard $OLD_SHA" "docker run"
check "không in 'completed successfully'" not grep -q "completed successfully" "$WORK/state/out"
check "nói rõ bản cũ đang chạy lại" grep -q "previous version ($OLD_SHA) is running again" "$WORK/state/out"
check "không dọn image khi lỗi" not_called "image prune"

echo "3. Cả bản mới lẫn bản cũ đều không sẵn sàng"
setup never; code="$(run_main)"
check "thoát 2" test "$code" = 2
check "đã thử quay về" called "reset --hard $OLD_SHA"
check "cảnh báo cần người xử lý" grep -q "NOT ready either" "$WORK/state/out"

echo "4. Không có bản mới và API vẫn chưa sẵn sàng"
setup never; echo "$NEW_SHA" > "$WORK/state/head"
# origin/develop cũng là NEW_SHA nên không có gì để quay về
code="$(run_main)"
check "thoát 2" test "$code" = 2
check "không reset về chính nó" not_called "reset --hard $NEW_SHA$"

echo "5. Tệp cấu hình của máy chủ được vá, không mất"
setup ok; run_main > /dev/null
check "mở cổng 443" grep -q '443:443' "$WORK/app/docker/docker-compose.yml"
check "gắn /etc/letsencrypt" grep -q '/etc/letsencrypt' "$WORK/app/docker/docker-compose.yml"
check "thêm Gemini__ApiKey" grep -q 'Gemini__ApiKey' "$WORK/app/docker/docker-compose.yml"

echo
if [ "$failures" -eq 0 ]; then echo "TẤT CẢ ĐẠT"; exit 0; fi
echo "$failures điều kiện KHÔNG đạt"; exit 1
