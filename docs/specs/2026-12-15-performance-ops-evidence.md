# Bằng chứng hiệu năng và vận hành (2026-12-15)

Plan thực hiện: `docs/superpowers/plans/2026-12-15-performance-ops-evidence.md`.

## Vấn đề

Hội đồng sẽ hỏi con số (bao nhiêu người cùng lúc, p95, thi giám thị đồng thời, truy vấn nặng, sao lưu). Hiện kho không có bài đo tải, không có kết quả quét ZAP, sao lưu chỉ chạy tay trước khi tắt máy chủ (`scripts/backup-server-data.sh`), và `audit_logs` chỉ có chỉ mục `(EntityType, EntityId, CreatedAt)`. Đã kiểm: 183 `HasIndex`, `AsNoTracking` dùng rộng, `IMemoryCache` chỉ ở quyền và bản tin; SignalR một instance; nginx cho các đường dẫn AI 150 giây.

## Yêu cầu

1. **Đo tải bằng k6**, kịch bản trong `scripts/loadtest/`, chạy trên môi trường Docker cục bộ có dữ liệu mẫu đủ lớn (script nạp `scripts/loadtest/seed.sql`: ≥ 200 người dùng, ≥ 20 000 dòng `audit_logs`, ≥ 50 000 dòng `proctoring_events`). Bốn kịch bản: đăng nhập, mở trang học của nhân viên (`/me/pulse/overview`), bảng điều khiển Owner (`reports/learning-activity` và `course-progress`), nộp bài quiz module. Mỗi kịch bản có ngưỡng: p95 < 800 ms, lỗi < 1% ở 50 người dùng ảo đồng thời; ghi kết quả đo thực tế (đạt hay không) vào `docs/performance/load-test-2026-12.md`. Không bịa số; chỗ không đo ghi "chưa đo".
2. **Phân tích truy vấn**: `EXPLAIN (ANALYZE, BUFFERS)` cho các truy vấn nặng của hai báo cáo Owner và danh sách `audit_logs` theo tổ chức, thời gian. Chỉ thêm chỉ mục (migration mới, không sửa migration đã đẩy) khi số đo cho thấy quét tuần tự trên bảng lớn; ghi trước và sau.
3. **Quét ZAP baseline** vào bản chạy cục bộ (đường dẫn công khai và API đã đăng nhập bằng token tài khoản demo), lưu báo cáo HTML và danh sách phát hiện đã phân loại (sửa, chấp nhận kèm lý do) trong `docs/security/zap-baseline-2026-12.md`.
4. **Sao lưu tự động**: lịch hằng ngày cho cơ sở dữ liệu và thư mục tệp (giữ 7 bản ngày, 4 bản tuần), thử khôi phục một lần vào cơ sở dữ liệu trống và ghi các bước, thời gian, kết quả kiểm vào `docs/operations/backup-restore.md`.
5. **Giới hạn đã biết ghi rõ** (không viết code): SignalR một instance, muốn nhiều instance cần Redis backplane; hàng đợi phụ đề, ký hiệu và phân tích hành vi chạy trong tiến trình API (một instance); kiểu triển khai là một khối (monolith) có lý do (hai nhóm nhỏ, một cơ sở dữ liệu, giao dịch xuyên module).
6. **Dọn chất lượng build**: giảm 111 cảnh báo lint (ưu tiên `react-hooks/exhaustive-deps` có nguy cơ tính lại thừa), và bộ test frontend (347 giây) chạy song song trong CI (`--shard`).

## Tiêu chí hoàn thành

- Bốn kịch bản k6 chạy lại được bằng một lệnh, kết quả lưu có ngày và cấu hình máy.
- Mỗi chỉ mục mới có số đo trước/sau trong tài liệu.
- Báo cáo ZAP có phân loại cho mọi phát hiện mức Medium trở lên.
- Một lần khôi phục thật đã chạy và có ghi chép.
