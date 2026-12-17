# Sao lưu và khôi phục

Hai script, một thư viện dùng chung: `scripts/backup-daily.sh`, `scripts/restore-drill.sh`, `scripts/backup-lib.sh`. Không có mật khẩu trong tệp nào: `pg_dump` và `psql` chạy **bên trong** container PostgreSQL, tên người dùng và cơ sở dữ liệu lấy từ môi trường của chính container.

`scripts/backup-server-data.sh` (có sẵn) vẫn dùng để lưu một lần toàn bộ máy chủ (cả `.env`, cấu hình nginx) trước khi tắt EC2. Hai script mới lo việc chạy hằng đêm và việc **thử khôi phục**.

## Sao lưu hằng đêm

| Mục | Giá trị |
|---|---|
| Lệnh | `scripts/backup-daily.sh` |
| Nơi lưu | `BACKUP_DIR`, mặc định `/opt/digitalent-ai/backups` (thư mục quyền 700, tệp quyền 600; có băm mật khẩu và dữ liệu cá nhân, đã thêm `/backups/` vào `.gitignore`) |
| Cơ sở dữ liệu | `db-YYYY-MM-DD.dump` (`pg_dump -Fc`), kiểm ngay bằng `pg_restore --list` |
| Số dòng lúc sao lưu | `db-YYYY-MM-DD.counts`: 5 bảng khóa (`organizations`, `users`, `audit_logs`, `enrollments`, `assessment_attempts`), số bảng, số chỉ mục, migration mới nhất, lấy **trước và sau** khi dump |
| Tệp | `files-YYYY-MM-DD.tar.gz`: volume `docker_backend_uploads`, `docker_minio_data`, `digitalent-platform-assets` (đổi bằng `FILE_VOLUMES`; volume không có thì bỏ qua và báo), kiểm bằng `tar -tzf` |
| Giữ bản | 7 bản hằng ngày + 4 bản hằng tuần (bản của Chủ nhật, tối đa 28 ngày) = tối đa khoảng 11 bộ. Bản khác bị xóa cuối mỗi lần chạy |
| Lỗi | Thoát khác 0 và in lý do (container không chạy, dump rỗng, danh mục không đọc được, tệp lưu trữ hỏng). Ghi qua `.partial` rồi đổi tên nên không bao giờ để lại tệp dở dang trông như bản hợp lệ |
| Image phụ | `postgres:16-alpine` (đã có trên máy chủ vì compose dùng nó): không phải tải thêm |

### Sao chép ra ngoài máy chủ (tùy chọn, `OFFSITE_REMOTE`)

Bản sao lưu nằm cùng ổ đĩa với dữ liệu: mất máy chủ là mất cả hai. Script có sẵn bước chép ra ngoài bằng `rclone`, **tắt mặc định** (không đặt biến thì chỉ in một dòng nhắc, thoát 0).

```bash
OFFSITE_REMOTE=ten-remote:duong-dan  /opt/digitalent-ai/scripts/backup-daily.sh
```

- Nên đặt remote kiểu `crypt` của rclone, để bản dump (có băm mật khẩu và dữ liệu cá nhân) được mã hóa trước khi rời máy. Khóa mã hóa phải lưu **ngoài** máy chủ; mất khóa là mất bản sao.
- Với từng tệp của đêm đó: `rclone copy --checksum`, rồi `rclone check --one-way --size-only` để chắc tệp bên kia đủ kích thước. Lỗi ở bước này: giữ bản cục bộ, vẫn dọn bản cũ, **thoát 1** (cron/log thấy được).
- Chưa cài rclone, chưa có remote, chưa cài cron trên máy chủ thật: ba việc này tôi không làm được từ máy phát triển. Đã chạy thật trên máy phát triển với remote là một thư mục cục bộ: tệp sang đủ, `rclone check` không khác biệt, SHA-256 của bản dump trùng; remote không tồn tại thì thoát 1 và giữ nguyên 3 tệp cục bộ; không đặt biến thì thoát 0.
- Việc dọn bản cũ phía remote chưa có: cần đặt theo chính sách lưu trữ của nhà cung cấp (hoặc `rclone delete --min-age`), chưa tự động.

### Lịch chạy (cron của máy chủ, **chưa cài**)

Việc cài lịch phải làm trên máy chủ thật; tôi không có quyền và không chạy trên đó. Dòng cần thêm vào `crontab -e` của người dùng chạy Docker:

```cron
15 2 * * * flock -n /tmp/digitalent-backup.lock /opt/digitalent-ai/scripts/backup-daily.sh >> /var/log/digitalent-backup.log 2>&1
```

`flock` chặn hai lần chạy chồng nhau. Sau khi cài, kiểm ngày hôm sau: `ls -l /opt/digitalent-ai/backups` phải có `db-`, `db-….counts`, `files-` của đêm đó, và `tail /var/log/digitalent-backup.log` không có `LỖI`. **Chưa có cảnh báo tự động khi cron không chạy**: cần ai đó xem.

## Diễn tập khôi phục

```bash
scripts/restore-drill.sh /opt/digitalent-ai/backups/db-2026-12-17.dump
```

Nạp bản dump vào cơ sở dữ liệu **mới** `digitalent_restore_check` trong cùng container (từ chối nếu trùng tên cơ sở dữ liệu thật), đối chiếu 8 mục, kiểm tệp lưu trữ nếu có, rồi **luôn xóa** cơ sở dữ liệu thử (kể cả khi lỗi). Thoát 0 = OK.

