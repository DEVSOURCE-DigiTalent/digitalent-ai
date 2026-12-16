-- Dữ liệu mẫu cho đo tải (k6). CHỈ chạy trên cơ sở dữ liệu có tên kết thúc bằng _load.
--
--   psql -U <user> -d digitalent_load -f scripts/loadtest/seed.sql
--
-- Điều kiện: cơ sở dữ liệu đã migrate và đã có dữ liệu demo do bộ nạp Development tạo
-- (tổ chức DIGITALENT, tài khoản employee@ / manager@, vai trò EMPLOYEE).
-- Chạy lại nhiều lần không nhân đôi dữ liệu: mỗi khối chỉ bù cho đủ chỉ tiêu.
--
-- Chỉ tiêu: 200 người dùng load0001..load0200@digitalent.ai (mật khẩu Admin@1234, vai trò EMPLOYEE,
-- có hồ sơ nhân viên), 1 đến 3 lượt học mỗi người, 25 000 dòng audit_logs, 500 phiên giám thị với
-- 50 000 dòng proctoring_events.

\set ON_ERROR_STOP on

DO $$
BEGIN
  IF right(current_database(), 5) <> '_load' THEN
    RAISE EXCEPTION 'Từ chối: % không phải cơ sở dữ liệu đo tải (tên phải kết thúc bằng _load).', current_database();
  END IF;
END $$;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

BEGIN;

-- 1. Người dùng, vai trò, hồ sơ nhân viên ---------------------------------------------------------
-- Một mã băm bcrypt cho cả 200 tài khoản (cùng mật khẩu Admin@1234); BCrypt.Net đọc được tiền tố $2a$.
CREATE TEMP TABLE _load_ctx AS
SELECT
  (SELECT id FROM organizations WHERE code = 'DIGITALENT')                                   AS org_id,
  (SELECT e.department_id FROM employees e JOIN users u ON u.id = e.user_id WHERE u.email = 'employee@digitalent.ai') AS dept_id,
  (SELECT e.job_position_id FROM employees e JOIN users u ON u.id = e.user_id WHERE u.email = 'employee@digitalent.ai') AS position_id,
  (SELECT e.id FROM employees e JOIN users u ON u.id = e.user_id WHERE u.email = 'manager@digitalent.ai') AS manager_id,
  (SELECT id FROM roles WHERE code = 'EMPLOYEE')                                              AS role_id,
  (SELECT id FROM users WHERE email = 'owner@digitalent.ai')                                  AS owner_user_id,
  crypt('Admin@1234', gen_salt('bf', 10))                                                     AS pw_hash;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM _load_ctx WHERE org_id IS NULL OR dept_id IS NULL OR manager_id IS NULL OR role_id IS NULL OR owner_user_id IS NULL) THEN
    RAISE EXCEPTION 'Thiếu dữ liệu demo (tổ chức, phòng ban, quản lý, vai trò). Hãy chạy API ở môi trường Development một lần trước.';
  END IF;
END $$;

INSERT INTO users (id, organization_id, email, password_hash, display_name, status, failed_login_count,
                   created_at, updated_at, email_verified_at)
SELECT gen_random_uuid(), c.org_id, format('load%s@digitalent.ai', lpad(n::text, 4, '0')), c.pw_hash,
       format('Load User %s', lpad(n::text, 4, '0')), 'ACTIVE', 0, now(), now(), now()
FROM generate_series(1, 200) AS n, _load_ctx c
ON CONFLICT (email) DO NOTHING;

INSERT INTO user_roles (user_id, role_id, assigned_by_user_id, assigned_at)
SELECT u.id, c.role_id, c.owner_user_id, now()
FROM users u, _load_ctx c
WHERE u.email LIKE 'load____@digitalent.ai'
ON CONFLICT DO NOTHING;

INSERT INTO employees (id, organization_id, user_id, department_id, job_position_id, direct_manager_id,
                       employee_code, full_name, work_email, status, joined_at, created_at, updated_at)
SELECT gen_random_uuid(), c.org_id, u.id, c.dept_id, c.position_id, c.manager_id,
       'LOAD-' || substr(u.email, 5, 4), u.display_name, u.email, 'ACTIVE', current_date - 90, now(), now()
FROM users u, _load_ctx c
WHERE u.email LIKE 'load____@digitalent.ai'
ON CONFLICT (organization_id, employee_code) DO NOTHING;

-- 2. Lượt học: 1 đến 3 khóa đã xuất bản cho mỗi người ---------------------------------------------
INSERT INTO enrollments (id, employee_id, course_id, status, progress_percent, started_at, completed_at,
                         created_at, updated_at)
SELECT gen_random_uuid(), e.id, c.id, s.status,
       CASE s.status WHEN 'NOT_STARTED' THEN 0 WHEN 'IN_PROGRESS' THEN 20 + (abs(hashtext(e.employee_code || c.code)) % 60)
                     WHEN 'READY_FOR_ASSESSMENT' THEN 95 ELSE 100 END,
       CASE WHEN s.status = 'NOT_STARTED' THEN NULL ELSE now() - ((abs(hashtext(e.employee_code || c.code)) % 60) || ' days')::interval - interval '2 days' END,
       CASE WHEN s.status = 'COMPLETED' THEN now() - ((abs(hashtext(e.employee_code || c.code)) % 60) || ' days')::interval END,
       now(), now()
