# Kết quả đo tải ban đầu (2026-12-16)

Đo trên máy cục bộ để biết hệ thống đang ở đâu, **không phải** con số cho môi trường thật. Cách chạy lại: `scripts/loadtest/README.md`.

## Điều kiện đo

| Mục | Giá trị |
|---|---|
| Ngày | 2026-12-16 |
| Commit | `aa63a304` (nhánh `feature/DT-security-validation-password-redesign`; thư mục `scripts/loadtest` chưa commit lúc đo) |
| Máy | Intel Core i5-10300H 2,50 GHz, 4 nhân / 8 luồng, 8 GB RAM, Windows 11 |
| API | `dotnet run -c Release`, môi trường **Development**, cổng 5000, không qua nginx |
| Cơ sở dữ liệu | PostgreSQL 16 trong Docker (`postgres:16-alpine`), cơ sở dữ liệu `digitalent_load`, đã migrate |
| Công cụ đo | k6 v2.4.0 (image `grafana/k6`, chạy trong Docker, gọi API qua `host.docker.internal`) |
| Dữ liệu | 200 người dùng mẫu, 395 lượt học, 25 000 `audit_logs`, 500 phiên giám thị, 50 000 `proctoring_events` (`scripts/loadtest/seed.sql`); học lại từ trạng thái sạch (`reset-learning.sql` rồi `seed.sql`) trước lần chạy |
| Tải | 0 → 50 người dùng ảo trong 1 phút, giữ 3 phút, giảm 15 giây; mỗi kịch bản chạy riêng, lần lượt |
| Ngưỡng | p95 < 800 ms và lỗi < 1%, tính cho kịch bản và cho từng điểm cuối |
| Mỗi người dùng ảo | một địa chỉ `X-Forwarded-For` riêng (API giới hạn đăng nhập 30 lần mỗi phút mỗi IP) |

API, PostgreSQL, k6 và các chương trình khác của máy dùng chung 4 nhân và 8 GB RAM. Mức dùng CPU và RAM của từng thành phần trong lúc đo **chưa đo**.

## Kết quả

| Kịch bản | Người dùng ảo | Yêu cầu/giây | p50 (ms) | p95 (ms) | p99 (ms) | Lỗi | Kết quả |
|---|---:|---:|---:|---:|---:|---:|---|
| `login`: `POST /auth/login` | 50 | 15,1 | 163,4 | 661,5 | 833,6 | 0,00% | Đạt |
| `pulse-overview`: `GET /me/pulse/overview` | 50 | 26,6 | 74,8 | 150,7 | 257,1 | 0,00% | Đạt |
| `owner-dashboard`: hai báo cáo của Owner | 50 | 41,2 | 33,5 | 89,1 | 122,8 | 0,00% | Đạt |
| `module-quiz`: làm câu hỏi ôn tập | 50 | 51,0 | 257,2 | 652,3 | 1116,7 | 0,00% | Đạt |

Theo từng điểm cuối (p95 / p99, ms):

| Điểm cuối | p95 | p99 |
|---|---:|---:|
| `GET /intelligence/reports/course-progress` | 105,6 | 138,4 |
| `GET /intelligence/reports/learning-activity` | 43,5 | 55,2 |
| `GET /me/pulse/courses/{id}/modules/{id}` | 611,0 | 1069,9 |
| `POST …/modules/{id}/viewed` | 651,7 | 1114,9 |
| `POST …/modules/{id}/pages/{id}/viewed` | 668,0 | 1081,1 |
| `POST …/modules/{id}/quiz` | 733,8 | 1213,3 |

`module-quiz` ghi 2 333 lần nộp bài vào cơ sở dữ liệu (bộ đếm của k6); bảng `assessment_attempts` của người dùng mẫu có 2 378 dòng sau lần chạy (chênh 45 dòng chưa đối chiếu). Log API trong lúc đo không có lỗi; chỉ có một cảnh báo EF lúc khởi động của dịch vụ đối soát thanh toán, không liên quan tải. Số liệu gốc (JSON, kèm máy, commit): `scripts/loadtest/results/2026-12-16/`.

## Nghẽn quan sát

Chỉ ghi điều đã thấy trong số đo; nguyên nhân chưa kiểm chứng thì nói rõ là chưa kiểm chứng.

1. **Làm bài ôn tập (`module-quiz`) là kịch bản sát ngưỡng nhất.** Cả bốn điểm cuối của nó có p95 từ 611 đến 734 ms (ngưỡng 800), p99 trên 1 giây, chậm nhất 1 893 ms. Điểm đáng chú ý là cả lượt **đọc** `GET …/modules/{id}` cũng có p95 611 ms, trong khi `GET /me/pulse/overview` ở kịch bản riêng chỉ 150,7 ms. Hai kịch bản chạy tách nhau nên chưa so được công bằng; nguyên nhân chưa xác định (cần `EXPLAIN` ở Task 2 và đo CPU trong lúc chạy).
2. **Đăng nhập có khoảng cách lớn giữa số trung vị và đuôi:** p50 163 ms nhưng p90 643 ms, p95 661 ms; p95 chiếm 83% ngưỡng. Mỗi lần đăng nhập là một lần băm bcrypt, nặng CPU; trên máy 4 nhân dùng chung với k6 và PostgreSQL, đây là giả thuyết, **chưa kiểm chứng**.
3. **Báo cáo của Owner chạy tốt ở quy mô này:** `course-progress` p95 105,6 ms, `learning-activity` p95 43,5 ms với 200 nhân viên và 395 lượt học. Chưa biết chúng tăng ra sao khi dữ liệu lớn hơn.

## Giới hạn của lần đo này

- **Tải ghi của `module-quiz` thấp hơn nhìn thấy.** Kịch bản luôn chọn phương án đầu, nên có người tình cờ đạt (31 trong 50 người đã đạt ít nhất một lần), từ đó vòng của họ chỉ còn đọc. 3 123 trong 5 456 vòng (57%) không nộp bài. Số lần nộp thật là 2 333 (khoảng 9,7 lần mỗi giây trung bình cả 4 phút).
- **Chạy ở môi trường Development:** log lệnh SQL ở mức Info được ghi cho từng truy vấn. Điều này có khả năng làm chậm hơn môi trường thật, nhưng độ lớn **chưa đo**.
- **Không qua nginx**, không có TLS, nên không thấy ảnh hưởng của lớp proxy (gồm giới hạn thời gian của nginx).
- **Mỗi kịch bản chạy riêng.** Chưa đo cả bốn cùng lúc, là tình huống gần thực tế hơn.
- Chỉ đo đến 50 người dùng ảo; chưa tìm điểm bão hòa (chưa biết ở bao nhiêu người thì vượt ngưỡng).
- Bản chạy ngắn 35 giây (`QUICK=1`) cho p95 của `module-quiz` từ 1,0 đến 1,4 giây vì tính cả giai đoạn khởi động; chúng chỉ để thử kịch bản, **không** dùng làm số đo.
- Một lần chạy cho mỗi kịch bản; chưa đo độ lệch giữa các lần.

## Việc tiếp theo

- Task 2: `EXPLAIN (ANALYZE, BUFFERS)` cho truy vấn của `GET …/modules/{id}`, `POST …/quiz` và hai báo cáo; ghi CPU của API và PostgreSQL trong lúc đo.
