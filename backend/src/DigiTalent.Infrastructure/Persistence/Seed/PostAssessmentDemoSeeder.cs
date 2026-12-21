using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Infrastructure.Persistence.Seed;

/// <summary>
/// People to try "Đánh giá sau học" (OW-48..OW-52, MG-15 / MG-17) on the demo organization — Development only.
/// Eligibility is computed on read (an active employee with an account who completed every course their position requires,
/// v3.23), so the demo needs people in several departments, heads, people who finished their path and people who did not;
/// campaigns are made in the wizard. Each department shows one case a task can be in:
/// <list type="bullet">
/// <item>Sale: head Trần Minh Khoa (<c>sale.head@</c>) + 4 people: two finished, one half-way, one still learning.</item>
/// <item>Marketing: head Lê Thu Hà (<c>marketing.head@</c>) + 3 people: one finished, one half-way, one learning.</item>
/// <item>Kế toán: no head (the owner chooses one or does the task) + 3 people, two finished; Võ Thanh Bình sits here but
/// heads Pháp chế, so the owner assesses him in "Các trưởng phòng".</item>
/// <item>HR, Operations (head manager@), CEO: a few people each, at least one finished.</item>
/// <item>Chăm sóc khách hàng: the head's account is locked by the platform with no end — the task names him and only
/// "Tôi làm thay" is left; three people finished.</item>
/// <item>Bán lẻ: a big task (head Đoàn Thị Mai, <c>banle.head@</c>, 12 people to assess) for the people table, choosing
/// who gets a paper and grading many papers; next to them the people a task leaves out or keeps: two still learning, one
/// who finished but holds no position, one deactivated, one locked with no end (all left out), one locked for a while after
/// wrong passwords and one whose finished course was cancelled by a content update (both kept).</item>
/// <item>Thiết kế: head Tạ Quang Huy (<c>thietke.head@</c>) and two people, nobody finished — "Chưa ai đủ điều kiện".</item>
/// <item>Pháp chế: a head and nobody in it — "Chưa có ai".</item>
/// </list>
/// "Finished" = every course of the position (<see cref="PostAssessmentEligibility.PositionPathsAsync"/>), the last one
/// <c>PathDaysAgo</c> days ago and each earlier one 4 days before.
/// A person is created once (by email); each start then adds the courses of their plan they have no enrollment of yet,
/// so people made by an older version of this seeder catch up (<see cref="AddPlannedLearningAsync"/>). Nothing existing is
/// changed, except that a department without a head gets the seeded head the first time that head is created — what the
/// owner changes later stays — and that the demo plan gets more seats when the people would leave fewer than
/// <see cref="SpareSeats"/> free.
/// Password = the Development seed password.
/// </summary>
public static class PostAssessmentDemoSeeder
{
    private const string EmailDomain = "@digitalent.ai";

    /// <summary>How long the "locked for a while" account stays locked after it is created.</summary>
    private const int LockedForNowDays = 30;

    /// <summary>Seats left free for invitations once the demo people are in.</summary>
    private const int SpareSeats = 20;

    private static readonly (string Course, int DaysAgo)[] None = Array.Empty<(string, int)>();

    private sealed record DepartmentPlan(string Name, string Code, string? PositionCode);

    /// <summary>How the person's account stands.</summary>
    private enum AccountState
    {
        Active,
        /// <summary>Locked by the platform with no end (LOCKED, no <c>LockedUntil</c>): cannot sign in, never assessed.</summary>
        Locked,
        /// <summary>Locked for a while after wrong passwords (LOCKED until a day): still assessed.</summary>
        LockedForNow,
        /// <summary>Deactivated by the owner (account and employee profile INACTIVE): never assessed.</summary>
        Deactivated,
    }

    private sealed record PersonPlan(
        string Email, string FullName, string Code, string Department, bool IsHead,
        (string Course, int DaysAgo)[] Completed, string? Learning = null, int? PathDaysAgo = null)
    {
        /// <summary>The department this head runs when it is not the one they sit in.</summary>
        public string? HeadOf { get; init; }

        public AccountState Account { get; init; } = AccountState.Active;

        /// <summary>Finished the path of the department's position but holds no position.</summary>
        public bool NoPosition { get; init; }

        /// <summary>The latest course of the path was completed, then cancelled by a content update (it still counts).</summary>
        public bool CompletionCancelledLater { get; init; }
    }

