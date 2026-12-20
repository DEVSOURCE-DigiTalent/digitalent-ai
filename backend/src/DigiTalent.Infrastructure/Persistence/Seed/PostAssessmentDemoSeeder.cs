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
/// v3.21), so the demo needs people in several departments, heads, people who finished their path and people who did not;
/// campaigns are made in the wizard.
/// <list type="bullet">
/// <item>Sale: head Trần Minh Khoa (<c>sale.head@</c>) + 4 people: two finished, one half-way, one still learning.</item>
/// <item>Marketing: head Lê Thu Hà (<c>marketing.head@</c>) + 3 people: one finished, one half-way, one learning.</item>
/// <item>Kế toán: no head (the owner chooses one or does the task) + 3 people, two finished.</item>
/// <item>HR, Operations (head manager@), CEO: a few people each, at least one finished.</item>
/// </list>
/// "Finished" = every course of the position (<see cref="PostAssessmentEligibility.PositionPathsAsync"/>), the last one
/// <c>PathDaysAgo</c> days ago and each earlier one 4 days before.
/// A person is created once (by email) with their courses; nothing existing is changed, except that a department
/// without a head gets the seeded head the first time that head is created — what the owner changes later stays.
/// Password = the Development seed password.
/// </summary>
public static class PostAssessmentDemoSeeder
{
    private const string EmailDomain = "@digitalent.ai";

    private sealed record DepartmentPlan(string Name, string Code, string? PositionCode);

    private sealed record PersonPlan(
        string Email, string FullName, string Code, string Department, bool IsHead,
        (string Course, int DaysAgo)[] Completed, string? Learning = null, int? PathDaysAgo = null);

    private static readonly DepartmentPlan[] Departments =
    {
        new("Sale", "SALE", "SALES_CRM"),
        new("Marketing", "MARKETING", "MARKETING"),
        new("Kế toán", "KE-TOAN", "ACCOUNTANT"),
        new("HR", "HR", "HR"),
        new("Operations", "OPS", "SALES_CRM"),
        new("CEO", "CEO", "CEO"),
    };

    private static readonly PersonPlan[] People =
    {
        new("sale.head", "Trần Minh Khoa", "EMP-0101", "Sale", true, Array.Empty<(string, int)>(), PathDaysAgo: 12),
        new("hoangnam.sale", "Nguyễn Hoàng Nam", "EMP-0102", "Sale", false, Array.Empty<(string, int)>(), PathDaysAgo: 6),
        new("thutrang.sale", "Phạm Thu Trang", "EMP-0103", "Sale", false, new[] { ("M2-F", 9), ("M3-F", 22) }),
        new("quocbao.sale", "Đỗ Quốc Bảo", "EMP-0104", "Sale", false, Array.Empty<(string, int)>(), PathDaysAgo: 18),
        new("ngocanh.sale", "Vũ Ngọc Ánh", "EMP-0105", "Sale", false, Array.Empty<(string, int)>(), Learning: "M2-F"),

        new("marketing.head", "Lê Thu Hà", "EMP-0111", "Marketing", true, Array.Empty<(string, int)>(), PathDaysAgo: 28),
        new("mailinh.mkt", "Hoàng Mai Linh", "EMP-0112", "Marketing", false, Array.Empty<(string, int)>(), PathDaysAgo: 8),
        new("ducanh.mkt", "Bùi Đức Anh", "EMP-0113", "Marketing", false, new[] { ("M3-F", 45), ("M4-F", 4) }),
        new("thanhtam.mkt", "Ngô Thanh Tâm", "EMP-0114", "Marketing", false, Array.Empty<(string, int)>(), Learning: "M3-F"),

        new("thuhuong.ketoan", "Đặng Thị Hương", "EMP-0121", "Kế toán", false, Array.Empty<(string, int)>(), PathDaysAgo: 7),
        new("vanphuc.ketoan", "Lý Văn Phúc", "EMP-0122", "Kế toán", false, Array.Empty<(string, int)>(), PathDaysAgo: 10),
        new("kimoanh.ketoan", "Trịnh Kim Oanh", "EMP-0123", "Kế toán", false, Array.Empty<(string, int)>()),

        new("minhthu.hr", "Phan Minh Thư", "EMP-0131", "HR", false, Array.Empty<(string, int)>(), PathDaysAgo: 11),
        new("vanlong.hr", "Cao Văn Long", "EMP-0132", "HR", false, new[] { ("M6-F", 5) }),

        new("giahuy.ops", "Trương Gia Huy", "EMP-0141", "Operations", false, Array.Empty<(string, int)>(), PathDaysAgo: 3),
        new("thiyen.ops", "Mạc Thị Yến", "EMP-0142", "Operations", false, new[] { ("M5-F", 33), ("M3-F", 13) }),

        new("quangvinh.ceo", "Lâm Quang Vinh", "EMP-0151", "CEO", false, Array.Empty<(string, int)>(), PathDaysAgo: 8),
    };