Đối chiếu với `db-….counts`: bảng chỉ thêm dòng phải có số dòng nằm giữa số trước và sau khi dump (hệ thống đang ghi vẫn không báo lệch giả); số bảng và số chỉ mục phải bằng đúng; migration mới nhất phải trùng. Thiếu tệp `.counts` thì so với cơ sở dữ liệu đang chạy và nói rõ điều đó.

### Kết quả đã đo (2026-12-17)

**Chạy trên bản sao cục bộ**, không phải máy chủ thật: PostgreSQL 16 trong Docker Desktop trên máy phát triển (i5-10300H, 8 GB), cơ sở dữ liệu `digitalent_load` (dữ liệu đo tải, 25 000 dòng `audit_logs`, 209 người dùng), không phải dữ liệu thật.

| Hạng mục | Kết quả |
|---|---|
| Sao lưu, từ thư mục sạch | thành công; 35 đến 37 giây (hai lần chạy khác nhau còn có lần 67 giây, máy dao động) |
| Dump | 6 155 015 byte (5,9 MB), 926 mục trong danh mục |
| Tệp (1 volume thật của máy + 1 volume tổng hợp 6 tệp) | 984 KB, 32 mục |
| Khôi phục vào `digitalent_restore_check` | 29 giây (lần chạy khác 56 giây) |
| Đối chiếu | `organizations` 1, `users` 209, `audit_logs` 25 000, `enrollments` 445, `assessment_attempts` 311, 113 bảng, 424 chỉ mục, migration `20261217045308_AddPerformanceIndexes`: **cả 8 mục OK** |
| Khôi phục tệp vào volume mới | 6 tệp, băm SHA-256 của toàn bộ nội dung trùng nhau |

**Thử để chắc script bắt được lỗi, không chỉ chạy được khi mọi thứ đúng:**

| Tình huống | Kết quả |
|---|---|
| Sửa `.counts` thành `users` 210 | `LỆCH`, thoát 1, vẫn xóa cơ sở dữ liệu thử |
| Bản dump bị cắt cụt (3 MB / 5,9 MB) | `pg_restore: error: could not read from input file`, thoát 1, cơ sở dữ liệu thử đã bị xóa |
| `PG_CONTAINER` không tồn tại | `LỖI: container … không chạy`, thoát 1, thư mục sao lưu trống |
| Giữ bản: 41 ngày bản giả, hôm nay Thứ Năm | còn 7 bản gần nhất + 3 Chủ nhật (06/12, 29/11, 22/11); Chủ nhật 15/11 (32 ngày) và mọi bản khác bị xóa; tệp lạ trong thư mục không bị đụng |

## Khôi phục thật

Dùng khi mất dữ liệu; **chưa thử trên máy chủ thật**. Lệnh tệp (bước 3) đã chạy thật với một volume mới (kết quả ở trên); lệnh cơ sở dữ liệu giống lệnh drill, chỉ thêm `--clean --if-exists` mà drill chưa dùng.

1. Dừng API để không ghi thêm: `docker compose stop backend-api`.
2. Cơ sở dữ liệu (ghi đè bản hiện tại; nên sao lưu bản hỏng trước khi ghi đè nếu còn đọc được):
   ```bash
   docker exec -i digitalent-postgres pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --exit-on-error < backups/db-YYYY-MM-DD.dump
   ```
   `--clean --if-exists` **chưa được thử** (drill khôi phục vào cơ sở dữ liệu trống). Thử trước trên bản sao.
3. Tệp, từng volume (ví dụ tải lên):
   ```bash
   docker run --rm -i -v docker_backend_uploads:/target postgres:16-alpine \
     tar -xzf - -C /target --strip-components=2 ./docker_backend_uploads < backups/files-YYYY-MM-DD.tar.gz
   ```
4. Khởi động lại: `docker compose up -d backend-api`, rồi kiểm `GET /health` và đăng nhập một tài khoản.

## Giới hạn (không che)

- **Mọi bản sao lưu nằm cùng máy chủ với dữ liệu.** Mất ổ đĩa hoặc mất EC2 là mất cả hai. Chưa có bản chép ra ngoài (S3, máy khác). Đây là rủi ro lớn nhất còn lại; cần quyết định nơi lưu và khóa mã hóa trước khi làm.
- Bản sao lưu **không mã hóa**; chỉ dựa vào quyền tệp 600 trên Linux (trên Windows máy phát triển quyền này không có ý nghĩa, chưa kiểm trên Linux).
- Sao lưu tệp là **bản chụp sao chép từng volume khi hệ thống vẫn chạy**: tệp đang được ghi lúc đó có thể dở dang, và cơ sở dữ liệu với tệp không cùng một thời điểm. Chấp nhận được với mức dùng hiện nay; muốn nhất quán tuyệt đối phải dừng ghi.
- Drill kiểm số dòng và cấu trúc, **không** kiểm ứng dụng chạy được trên bản khôi phục (chưa trỏ API vào cơ sở dữ liệu khôi phục và đăng nhập).
- Số liệu thời gian là của máy phát triển với dữ liệu nhỏ (6 MB), **không ngoại suy** cho dữ liệu thật; thời gian khôi phục thật chỉ biết được khi chạy trên bản sao dữ liệu thật.
- Cron **chưa được cài** trên máy chủ nào; chưa có cảnh báo khi sao lưu hỏng hoặc không chạy.
- Redis (profile tùy chọn) không dùng nên không sao lưu; `.env` và cấu hình nginx không nằm trong sao lưu hằng đêm (chỉ có trong `backup-server-data.sh`).