    private static readonly DepartmentPlan[] Departments =
    {
        new("Sale", "SALE", "SALES_CRM"),
        new("Marketing", "MARKETING", "MARKETING"),
        new("Kế toán", "KE-TOAN", "ACCOUNTANT"),
        new("HR", "HR", "HR"),
        new("Operations", "OPS", "SALES_CRM"),
        new("CEO", "CEO", "CEO"),
        new("Chăm sóc khách hàng", "CSKH", "SALES_CRM"),
        new("Bán lẻ", "BAN-LE", "SALES_CRM"),
        new("Thiết kế", "THIET-KE", "MARKETING"),
        new("Pháp chế", "PHAP-CHE", null),
    };

    private static readonly PersonPlan[] People =
    {
        new("sale.head", "Trần Minh Khoa", "EMP-0101", "Sale", true, None, PathDaysAgo: 12),
        new("hoangnam.sale", "Nguyễn Hoàng Nam", "EMP-0102", "Sale", false, None, PathDaysAgo: 6),
        new("thutrang.sale", "Phạm Thu Trang", "EMP-0103", "Sale", false, new[] { ("M2-F", 9), ("M3-F", 22) }),
        new("quocbao.sale", "Đỗ Quốc Bảo", "EMP-0104", "Sale", false, None, PathDaysAgo: 18),
        new("ngocanh.sale", "Vũ Ngọc Ánh", "EMP-0105", "Sale", false, None, Learning: "M2-F"),

        new("marketing.head", "Lê Thu Hà", "EMP-0111", "Marketing", true, None, PathDaysAgo: 28),
        new("mailinh.mkt", "Hoàng Mai Linh", "EMP-0112", "Marketing", false, None, PathDaysAgo: 8),
        new("ducanh.mkt", "Bùi Đức Anh", "EMP-0113", "Marketing", false, new[] { ("M3-F", 45), ("M4-F", 4) }),
        new("thanhtam.mkt", "Ngô Thanh Tâm", "EMP-0114", "Marketing", false, None, Learning: "M3-F"),

        new("thuhuong.ketoan", "Đặng Thị Hương", "EMP-0121", "Kế toán", false, None, PathDaysAgo: 7),
        new("vanphuc.ketoan", "Lý Văn Phúc", "EMP-0122", "Kế toán", false, None, PathDaysAgo: 10),
        new("kimoanh.ketoan", "Trịnh Kim Oanh", "EMP-0123", "Kế toán", false, None),
        new("phapche.head", "Võ Thanh Bình", "EMP-0124", "Kế toán", true, None, PathDaysAgo: 16) { HeadOf = "Pháp chế" },

        new("minhthu.hr", "Phan Minh Thư", "EMP-0131", "HR", false, None, PathDaysAgo: 11),
        new("vanlong.hr", "Cao Văn Long", "EMP-0132", "HR", false, new[] { ("M6-F", 5) }),

        new("giahuy.ops", "Trương Gia Huy", "EMP-0141", "Operations", false, None, PathDaysAgo: 3),
        new("thiyen.ops", "Mạc Thị Yến", "EMP-0142", "Operations", false, new[] { ("M5-F", 33), ("M3-F", 13) }),

        new("quangvinh.ceo", "Lâm Quang Vinh", "EMP-0151", "CEO", false, None, PathDaysAgo: 8),

        new("cskh.head", "Phạm Văn Đông", "EMP-0161", "Chăm sóc khách hàng", true, None, PathDaysAgo: 15)
            { Account = AccountState.Locked },
        new("hoaiphuong.cskh", "Nguyễn Hoài Phương", "EMP-0162", "Chăm sóc khách hàng", false, None, PathDaysAgo: 5),
        new("minhtri.cskh", "Lê Minh Trí", "EMP-0163", "Chăm sóc khách hàng", false, None, PathDaysAgo: 9),
        new("thaovy.cskh", "Đinh Thảo Vy", "EMP-0164", "Chăm sóc khách hàng", false, None, PathDaysAgo: 14),
        new("baongoc.cskh", "Hồ Bảo Ngọc", "EMP-0165", "Chăm sóc khách hàng", false, new[] { ("M1-F", 20) }, Learning: "M2-F"),

        new("thietke.head", "Tạ Quang Huy", "EMP-0166", "Thiết kế", true, new[] { ("M1-F", 30) }, Learning: "M2-F"),
        new("khanhlinh.tk", "Phùng Khánh Linh", "EMP-0167", "Thiết kế", false, None, Learning: "M1-F"),
        new("ductrung.tk", "Kiều Đức Trung", "EMP-0168", "Thiết kế", false, new[] { ("M1-F", 12) }),

        new("banle.head", "Đoàn Thị Mai", "EMP-0171", "Bán lẻ", true, None, PathDaysAgo: 20),
        new("anhthu.bl", "Nguyễn Anh Thư", "EMP-0172", "Bán lẻ", false, None, PathDaysAgo: 3),
        new("congminh.bl", "Trần Công Minh", "EMP-0173", "Bán lẻ", false, None, PathDaysAgo: 4),
        new("hailong.bl", "Lê Hải Long", "EMP-0174", "Bán lẻ", false, None, PathDaysAgo: 6),
        new("thuylinh.bl", "Phạm Thùy Linh", "EMP-0175", "Bán lẻ", false, None, PathDaysAgo: 7),
        new("vanhau.bl", "Huỳnh Văn Hậu", "EMP-0176", "Bán lẻ", false, None, PathDaysAgo: 9),
        new("ngocdiep.bl", "Võ Ngọc Diệp", "EMP-0177", "Bán lẻ", false, None, PathDaysAgo: 11),
        new("tuankiet.bl", "Đặng Tuấn Kiệt", "EMP-0178", "Bán lẻ", false, None, PathDaysAgo: 13),
        new("phuonganh.bl", "Bùi Phương Anh", "EMP-0179", "Bán lẻ", false, None, PathDaysAgo: 16),
        new("xuanson.bl", "Dương Xuân Sơn", "EMP-0180", "Bán lẻ", false, None, PathDaysAgo: 19),
        new("myduyen.bl", "Lương Mỹ Duyên", "EMP-0181", "Bán lẻ", false, None, PathDaysAgo: 24),
        new("thanhdat.bl", "Châu Thành Đạt", "EMP-0182", "Bán lẻ", false, None, PathDaysAgo: 8)
            { Account = AccountState.LockedForNow },
        new("kimngan.bl", "Tô Kim Ngân", "EMP-0183", "Bán lẻ", false, None, PathDaysAgo: 10) { CompletionCancelledLater = true },
        new("quanghieu.bl", "Mai Quang Hiếu", "EMP-0184", "Bán lẻ", false, new[] { ("M1-F", 18) }, Learning: "M2-F"),
        new("thanhhang.bl", "Quách Thanh Hằng", "EMP-0185", "Bán lẻ", false, None, Learning: "M1-F"),
        new("baotram.bl", "Thái Bảo Trâm", "EMP-0186", "Bán lẻ", false, None, PathDaysAgo: 5) { NoPosition = true },
        new("vanthanh.bl", "La Văn Thành", "EMP-0187", "Bán lẻ", false, None, PathDaysAgo: 12)
            { Account = AccountState.Deactivated },
        new("hoangyen.bl", "Trịnh Hoàng Yến", "EMP-0188", "Bán lẻ", false, None, PathDaysAgo: 7) { Account = AccountState.Locked },
    };