    public static Task SeedAsync(AppDbContext db, IPasswordHasher passwordHasher, Guid organizationId, string password) =>
        db.ExecuteInTransactionAsync(() => SeedCoreAsync(db, passwordHasher, organizationId, password));

    private static async Task SeedCoreAsync(AppDbContext db, IPasswordHasher passwordHasher, Guid organizationId, string password)
    {
        var emails = People.Select(p => p.Email + EmailDomain).ToList();
        var existing = (await db.Users.Where(u => emails.Contains(u.Email)).Select(u => u.Email).ToListAsync())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var missing = People.Where(p => !existing.Contains(p.Email + EmailDomain)).ToList();
        if (missing.Count == 0)
        {
            return;
        }

        var now = DateTimeOffset.UtcNow;
        var passwordHash = passwordHasher.Hash(password);
        var roleIds = await db.Roles.ToDictionaryAsync(r => r.Code, r => r.Id);
        var departments = await EnsureDepartmentsAsync(db, organizationId);
        var positions = await db.JobPositions
            .Where(p => p.OrganizationId == organizationId && p.Status != Statuses.MasterData.Archived)
            .ToListAsync();
        var courses = await LatestCoursesAsync(db, organizationId);
        var paths = await new PostAssessmentEligibility(db, new PostAssessmentCatalog(db, new PulseCatalogReader(db)))
            .PositionPathsAsync(organizationId, positions.Select(p => p.Id).ToList());
        var usedCodes = (await db.Employees.Where(e => e.OrganizationId == organizationId).Select(e => e.EmployeeCode).ToListAsync())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        // Heads first, so the people of their department report to them.
        foreach (var person in missing.OrderByDescending(p => p.IsHead))
        {
            var plan = Departments.First(d => d.Name == person.Department);
            var department = departments[person.Department];
            var user = new User
            {
                OrganizationId = organizationId,
                Email = person.Email + EmailDomain,
                DisplayName = person.FullName,
                PasswordHash = passwordHash,
                EmailVerifiedAt = now,
            };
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
                JobPositionId = positions.FirstOrDefault(p => p.Code == plan.PositionCode)?.Id,
                DirectManagerId = person.IsHead ? null : department.ManagerEmployeeId,
                Status = Statuses.Employee.Active,
                JoinedAt = DateOnly.FromDateTime(now.AddYears(-1).UtcDateTime),
            };
            db.Employees.Add(employee);
            await db.SaveChangesAsync();

            if (person.IsHead && department.ManagerEmployeeId == null)
            {
                department.ManagerEmployeeId = employee.Id;
            }

            var path = employee.JobPositionId is { } positionId ? paths.GetValueOrDefault(positionId) ?? new List<string>() : new List<string>();
            var completed = person.PathDaysAgo is { } lastDaysAgo
                ? path.Select((code, index) => (code, lastDaysAgo + (path.Count - 1 - index) * 4)).ToArray()
                : person.Completed;
            foreach (var (code, daysAgo) in completed)
            {
                if (!courses.TryGetValue(code, out var courseId))
                {
                    continue;
                }
                var completedAt = now.AddDays(-daysAgo);
                db.Enrollments.Add(new Enrollment
                {
                    EmployeeId = employee.Id,
                    CourseId = courseId,
                    Status = Statuses.Enrollment.Completed,
                    ProgressPercent = 100,
                    StartedAt = completedAt.AddDays(-9),
                    CompletedAt = completedAt,
                });
            }
            if (person.Learning is { } learning && courses.TryGetValue(learning, out var learningId))
            {
                db.Enrollments.Add(new Enrollment
                {
                    EmployeeId = employee.Id,
                    CourseId = learningId,
                    Status = Statuses.Enrollment.InProgress,
                    ProgressPercent = 40,
                    StartedAt = now.AddDays(-6),
                });
            }
            await db.SaveChangesAsync();
        }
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
