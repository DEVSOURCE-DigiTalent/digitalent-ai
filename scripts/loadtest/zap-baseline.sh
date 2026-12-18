#!/usr/bin/env bash
# Quét bảo mật thụ động bằng OWASP ZAP (chỉ quét thụ động: không tấn công chủ động, không gửi dữ liệu phá hoại).
# Chỉ chạy với hệ thống cục bộ; không trỏ vào máy chủ dùng chung hoặc máy chủ thật.
#
#   Trang công khai, qua nginx cục bộ (scripts/loadtest/zap-stack.sh up):
#     TARGET_URL=https://host.docker.internal:8443 scripts/loadtest/zap-baseline.sh
#
#   API theo định nghĩa OpenAPI, có token (API phải đang chạy; token của tài khoản mẫu, không nằm trong báo cáo):
#     MODE=api TARGET_URL=http://host.docker.internal:5000/swagger/v1/swagger.json \
#       API_TOKEN="$(…đăng nhập owner@digitalent.ai…)" scripts/loadtest/zap-baseline.sh
#
# Biến: TARGET_URL (bắt buộc), MODE=web|api (mặc định web), REPORT_NAME (mặc định zap-report-2026-12 hoặc zap-api-report-2026-12),
#       SPIDER_MINUTES (mặc định 2, chỉ chế độ web), ZAP_IMAGE (mặc định ghcr.io/zaproxy/zaproxy:stable; phải có sẵn, script không tự tải).
#       KEEP_JSON_DIR (tùy chọn): thư mục tạm để giữ file JSON phân tích.
# Kết quả: docs/security/<REPORT_NAME>.html (đã xóa mọi token JWT) và bảng đếm cảnh báo in ra màn hình.
set -euo pipefail
cd "$(dirname "$0")/../.."

: "${TARGET_URL:?Đặt TARGET_URL (ví dụ https://host.docker.internal:8443)}"
MODE="${MODE:-web}"
ZAP_IMAGE="${ZAP_IMAGE:-ghcr.io/zaproxy/zaproxy:stable}"
SPIDER_MINUTES="${SPIDER_MINUTES:-2}"
case "$MODE" in
  web) REPORT_NAME="${REPORT_NAME:-zap-report-2026-12}" ;;
  api) REPORT_NAME="${REPORT_NAME:-zap-api-report-2026-12}" ;;
  *) echo "MODE phải là web hoặc api" >&2; exit 2 ;;
esac

# Chặn trỏ nhầm: chỉ chấp nhận địa chỉ cục bộ.
case "$TARGET_URL" in
  http://localhost*|https://localhost*|http://127.0.0.1*|https://127.0.0.1*|http://host.docker.internal*|https://host.docker.internal*) ;;
  *) echo "Từ chối: TARGET_URL phải là địa chỉ cục bộ (localhost, 127.0.0.1 hoặc host.docker.internal), nhận được: $TARGET_URL" >&2; exit 2 ;;
esac

docker image inspect "$ZAP_IMAGE" >/dev/null 2>&1 || { echo "Chưa có image $ZAP_IMAGE trên máy (script không tự tải)." >&2; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
chmod 777 "$WORK"   # ZAP chạy bằng người dùng không phải root trong container
winpath() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }

if [ "$MODE" = web ]; then
  ZAP_CMD=(zap-baseline.py -t "$TARGET_URL" -m "$SPIDER_MINUTES" -r "$REPORT_NAME.html" -J "$REPORT_NAME.json" -I)
else
  : "${API_TOKEN:?Chế độ api cần API_TOKEN (Bearer token của tài khoản mẫu)}"
  # -S: chế độ an toàn, bỏ qua quét chủ động (quét chủ động sẽ gửi dữ liệu tấn công vào các điểm cuối ghi dữ liệu).
  ZAP_CMD=(zap-api-scan.py -t "$TARGET_URL" -f openapi -S -r "$REPORT_NAME.html" -J "$REPORT_NAME.json" -I
    -z "-config replacer.full_list(0).description=auth -config replacer.full_list(0).enabled=true -config replacer.full_list(0).matchtype=REQ_HEADER -config replacer.full_list(0).matchstr=Authorization -config replacer.full_list(0).replacement=Bearer ${API_TOKEN}")
fi

echo "ZAP ($MODE) quét $TARGET_URL ..."
set +e
MSYS_NO_PATHCONV=1 docker run --rm -v "$(winpath "$WORK"):/zap/wrk:rw" "$ZAP_IMAGE" "${ZAP_CMD[@]}"
ZAP_EXIT=$?
set -e
# Mã 0 = không cảnh báo, 1 = có thất bại, 2 = có cảnh báo (với -I vẫn 0); chỉ mã khác là lỗi chạy.
[ "$ZAP_EXIT" -le 2 ] || { echo "ZAP lỗi (mã $ZAP_EXIT)" >&2; exit "$ZAP_EXIT"; }
[ -s "$WORK/$REPORT_NAME.json" ] || { echo "ZAP không tạo được $REPORT_NAME.json" >&2; exit 1; }

# Giữ bản JSON đầy đủ (chưa xóa token, chỉ để phân loại) ở một thư mục tạm khi cần; không bao giờ ghi vào repo.
[ -z "${KEEP_JSON_DIR:-}" ] || cp "$WORK/$REPORT_NAME.json" "$KEEP_JSON_DIR/"

# Xóa mọi token JWT (và token vừa truyền vào) khỏi báo cáo trước khi lưu vào repo.
mkdir -p docs/security
python -I -X utf8 - "$WORK/$REPORT_NAME.html" "$WORK/$REPORT_NAME.json" "docs/security/$REPORT_NAME.html" "${API_TOKEN:-}" <<'PY'
import re, sys
html_in, json_in, html_out, token = sys.argv[1:5]
jwt = re.compile(r'eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*')
text = open(html_in, encoding='utf-8', errors='replace').read()
if token:
    text = text.replace(token, '<TOKEN-ĐÃ-XÓA>')
text = jwt.sub('<JWT-ĐÃ-XÓA>', text)
open(html_out, 'w', encoding='utf-8', newline='\n').write(text)
PY

python -I -X utf8 - "$WORK/$REPORT_NAME.json" <<'PY'
import json, sys, collections
data = json.load(open(sys.argv[1], encoding='utf-8'))
levels = {'3': 'Cao', '2': 'Trung bình', '1': 'Thấp', '0': 'Thông tin'}
count = collections.Counter(); rows = []
for site in data.get('site', []):
    for a in site.get('alerts', []):
        count[a.get('riskcode')] += 1
        rows.append((int(a.get('riskcode', 0)), a.get('name', ''), len(a.get('instances', [])), a.get('pluginid', '')))
print('\nSố loại cảnh báo theo mức: ' + ', '.join(f"{levels[k]} {count.get(k, 0)}" for k in ('3', '2', '1', '0')))
for risk, name, n, pid in sorted(rows, reverse=True):
    print(f"  [{levels[str(risk)]:<10}] {name}  ({n} vị trí, plugin {pid})")
PY
echo "Báo cáo: docs/security/$REPORT_NAME.html"