    public static Task SeedAsync(AppDbContext db, IPasswordHasher passwordHasher, Guid organizationId, string password) =>
        db.ExecuteInTransactionAsync(() => SeedCoreAsync(db, passwordHasher, organizationId, password));

    private static async Task SeedCoreAsync(AppDbContext db, IPasswordHasher passwordHasher, Guid organizationId, string password)
    {
        var emails = People.Select(EmailOf).ToList();
        var existing = (await db.Users.Where(u => emails.Contains(u.Email)).Select(u => u.Email).ToListAsync())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var missing = People.Where(p => !existing.Contains(EmailOf(p))).ToList();
        var now = DateTimeOffset.UtcNow;
        var positions = await db.JobPositions
            .Where(p => p.OrganizationId == organizationId && p.Status != Statuses.MasterData.Archived)
            .ToListAsync();

        if (missing.Count > 0)
        {
            await CreatePeopleAsync(db, passwordHasher, organizationId, password, missing, positions, now);
        }
        await AddPlannedLearningAsync(db, organizationId, emails, positions, now);
        if (missing.Count > 0)
        {
            await EnsureSeatsAsync(db, organizationId);
        }
    }

    private static string EmailOf(PersonPlan person) => person.Email + EmailDomain;

    /// <summary>The accounts and employee profiles of the people not seeded yet, heads first; their courses come after.</summary>
    private static async Task CreatePeopleAsync(AppDbContext db, IPasswordHasher passwordHasher, Guid organizationId,
        string password, List<PersonPlan> missing, List<JobPosition> positions, DateTimeOffset now)
    {
        var passwordHash = passwordHasher.Hash(password);
        var roleIds = await db.Roles.ToDictionaryAsync(r => r.Code, r => r.Id);
        var departments = await EnsureDepartmentsAsync(db, organizationId);
        var usedCodes = (await db.Employees.Where(e => e.OrganizationId == organizationId).Select(e => e.EmployeeCode).ToListAsync())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        // Heads first, so the people of their department report to them.
        foreach (var person in missing.OrderByDescending(p => p.IsHead))
        {
            var plan = Departments.First(d => d.Name == person.Department);
            var department = departments[person.Department];
            var position = positions.FirstOrDefault(p => p.Code == plan.PositionCode);
            var user = new User
            {
                OrganizationId = organizationId,
                Email = person.Email + EmailDomain,
                DisplayName = person.FullName,
                PasswordHash = passwordHash,
                EmailVerifiedAt = now,
            };
            switch (person.Account)
            {
                case AccountState.Locked:
                    user.Status = Statuses.User.Locked;
                    break;
                case AccountState.LockedForNow:
                    user.Status = Statuses.User.Locked;
                    user.LockedUntil = now.AddDays(LockedForNowDays);
                    user.FailedLoginCount = 5;
                    break;
                case AccountState.Deactivated:
                    user.Status = Statuses.User.Inactive;
                    user.DeactivatedReason = "Đã nghỉ việc (dữ liệu demo).";
                    break;
            }
            var roles = person.IsHead ? new[] { Roles.Manager, Roles.Employee } : new[] { Roles.Employee };
            foreach (var role in roles)
            {
                user.UserRoles.Add(new UserRole { RoleId = roleIds[role], AssignedAt = now });
            }
            db.Users.Add(user);

            var employee = new Employee
            {
                OrganizationId = organizationId,
                UserId = user.Id,
                EmployeeCode = FreeCode(person.Code, usedCodes),
                FullName = person.FullName,
                WorkEmail = user.Email,
                DepartmentId = department.Id,
                JobPositionId = person.NoPosition ? null : position?.Id,
                DirectManagerId = person.IsHead ? null : department.ManagerEmployeeId,
                Status = person.Account == AccountState.Deactivated ? Statuses.Employee.Inactive : Statuses.Employee.Active,
                JoinedAt = DateOnly.FromDateTime(now.AddYears(-1).UtcDateTime),
            };
            db.Employees.Add(employee);
            await db.SaveChangesAsync();

            var headed = person.IsHead ? departments[person.HeadOf ?? person.Department] : null;
            if (headed is { ManagerEmployeeId: null })
            {
                headed.ManagerEmployeeId = employee.Id;
                await db.SaveChangesAsync();
            }
        }
    }

