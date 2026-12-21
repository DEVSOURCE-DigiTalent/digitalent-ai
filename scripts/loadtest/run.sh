#!/usr/bin/env bash
# Chạy bốn kịch bản đo tải bằng một lệnh và thoát khác 0 nếu bất kỳ ngưỡng nào trượt.
#
#   scripts/loadtest/run.sh                 # cả bốn kịch bản, 50 người dùng ảo, 4 phút mỗi kịch bản
#   QUICK=1 scripts/loadtest/run.sh         # bản rút gọn (35 giây mỗi kịch bản) để thử kịch bản
#   scripts/loadtest/run.sh login           # chỉ một kịch bản
#
# Biến môi trường: BASE_URL (mặc định http://localhost:5000), VUS, QUICK, DATA_SIZE, MACHINE, K6_MODE=binary|docker.
# Không có k6 cài sẵn thì dùng image grafana/k6 qua Docker (phải đã có image trên máy; script không tự tải).
set -uo pipefail
cd "$(dirname "$0")/../.."

ALL=(login pulse-overview owner-dashboard module-quiz)
TARGETS=("${@:-${ALL[@]}}")
[ "$#" -eq 0 ] && TARGETS=("${ALL[@]}")

BASE_URL="${BASE_URL:-http://localhost:5000}"
RUN_DATE="$(date +%F)"
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo 'chưa ghi')"
RESULTS_REL="scripts/loadtest/results/${RUN_DATE}"
mkdir -p "$RESULTS_REL"

machine_description() {
  if [ -n "${MACHINE:-}" ]; then echo "$MACHINE"; return; fi
  if command -v powershell.exe >/dev/null 2>&1; then
    # PowerShell chỉ in số liệu thô (ASCII) để tránh vỡ dấu; phần chữ tiếng Việt ghép ở đây.
    local raw
    raw="$(powershell.exe -NoProfile -Command "\$c=Get-CimInstance Win32_Processor | Select-Object -First 1; \$m=[math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory/1GB); \"\$(\$c.Name.Trim())|\$(\$c.NumberOfCores)|\$(\$c.NumberOfLogicalProcessors)|\$m\"" 2>/dev/null | tr -d '\r')"
    IFS='|' read -r cpu cores threads ram <<<"$raw"
    echo "${cpu}, ${cores} nhân / ${threads} luồng, ${ram} GB RAM"
    return
  fi
  echo "$(uname -sm), $(nproc 2>/dev/null || echo '?') luồng"
}
MACHINE_TEXT="$(machine_description)"

MODE="${K6_MODE:-}"
if [ -z "$MODE" ]; then
  if command -v k6 >/dev/null 2>&1; then MODE=binary; else MODE=docker; fi
fi
echo "k6: chế độ ${MODE} | máy: ${MACHINE_TEXT} | commit: ${COMMIT} | địa chỉ: ${BASE_URL}"

run_one() {
  local name="$1"
  local env_args=(-e "BASE_URL=${BASE_URL}" -e "RUN_DATE=${RUN_DATE}" -e "COMMIT=${COMMIT}" -e "MACHINE=${MACHINE_TEXT}" -e "DATA_SIZE=${DATA_SIZE:-chưa ghi}")
  [ -n "${VUS:-}" ] && env_args+=(-e "VUS=${VUS}")
  [ -n "${QUICK:-}" ] && env_args+=(-e "QUICK=${QUICK}")
  # Các biến chỉnh kịch bản phải được chuyển vào k6, nếu không ngưỡng đặt ở ngoài sẽ bị bỏ qua mà không báo.
  for var in P95_MS MAX_ERROR_RATE COURSE_CODE USER_EMAIL USER_PASSWORD USER_COUNT USER_PREFIX; do
    [ -n "${!var:-}" ] && env_args+=(-e "${var}=${!var}")
  done
  if [ "$MODE" = binary ]; then
    k6 run --quiet "${env_args[@]}" -e "RESULTS_DIR=${RESULTS_REL}" "scripts/loadtest/${name}.js"
  else
    # Trong container, localhost là chính container: Docker Desktop đưa máy chủ ra ngoài qua host.docker.internal.
    local docker_url="${BASE_URL/localhost/host.docker.internal}"
    local docker_args=("${env_args[@]/BASE_URL=${BASE_URL}/BASE_URL=${docker_url}}")
    MSYS_NO_PATHCONV=1 docker run --rm -i -v "$(pwd -W 2>/dev/null || pwd):/work" -w /work \
      "${docker_args[@]}" -e "RESULTS_DIR=${RESULTS_REL}" grafana/k6 run --quiet "scripts/loadtest/${name}.js"
  fi
}

failed=()
for name in "${TARGETS[@]}"; do
  echo; echo "##### ${name}"
  if ! run_one "$name"; then failed+=("$name"); fi
done

echo; echo "===== Tổng kết (${RUN_DATE}, commit ${COMMIT}) ====="
for name in "${TARGETS[@]}"; do
  if printf '%s\n' "${failed[@]:-}" | grep -qx "$name"; then echo "TRƯỢT  ${name}"; else echo "ĐẠT    ${name}"; fi
done
[ "${#failed[@]}" -eq 0 ]