FROM employees e
CROSS JOIN LATERAL (
  SELECT id, code FROM courses WHERE status = 'PUBLISHED'
  ORDER BY hashtext(e.employee_code || code) LIMIT 1 + (abs(hashtext(e.employee_code)) % 3)
) c
CROSS JOIN LATERAL (
  SELECT (ARRAY['NOT_STARTED','IN_PROGRESS','IN_PROGRESS','READY_FOR_ASSESSMENT','COMPLETED'])
         [1 + (abs(hashtext(e.employee_code || c.code || 's')) % 5)] AS status
) s
WHERE e.employee_code LIKE 'LOAD-%'
  AND NOT EXISTS (SELECT 1 FROM enrollments x WHERE x.employee_id = e.id AND x.course_id = c.id);

-- 3. audit_logs: bù cho đủ 25 000 dòng trong 90 ngày gần nhất ---------------------------------------
INSERT INTO audit_logs (id, organization_id, actor_user_id, action, entity_type, entity_id, new_values,
                        created_at, updated_at, entity_label)
SELECT gen_random_uuid(), c.org_id,
       CASE WHEN n % 3 = 0 THEN c.owner_user_id ELSE (SELECT id FROM users WHERE email = format('load%s@digitalent.ai', lpad((1 + n % 200)::text, 4, '0'))) END,
       (ARRAY['LOADTEST_MEMBER_UPDATED','LOADTEST_COURSE_PURCHASED','LOADTEST_ROLE_CHANGED','LOADTEST_LOGIN','LOADTEST_EXPORT'])[1 + n % 5],
       (ARRAY['Employee','Course','User','Department','Invoice'])[1 + n % 5],
       gen_random_uuid(), jsonb_build_object('seed', n),
       now() - (random() * interval '90 days'), now(),
       'Mục ' || n
FROM generate_series(1, 25000 - (SELECT count(*) FROM audit_logs WHERE action LIKE 'LOADTEST_%')::int) AS n, _load_ctx c
WHERE 25000 > (SELECT count(*) FROM audit_logs WHERE action LIKE 'LOADTEST_%');

-- 4. Phiên giám thị và sự kiện: 500 phiên, 100 sự kiện mỗi phiên -----------------------------------
INSERT INTO proctoring_sessions (id, employee_id, course_id, kind, status, started_at, ended_at, duration_ms,
                                 created_at, updated_at)
SELECT gen_random_uuid(), e.id, NULL, 'TRIAL_ASSESSMENT', 'SUBMITTED',
       now() - interval '30 days' + (n || ' minutes')::interval,
       now() - interval '30 days' + (n || ' minutes')::interval + interval '45 minutes',
       45 * 60 * 1000, now(), now()
FROM generate_series(1, 500 - (SELECT count(*) FROM proctoring_sessions s JOIN employees e2 ON e2.id = s.employee_id WHERE e2.employee_code LIKE 'LOAD-%')::int) AS n
JOIN LATERAL (SELECT id FROM employees WHERE employee_code = 'LOAD-' || lpad((1 + n % 200)::text, 4, '0')) e ON true
WHERE 500 > (SELECT count(*) FROM proctoring_sessions s JOIN employees e2 ON e2.id = s.employee_id WHERE e2.employee_code LIKE 'LOAD-%');

INSERT INTO proctoring_events (id, session_id, kind, offset_ms, duration_ms, detail, occurred_at, created_at, updated_at)
SELECT gen_random_uuid(), s.id,
       (ARRAY['TAB_HIDDEN','FOCUS_LOST','FACE_MISSING','LOOKING_AWAY','COPY','PASTE','IDLE','MULTIPLE_FACES'])[1 + g % 8],
       g * 25000, (g % 5) * 1000, NULL, s.started_at + (g * 25 || ' seconds')::interval, now(), now()
FROM proctoring_sessions s
JOIN employees e ON e.id = s.employee_id AND e.employee_code LIKE 'LOAD-%'
CROSS JOIN generate_series(1, 100) AS g
WHERE NOT EXISTS (SELECT 1 FROM proctoring_events x WHERE x.session_id = s.id);

COMMIT;

-- Kết quả -----------------------------------------------------------------------------------------
SELECT 'users (load)'              AS bang, count(*) AS so_dong FROM users WHERE email LIKE 'load____@digitalent.ai'
UNION ALL SELECT 'employees (load)',        count(*) FROM employees WHERE employee_code LIKE 'LOAD-%'
UNION ALL SELECT 'enrollments (load)',      count(*) FROM enrollments e JOIN employees p ON p.id = e.employee_id WHERE p.employee_code LIKE 'LOAD-%'
UNION ALL SELECT 'audit_logs (tổng)',       count(*) FROM audit_logs
UNION ALL SELECT 'proctoring_sessions',     count(*) FROM proctoring_sessions
UNION ALL SELECT 'proctoring_events',       count(*) FROM proctoring_events;