    /// <summary>
    /// The courses each seeded person's plan gives them — finished (every course of their position, or the courses listed)
    /// and the one they are learning — added where they have no enrollment of that course yet, any revision or status.
    /// Runs on every start, so people made by an older version of this seeder (which completed fewer courses) catch up;
    /// an enrollment that exists, the person's own learning too, is never changed.
    /// </summary>
    private static async Task AddPlannedLearningAsync(AppDbContext db, Guid organizationId, List<string> emails,
        List<JobPosition> positions, DateTimeOffset now)
    {
        var people = await (
                from employee in db.Employees
                join user in db.Users on employee.UserId equals (Guid?)user.Id
                where employee.OrganizationId == organizationId && emails.Contains(user.Email)
                select new { user.Email, employee.Id, employee.JobPositionId })
            .ToListAsync();
        if (people.Count == 0)
        {
            return;
        }
        var courses = await LatestCoursesAsync(db, organizationId);
        var paths = await new PostAssessmentEligibility(db, new PostAssessmentCatalog(db, new PulseCatalogReader(db)))
            .PositionPathsAsync(organizationId, positions.Select(p => p.Id).ToList());
        var employeeIds = people.Select(p => p.Id).ToList();
        var taken = (await (
                    from enrollment in db.Enrollments
                    join course in db.Courses on enrollment.CourseId equals course.Id
                    where employeeIds.Contains(enrollment.EmployeeId)
                    select new { enrollment.EmployeeId, course.Code })
                .ToListAsync())
            .Select(r => (r.EmployeeId, CourseCodes.Canonical(r.Code)))
            .ToHashSet();

        foreach (var row in people)
        {
            var person = People.First(p => string.Equals(EmailOf(p), row.Email, StringComparison.OrdinalIgnoreCase));
            var plan = Departments.First(d => d.Name == person.Department);
            // Their position now, else the department's (someone who finished the path and holds no position).
            var positionId = row.JobPositionId ?? positions.FirstOrDefault(p => p.Code == plan.PositionCode)?.Id;
            var path = positionId is { } id ? paths.GetValueOrDefault(id) ?? new List<string>() : new List<string>();
            var completed = person.PathDaysAgo is { } lastDaysAgo
                ? path.Select((code, index) => (code, lastDaysAgo + (path.Count - 1 - index) * 4)).ToArray()
                : person.Completed;
            var cancelledCode = person.CompletionCancelledLater && completed.Length > 0
                ? completed.MinBy(c => c.Item2).Item1
                : null;
            foreach (var (code, daysAgo) in completed)
            {
                if (taken.Contains((row.Id, code)) || !courses.TryGetValue(code, out var courseId))
                {
                    continue;
                }
                var completedAt = now.AddDays(-daysAgo);
                db.Enrollments.Add(new Enrollment
                {
                    EmployeeId = row.Id,
                    CourseId = courseId,
                    // A content update cancels a finished enrollment and keeps the day it was completed.
                    Status = code == cancelledCode ? Statuses.Enrollment.Cancelled : Statuses.Enrollment.Completed,
                    ProgressPercent = 100,
                    StartedAt = completedAt.AddDays(-9),
                    CompletedAt = completedAt,
                });
            }
            if (person.Learning is { } learning && !taken.Contains((row.Id, learning))
                && courses.TryGetValue(learning, out var learningId))
            {
                db.Enrollments.Add(new Enrollment
                {
                    EmployeeId = row.Id,
                    CourseId = learningId,
                    Status = Statuses.Enrollment.InProgress,
                    ProgressPercent = 40,
                    StartedAt = now.AddDays(-6),
                });
            }
        }
        await db.SaveChangesAsync();
    }

    /// <summary>The demo departments, found by name (else code) in the organization, created when missing.</summary>
    private static async Task<Dictionary<string, Department>> EnsureDepartmentsAsync(AppDbContext db, Guid organizationId)
    {
        var all = await db.Departments
            .Where(d => d.OrganizationId == organizationId && d.Status != Statuses.MasterData.Archived)
            .ToListAsync();
        var result = new Dictionary<string, Department>();
        foreach (var plan in Departments)
        {
            var department = all.FirstOrDefault(d => string.Equals(d.Name.Trim(), plan.Name, StringComparison.OrdinalIgnoreCase))
                             ?? all.FirstOrDefault(d => string.Equals(d.Code, plan.Code, StringComparison.OrdinalIgnoreCase));
            if (department == null)
            {
                department = new Department { OrganizationId = organizationId, Code = plan.Code, Name = plan.Name };
                db.Departments.Add(department);
                all.Add(department);
            }
            result[plan.Name] = department;
        }
        await db.SaveChangesAsync();
        return result;
    }

    /// <summary>
    /// Seats in use (accounts not deactivated + pending invitations, as <c>MemberDirectory.CountSeatsInUseAsync</c>) never
    /// exceed the plan, and <see cref="SpareSeats"/> stay free for inviting people; the limit goes up by steps of 50.
    /// </summary>
    private static async Task EnsureSeatsAsync(AppDbContext db, Guid organizationId)
    {
        var subscription = await db.Subscriptions.FirstOrDefaultAsync(s => s.OrganizationId == organizationId);
        if (subscription?.SeatLimit is not { } limit)
        {
            return;
        }
        var used = await db.Users.CountAsync(u => u.OrganizationId == organizationId && u.Status != Statuses.User.Inactive)
                   + await db.MemberInvitations.CountAsync(i =>
                       i.OrganizationId == organizationId && i.Status == Statuses.MemberInvitation.Pending);
        if (used + SpareSeats > limit)
        {
            subscription.SeatLimit = (used + SpareSeats + 49) / 50 * 50;
            await db.SaveChangesAsync();
        }
    }

    /// <summary>Canonical code → the newest published revision of the course in the organization.</summary>
    private static async Task<Dictionary<string, Guid>> LatestCoursesAsync(AppDbContext db, Guid organizationId)
    {
        var rows = await db.Courses
            .Where(c => c.OrganizationId == organizationId && c.Status == Statuses.Course.Published)
            .Select(c => new { c.Id, c.Code, c.VersionNo })
            .ToListAsync();
        return rows
            .GroupBy(c => CourseCodes.Canonical(c.Code))
            .ToDictionary(g => g.Key, g => g.OrderByDescending(c => c.VersionNo).First().Id);
    }

    private static string FreeCode(string wanted, HashSet<string> used)
    {
        var code = wanted;
        for (var n = 1; used.Contains(code); n++)
        {
            code = $"{wanted}-{n}";
        }
        used.Add(code);
        return code;
    }
}
