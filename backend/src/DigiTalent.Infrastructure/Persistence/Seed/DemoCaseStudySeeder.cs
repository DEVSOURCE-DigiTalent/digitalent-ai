using System.Security.Cryptography;
using System.Text;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Authorization;
using DigiTalent.Application.Common.Email;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Services.Intelligence.SkillGap;
using DigiTalent.Application.UseCases.Me;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Application.UseCases.TrialProgram;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Logging.Abstractions;

namespace DigiTalent.Infrastructure.Persistence.Seed;

public sealed record DemoSeedAccountRecord(
    string OrganizationName,
    string OrganizationCode,
    string Role,
    string FullName,
    string DepartmentName,
    string PositionName,
    string StatusGroup,
    string Email,
    string Password,
    bool ExportToCsv);

public sealed record DemoSeedResult(
    int OrganizationsSeeded,
    int UsersCreated,
    int EmployeesCreated,
    string CsvPath,
    IReadOnlyList<DemoSeedAccountRecord> ExportedAccounts);

/// <summary>
/// Seeder dữ liệu demo và tài khoản dùng thử chuẩn cho Mentor & Doanh nghiệp:
///   - Idempotent (`seed-demo`): tổ chức đã có được giữ nguyên, không nhân đôi dữ liệu.
///   - Reset an toàn (`reset-seed-demo`): chỉ xóa tổ chức mã `DEMO-*` và user `@demo.nanglucso.pro.vn`,
///     in thống kê số bản ghi sẽ xóa trước khi xóa, rồi seed lại từ đầu.
///   - Sử dụng trực tiếp các entity & service sẵn có (TrialAssessmentPaper, PulseQuizReader, PulseExamPaper,
///     DecidePulseFinalUseCase, MyCertificateIssuer, SkillGapRunService, AuditService).
/// </summary>
public static class DemoCaseStudySeeder
{
    public const string DemoOrgPrefix = "DEMO-";
    public const string MainOrgCode = "DEMO-MAIN";
    public const string MainOrgName = "Công ty Demo Dịch vụ Văn phòng";
    public const string TrialProspectOrgCode = "DEMO-TRIAL";
    public const string TrialProspectOrgName = "Công ty Demo Dùng thử";
    public const string TrialProspectOwnerEmail = "owner.trial" + DemoEmailDomain;
    public const string DemoEmailDomain = DemoEmailGuard.DemoDomainSuffix; // @demo.nanglucso.pro.vn
    public const string PlatformAdminEmail = "platform-admin" + DemoEmailDomain;
    public const string MentorEmail = "mentor" + DemoEmailDomain;

    /// <summary>Stands for the password of an account that already existed; the exported file keeps the one it had.</summary>
    private const string KeptPassword = "(đã tồn tại — giữ nguyên mật khẩu cũ; chạy reset-seed-demo để cấp lại)";

    private static readonly string[] PurchasedIntermediateCodes = { "M1-I", "M2-I", "M4-I" };

    /// <summary>A department; <paramref name="HeadPositionCode"/> null = no head (the owner handles its post-learning task).</summary>
    private sealed record DepartmentSpec(string Code, string Name, string Slug, int[] DomainCeilings, string? HeadPositionCode);
    private sealed record PositionSpec(string Code, string Name, string[] CompetencyCodes, Dictionary<int, int> DomainLevels);

    /// <summary>
    /// One employee of a case-study organization. <paramref name="Domain"/> = the domain of the course the state is about
    /// (null = taken from the gap rule); <paramref name="Purpose"/> = what the demo uses the account for (exported).
    /// </summary>
    private sealed record EmployeeTemplate(
        int Index, string DepartmentCode, string PositionCode, string StatusGroup, string SubState, string Purpose, int? Domain = null);

    private static readonly DepartmentSpec[] DepartmentSpecs =
    {
        new("SALE", "Kinh doanh (Sale)", "sale", new[] { 2, 2, 1, 2, 1, 1 }, "SALES_CRM"),
        new("MKT", "Marketing", "mkt", new[] { 2, 2, 1, 2, 1, 1 }, "MARKETING"),
        new("HR_ADMIN", "Hành chính – Nhân sự", "hcns", new[] { 1, 2, 1, 2, 1, 1 }, "HR"),
        new("ACC", "Kế toán", "ketoan", new[] { 2, 2, 1, 2, 1, 1 }, HeadPositionCode: null),
    };

    // 5 vị trí cốt lõi: mã chuẩn hệ thống + tên hiển thị tiếng Việt theo case study; mỗi vị trí 15–18 năng lực (9..24),
    // bắt buộc có 4.1 và 4.2, tổng trọng số đúng 100.00%.
    private static readonly PositionSpec[] PositionSpecs =
    {
        new("ACCOUNTANT", "Kế toán viên",
            new[] { "1.1", "1.2", "1.3", "2.1", "2.2", "2.4", "3.1", "3.2", "4.1", "4.2", "4.3", "5.1", "5.2", "6.1", "6.2", "6.3" },
            new Dictionary<int, int> { [1] = 2, [2] = 2, [3] = 1, [4] = 2, [5] = 1, [6] = 1 }),
        new("CEO", "Kế toán trưởng",
            new[] { "1.1", "1.2", "1.3", "2.1", "2.2", "2.4", "2.5", "3.1", "3.3", "4.1", "4.2", "4.3", "5.1", "5.2", "5.3", "6.1", "6.2", "6.3" },
            new Dictionary<int, int> { [1] = 2, [2] = 2, [3] = 1, [4] = 2, [5] = 2, [6] = 2 }),
        new("SALES_CRM", "Nhân viên kinh doanh",
            new[] { "1.1", "1.2", "2.1", "2.2", "2.4", "2.5", "3.1", "3.2", "4.1", "4.2", "5.1", "5.2", "6.1", "6.2", "6.3" },
            new Dictionary<int, int> { [1] = 2, [2] = 2, [3] = 1, [4] = 2, [5] = 1, [6] = 1 }),
        new("MARKETING", "Nhân viên vận hành",
            new[] { "1.1", "1.2", "1.3", "2.1", "2.2", "2.4", "3.1", "3.2", "4.1", "4.2", "5.1", "5.2", "6.1", "6.2", "6.3" },
            new Dictionary<int, int> { [1] = 2, [2] = 2, [3] = 1, [4] = 2, [5] = 1, [6] = 1 }),
        new("HR", "Nhân viên hành chính – nhân sự",
            new[] { "1.1", "1.2", "1.3", "2.1", "2.2", "2.4", "2.5", "3.1", "3.3", "4.1", "4.2", "4.3", "5.1", "5.2", "6.1", "6.2", "6.3" },
            new Dictionary<int, int> { [1] = 1, [2] = 2, [3] = 1, [4] = 2, [5] = 1, [6] = 1 }),
    };

    // 38 nhân viên mỗi tổ chức, mỗi nhóm phục vụ một bước của kịch bản demo bảo vệ 24/12 (mục đích ghi vào file tài khoản).
    // Mức vị trí: Kế toán viên / Kinh doanh / Marketing cần Trung cấp ở lĩnh vực 1, 2, 4; Hành chính – nhân sự ở 2, 4.
    private static readonly EmployeeTemplate[] EmployeeTemplates =
    {
        // Nhóm A (6): học xong khóa Trung cấp, Mentor chấm Đạt → chứng nhận, mức năng lực tăng
        new(1,  "ACC",      "ACCOUNTANT", "A", "PASSED_M1_I", "Đoạn 4: nhân viên đã được Mentor chấm Đạt M1-I (thông báo, radar, chứng nhận)"),
        new(2,  "ACC",      "ACCOUNTANT", "A", "PASSED_M4_I", "Số liệu: đã Đạt M4-I"),
        new(3,  "HR_ADMIN", "HR",         "A", "PASSED_M2_I", "Số liệu: đã Đạt M2-I"),
        new(4,  "SALE",     "SALES_CRM",  "A", "PASSED_M1_I", "Số liệu: đã Đạt M1-I"),
        new(5,  "MKT",      "MARKETING",  "A", "PASSED_M2_I", "Số liệu: đã Đạt M2-I"),
        new(6,  "HR_ADMIN", "HR",         "A", "PASSED_M4_I", "Số liệu: đã Đạt M4-I"),

        // Nhóm B: bài cuối khóa chờ chấm, trượt chờ thi lại, đang học, sẵn sàng thi, học M1-F
        new(7,  "ACC",      "ACCOUNTANT", "B", "PENDING_LOW",    "Đoạn 4: bài cuối khóa M2-I chờ Mentor chấm, rủi ro thấp", 2),
        new(8,  "SALE",     "SALES_CRM",  "B", "PENDING_MEDIUM", "Đoạn 4: bài cuối khóa M4-I chờ Mentor chấm, rủi ro trung bình", 4),
        new(9,  "HR_ADMIN", "HR",         "B", "PENDING_HIGH",   "Đoạn 4: bài cuối khóa M4-I chờ Mentor chấm, rủi ro cao", 4),
        new(10, "ACC",      "ACCOUNTANT", "B", "FAILED_ONCE",    "Đoạn 3/4: trượt bài cuối khóa M1-I lần 1, đã mở thi lại", 1),
        new(11, "MKT",      "MARKETING",  "B", "IN_PROGRESS_25", "Đoạn 3: đang học M1-I, mô-đun sau còn khóa", 1),
        new(12, "SALE",     "SALES_CRM",  "B", "IN_PROGRESS_50", "Đoạn 3: đang học M2-I, mô-đun sau còn khóa", 2),
        new(13, "HR_ADMIN", "HR",         "B", "IN_PROGRESS_75", "Đoạn 3: đang học M4-I, mô-đun sau còn khóa", 4),
        new(14, "ACC",      "ACCOUNTANT", "B", "READY_FINAL",    "Đoạn 3: qua hết mô-đun M1-I, làm Course Final (có giám sát)", 1),
        new(15, "SALE",     "SALES_CRM",  "B", "READY_FINAL",    "Đoạn 3 dự phòng: qua hết mô-đun M2-I, làm Course Final", 2),
        new(16, "HR_ADMIN", "HR",         "B", "READY_FINAL",    "Đoạn 3 dự phòng: qua hết mô-đun M4-I, làm Course Final", 4),
        new(21, "SALE",     "SALES_CRM",  "B", "M1F_LEARNING",   "Đoạn 3/7: đang học M1-F mô-đun 1 (bài có video ngôn ngữ ký hiệu)", 1),
        new(22, "MKT",      "MARKETING",  "B", "M1F_LEARNING",   "Đoạn 3/7 dự phòng: đang học M1-F mô-đun 1", 1),

        // Nhóm C: đã học xong khóa Cơ bản, chưa vào khóa Trung cấp → làm Confirmation Final (chỉ 1 lần mỗi người)
        new(17, "ACC",      "ACCOUNTANT", "C", "SKIP_TEST", "Đoạn 3: Confirmation Final M1-I (chỉ làm được 1 lần)", 1),
        new(18, "SALE",     "SALES_CRM",  "C", "SKIP_TEST", "Đoạn 3 dự phòng: Confirmation Final M1-I", 1),
        new(19, "MKT",      "MARKETING",  "C", "SKIP_TEST", "Đoạn 3 dự phòng: Confirmation Final M2-I", 2),
        new(20, "HR_ADMIN", "HR",         "C", "SKIP_TEST", "Đoạn 3 dự phòng: Confirmation Final M4-I", 4),

        // Nhóm P: Đánh giá sau học — học xong đủ khóa của vị trí (Kế toán không có trưởng phòng → Owner làm thay)
        new(23, "SALE",     "SALES_CRM",  "P", "POST_DONE",     "Đoạn 5: Sale, học xong đủ khóa của vị trí, nhận bài đánh giá"),
        new(24, "SALE",     "SALES_CRM",  "P", "POST_DONE",     "Đoạn 5: Sale, đủ điều kiện đánh giá"),
        new(25, "SALE",     "SALES_CRM",  "P", "POST_DONE",     "Đoạn 5: Sale, đủ điều kiện đánh giá"),
        new(26, "SALE",     "SALES_CRM",  "P", "POST_LEARNING", "Đoạn 5: Sale, còn 1 khóa đang học → chưa đủ điều kiện"),
        new(27, "MKT",      "MARKETING",  "P", "POST_DONE",     "Đoạn 5: Marketing, đủ điều kiện đánh giá"),
        new(28, "MKT",      "MARKETING",  "P", "POST_DONE",     "Đoạn 5: Marketing, đủ điều kiện đánh giá"),
        new(29, "MKT",      "MARKETING",  "P", "POST_DONE",     "Đoạn 5: Marketing, đủ điều kiện đánh giá"),
        new(30, "ACC",      "ACCOUNTANT", "P", "POST_DONE",     "Đoạn 5: Kế toán (không có trưởng phòng), đủ điều kiện"),
        new(31, "ACC",      "ACCOUNTANT", "P", "POST_DONE",     "Đoạn 5: Kế toán, đủ điều kiện đánh giá"),
        new(32, "ACC",      "ACCOUNTANT", "P", "POST_DONE",     "Đoạn 5: Kế toán, đủ điều kiện đánh giá"),

        // Nhóm C: có khoảng trống, chưa học
        new(33, "ACC",      "ACCOUNTANT", "C", "NOT_STARTED", "Số liệu: có khoảng trống, chưa bắt đầu học"),
        new(34, "SALE",     "SALES_CRM",  "C", "NOT_STARTED", "Số liệu: có khoảng trống, chưa bắt đầu học"),
        new(35, "HR_ADMIN", "HR",         "C", "NOT_STARTED", "Số liệu: có khoảng trống, chưa bắt đầu học"),

        // Nhóm D: đạt chuẩn ngay từ khảo sát 90 câu, không cần học
        new(36, "ACC",      "ACCOUNTANT", "D", "MET_BASELINE", "Số liệu: đạt chuẩn từ khảo sát"),
        new(37, "MKT",      "MARKETING",  "D", "MET_BASELINE", "Số liệu: đạt chuẩn từ khảo sát"),
        new(38, "HR_ADMIN", "HR",         "D", "MET_BASELINE", "Số liệu: đạt chuẩn từ khảo sát"),
    };

    private static readonly string[] LastNames =
        { "Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Vũ", "Võ", "Đặng", "Bùi", "Đỗ", "Hồ", "Ngô", "Dương", "Lý" };
    private static readonly string[] MiddleNames =
        { "Minh", "Thị Thu", "Quốc", "Thị Lan", "Gia", "Ngọc", "Văn", "Thị Mai", "Đức", "Thị Hương", "Hoài", "Thị Thanh", "Anh", "Khánh" };
    private static readonly string[] FirstNames =
        { "An", "Bình", "Châu", "Dũng", "Giang", "Hà", "Hải", "Hiếu", "Hùng", "Khang", "Khánh", "Linh", "Long", "My", "Nam", "Ngân", "Nhung", "Phúc", "Phương", "Quân", "Quỳnh", "Sơn", "Tâm", "Thảo", "Thịnh", "Trang", "Trí", "Trung", "Tú", "Vy", "Yến" };

    /// <summary>
    /// One password for every demo account of this run (null = a random one per account). Set only for the duration of
    /// <see cref="SeedAsync"/>, which the CLI runs alone.
    /// </summary>
    private static string? _sharedPassword;

    public static async Task<DemoSeedResult> SeedAsync(
        AppDbContext db,
        IPasswordHasher passwordHasher,
        string csvOutputPath,
        int trialOrgCount = 10,
        CancellationToken cancellationToken = default,
        bool includeTrialProspect = false,
        string? sharedPassword = null)
    {
        _sharedPassword = string.IsNullOrWhiteSpace(sharedPassword) ? null : sharedPassword;
        try
        {
            return await SeedAllAsync(db, passwordHasher, csvOutputPath, trialOrgCount, includeTrialProspect, cancellationToken);
        }
        finally
        {
            _sharedPassword = null;
        }
    }

    private static async Task<DemoSeedResult> SeedAllAsync(
        AppDbContext db,
        IPasswordHasher passwordHasher,
        string csvOutputPath,
        int trialOrgCount,
        bool includeTrialProspect,
        CancellationToken cancellationToken)
    {
        if (trialOrgCount < 0) throw new ArgumentOutOfRangeException(nameof(trialOrgCount));

        await DbSeeder.SeedReferenceDataAsync(db);
        await SkillGapSeeder.SeedReferenceAsync(db);

        var previousPasswords = LoadExistingCsvPasswords(csvOutputPath);
        var accounts = new List<DemoSeedAccountRecord>();
        var usersCreated = 0;
        var employeesCreated = 0;
        var orgsSeeded = 0;

        // 1. Tài khoản dùng chung cấp Platform (PLATFORM_ADMIN & MENTOR)
        var (platformAdmin, adminCreated, adminPwd) = await EnsurePlatformUserAsync(
            db, passwordHasher, PlatformAdminEmail, "Quản trị Nền tảng Demo", Roles.PlatformAdmin);
        if (adminCreated) usersCreated++;
        accounts.Add(new DemoSeedAccountRecord(
            "DigiTalent Platform", "PLATFORM", Roles.PlatformAdmin, platformAdmin.DisplayName,
            "—", "—", "Đoạn 6: dashboard nền tảng, nhật ký, tạm ngưng tổ chức; xuất bản video ký hiệu", platformAdmin.Email, adminPwd, ExportToCsv: true));

        var (mentor, mentorCreated, mentorPwd) = await EnsurePlatformUserAsync(
            db, passwordHasher, MentorEmail, "Mentor Thẩm định Demo", Roles.Mentor);
        if (mentorCreated) usersCreated++;
        accounts.Add(new DemoSeedAccountRecord(
            "DigiTalent Platform", "PLATFORM", Roles.Mentor, mentor.DisplayName,
            "—", "—", "Đoạn 4: chấm bài cuối khóa của mọi tổ chức demo", mentor.Email, mentorPwd, ExportToCsv: true));

        // 2. Tổ chức chính cho Mentor / Cô (DEMO-MAIN)
        var mainStats = await SeedOrganizationCaseStudyAsync(
            db, passwordHasher, mentor, orgIndex: 0, MainOrgCode, MainOrgName, "main", isMainOrg: true, accounts, cancellationToken);
        orgsSeeded += mainStats.Seeded ? 1 : 0;
        usersCreated += mainStats.UsersCreated;
        employeesCreated += mainStats.EmployeesCreated;
        db.ChangeTracker.Clear();

        // 3. 10 tổ chức doanh nghiệp dùng thử độc lập (DEMO-DN-01 .. DEMO-DN-10)
        for (var i = 1; i <= trialOrgCount; i++)
        {
            var code = $"{DemoOrgPrefix}DN-{i:00}";
            var name = $"Demo DN {i:00}";
            var slug = $"dn{i:00}";
            var stats = await SeedOrganizationCaseStudyAsync(
                db, passwordHasher, mentor, orgIndex: i, code, name, slug, isMainOrg: false, accounts, cancellationToken);
            orgsSeeded += stats.Seeded ? 1 : 0;
            usersCreated += stats.UsersCreated;
            employeesCreated += stats.EmployeesCreated;
            db.ChangeTracker.Clear();
        }

        // 4. Tổ chức đang DÙNG THỬ thực sự (chưa mua khóa học, đã công bố kết quả khảo sát 90 câu)
        if (includeTrialProspect)
        {
            var trialStats = await SeedTrialProspectCaseStudyAsync(db, passwordHasher, accounts, cancellationToken);
            orgsSeeded += trialStats.Seeded ? 1 : 0;
            usersCreated += trialStats.UsersCreated;
            employeesCreated += trialStats.EmployeesCreated;
            db.ChangeTracker.Clear();
        }

        // 5. Tổ chức trống: DEMO-FRESH (dự phòng đoạn 1 khi OTP không về) và DEMO-BACKUP (Admin tạm ngưng ở đoạn 6)
        foreach (var (code, name, ownerEmail, ownerName, purpose) in EmptyOrgs)
        {
            var stats = await SeedEmptyTrialOrgAsync(db, passwordHasher, code, name, ownerEmail, ownerName, purpose, accounts, cancellationToken);
            orgsSeeded += stats.Seeded ? 1 : 0;
            usersCreated += stats.UsersCreated;
            db.ChangeTracker.Clear();
        }

        var mergedAccounts = accounts
            .Where(a => a.ExportToCsv)
            .Select(a => a.Password.StartsWith("(đã tồn tại", StringComparison.Ordinal) && previousPasswords.TryGetValue(a.Email, out var prevPwd)
                ? a with { Password = prevPwd }
                : a)
            .ToList();

        WriteCsv(csvOutputPath, mergedAccounts);
        return new DemoSeedResult(orgsSeeded, usersCreated, employeesCreated, Path.GetFullPath(csvOutputPath), mergedAccounts);
    }

    /// <summary>
    /// Sinh lại mật khẩu dễ đọc (DemoXXX-xxxx-xxxx) cho toàn bộ user @demo.nanglucso.pro.vn,
    /// cập nhật hash trong DB và xuất lại demo-accounts.csv mà không xóa/seed lại dữ liệu nghiệp vụ.
    /// </summary>
    public static async Task<DemoSeedResult> ResetDemoPasswordsAsync(
        AppDbContext db,
        IPasswordHasher passwordHasher,
        string csvOutputPath,
        int trialOrgCount = 10,
        CancellationToken cancellationToken = default,
        bool includeTrialProspect = false)
    {
        var now = DateTimeOffset.UtcNow;
        var demoUsers = await db.Users
            .Where(u => u.Email.EndsWith(DemoEmailDomain))
            .OrderBy(u => u.Email)
            .ToListAsync(cancellationToken);

        var newPasswords = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var user in demoUsers)
        {
            var password = _sharedPassword ?? GenerateStrongPassword();
            user.PasswordHash = passwordHasher.Hash(password);
            user.EmailVerifiedAt ??= now;
            user.LastLoginAt ??= now.AddDays(-2);
            newPasswords[user.Email] = password;
        }

        await db.SaveChangesAsync(cancellationToken);

        var accounts = new List<DemoSeedAccountRecord>();
        var platformAdmin = demoUsers.FirstOrDefault(u => u.Email.Equals(PlatformAdminEmail, StringComparison.OrdinalIgnoreCase));
        if (platformAdmin != null)
        {
            accounts.Add(new DemoSeedAccountRecord(
                "DigiTalent Platform", "PLATFORM", Roles.PlatformAdmin, platformAdmin.DisplayName,
                "—", "—", "—", platformAdmin.Email, newPasswords[platformAdmin.Email], ExportToCsv: true));
        }

        var mentor = demoUsers.FirstOrDefault(u => u.Email.Equals(MentorEmail, StringComparison.OrdinalIgnoreCase));
        if (mentor != null)
        {
            accounts.Add(new DemoSeedAccountRecord(
                "DigiTalent Platform", "PLATFORM", Roles.Mentor, mentor.DisplayName,
                "—", "—", "—", mentor.Email, newPasswords[mentor.Email], ExportToCsv: true));
        }

        var mainOrg = await db.Organizations.AsNoTracking()
            .FirstOrDefaultAsync(o => o.Code == MainOrgCode, cancellationToken);
        if (mainOrg != null)
        {
            await CollectExistingAccountsForCsvAsync(db, mainOrg, MainOrgName, isMainOrg: true, accounts, cancellationToken);
        }

        var orgsFound = mainOrg != null ? 1 : 0;
        for (var i = 1; i <= trialOrgCount; i++)
        {
            var code = $"{DemoOrgPrefix}DN-{i:00}";
            var org = await db.Organizations.AsNoTracking()
                .FirstOrDefaultAsync(o => o.Code == code, cancellationToken);
            if (org == null) continue;

            orgsFound++;
            await CollectExistingAccountsForCsvAsync(db, org, $"Demo DN {i:00}", isMainOrg: false, accounts, cancellationToken);
        }

        if (includeTrialProspect)
        {
            var prospectOrg = await db.Organizations.AsNoTracking()
                .FirstOrDefaultAsync(o => o.Code == TrialProspectOrgCode, cancellationToken);
            if (prospectOrg != null)
            {
                orgsFound++;
                await CollectExistingTrialProspectForCsvAsync(db, prospectOrg, accounts, cancellationToken);
            }
        }

        var emptyOrgCodes = EmptyOrgs.Select(o => o.Code).ToList();
        var existingEmptyOrgs = await db.Organizations.AsNoTracking()
            .Where(o => emptyOrgCodes.Contains(o.Code))
            .Select(o => o.Code)
            .ToListAsync(cancellationToken);
        orgsFound += existingEmptyOrgs.Count;
        accounts.AddRange(EmptyOrgs.Where(o => existingEmptyOrgs.Contains(o.Code))
            .Select(o => EmptyOrgAccount(o.Code, o.Name, o.OwnerEmail, o.OwnerName, o.Purpose, KeptPassword)));

        var exported = accounts
            .Where(a => a.ExportToCsv)
            .Select(a => newPasswords.TryGetValue(a.Email, out var freshPwd) ? a with { Password = freshPwd } : a)
            .ToList();

        WriteCsv(csvOutputPath, exported);
        return new DemoSeedResult(orgsFound, demoUsers.Count, 0, Path.GetFullPath(csvOutputPath), exported);
    }

    private static Dictionary<string, string> LoadExistingCsvPasswords(string path)
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (!File.Exists(path)) return map;

        foreach (var line in File.ReadLines(path).Skip(1))
        {
            var cols = ParseCsvLine(line);
            if (cols.Count >= 8 && !string.IsNullOrWhiteSpace(cols[6]) && !string.IsNullOrWhiteSpace(cols[7]) && !cols[7].StartsWith("(đã tồn tại", StringComparison.Ordinal))
            {
                map[cols[6].Trim().ToLowerInvariant()] = cols[7];
            }
        }
        return map;
    }

    private static List<string> ParseCsvLine(string line)
    {
        var result = new List<string>();
        var current = new StringBuilder();
        var inQuotes = false;
        for (var i = 0; i < line.Length; i++)
        {
            var c = line[i];
            if (c == '"')
            {
                if (inQuotes && i + 1 < line.Length && line[i + 1] == '"') { current.Append('"'); i++; }
                else inQuotes = !inQuotes;
            }
            else if (c == ',' && !inQuotes)
            {
                result.Add(current.ToString());
                current.Clear();
            }
            else current.Append(c);
        }
        result.Add(current.ToString());
        return result;
    }

    public static async Task<DemoSeedResult> ResetAndReseedAsync(
        AppDbContext db,
        IPasswordHasher passwordHasher,
        string csvOutputPath,
        int trialOrgCount = 10,
        Action<string>? log = null,
        CancellationToken cancellationToken = default,
        bool includeTrialProspect = false,
        string? sharedPassword = null)
    {
        await DeleteDemoDataAsync(db, log, cancellationToken);
        db.ChangeTracker.Clear();
        return await SeedAsync(db, passwordHasher, csvOutputPath, trialOrgCount, cancellationToken, includeTrialProspect, sharedPassword);
    }

    public static async Task DeleteDemoDataAsync(AppDbContext db, Action<string>? log = null, CancellationToken cancellationToken = default)
    {
        var demoOrgs = await db.Organizations.AsNoTracking()
            .Where(o => o.Code.StartsWith(DemoOrgPrefix))
            .Select(o => new { o.Id, o.Code })
            .ToListAsync(cancellationToken);
        var demoOrgIdList = demoOrgs.Select(o => o.Id).ToList();
        // Tài khoản demo mà dữ liệu thật còn dùng thì giữ lại: tài khoản nằm trong tổ chức ngoài DEMO-*, mentor hoặc chủ
        // không gian dùng thử của tổ chức ngoài DEMO-*.
        var keptUsers = (await db.TrialWorkspaces.AsNoTracking()
                .Where(t => !demoOrgIdList.Contains(t.OrganizationId))
                .Select(t => new { t.MentorUserId, t.OwnerUserId })
                .ToListAsync(cancellationToken))
            .SelectMany(t => new[] { t.MentorUserId, (Guid?)t.OwnerUserId })
            .Where(id => id != null)
            .Select(id => id!.Value)
            .Distinct()
            .ToList();
        var demoUsers = await db.Users.AsNoTracking()
            .Where(u => u.Email.ToLower().EndsWith(DemoEmailDomain))
            .Where(u => u.OrganizationId == null || demoOrgIdList.Contains(u.OrganizationId.Value))
            .Where(u => !keptUsers.Contains(u.Id))
            .Select(u => new { u.Id, u.Email })
            .ToListAsync(cancellationToken);
        var keptDemoEmails = await db.Users.AsNoTracking()
            .Where(u => u.Email.ToLower().EndsWith(DemoEmailDomain))
            .Where(u => (u.OrganizationId != null && !demoOrgIdList.Contains(u.OrganizationId.Value)) || keptUsers.Contains(u.Id))
            .Select(u => u.Email)
            .ToListAsync(cancellationToken);
        foreach (var email in keptDemoEmails)
        {
            log?.Invoke($"[reset-seed-demo] Giữ lại {email}: dữ liệu ngoài DEMO-* còn dùng tài khoản này.");
        }

        // Guard kép bắt buộc trước khi xóa: tuyệt đối không chạm dữ liệu ngoài DEMO-* và @demo.nanglucso.pro.vn
        if (demoOrgs.Any(o => !o.Code.StartsWith(DemoOrgPrefix, StringComparison.Ordinal)))
        {
            throw new InvalidOperationException("Safety check failed: non-DEMO organization matched.");
        }
        if (demoUsers.Any(u => !DemoEmailGuard.IsDemoAddress(u.Email)))
        {
            throw new InvalidOperationException("Safety check failed: non-demo email matched.");
        }

        await DeleteScopeAsync(db, demoOrgs.Select(o => o.Id).ToList(), demoUsers.Select(u => u.Id).ToList(),
            userReplacements: null, log, cancellationToken);
    }

    /// <summary>
    /// Deletes every account whose email ends with <paramref name="emailSuffix"/> (e.g. "@gmail.com"), every organization
    /// whose accounts all end with it, and their data. In an organization that keeps other accounts, what a deleted account
    /// wrote stays: a required author column goes to a kept account of the same organization (owner, then manager, then
    /// anyone), an optional one is emptied. <paramref name="confirm"/> false = only report what would be deleted.
    /// </summary>
    public static async Task DeleteAccountsByEmailSuffixAsync(
        AppDbContext db, string emailSuffix, bool confirm, Action<string>? log = null, CancellationToken cancellationToken = default)
    {
        var suffix = emailSuffix.Trim().ToLowerInvariant();
        if (!suffix.StartsWith('@') || !suffix.Contains('.') || suffix.Length < 4
            || suffix.EndsWith("digitalent.ai", StringComparison.Ordinal))
        {
            throw new InvalidOperationException($"Đuôi email không hợp lệ hoặc được bảo vệ: {emailSuffix}");
        }

        var users = await db.Users.AsNoTracking()
            .Select(u => new { u.Id, u.Email, u.OrganizationId, u.CreatedAt })
            .ToListAsync(cancellationToken);
        var matched = users.Where(u => u.Email.ToLowerInvariant().EndsWith(suffix, StringComparison.Ordinal)).ToList();
        var matchedIds = matched.Select(u => u.Id).ToHashSet();
        var orgIds = users.Where(u => u.OrganizationId != null)
            .GroupBy(u => u.OrganizationId!.Value)
            .Where(g => g.All(u => matchedIds.Contains(u.Id)))
            .Select(g => g.Key)
            .ToList();
        var orgs = await db.Organizations.AsNoTracking().Where(o => orgIds.Contains(o.Id)).Select(o => new { o.Id, o.Code }).ToListAsync(cancellationToken);
        if (orgs.Any(o => o.Code == "DIGITALENT"))
        {
            throw new InvalidOperationException("Safety check failed: organization DIGITALENT matched.");
        }

        var roleRank = (await (
                from userRole in db.UserRoles.AsNoTracking()
                join role in db.Roles.AsNoTracking() on userRole.RoleId equals role.Id
                select new { userRole.UserId, role.Code })
            .ToListAsync(cancellationToken))
            .GroupBy(r => r.UserId)
            .ToDictionary(g => g.Key, g => g.Min(r => r.Code == Roles.Owner ? 0 : r.Code == Roles.Manager ? 1 : 2));
        var replacements = new Dictionary<Guid, Guid>();
        foreach (var user in matched.Where(u => u.OrganizationId != null && !orgIds.Contains(u.OrganizationId.Value)))
        {
            var heir = users
                .Where(u => u.OrganizationId == user.OrganizationId && !matchedIds.Contains(u.Id))
                .OrderBy(u => roleRank.GetValueOrDefault(u.Id, 3))
                .ThenBy(u => u.CreatedAt)
                .First();
            replacements[user.Id] = heir.Id;
            log?.Invoke($"[delete-accounts] {user.Email}: tổ chức còn người dùng khác, dữ liệu bắt buộc có người tạo chuyển sang {heir.Email}.");
        }

        log?.Invoke($"[delete-accounts] Sẽ xóa {matched.Count} tài khoản {suffix} và {orgs.Count} tổ chức: {string.Join(", ", orgs.Select(o => o.Code).OrderBy(c => c))}.");
        if (!confirm)
        {
            log?.Invoke("[delete-accounts] Chưa xóa gì: thêm --confirm để xóa.");
            return;
        }
        await DeleteScopeAsync(db, orgIds, matchedIds.ToList(), replacements, log, cancellationToken);
        log?.Invoke("[delete-accounts] Đã xóa.");
    }

    private static async Task DeleteScopeAsync(
        AppDbContext db,
        List<Guid> orgIds,
        List<Guid> userIds,
        IReadOnlyDictionary<Guid, Guid>? userReplacements,
        Action<string>? log,
        CancellationToken cancellationToken)
    {
        if (orgIds.Count == 0 && userIds.Count == 0)
        {
            log?.Invoke("[reset-seed-demo] Không có dữ liệu cần xóa.");
            return;
        }

        var empIds = await db.Employees.AsNoTracking()
            .Where(e => orgIds.Contains(e.OrganizationId) || (e.UserId != null && userIds.Contains(e.UserId.Value)))
            .Select(e => e.Id)
            .ToListAsync(cancellationToken);
        var deptIds = await db.Departments.AsNoTracking()
            .Where(d => orgIds.Contains(d.OrganizationId))
            .Select(d => d.Id)
            .ToListAsync(cancellationToken);
        var posIds = await db.JobPositions.AsNoTracking()
            .Where(p => orgIds.Contains(p.OrganizationId))
            .Select(p => p.Id)
            .ToListAsync(cancellationToken);
        var courseIds = await db.Courses.AsNoTracking()
            .Where(c => orgIds.Contains(c.OrganizationId))
            .Select(c => c.Id)
            .ToListAsync(cancellationToken);
        var enrollmentIds = await db.Enrollments.AsNoTracking()
            .Where(e => empIds.Contains(e.EmployeeId) || courseIds.Contains(e.CourseId))
            .Select(e => e.Id)
            .ToListAsync(cancellationToken);
        var finalSubIds = await db.CourseFinalSubmissions.AsNoTracking()
            .Where(s => enrollmentIds.Contains(s.EnrollmentId))
            .Select(s => s.Id)
            .ToListAsync(cancellationToken);
        var preIds = await db.CoursePreAssessments.AsNoTracking()
            .Where(p => empIds.Contains(p.EmployeeId) || courseIds.Contains(p.CourseId))
            .Select(p => p.Id)
            .ToListAsync(cancellationToken);
        var trialAssessmentIds = await db.TrialAssessments.AsNoTracking()
            .Where(t => orgIds.Contains(t.OrganizationId) || empIds.Contains(t.EmployeeId))
            .Select(t => t.Id)
            .ToListAsync(cancellationToken);
        var proctoringSessionIds = await db.ProctoringSessions.AsNoTracking()
            .Where(s => empIds.Contains(s.EmployeeId))
            .Select(s => s.Id)
            .ToListAsync(cancellationToken);
        var assessmentIds = await db.Assessments.AsNoTracking()
            .Where(a => courseIds.Contains(a.CourseId))
            .Select(a => a.Id)
            .ToListAsync(cancellationToken);
        var attemptIds = await db.AssessmentAttempts.AsNoTracking()
            .Where(a => enrollmentIds.Contains(a.EnrollmentId) || assessmentIds.Contains(a.AssessmentId))
            .Select(a => a.Id)
            .ToListAsync(cancellationToken);
        var bankIds = await db.QuestionBanks.AsNoTracking()
            .Where(b => orgIds.Contains(b.OrganizationId))
            .Select(b => b.Id)
            .ToListAsync(cancellationToken);
        var questionIds = await db.Questions.AsNoTracking()
            .Where(q => bankIds.Contains(q.BankId))
            .Select(q => q.Id)
            .ToListAsync(cancellationToken);
        var moduleIds = await db.CourseModules.AsNoTracking()
            .Where(m => courseIds.Contains(m.CourseId))
            .Select(m => m.Id)
            .ToListAsync(cancellationToken);
        var lessonIds = await db.Lessons.AsNoTracking()
            .Where(l => moduleIds.Contains(l.ModuleId))
            .Select(l => l.Id)
            .ToListAsync(cancellationToken);
        var certIds = await db.Certificates.AsNoTracking()
            .Where(c => empIds.Contains(c.EmployeeId) || enrollmentIds.Contains(c.EnrollmentId))
            .Select(c => c.Id)
            .ToListAsync(cancellationToken);
        var skillGapRunIds = await db.SkillGapRuns.AsNoTracking()
            .Where(r => empIds.Contains(r.EmployeeId))
            .Select(r => r.Id)
            .ToListAsync(cancellationToken);
        var categoryIds = await db.CompetencyCategories.AsNoTracking()
            .Where(c => orgIds.Contains(c.OrganizationId))
            .Select(c => c.Id)
            .ToListAsync(cancellationToken);
        var competencyIds = await db.Competencies.AsNoTracking()
            .Where(c => categoryIds.Contains(c.CategoryId))
            .Select(c => c.Id)
            .ToListAsync(cancellationToken);
        var reqSetIds = await db.PositionRequirementSets.AsNoTracking()
            .Where(s => posIds.Contains(s.JobPositionId))
            .Select(s => s.Id)
            .ToListAsync(cancellationToken);
        var taskTemplateIds = await db.PracticalTaskTemplates.AsNoTracking()
            .Where(t => orgIds.Contains(t.OrganizationId))
            .Select(t => t.Id)
            .ToListAsync(cancellationToken);
        var taskAssignmentIds = await db.TaskAssignments.AsNoTracking()
            .Where(a => empIds.Contains(a.EmployeeId))
            .Select(a => a.Id)
            .ToListAsync(cancellationToken);
        var taskSubIds = await db.TaskSubmissions.AsNoTracking()
            .Where(s => taskAssignmentIds.Contains(s.TaskAssignmentId))
            .Select(s => s.Id)
            .ToListAsync(cancellationToken);
        var taskEvalIds = await db.TaskEvaluations.AsNoTracking()
            .Where(e => taskSubIds.Contains(e.TaskSubmissionId))
            .Select(e => e.Id)
            .ToListAsync(cancellationToken);
        var scoringConfigIds = await db.ScoringConfigs.AsNoTracking()
            .Where(c => orgIds.Contains(c.OrganizationId))
            .Select(c => c.Id)
            .ToListAsync(cancellationToken);
        var batchIds = await db.TrainingBatches.AsNoTracking()
            .Where(b => orgIds.Contains(b.OrganizationId))
            .Select(b => b.Id)
            .ToListAsync(cancellationToken);
        var subscriptionIds = await db.Subscriptions.AsNoTracking()
            .Where(s => orgIds.Contains(s.OrganizationId))
            .Select(s => s.Id)
            .ToListAsync(cancellationToken);

        // In số bản ghi sẽ xóa trước khi xóa
        var summary = new StringBuilder();
        summary.AppendLine("[reset-seed-demo] Thống kê bản ghi demo chuẩn bị xóa (chỉ DEMO-* và *@demo.nanglucso.pro.vn):");
        summary.AppendLine($"  - organizations: {orgIds.Count}");
        summary.AppendLine($"  - users: {userIds.Count}");
        summary.AppendLine($"  - employees: {empIds.Count}");
        summary.AppendLine($"  - departments: {deptIds.Count}");
        summary.AppendLine($"  - job_positions: {posIds.Count}");
        summary.AppendLine($"  - courses: {courseIds.Count}");
        summary.AppendLine($"  - enrollments: {enrollmentIds.Count}");
        summary.AppendLine($"  - trial_assessments: {trialAssessmentIds.Count}");
        summary.AppendLine($"  - course_final_submissions: {finalSubIds.Count}");
        summary.AppendLine($"  - certificates: {certIds.Count}");
        summary.AppendLine($"  - skill_gap_runs: {skillGapRunIds.Count}");
        log?.Invoke(summary.ToString().TrimEnd());

        HashSet<string>? existingTables = null;
        if (db.Database.IsRelational())
        {
            var tableNames = await db.Database
                .SqlQueryRaw<string>("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
                .ToListAsync(cancellationToken);
            existingTables = tableNames.ToHashSet(StringComparer.OrdinalIgnoreCase);
        }

        await db.ExecuteInTransactionAsync(async () =>
        {
            if (existingTables != null && existingTables.Contains("proctoring_behavior_reports") && (orgIds.Count > 0 || proctoringSessionIds.Count > 0 || finalSubIds.Count > 0 || empIds.Count > 0))
            {
                var orgArr = orgIds.ToArray();
                var sessArr = proctoringSessionIds.ToArray();
                var finalArr = finalSubIds.ToArray();
                var empArr = empIds.ToArray();
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"DELETE FROM proctoring_behavior_reports WHERE organization_id = ANY({orgArr}) OR session_id = ANY({sessArr}) OR final_submission_id = ANY({finalArr}) OR employee_id = ANY({empArr})",
                    cancellationToken);
            }

            if (existingTables != null && existingTables.Contains("enterprise_placement_attempts") && (orgIds.Count > 0 || empIds.Count > 0))
            {
                var orgArr = orgIds.ToArray();
                var empArr = empIds.ToArray();
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"DELETE FROM enterprise_placement_attempts WHERE organization_id = ANY({orgArr}) OR employee_id = ANY({empArr})",
                    cancellationToken);
            }

            if (existingTables != null && existingTables.Contains("competency_milestones") && (orgIds.Count > 0 || userIds.Count > 0))
            {
                var orgArr = orgIds.ToArray();
                var usrArr = userIds.ToArray();
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"DELETE FROM competency_milestones WHERE organization_id = ANY({orgArr}) OR updated_by_user_id = ANY({usrArr})",
                    cancellationToken);
            }

            if (db.Database.IsRelational())
            {
                // audit_logs is append-only in PostgreSQL; clearing a demo organization is the one sanctioned exception,
                // and the setting ends with this transaction.
                await db.Database.ExecuteSqlRawAsync("SELECT set_config('digitalent.audit_maintenance', 'on', true)", cancellationToken);
            }

            await DeleteWhereAsync(db, db.AuditLogs, a => (a.OrganizationId != null && orgIds.Contains(a.OrganizationId.Value)) || (a.ActorUserId != null && userIds.Contains(a.ActorUserId.Value)), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.Notifications, n => userIds.Contains(n.RecipientUserId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.UserFeedbacks, f => userIds.Contains(f.UserId) || (f.OrganizationId != null && orgIds.Contains(f.OrganizationId.Value)), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.RecommendationReviews, r => orgIds.Contains(r.OrganizationId) || (r.DecidedByUserId != null && userIds.Contains(r.DecidedByUserId.Value)), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.TrainingRiskScores, r => empIds.Contains(r.EmployeeId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.ReadinessScores, r => empIds.Contains(r.EmployeeId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.SkillGapItems, i => skillGapRunIds.Contains(i.SkillGapRunId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.SkillGapRuns, r => empIds.Contains(r.EmployeeId), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.CertificateVerificationLogs, l => l.CertificateId != null && certIds.Contains(l.CertificateId.Value), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.Certificates, c => certIds.Contains(c.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CertificateTemplates, t => orgIds.Contains(t.OrganizationId), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.ExamChoiceAnswers, a =>
                (a.FinalSubmissionId != null && finalSubIds.Contains(a.FinalSubmissionId.Value))
                || (a.PreAssessmentId != null && preIds.Contains(a.PreAssessmentId.Value))
                || (a.TrialAssessmentId != null && trialAssessmentIds.Contains(a.TrialAssessmentId.Value)), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.PulseAiReviews, r => orgIds.Contains(r.OrganizationId) || finalSubIds.Contains(r.SubmissionId) || preIds.Contains(r.SubmissionId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CourseFinalSubmissions, s => finalSubIds.Contains(s.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CoursePreAssessments, p => preIds.Contains(p.Id), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.TrialAssessmentDomains, d => trialAssessmentIds.Contains(d.TrialAssessmentId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.TrialAssessments, t => trialAssessmentIds.Contains(t.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.ProctoringEvents, e => proctoringSessionIds.Contains(e.SessionId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.ProctoringRecordings, r => proctoringSessionIds.Contains(r.SessionId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.ProctoringSessions, s => proctoringSessionIds.Contains(s.Id), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.PositionDiagnosticAttempts, p => orgIds.Contains(p.OrganizationId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.TrialInvitations, i => orgIds.Contains(i.OrganizationId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.TrialRegistrations, r => r.OrganizationId != null && orgIds.Contains(r.OrganizationId.Value), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.TrialWorkspaces, t => orgIds.Contains(t.OrganizationId), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.AssessmentAnswers, a => attemptIds.Contains(a.AttemptId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.AssessmentAttempts, a => attemptIds.Contains(a.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.AssessmentQuestions, q => assessmentIds.Contains(q.AssessmentId) || questionIds.Contains(q.QuestionId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.Assessments, a => assessmentIds.Contains(a.Id), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.QuestionOptions, o => questionIds.Contains(o.QuestionId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.Questions, q => questionIds.Contains(q.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.QuestionBanks, b => bankIds.Contains(b.Id), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.CompetencyEvaluationResults, r => taskEvalIds.Contains(r.TaskEvaluationId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.TaskEvaluations, e => taskEvalIds.Contains(e.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.TaskSubmissionFiles, f => taskSubIds.Contains(f.SubmissionId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.TaskSubmissions, s => taskSubIds.Contains(s.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.AssignedTaskTargets, t => taskAssignmentIds.Contains(t.TaskAssignmentId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.TaskAssignments, a => taskAssignmentIds.Contains(a.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.PracticalTaskTargets, t => taskTemplateIds.Contains(t.TaskTemplateId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.PracticalTaskTemplates, t => taskTemplateIds.Contains(t.Id), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.EmployeeCompetencyProfiles, p => empIds.Contains(p.EmployeeId), existingTables, cancellationToken);
            // Xóa tự tham chiếu supersedes_evidence_id trước khi xóa competency_evidences
            foreach (var ev in await db.CompetencyEvidences.Where(e => empIds.Contains(e.EmployeeId) && e.SupersedesEvidenceId != null).ToListAsync(cancellationToken))
            {
                ev.SupersedesEvidenceId = null;
            }
            await db.SaveChangesAsync(cancellationToken);
            await DeleteWhereAsync(db, db.CompetencyEvidences, e => empIds.Contains(e.EmployeeId), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.CapabilityBaselineAnswers, a => empIds.Contains(a.EmployeeId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CapabilityBaselines, b => empIds.Contains(b.EmployeeId), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.LessonProgresses, p => enrollmentIds.Contains(p.EnrollmentId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.Enrollments, e => enrollmentIds.Contains(e.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.TrainingBatchEmployees, e => batchIds.Contains(e.TrainingBatchId) || empIds.Contains(e.EmployeeId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.TrainingBatches, b => batchIds.Contains(b.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CourseAssignments, a => empIds.Contains(a.EmployeeId) || courseIds.Contains(a.CourseId), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.LearningMaterials, m => lessonIds.Contains(m.LessonId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.LessonLearningOutcomes, o => lessonIds.Contains(o.LessonId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.Lessons, l => lessonIds.Contains(l.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CourseModules, m => moduleIds.Contains(m.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CourseLearningOutcomes, o => courseIds.Contains(o.CourseId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CourseCompetencies, c => courseIds.Contains(c.CourseId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CoursePrerequisites, p => courseIds.Contains(p.CourseId) || courseIds.Contains(p.PrerequisiteCourseId), existingTables, cancellationToken);

            foreach (var c in await db.Courses.Where(c => courseIds.Contains(c.Id) && c.SupersedesCourseId != null).ToListAsync(cancellationToken))
            {
                c.SupersedesCourseId = null;
            }
            await db.SaveChangesAsync(cancellationToken);
            await DeleteWhereAsync(db, db.Courses, c => courseIds.Contains(c.Id), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.CourseOrders, o => orgIds.Contains(o.OrganizationId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CapabilityCeilings, c => orgIds.Contains(c.OrganizationId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.PositionRequirementItems, i => reqSetIds.Contains(i.RequirementSetId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.PositionRequirementSets, s => reqSetIds.Contains(s.Id), existingTables, cancellationToken);

            // Gỡ liên kết trưởng phòng trước khi xóa nhân viên
            foreach (var d in await db.Departments.Where(d => deptIds.Contains(d.Id) && d.ManagerEmployeeId != null).ToListAsync(cancellationToken))
            {
                d.ManagerEmployeeId = null;
            }
            foreach (var e in await db.Employees.Where(e => empIds.Contains(e.Id) && e.DirectManagerId != null).ToListAsync(cancellationToken))
            {
                e.DirectManagerId = null;
            }
            await db.SaveChangesAsync(cancellationToken);

            await DetachReferencesAsync(db, "employees", empIds, replacements: null, cancellationToken);
            await DeleteWhereAsync(db, db.Employees, e => empIds.Contains(e.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.MemberInvitations, i => orgIds.Contains(i.OrganizationId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.JobPositions, p => posIds.Contains(p.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.Departments, d => deptIds.Contains(d.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.JobFamilies, f => orgIds.Contains(f.OrganizationId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.JobGrades, g => orgIds.Contains(g.OrganizationId), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.CompetencyLevelCriteria, c => competencyIds.Contains(c.CompetencyId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CompetencyFrameworkMappings, m => competencyIds.Contains(m.CompetencyId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.Competencies, c => competencyIds.Contains(c.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.CompetencyCategories, c => categoryIds.Contains(c.Id), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.ScoringConfigItems, i => scoringConfigIds.Contains(i.ScoringConfigId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.ScoringConfigs, c => scoringConfigIds.Contains(c.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.SystemSettings, s => s.OrganizationId != null && orgIds.Contains(s.OrganizationId.Value), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.Invoices, i => orgIds.Contains(i.OrganizationId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.SubscriptionEntitlements, e => subscriptionIds.Contains(e.SubscriptionId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.Subscriptions, s => orgIds.Contains(s.OrganizationId), existingTables, cancellationToken);

            await DeleteWhereAsync(db, db.Orders, o => userIds.Contains(o.UserId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.PurchaseDrafts, d => userIds.Contains(d.UserId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.IndividualTrialRedemptions, r => userIds.Contains(r.UserId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.LearnerProfiles, p => userIds.Contains(p.UserId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.RefreshTokens, t => userIds.Contains(t.UserId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.PasswordResetTokens, t => userIds.Contains(t.UserId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.UserRoles, ur => userIds.Contains(ur.UserId), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.FileObjects, f => (f.OrganizationId != null && orgIds.Contains(f.OrganizationId.Value)) || (f.UploadedByUserId != null && userIds.Contains(f.UploadedByUserId.Value)), existingTables, cancellationToken);

            // Dòng còn lại (vd tệp của nền tảng do tài khoản demo tải lên) giữ nguyên, chỉ gỡ tham chiếu tới tài khoản bị xóa.
            await DetachReferencesAsync(db, "users", userIds, userReplacements, cancellationToken);
            await DeleteWhereAsync(db, db.Users, u => userIds.Contains(u.Id), existingTables, cancellationToken);
            await DeleteWhereAsync(db, db.Organizations, o => orgIds.Contains(o.Id), existingTables, cancellationToken);
        }, cancellationToken);
    }

    /// <summary>
    /// Rows that stay but point at rows about to be deleted: an optional reference is emptied, a required one goes to the
    /// replacement (rows without one are left, so the delete fails loudly instead of losing data).
    /// </summary>
    private static async Task DetachReferencesAsync(
        AppDbContext db, string table, List<Guid> ids, IReadOnlyDictionary<Guid, Guid>? replacements, CancellationToken cancellationToken)
    {
        if (ids.Count == 0 || !db.Database.IsRelational())
        {
            return;
        }
        var columns = new List<(string Table, string Column, bool NotNull)>();
        var connection = db.Database.GetDbConnection();
        await using (var command = connection.CreateCommand())
        {
            command.Transaction = db.Database.CurrentTransaction?.GetDbTransaction();
            command.CommandText =
                "SELECT c.conrelid::regclass::text, a.attname, a.attnotnull FROM pg_constraint c " +
                "JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] " +
                "WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1 AND c.confrelid = to_regclass('" + table + "')";
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                columns.Add((reader.GetString(0), reader.GetString(1), reader.GetBoolean(2)));
            }
        }

        var idArray = ids.ToArray();
        foreach (var (referencing, column, notNull) in columns)
        {
            var quoted = "\"" + column.Replace("\"", "\"\"") + "\"";
            if (!notNull)
            {
                await db.Database.ExecuteSqlRawAsync(
                    $"UPDATE {referencing} SET {quoted} = NULL WHERE {quoted} = ANY({{0}})", new object[] { idArray }, cancellationToken);
            }
            else if (replacements is { Count: > 0 })
            {
                var from = replacements.Keys.ToArray();
                var to = replacements.Values.ToArray();
                await db.Database.ExecuteSqlRawAsync(
                    $"UPDATE {referencing} AS x SET {quoted} = m.new_id FROM unnest({{0}}::uuid[], {{1}}::uuid[]) AS m(old_id, new_id) WHERE x.{quoted} = m.old_id",
                    new object[] { from, to }, cancellationToken);
            }
        }
    }

    private static async Task DeleteWhereAsync<TEntity>(
        AppDbContext db,
        DbSet<TEntity> set,
        System.Linq.Expressions.Expression<Func<TEntity, bool>> predicate,
        HashSet<string>? existingTables,
        CancellationToken cancellationToken)
        where TEntity : class
    {
        if (db.Database.IsRelational())
        {
            if (existingTables != null)
            {
                var tableName = db.Model.FindEntityType(typeof(TEntity))?.GetTableName();
                if (!string.IsNullOrEmpty(tableName) && !existingTables.Contains(tableName))
                {
                    return;
                }
            }

            await set.Where(predicate).ExecuteDeleteAsync(cancellationToken);
            return;
        }

        var rows = await set.Where(predicate).ToListAsync(cancellationToken);
        if (rows.Count > 0)
        {
            set.RemoveRange(rows);
            await db.SaveChangesAsync(cancellationToken);
        }
    }

    private static async Task<(bool Seeded, int UsersCreated, int EmployeesCreated)> SeedOrganizationCaseStudyAsync(
        AppDbContext db,
        IPasswordHasher passwordHasher,
        User mentor,
        int orgIndex,
        string orgCode,
        string orgName,
        string slug,
        bool isMainOrg,
        List<DemoSeedAccountRecord> accounts,
        CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow;
        var existingOrg = await db.Organizations.FirstOrDefaultAsync(o => o.Code == orgCode, cancellationToken);
        if (existingOrg != null)
        {
            await CollectExistingAccountsForCsvAsync(db, existingOrg, orgName, isMainOrg, accounts, cancellationToken);
            return (false, 0, 0);
        }

        var usersCreated = 0;
        var employeesCreated = 0;

        var org = new Organization
        {
            Code = orgCode,
            Name = orgName,
            Status = Statuses.Organization.Active,
            SetupCompletedAt = now.AddDays(-20),
        };
        db.Organizations.Add(org);
        await db.SaveChangesAsync(cancellationToken);

        // Owner & R&D
        var (owner, ownerCreated, ownerPwd) = await EnsureOrgUserAsync(
            db, passwordHasher, org.Id, $"owner.{slug}{DemoEmailDomain}", FictionalName(orgIndex, 100), Roles.Owner);
        if (ownerCreated) usersCreated++;
        accounts.Add(CaseStudyAccount(orgName, orgCode, isMainOrg, Roles.Owner, owner, ownerPwd));

        var (rndUser, rndCreated, rndPwd) = await EnsureOrgUserAsync(
            db, passwordHasher, org.Id, $"rnd.{slug}{DemoEmailDomain}", FictionalName(orgIndex, 101), Roles.Research);
        if (rndCreated) usersCreated++;
        accounts.Add(CaseStudyAccount(orgName, orgCode, isMainOrg, Roles.Research, rndUser, rndPwd));

        // Subscription & Certificate Template & TrialWorkspace (gắn đúng 1 Mentor cho tổ chức)
        db.Subscriptions.Add(new Subscription
        {
            OrganizationId = org.Id,
            PlanCode = "BUSINESS",
            PlanName = "Gói Doanh nghiệp",
            Status = Statuses.Subscription.Active,
            Cycle = "year",
            SeatLimit = 100,
            RenewsAt = now.AddYears(1),
        });
        db.CertificateTemplates.Add(new CertificateTemplate
        {
            OrganizationId = org.Id,
            Name = "Chứng chỉ hoàn thành khóa học DigiTalent",
            VersionNo = 1,
            TemplateHtml = "<h1>{{holderName}}</h1><p>Hoàn thành khóa {{courseTitle}}</p><p>Mã: {{certificateCode}}</p>",
            Status = Statuses.CertificateTemplate.Active,
            CreatedByUserId = owner.Id,
        });
        db.TrialWorkspaces.Add(new TrialWorkspace
        {
            OrganizationId = org.Id,
            OwnerUserId = owner.Id,
            MentorUserId = mentor.Id,
            MentorAssignedAt = now.AddDays(-20),
            RequestedAt = now.AddDays(-22),
            TestDeadline = now.AddDays(30),
            ReportPublishedAt = now.AddDays(-18),
            Industry = "Dịch vụ văn phòng",
            Size = "100",
            Goal = "Chuẩn hóa năng lực số toàn doanh nghiệp",
            StartedAt = now.AddDays(-25),
            EndsAt = now.AddDays(35),
            PolicyJson = "{}",
        });

        // Khung TT02 (24 năng lực) + 5 vị trí + 18 khóa học chuẩn
        var competencies = SkillGapSeeder.SeedFramework(db, org.Id);
        await db.SaveChangesAsync(cancellationToken);

        var departments = await SeedDepartmentsAsync(db, org.Id);
        var positions = await SeedPositionsAndRequirementsAsync(db, org.Id, owner.Id, competencies);

        await SkillGapSeeder.EnsureOrganizationFrameworkAndCoursesAsync(db, org.Id, owner.Id);
        await PulseContentSeeder.SeedAsync(db, org.Id, owner.Id);

        // Mua sẵn các khóa Intermediate (M1-I, M2-I, M4-I), KHÔNG gọi PayOS; giữ M3-I, M5-I, M6-I và *-A ở trạng thái "To buy"
        await SeedPurchasedCoursesAndCeilingsAsync(db, org.Id, owner.Id, departments);

        // Trưởng phòng (vừa là MANAGER vừa là EMPLOYEE); bộ phận không có trưởng phòng (Kế toán) bỏ qua
        var managersByDept = new Dictionary<string, Employee>();
        for (var d = 0; d < DepartmentSpecs.Length; d++)
        {
            var deptSpec = DepartmentSpecs[d];
            if (deptSpec.HeadPositionCode is not { } headPositionCode) continue;
            var dept = departments[deptSpec.Code];
            var pos = positions[headPositionCode];
            var email = $"truongphong.{deptSpec.Slug}.{slug}{DemoEmailDomain}";
            var fullName = FictionalName(orgIndex, 110 + d);
            var (mgrUser, mgrUserCreated, mgrPwd) = await EnsureOrgUserAsync(db, passwordHasher, org.Id, email, fullName, Roles.Manager);
            if (mgrUserCreated) usersCreated++;

            var mgrEmp = new Employee
            {
                OrganizationId = org.Id,
                DepartmentId = dept.Id,
                JobPositionId = pos.Id,
                UserId = mgrUser.Id,
                EmployeeCode = $"MGR-{d + 1:00}",
                FullName = fullName,
                WorkEmail = email,
                Status = Statuses.Employee.Active,
            };
            db.Employees.Add(mgrEmp);
            employeesCreated++;
            await db.SaveChangesAsync(cancellationToken);

            dept.ManagerEmployeeId = mgrEmp.Id;
            managersByDept[deptSpec.Code] = mgrEmp;

            accounts.Add(CaseStudyAccount(orgName, orgCode, isMainOrg, Roles.Manager, mgrUser, mgrPwd, dept, pos));
        }
        await db.SaveChangesAsync(cancellationToken);

        // Tạo nhân viên theo EmployeeTemplates
        var employees = new List<(EmployeeTemplate Template, Employee Employee, PositionSpec Position, Department Department)>();
        foreach (var tpl in EmployeeTemplates)
        {
            var dept = departments[tpl.DepartmentCode];
            var pos = positions[tpl.PositionCode];
            var posSpec = PositionSpecs.Single(p => p.Code == tpl.PositionCode);
            var mgr = managersByDept.GetValueOrDefault(tpl.DepartmentCode);
            var email = $"emp{tpl.Index:00}.{slug}{DemoEmailDomain}";
            var fullName = FictionalName(orgIndex, tpl.Index);
            var (empUser, empUserCreated, empPwd) = await EnsureOrgUserAsync(db, passwordHasher, org.Id, email, fullName, Roles.Employee);
            if (empUserCreated) usersCreated++;

            var emp = new Employee
            {
                OrganizationId = org.Id,
                DepartmentId = dept.Id,
                JobPositionId = pos.Id,
                DirectManagerId = mgr?.Id,
                UserId = empUser.Id,
                EmployeeCode = EmployeeCodeOf(tpl),
                FullName = fullName,
                WorkEmail = email,
                Status = Statuses.Employee.Active,
            };
            db.Employees.Add(emp);
            employeesCreated++;
            employees.Add((tpl, emp, posSpec, dept));

            accounts.Add(CaseStudyAccount(orgName, orgCode, isMainOrg, Roles.Employee, empUser, empPwd, dept, pos, tpl));
        }
        await db.SaveChangesAsync(cancellationToken);

        // Training batch tổng quan cho Owner dashboard
        var catalog = new PulseCatalogReader(db);
        var publishedCourses = (await catalog.LoadAsync(org.Id)).ToDictionary(c => c.Code, StringComparer.OrdinalIgnoreCase);
        var batchCourseId = publishedCourses["M4-I"].CourseId;
        db.TrainingBatches.Add(new TrainingBatch
        {
            OrganizationId = org.Id,
            Code = $"BATCH-{slug.ToUpperInvariant()}-2026",
            Title = $"Đợt đào tạo năng lực số {orgName}",
            CourseId = batchCourseId,
            Status = Statuses.TrainingBatch.Active,
            StartDate = now.AddDays(-15),
            CreatedByUserId = owner.Id,
        });
        await db.SaveChangesAsync(cancellationToken);

        // Khởi tạo services sẵn có để chạy đúng nghiệp vụ khảo sát 90 câu, Skill Gap, Module Quiz, Course Final & DecidePulseFinal
        var modulesReader = new PulseModuleReader(db);
        var quizReader = new PulseQuizReader(db);
        var examPaper = new PulseExamPaper(db, quizReader);
        var trialPaper = new TrialAssessmentPaper(db, catalog, modulesReader);
        var skillGapRunService = new SkillGapRunService(db, new SkillGapSettingsProvider(db, NullLogger<SkillGapSettingsProvider>.Instance));

        var mentorActor = new DemoMentorCurrentUser(mentor.Id);
        var mentorScope = new PulseReviewScope(db, new EmployeeScope(db, mentorActor), mentorActor);
        var retryPolicy = new PulseRetryPolicyProvider(db, NullLogger<PulseRetryPolicyProvider>.Instance);
        var mentorAudit = new AuditService(db, mentorActor, NullLogger<AuditService>.Instance);
        var certIssuer = new MyCertificateIssuer(db, mentorAudit);
        var decideFinal = new DecidePulseFinalUseCase(db, mentorScope, retryPolicy, mentorAudit, TimeProvider.System, certIssuer);

        var domains = await trialPaper.LoadDomainsAsync(org.Id);
        var modulesByCourse = await modulesReader.LoadModulesAsync(publishedCourses.Values.Select(c => c.CourseId).ToList(), includeContent: false);

        // Khảo sát 90 câu cho 3 Manager + 1 khóa tự học cho mỗi Manager
        foreach (var (deptCode, mgrEmp) in managersByDept)
        {
            var mgrPos = PositionSpecs.Single(p => p.Code == DepartmentSpecs.Single(d => d.Code == deptCode).HeadPositionCode);
            var targetLevels = mgrPos.DomainLevels;
            await SeedBaselineSurvey90Async(db, trialPaper, org.Id, mgrEmp, domains, targetLevels, isMetBaseline: true, gapDomains: Array.Empty<int>(), now.AddDays(-20));
            await SeedBaselineEvidencesFromTargetsAsync(db, mgrEmp, owner.Id, competencies, mgrPos, gapDomains: Array.Empty<int>(), now.AddDays(-20));
            await skillGapRunService.StageRunsAsync(new[] { mgrEmp }, org.Id, Statuses.SkillGapGeneratedBy.UserRequest);

            var mgrCourse = publishedCourses["M4-F"];
            var mgrEnroll = new Enrollment
            {
                EmployeeId = mgrEmp.Id,
                CourseId = mgrCourse.CourseId,
                Status = Statuses.Enrollment.InProgress,
                ProgressPercent = 25,
                StartedAt = now.AddDays(-5),
            };
            db.Enrollments.Add(mgrEnroll);
        }
        await db.SaveChangesAsync(cancellationToken);

        // Lộ trình của từng vị trí (Cơ bản → mức vị trí ở mỗi lĩnh vực), đúng luật đủ điều kiện của Đánh giá sau học
        var positionPaths = await new PostAssessmentEligibility(db, new PostAssessmentCatalog(db, catalog))
            .PositionPathsAsync(org.Id, positions.Values.Select(p => p.Id).ToList());

        // Kịch bản trạng thái cho từng nhân viên
        foreach (var (tpl, emp, posSpec, _) in employees)
        {
            var gapDomains = GapDomainsForTemplate(tpl);
            var isMet = tpl.StatusGroup is "D" or "P";

            // 1. Khảo sát đầu vào 90 câu (TrialAssessment + TrialAssessmentDomain + ExamChoiceAnswer)
            await SeedBaselineSurvey90Async(db, trialPaper, org.Id, emp, domains, posSpec.DomainLevels, isMet, gapDomains, now.AddDays(-20));

            // 2. Hồ sơ ban đầu (EmployeeCompetencyProfile + CompetencyEvidence) & SkillGapRun ban đầu
            await SeedBaselineEvidencesFromTargetsAsync(db, emp, owner.Id, competencies, posSpec, gapDomains, now.AddDays(-20));
            await skillGapRunService.StageRunsAsync(new[] { emp }, org.Id, Statuses.SkillGapGeneratedBy.UserRequest);
            await db.SaveChangesAsync(cancellationToken);

            // 3. Kịch bản học & thi theo từng nhóm (các trạng thái riêng của kịch bản bảo vệ đi trước)
            var path = emp.JobPositionId is { } positionId ? positionPaths.GetValueOrDefault(positionId) ?? new List<string>() : new List<string>();
            if (await SeedDemoStepFlowAsync(db, emp, tpl, path, publishedCourses, modulesByCourse, quizReader, owner.Id, now))
            {
                db.ChangeTracker.Clear();
                continue;
            }

            switch (tpl.StatusGroup)
            {
                case "A":
                    await SeedGroupAFlowAsync(db, emp, posSpec, gapDomains, publishedCourses, modulesByCourse, quizReader, examPaper, decideFinal, owner.Id, now);
                    break;
                case "B":
                    await SeedGroupBFlowAsync(db, emp, tpl, gapDomains, publishedCourses, modulesByCourse, quizReader, examPaper, decideFinal, owner.Id, now);
                    break;
                case "C":
                    await SeedGroupCFlowAsync(db, emp, posSpec, gapDomains, publishedCourses, owner.Id, now);
                    break;
                case "D":
                    // Đạt chuẩn ngay từ khảo sát 90 câu (MET, GapCount == 0), không cần học
                    break;
            }

            // Giải phóng change-tracker sau mỗi nhân viên để tránh phình bộ nhớ và chi phí DetectChanges O(N^2) khi seed nhiều tổ chức
            db.ChangeTracker.Clear();
        }

        return (true, usersCreated, employeesCreated);
    }

    private static int[] GapDomainsForTemplate(EmployeeTemplate tpl)
    {
        if (tpl.StatusGroup is "D" or "P") return Array.Empty<int>();
        if (tpl.Domain is { } domain) return new[] { domain };
        if (tpl.SubState == "PASSED_M1_I") return new[] { 1 };
        if (tpl.SubState == "PASSED_M2_I") return new[] { 2 };
        if (tpl.SubState == "PASSED_M4_I") return new[] { 4 };
        if (tpl.SubState == "PENDING_LOW") return new[] { 2 };
        if (tpl.SubState == "PENDING_MEDIUM") return new[] { 4 };
        if (tpl.SubState == "PENDING_HIGH") return new[] { 4 };
        if (tpl.SubState == "FAILED_ONCE") return new[] { 1 };

        return (tpl.Index % 3) switch
        {
            0 => new[] { 1, 4 },
            1 => new[] { 2, 4 },
            _ => new[] { 1, 2 },
        };
    }

    /// <summary>
    /// Seed bài khảo sát đầu vào 90 câu (6 lĩnh vực × 3 cấp × 5 câu) sao cho tỷ lệ đúng từng miền
    /// tự chấm ra đúng mức mong muốn (&lt;40% = 0, ≥40% = 1, ≥60% = 2, ≥80% = 3) qua TrialProgramRules.SuggestedLevel.
    /// </summary>
    private static async Task SeedBaselineSurvey90Async(
        AppDbContext db,
        TrialAssessmentPaper trialPaper,
        Guid organizationId,
        Employee employee,
        IReadOnlyList<TrialDomainInfo> domains,
        IReadOnlyDictionary<int, int> requiredDomainLevels,
        bool isMetBaseline,
        IReadOnlyCollection<int> gapDomains,
        DateTimeOffset submittedAt)
    {
        var paper = await trialPaper.BuildAsync(organizationId, employee.Id);
        var byCategory = paper.Items.GroupBy(i => i.CategoryId).ToDictionary(g => g.Key, g => g.ToList());

        var answers = new List<ExamChoiceAnswer>();
        var totalCorrect = 0;
        var totalQuestions = paper.Items.Count;
        var domainRows = new List<TrialAssessmentDomain>();

        foreach (var domain in domains)
        {
            var req = requiredDomainLevels.GetValueOrDefault(domain.Number, 1);
            int targetLevel;
            if (isMetBaseline || !gapDomains.Contains(domain.Number))
            {
                targetLevel = req;
            }
            else
            {
                // Có GAP ở lĩnh vực này: nếu req >= 2 → baseline = 1; nếu req == 1 → baseline = 0
                targetLevel = Math.Max(0, req - 1);
            }

            // Số câu đúng mục tiêu trên 15 câu của miền:
            // lv0 -> 4/15 (26.7% < 40%), lv1 -> 7/15 (46.7% ≥ 40%), lv2 -> 10/15 (66.7% ≥ 60%), lv3 -> 13/15 (86.7% ≥ 80%)
            var targetCorrectInDomain = targetLevel switch
            {
                0 => 4,
                1 => 7,
                2 => 10,
                _ => 13,
            };

            var domainItems = byCategory.GetValueOrDefault(domain.CategoryId) ?? new List<TrialPaperItem>();
            var remainingCorrect = Math.Min(targetCorrectInDomain, domainItems.Count);
            var correctFlags = new Dictionary<Guid, bool>();

            // Phân bổ đúng ưu tiên từ tier thấp lên cao để hợp lý với trình độ
            foreach (var item in domainItems.OrderBy(i => i.Tier).ThenBy(i => i.Question.SortOrder))
            {
                var makeCorrect = remainingCorrect > 0;
                if (makeCorrect) remainingCorrect--;
                correctFlags[item.Question.QuestionId] = makeCorrect;
            }

            short sort = 1;
            foreach (var item in domainItems)
            {
                var q = item.Question;
                var shouldBeCorrect = correctFlags[q.QuestionId];
                var opt = shouldBeCorrect
                    ? q.Options.First(o => o.IsCorrect)
                    : q.Options.First(o => !o.IsCorrect);
                if (opt.IsCorrect) totalCorrect++;

                answers.Add(new ExamChoiceAnswer
                {
                    QuestionId = q.QuestionId,
                    SelectedOptionId = opt.OptionId,
                    IsCorrect = opt.IsCorrect,
                    SortOrder = sort++,
                });
            }

            var cells = Enumerable.Range(1, PulseRules.MaxLevel)
                .Select(tier =>
                {
                    var tierItems = domainItems.Where(i => i.Tier == tier).ToList();
                    return (Correct: tierItems.Count(i => correctFlags[i.Question.QuestionId]), Total: tierItems.Count);
                })
                .ToList();

            var suggested = TrialProgramRules.SuggestedLevel(cells);
            domainRows.Add(new TrialAssessmentDomain
            {
                CategoryId = domain.CategoryId,
                BasicCorrect = (short)cells[0].Correct,
                BasicTotal = (short)cells[0].Total,
                IntermediateCorrect = (short)cells[1].Correct,
                IntermediateTotal = (short)cells[1].Total,
                AdvancedCorrect = (short)cells[2].Correct,
                AdvancedTotal = (short)cells[2].Total,
                SuggestedLevel = suggested,
                MentorLevel = null,
            });
        }

        var trialSession = new ProctoringSession
        {
            EmployeeId = employee.Id,
            CourseId = null,
            Kind = Statuses.ProctoringKind.TrialAssessment,
            Status = Statuses.ProctoringSession.Submitted,
            StartedAt = submittedAt.AddMinutes(-20),
            EndedAt = submittedAt,
            DurationMs = 20 * 60_000L,
        };
        db.ProctoringSessions.Add(trialSession);

        var assessment = new TrialAssessment
        {
            OrganizationId = organizationId,
            EmployeeId = employee.Id,
            ProctoringSessionId = trialSession.Id,
            EssayBasic = "Khảo sát đầu vào tự động qua bộ câu hỏi chuẩn 90 câu theo Thông tư 02/2025.",
            EssayIntermediate = string.Empty,
            EssayAdvanced = string.Empty,
            ChoiceScore = (short)totalCorrect,
            ChoiceTotal = (short)totalQuestions,
            SubmittedAt = submittedAt,
        };
        db.TrialAssessments.Add(assessment);
        foreach (var row in domainRows)
        {
            row.TrialAssessmentId = assessment.Id;
            db.TrialAssessmentDomains.Add(row);
        }
        foreach (var ans in answers)
        {
            ans.TrialAssessmentId = assessment.Id;
            db.ExamChoiceAnswers.Add(ans);
        }
        await db.SaveChangesAsync();
    }

    private static Task SeedBaselineEvidencesFromTargetsAsync(
        AppDbContext db,
        Employee employee,
        Guid ownerUserId,
        IReadOnlyDictionary<string, Competency> competencies,
        PositionSpec position,
        IReadOnlyCollection<int> gapDomains,
        DateTimeOffset assessedAt)
    {
        foreach (var compCode in position.CompetencyCodes)
        {
            var domainNum = int.Parse(compCode.Split('.')[0]);
            var req = position.DomainLevels[domainNum];
            var baselineLevel = gapDomains.Contains(domainNum) ? Math.Max(0, req - 1) : req;
            if (baselineLevel <= 0) continue; // CHECK constraint confirmed_level BETWEEN 1 AND 3

            var comp = competencies[compCode];
            var evidence = new CompetencyEvidence
            {
                EmployeeId = employee.Id,
                CompetencyId = comp.Id,
                SourceType = Statuses.EvidenceSourceType.Migration,
                Status = Statuses.EvidenceStatus.Confirmed,
                IsLevelConfirming = true,
                ConfirmedLevel = (short)baselineLevel,
                ConfirmedByUserId = ownerUserId,
                ConfirmedAt = assessedAt,
                ReviewNote = "Kết quả khảo sát đầu vào 90 câu (TT02/2025)",
            };
            db.CompetencyEvidences.Add(evidence);
            db.EmployeeCompetencyProfiles.Add(new EmployeeCompetencyProfile
            {
                EmployeeId = employee.Id,
                CompetencyId = comp.Id,
                ConfirmedLevel = (short)baselineLevel,
                LatestConfirmingEvidenceId = evidence.Id,
                ConfirmedAt = assessedAt,
                RowVersion = 1,
            });
        }

        return Task.CompletedTask;
    }

    private static async Task SeedGroupAFlowAsync(
        AppDbContext db,
        Employee emp,
        PositionSpec posSpec,
        int[] gapDomains,
        IReadOnlyDictionary<string, PulseCourseRef> courses,
        IReadOnlyDictionary<Guid, List<PulseModuleInfo>> modulesByCourse,
        PulseQuizReader quizReader,
        PulseExamPaper examPaper,
        DecidePulseFinalUseCase decideFinal,
        Guid ownerUserId,
        DateTimeOffset now)
    {
        foreach (var domainNum in gapDomains)
        {
            var reqLevel = posSpec.DomainLevels[domainNum];
            var tierSuffix = reqLevel switch { 1 => "F", 2 => "I", _ => "A" };
            var courseCode = $"M{domainNum}-{tierSuffix}";
            var course = courses[courseCode];

            // Nếu vị trí yêu cầu mức 2 và khóa Cơ bản M{d}-F chưa hoàn thành ở baseline (đang lv1 từ survey, cần học M{d}-I):
            // vẫn có thể hoàn thành nhanh khóa F nếu baseline=0, ở đây baseline=1 nên học thẳng khóa I (M{d}-I).
            await CompleteCourseAndPassFinalAsync(
                db, emp, course, modulesByCourse, quizReader, examPaper, decideFinal, ownerUserId, now.AddDays(-7), "LOW");
        }
    }

    private static async Task SeedGroupBFlowAsync(
        AppDbContext db,
        Employee emp,
        EmployeeTemplate tpl,
        int[] gapDomains,
        IReadOnlyDictionary<string, PulseCourseRef> courses,
        IReadOnlyDictionary<Guid, List<PulseModuleInfo>> modulesByCourse,
        PulseQuizReader quizReader,
        PulseExamPaper examPaper,
        DecidePulseFinalUseCase decideFinal,
        Guid ownerUserId,
        DateTimeOffset now)
    {
        var domainNum = gapDomains[0];
        var courseCode = $"M{domainNum}-I";
        if (!courses.TryGetValue(courseCode, out var course)) course = courses[$"M{domainNum}-F"];

        var modules = modulesByCourse.GetValueOrDefault(course.CourseId) ?? new List<PulseModuleInfo>();
        var assignment = new CourseAssignment
        {
            CourseId = course.CourseId,
            EmployeeId = emp.Id,
            AssignmentSource = Statuses.CourseAssignmentSource.SkillGap,
            SourceDepartmentId = emp.DepartmentId,
            AssignedByUserId = ownerUserId,
            AssignedAt = now.AddDays(-12),
            DueDate = DateOnly.FromDateTime(now.AddDays(18).UtcDateTime),
            Status = Statuses.CourseAssignment.Active,
        };
        db.CourseAssignments.Add(assignment);

        var enrollment = new Enrollment
        {
            CourseAssignmentId = assignment.Id,
            EmployeeId = emp.Id,
            CourseId = course.CourseId,
            Status = Statuses.Enrollment.InProgress,
            ProgressPercent = 0,
            StartedAt = now.AddDays(-10),
            DueDate = assignment.DueDate,
        };
        db.Enrollments.Add(enrollment);
        await db.SaveChangesAsync();

        if (tpl.SubState.StartsWith("PENDING_", StringComparison.Ordinal))
        {
            await CompleteAllModulesAsync(db, emp.Id, enrollment, modules, quizReader, now.AddDays(-2));
            var riskProfile = tpl.SubState switch
            {
                "PENDING_HIGH" => "HIGH",
                "PENDING_MEDIUM" => "MEDIUM",
                _ => "LOW",
            };
            await SubmitCourseFinalAsync(db, emp, enrollment, course, modules, examPaper, attemptNo: 1, passChoice: true, riskProfile, now.AddHours(-6));
            return;
        }

        if (tpl.SubState == "FAILED_ONCE")
        {
            await CompleteAllModulesAsync(db, emp.Id, enrollment, modules, quizReader, now.AddDays(-4));
            var failedSubmission = await SubmitCourseFinalAsync(
                db, emp, enrollment, course, modules, examPaper, attemptNo: 1, passChoice: false, "LOW", now.AddDays(-3));

            await decideFinal.ExecuteAsync(new DecidePulseFinalUseCaseInput
            {
                SubmissionId = failedSubmission.Id,
                Decision = Statuses.FinalSubmissionDecision.NotYet,
                Reason = "Phần trắc nghiệm chưa đạt 70% và phần tự luận cần bổ sung số liệu đối chiếu từ chứng từ gốc.",
                CriterionEvaluations = new List<PulseCriterionEvaluationInput>
                {
                    new() { Number = "01", Title = "Nguồn có thể truy vết", Status = "PASS", Note = "Đã nêu tên hệ thống nguồn." },
                    new() { Number = "02", Title = "Hành động có thể kiểm tra", Status = "FAIL", Note = "Chưa có phép tính đối chiếu cụ thể." },
                    new() { Number = "03", Title = "Kết luận có căn cứ", Status = "FAIL", Note = "Kết luận chưa bám số liệu." },
                },
            });

            // Đặt cửa sổ thi lại đã mở để học viên có thể vào làm lại ngay khi demo
            failedSubmission.RetryOpensAt = now.AddHours(-2);
            failedSubmission.RetryDueAt = now.AddDays(5);
            await db.SaveChangesAsync();
            return;
        }

        // Đang học dở (25% / 50% / 75%)
        var ratio = tpl.SubState switch
        {
            "IN_PROGRESS_75" => 0.75,
            "IN_PROGRESS_50" => 0.50,
            _ => 0.25,
        };
        var modulesToComplete = Math.Max(1, (int)Math.Floor(modules.Count * ratio));
        if (modulesToComplete >= modules.Count && modules.Count > 1) modulesToComplete = modules.Count - 1;

        await CompleteModulesRangeAsync(db, emp.Id, enrollment, modules.Take(modulesToComplete).ToList(), quizReader, now.AddDays(-3), modules.Count);
    }

    private static async Task SeedGroupCFlowAsync(
        AppDbContext db,
        Employee emp,
        PositionSpec posSpec,
        int[] gapDomains,
        IReadOnlyDictionary<string, PulseCourseRef> courses,
        Guid ownerUserId,
        DateTimeOffset now)
    {
        var domainNum = gapDomains[0];
        var req = posSpec.DomainLevels[domainNum];
        var courseCode = $"M{domainNum}-{(req >= 2 ? "I" : "F")}";
        var course = courses[courseCode];

        var assignment = new CourseAssignment
        {
            CourseId = course.CourseId,
            EmployeeId = emp.Id,
            AssignmentSource = Statuses.CourseAssignmentSource.SkillGap,
            SourceDepartmentId = emp.DepartmentId,
            AssignedByUserId = ownerUserId,
            AssignedAt = now.AddDays(-5),
            DueDate = DateOnly.FromDateTime(now.AddDays(21).UtcDateTime),
            Status = Statuses.CourseAssignment.Active,
        };
        db.CourseAssignments.Add(assignment);
        db.Enrollments.Add(new Enrollment
        {
            CourseAssignmentId = assignment.Id,
            EmployeeId = emp.Id,
            CourseId = course.CourseId,
            Status = Statuses.Enrollment.NotStarted,
            ProgressPercent = 0,
            DueDate = assignment.DueDate,
        });
        await db.SaveChangesAsync();
    }

    /// <summary>
    /// The states the defence script needs beyond the A/B/C/D groups; false = not one of them. A course of level 2+ is
    /// learned after the level 1 course of its domain (the learner page locks it otherwise), so the steps that need the
    /// Intermediate course finish the Basic one first.
    /// </summary>
    private static async Task<bool> SeedDemoStepFlowAsync(
        AppDbContext db,
        Employee emp,
        EmployeeTemplate tpl,
        IReadOnlyList<string> positionPath,
        IReadOnlyDictionary<string, PulseCourseRef> courses,
        IReadOnlyDictionary<Guid, List<PulseModuleInfo>> modulesByCourse,
        PulseQuizReader quizReader,
        Guid ownerUserId,
        DateTimeOffset now)
    {
        var domain = tpl.Domain ?? 1;
        switch (tpl.SubState)
        {
            case "SKIP_TEST":
                // Confirmation Final: khóa Cơ bản đã xong, khóa Trung cấp chưa bắt đầu → bài đầu vào được mở
                AddEnrollment(db, emp, courses[$"M{domain}-F"], Statuses.Enrollment.Completed, now.AddDays(-12));
                AddEnrollment(db, emp, courses[$"M{domain}-I"], Statuses.Enrollment.NotStarted, startedAt: null);
                await db.SaveChangesAsync();
                return true;

            case "READY_FINAL":
            {
                // Course Final: qua hết mô-đun khóa Trung cấp, chưa nộp bài cuối khóa
                AddEnrollment(db, emp, courses[$"M{domain}-F"], Statuses.Enrollment.Completed, now.AddDays(-14));
                var course = courses[$"M{domain}-I"];
                var enrollment = AddEnrollment(db, emp, course, Statuses.Enrollment.InProgress, startedAt: now.AddDays(-9));
                await db.SaveChangesAsync();
                await CompleteAllModulesAsync(db, emp.Id, enrollment, modulesByCourse.GetValueOrDefault(course.CourseId) ?? new List<PulseModuleInfo>(),
                    quizReader, now.AddDays(-1));
                return true;
            }

            case "M1F_LEARNING":
                // Đang học khóa Cơ bản M1-F, mô-đun 1 mở (bài có video ngôn ngữ ký hiệu)
                AddEnrollment(db, emp, courses["M1-F"], Statuses.Enrollment.InProgress, startedAt: now.AddDays(-2));
                await db.SaveChangesAsync();
                return true;

            case "POST_DONE":
            case "POST_LEARNING":
            {
                // Đánh giá sau học: học xong đủ khóa của vị trí (hoặc còn khóa cuối đang học), mỗi khóa cách nhau 4 ngày
                var learningLast = tpl.SubState == "POST_LEARNING" && positionPath.Count > 0;
                var finished = learningLast ? positionPath.Take(positionPath.Count - 1).ToList() : positionPath.ToList();
                for (var i = 0; i < finished.Count; i++)
                {
                    if (CourseByCode(courses, finished[i]) is { } course)
                    {
                        AddEnrollment(db, emp, course, Statuses.Enrollment.Completed, now.AddDays(-(5 + (finished.Count - 1 - i) * 4)));
                    }
                }
                if (learningLast && CourseByCode(courses, positionPath[^1]) is { } last)
                {
                    var enrollment = AddEnrollment(db, emp, last, Statuses.Enrollment.InProgress, startedAt: now.AddDays(-6));
                    enrollment.ProgressPercent = 40;
                }
                await db.SaveChangesAsync();
                return true;
            }

            default:
                return false;
        }
    }

    private static PulseCourseRef? CourseByCode(IReadOnlyDictionary<string, PulseCourseRef> courses, string code) =>
        courses.TryGetValue(code, out var course)
            ? course
            : courses.Values.FirstOrDefault(c => CourseCodes.Canonical(c.Code).Equals(CourseCodes.Canonical(code), StringComparison.OrdinalIgnoreCase));

    /// <summary>
    /// Adds an enrollment. <paramref name="startedAt"/> is the completion day for a COMPLETED one (started 9 days before),
    /// the start day otherwise.
    /// </summary>
    private static Enrollment AddEnrollment(AppDbContext db, Employee emp, PulseCourseRef course, string status, DateTimeOffset? startedAt)
    {
        var completed = status == Statuses.Enrollment.Completed;
        var enrollment = new Enrollment
        {
            EmployeeId = emp.Id,
            CourseId = course.CourseId,
            Status = status,
            ProgressPercent = completed ? 100 : 0,
            StartedAt = completed ? startedAt?.AddDays(-9) : startedAt,
            CompletedAt = completed ? startedAt : null,
        };
        db.Enrollments.Add(enrollment);
        return enrollment;
    }

    private static readonly (string Code, string Name, string OwnerEmail, string OwnerName, string Purpose)[] EmptyOrgs =
    {
        ("DEMO-FRESH", "Công ty Demo Mới Tinh", "owner.moi" + DemoEmailDomain, "Chủ DN Mới Tinh",
            "Đoạn 1 dự phòng: tổ chức đã đăng ký, chưa có nhân viên (dùng khi OTP không về), tải file Excel và mời"),
        ("DEMO-BACKUP", "Công ty Demo Dự phòng", "owner.backup" + DemoEmailDomain, "Chủ DN Dự phòng",
            "Đoạn 6: tổ chức để Admin tạm ngưng rồi khôi phục"),
    };

    private static DemoSeedAccountRecord EmptyOrgAccount(
        string code, string name, string ownerEmail, string ownerName, string purpose, string password) =>
        new(name, code, Roles.Owner, ownerName, "Ban Giám đốc", "Chủ doanh nghiệp", purpose, ownerEmail, password, ExportToCsv: true);

    /// <summary>A trial organization just registered: owner, framework, positions and courses; no employee, no survey.</summary>
    private static async Task<(bool Seeded, int UsersCreated)> SeedEmptyTrialOrgAsync(
        AppDbContext db,
        IPasswordHasher passwordHasher,
        string code,
        string name,
        string ownerEmail,
        string ownerName,
        string purpose,
        List<DemoSeedAccountRecord> accounts,
        CancellationToken cancellationToken)
    {
        if (await db.Organizations.AnyAsync(o => o.Code == code, cancellationToken))
        {
            accounts.Add(EmptyOrgAccount(code, name, ownerEmail, ownerName, purpose, KeptPassword));
            return (false, 0);
        }

        var now = DateTimeOffset.UtcNow;
        var org = new Organization { Code = code, Name = name, Status = Statuses.Organization.Active, SetupCompletedAt = now.AddDays(-1) };
        db.Organizations.Add(org);
        await db.SaveChangesAsync(cancellationToken);

        var (owner, created, password) = await EnsureOrgUserAsync(db, passwordHasher, org.Id, ownerEmail, ownerName, Roles.Owner);
        accounts.Add(EmptyOrgAccount(code, name, ownerEmail, ownerName, purpose, password));

        db.TrialWorkspaces.Add(new TrialWorkspace
        {
            OrganizationId = org.Id,
            OwnerUserId = owner.Id,
            Industry = "Dịch vụ văn phòng",
            Size = "20",
            Goal = "Khảo sát năng lực số ban đầu",
            StartedAt = now.AddDays(-1),
            EndsAt = now.AddDays(59),
            PolicyJson = "{}",
        });
        await db.SaveChangesAsync(cancellationToken);

        SkillGapSeeder.SeedFramework(db, org.Id);
        await db.SaveChangesAsync(cancellationToken);
        await SkillGapSeeder.EnsureOrganizationFrameworkAndCoursesAsync(db, org.Id, owner.Id);
        await PulseContentSeeder.SeedAsync(db, org.Id, owner.Id);
        return (true, created ? 1 : 0);
    }

    private static async Task CompleteCourseAndPassFinalAsync(
        AppDbContext db,
        Employee emp,
        PulseCourseRef course,
        IReadOnlyDictionary<Guid, List<PulseModuleInfo>> modulesByCourse,
        PulseQuizReader quizReader,
        PulseExamPaper examPaper,
        DecidePulseFinalUseCase decideFinal,
        Guid ownerUserId,
        DateTimeOffset completedAt,
        string riskProfile)
    {
        var modules = modulesByCourse.GetValueOrDefault(course.CourseId) ?? new List<PulseModuleInfo>();
        var assignment = new CourseAssignment
        {
            CourseId = course.CourseId,
            EmployeeId = emp.Id,
            AssignmentSource = Statuses.CourseAssignmentSource.SkillGap,
            SourceDepartmentId = emp.DepartmentId,
            AssignedByUserId = ownerUserId,
            AssignedAt = completedAt.AddDays(-10),
            DueDate = DateOnly.FromDateTime(completedAt.AddDays(14).UtcDateTime),
            Status = Statuses.CourseAssignment.Active,
        };
        db.CourseAssignments.Add(assignment);

        var enrollment = new Enrollment
        {
            CourseAssignmentId = assignment.Id,
            EmployeeId = emp.Id,
            CourseId = course.CourseId,
            Status = Statuses.Enrollment.InProgress,
            ProgressPercent = 0,
            StartedAt = completedAt.AddDays(-8),
            DueDate = assignment.DueDate,
        };
        db.Enrollments.Add(enrollment);
        await db.SaveChangesAsync();

        await CompleteAllModulesAsync(db, emp.Id, enrollment, modules, quizReader, completedAt.AddDays(-1));
        var submission = await SubmitCourseFinalAsync(
            db, emp, enrollment, course, modules, examPaper, attemptNo: 1, passChoice: true, riskProfile, completedAt.AddHours(-2));

        // Đi qua chính DecidePulseFinalUseCase để nâng EmployeeCompetencyProfile, cấp Certificate, tính lại Skill Gap & ghi AuditLog
        await decideFinal.ExecuteAsync(new DecidePulseFinalUseCaseInput
        {
            SubmissionId = submission.Id,
            Decision = Statuses.FinalSubmissionDecision.Passed,
            Reason = "Hoàn thành đầy đủ các học phần, trắc nghiệm đạt chuẩn và bài tự luận nêu rõ nguồn kiểm chứng.",
            CriterionEvaluations = new List<PulseCriterionEvaluationInput>
            {
                new() { Number = "01", Title = "Nguồn có thể truy vết", Status = "PASS", Note = "Nêu rõ báo cáo và chứng từ gốc." },
                new() { Number = "02", Title = "Hành động có thể kiểm tra", Status = "PASS", Note = "Có phép đối chiếu và bước thao tác kiểm tra lại được." },
                new() { Number = "03", Title = "Kết luận có căn cứ", Status = "PASS", Note = "Kết luận bám số liệu đã đối chiếu." },
            },
        });
    }

    private static Task CompleteAllModulesAsync(
        AppDbContext db,
        Guid employeeId,
        Enrollment enrollment,
        IReadOnlyList<PulseModuleInfo> modules,
        PulseQuizReader quizReader,
        DateTimeOffset when) =>
        CompleteModulesRangeAsync(db, employeeId, enrollment, modules, quizReader, when, modules.Count);

    private static async Task CompleteModulesRangeAsync(
        AppDbContext db,
        Guid employeeId,
        Enrollment enrollment,
        IReadOnlyList<PulseModuleInfo> modulesToComplete,
        PulseQuizReader quizReader,
        DateTimeOffset when,
        int totalModulesInCourse)
    {
        foreach (var module in modulesToComplete)
        {
            foreach (var slide in module.Slides)
            {
                db.LessonProgresses.Add(new LessonProgress
                {
                    EnrollmentId = enrollment.Id,
                    LessonId = slide.LessonId,
                    Status = Statuses.LessonProgress.Completed,
                    ProgressPercent = 100,
                    CompletedAt = when,
                    LastAccessedAt = when,
                });
            }

            if (module.QuizAssessmentId is { } quizId)
            {
                var pool = await quizReader.LoadQuestionsAsync(quizId);
                var drawn = PulseQuizReader.Draw(pool, employeeId, quizId, attemptNo: 1);
                if (drawn.Count > 0)
                {
                    var attempt = new AssessmentAttempt
                    {
                        AssessmentId = quizId,
                        EnrollmentId = enrollment.Id,
                        AttemptNo = 1,
                        Status = Statuses.AssessmentAttempt.Scored,
                        StartedAt = when.AddMinutes(-5),
                        SubmittedAt = when,
                        ScoredAt = when,
                        Score = 100m,
                        Passed = true,
                    };
                    db.AssessmentAttempts.Add(attempt);

                    foreach (var q in drawn)
                    {
                        var correctOpt = q.Options.First(o => o.IsCorrect);
                        db.AssessmentAnswers.Add(new AssessmentAnswer
                        {
                            AttemptId = attempt.Id,
                            QuestionId = q.QuestionId,
                            SelectedOptionId = correctOpt.OptionId,
                            IsCorrect = true,
                            PointsAwarded = 1,
                        });
                    }
                }
            }
        }

        var pct = totalModulesInCourse == 0 ? 0 : Math.Round(modulesToComplete.Count * 100m / totalModulesInCourse, 0, MidpointRounding.AwayFromZero);
        enrollment.ProgressPercent = pct;
        enrollment.Status = modulesToComplete.Count >= totalModulesInCourse
            ? Statuses.Enrollment.ReadyForAssessment
            : Statuses.Enrollment.InProgress;
        await db.SaveChangesAsync();
    }

    private static async Task<CourseFinalSubmission> SubmitCourseFinalAsync(
        AppDbContext db,
        Employee emp,
        Enrollment enrollment,
        PulseCourseRef course,
        IReadOnlyList<PulseModuleInfo> modules,
        PulseExamPaper examPaper,
        short attemptNo,
        bool passChoice,
        string riskProfile,
        DateTimeOffset submittedAt)
    {
        var durationMs = 14 * 60_000L;
        var session = new ProctoringSession
        {
            EmployeeId = emp.Id,
            CourseId = course.CourseId,
            Kind = Statuses.ProctoringKind.Final,
            Status = Statuses.ProctoringSession.Submitted,
            StartedAt = submittedAt.AddMilliseconds(-durationMs),
            EndedAt = submittedAt,
            DurationMs = durationMs,
        };
        db.ProctoringSessions.Add(session);

        // Không cần file video thật: tạo nhật ký sự kiện giám sát để màn hình chấm có điểm rủi ro LOW / MEDIUM / HIGH rõ ràng
        db.ProctoringEvents.Add(new ProctoringEvent { SessionId = session.Id, Kind = Statuses.ProctoringEvent.Started, OffsetMs = 0, OccurredAt = session.StartedAt });
        db.ProctoringEvents.Add(new ProctoringEvent { SessionId = session.Id, Kind = Statuses.ProctoringEvent.FaceCheckOn, OffsetMs = 1_500, OccurredAt = session.StartedAt.AddMilliseconds(1_500) });
        if (riskProfile == "MEDIUM")
        {
            db.ProctoringEvents.Add(new ProctoringEvent { SessionId = session.Id, Kind = Statuses.ProctoringEvent.TabHidden, OffsetMs = 120_000, DurationMs = 12_000, Detail = "Chuyển sang cửa sổ tài liệu tham khảo", OccurredAt = session.StartedAt.AddMinutes(2) });
            db.ProctoringEvents.Add(new ProctoringEvent { SessionId = session.Id, Kind = Statuses.ProctoringEvent.FaceMissing, OffsetMs = 360_000, DurationMs = 15_000, Detail = "Khuôn mặt rời khung hình camera", OccurredAt = session.StartedAt.AddMinutes(6) });
        }
        else if (riskProfile == "HIGH")
        {
            db.ProctoringEvents.Add(new ProctoringEvent { SessionId = session.Id, Kind = Statuses.ProctoringEvent.MultipleFaces, OffsetMs = 95_000, DurationMs = 18_000, Detail = "Phát hiện 2 khuôn mặt trước camera", OccurredAt = session.StartedAt.AddSeconds(95) });
            db.ProctoringEvents.Add(new ProctoringEvent { SessionId = session.Id, Kind = Statuses.ProctoringEvent.ShareStopped, OffsetMs = 240_000, DurationMs = 25_000, Detail = "Ngừng chia sẻ màn hình", OccurredAt = session.StartedAt.AddMinutes(4) });
            db.ProctoringEvents.Add(new ProctoringEvent { SessionId = session.Id, Kind = Statuses.ProctoringEvent.ShareResumed, OffsetMs = 265_000, OccurredAt = session.StartedAt.AddMilliseconds(265_000) });
            db.ProctoringEvents.Add(new ProctoringEvent { SessionId = session.Id, Kind = Statuses.ProctoringEvent.TabHidden, OffsetMs = 420_000, DurationMs = 22_000, Detail = "Rời tab thi", OccurredAt = session.StartedAt.AddMinutes(7) });
        }
        db.ProctoringEvents.Add(new ProctoringEvent { SessionId = session.Id, Kind = Statuses.ProctoringEvent.Submitted, OffsetMs = durationMs, OccurredAt = submittedAt });

        var paper = await examPaper.DrawAsync(modules, emp.Id, course.CourseId, PulseExamPaper.SlotOf(Statuses.ProctoringKind.Final, attemptNo));
        var targetCorrect = paper.Count == 0
            ? 0
            : passChoice
                ? Math.Max(PulseRules.ChoicePassMark(paper.Count), (int)Math.Ceiling(paper.Count * 0.85))
                : Math.Max(0, PulseRules.ChoicePassMark(paper.Count) - 3);

        var inputs = paper.Select((q, idx) =>
        {
            var opt = idx < targetCorrect ? q.Options.First(o => o.IsCorrect) : q.Options.First(o => !o.IsCorrect);
            return new PulseAnswerInput { QuestionId = q.QuestionId, OptionId = opt.OptionId };
        }).ToList();

        var grade = PulseExamPaper.Grade(paper, inputs);
        var essay = passChoice
            ? $"Nguồn: báo cáo tổng hợp và tệp chứng từ gốc của khóa {course.Code}. Tôi đã đối chiếu từng số liệu với hồ sơ nguồn, kiểm tra lại phép tính chênh lệch và phân quyền chia sẻ đúng quy định. Kết luận: dữ liệu khớp 100%, đề xuất lưu trữ bản đối soát theo quy chuẩn phòng ban và áp dụng cho kỳ tiếp theo."
            : "Tôi đã kiểm tra lại tài liệu công việc hằng ngày và ghi nhận một số bước xử lý theo thói quen của nhóm.";

        var submission = new CourseFinalSubmission
        {
            EnrollmentId = enrollment.Id,
            ProctoringSessionId = session.Id,
            AttemptNo = attemptNo,
            EvidenceText = essay,
            ChoiceScore = grade?.Score,
            ChoiceTotal = grade?.Total,
            SubmittedAt = submittedAt,
        };
        db.CourseFinalSubmissions.Add(submission);
        foreach (var ans in grade?.Answers ?? Array.Empty<ExamChoiceAnswer>())
        {
            ans.FinalSubmissionId = submission.Id;
            db.ExamChoiceAnswers.Add(ans);
        }

        enrollment.Status = Statuses.Enrollment.ReadyForAssessment;
        enrollment.ProgressPercent = 100;
        await db.SaveChangesAsync();
        return submission;
    }

    private static async Task<Dictionary<string, Department>> SeedDepartmentsAsync(AppDbContext db, Guid organizationId)
    {
        var result = new Dictionary<string, Department>();
        foreach (var spec in DepartmentSpecs)
        {
            var dept = new Department
            {
                OrganizationId = organizationId,
                Code = spec.Code,
                Name = spec.Name,
                Status = Statuses.MasterData.Active,
            };
            db.Departments.Add(dept);
            result[spec.Code] = dept;
        }
        await db.SaveChangesAsync();
        return result;
    }

    private static async Task<Dictionary<string, JobPosition>> SeedPositionsAndRequirementsAsync(
        AppDbContext db,
        Guid organizationId,
        Guid ownerUserId,
        IReadOnlyDictionary<string, Competency> competencies)
    {
        var family = new JobFamily { OrganizationId = organizationId, Code = "OFFICE", Name = "Khối văn phòng" };
        db.JobFamilies.Add(family);
        var now = DateTimeOffset.UtcNow;

        var result = new Dictionary<string, JobPosition>();
        foreach (var spec in PositionSpecs)
        {
            var position = new JobPosition
            {
                OrganizationId = organizationId,
                JobFamilyId = family.Id,
                Code = spec.Code,
                Name = spec.Name,
                Status = Statuses.MasterData.Active,
            };
            db.JobPositions.Add(position);

            var set = new PositionRequirementSet
            {
                JobPositionId = position.Id,
                VersionNo = 1,
                Status = Statuses.PositionRequirementSet.Active,
                EffectiveFrom = DateOnly.FromDateTime(now.UtcDateTime),
                CreatedByUserId = ownerUserId,
                ActivatedByUserId = ownerUserId,
                ActivatedAt = now,
            };

            var weights = SplitWeightsTo100(spec.CompetencyCodes.Length);
            for (var i = 0; i < spec.CompetencyCodes.Length; i++)
            {
                var compCode = spec.CompetencyCodes[i];
                var domainNum = int.Parse(compCode.Split('.')[0]);
                var reqLevel = spec.DomainLevels[domainNum];
                var isMandatory = reqLevel == 3 || CompetencyFrameworks.Tt02.CoreCompetencyCodes.Contains(compCode);

                set.Items.Add(new PositionRequirementItem
                {
                    RequirementSetId = set.Id,
                    CompetencyId = competencies[compCode].Id,
                    RequiredLevel = reqLevel,
                    WeightPercent = weights[i],
                    IsMandatory = isMandatory,
                    Note = "DEMO_POSITION_STANDARD",
                });
            }
            db.PositionRequirementSets.Add(set);
            result[spec.Code] = position;
        }

        await db.SaveChangesAsync();
        return result;
    }

    private static async Task SeedPurchasedCoursesAndCeilingsAsync(
        AppDbContext db,
        Guid organizationId,
        Guid ownerUserId,
        IReadOnlyDictionary<string, Department> departments)
    {
        var platformCourses = await db.PlatformCourses.AsNoTracking()
            .Where(c => c.PublishedAt != null)
            .ToListAsync();

        foreach (var code in PurchasedIntermediateCodes)
        {
            var pc = platformCourses
                .Where(c => CourseCodes.Canonical(c.Code).Equals(code, StringComparison.OrdinalIgnoreCase))
                .OrderByDescending(c => c.Code.Equals(code, StringComparison.OrdinalIgnoreCase))
                .ThenByDescending(c => c.VersionNo)
                .First();
            db.CourseOrders.Add(new CourseOrder
            {
                OrganizationId = organizationId,
                CourseId = pc.Id,
                Amount = pc.Price > 0 ? pc.Price : PlatformCatalog.DefaultPrice(2),
                Reason = $"Khởi tạo gói khóa học demo ({code})",
                CreatedByUserId = ownerUserId,
            });
        }

        await SeedCeilingsAsync(db, organizationId, ownerUserId, departments);
    }

    private static async Task SeedCeilingsAsync(
        AppDbContext db,
        Guid organizationId,
        Guid ownerUserId,
        IReadOnlyDictionary<string, Department> departments)
    {
        var categories = await db.CompetencyCategories.AsNoTracking()
            .Where(c => c.OrganizationId == organizationId)
            .OrderBy(c => c.SortOrder)
            .ToListAsync();

        // Trần cấp doanh nghiệp (DepartmentId = null): khớp với mục tiêu nâng cấp (D1=2, D2=2, D3=1, D4=2, D5=1, D6=1)
        var orgCeilings = new[] { 2, 2, 1, 2, 1, 1 };
        for (var i = 0; i < categories.Count && i < orgCeilings.Length; i++)
        {
            db.CapabilityCeilings.Add(new CapabilityCeiling
            {
                OrganizationId = organizationId,
                DepartmentId = null,
                CompetencyCategoryId = categories[i].Id,
                CeilingLevel = (short)orgCeilings[i],
                UpdatedByUserId = ownerUserId,
            });
        }

        // Trần năng lực theo 3 phòng ban do Owner đặt
        foreach (var spec in DepartmentSpecs)
        {
            var dept = departments[spec.Code];
            for (var i = 0; i < categories.Count && i < spec.DomainCeilings.Length; i++)
            {
                db.CapabilityCeilings.Add(new CapabilityCeiling
                {
                    OrganizationId = organizationId,
                    DepartmentId = dept.Id,
                    CompetencyCategoryId = categories[i].Id,
                    CeilingLevel = (short)spec.DomainCeilings[i],
                    UpdatedByUserId = ownerUserId,
                });
            }
        }

        await db.SaveChangesAsync();
    }

    private static async Task<(bool Seeded, int UsersCreated, int EmployeesCreated)> SeedTrialProspectCaseStudyAsync(
        AppDbContext db,
        IPasswordHasher passwordHasher,
        List<DemoSeedAccountRecord> accounts,
        CancellationToken cancellationToken)
    {
        var existingOrg = await db.Organizations.AsNoTracking()
            .FirstOrDefaultAsync(o => o.Code == TrialProspectOrgCode, cancellationToken);
        if (existingOrg != null)
        {
            await CollectExistingTrialProspectForCsvAsync(db, existingOrg, accounts, cancellationToken);
            return (false, 0, 0);
        }

        var now = DateTimeOffset.UtcNow;
        var usersCreated = 0;
        var employeesCreated = 0;

        var org = new Organization
        {
            Code = TrialProspectOrgCode,
            Name = TrialProspectOrgName,
            Status = Statuses.Organization.Active,
            SetupCompletedAt = now.AddDays(-10),
        };
        db.Organizations.Add(org);
        await db.SaveChangesAsync(cancellationToken);

        var (owner, ownerCreated, ownerPwd) = await EnsureOrgUserAsync(
            db, passwordHasher, org.Id, TrialProspectOwnerEmail, FictionalName(99, 100), Roles.Owner);
        if (ownerCreated) usersCreated++;
        accounts.Add(new DemoSeedAccountRecord(
            TrialProspectOrgName, TrialProspectOrgCode, Roles.Owner, owner.DisplayName,
            "Ban Giám đốc", "Chủ doanh nghiệp", TrialProspectOwnerPurpose, owner.Email, ownerPwd, ExportToCsv: true));

        // Tổ chức đang DÙNG THỬ: ConvertedAt = null, EndsAt ở tương lai, KHÔNG tạo CourseOrders và KHÔNG tạo Subscription trả phí.
        // Đã có kết quả khảo sát được công bố (ReportPublishedAt != null) để Owner xem ngay báo cáo trên /enterprise/trial.
        db.TrialWorkspaces.Add(new TrialWorkspace
        {
            OrganizationId = org.Id,
            OwnerUserId = owner.Id,
            MentorUserId = null,
            MentorAssignedAt = null,
            RequestedAt = now.AddDays(-10),
            TestDeadline = now.AddDays(-2),
            ReportPublishedAt = now.AddDays(-1),
            Industry = "Dịch vụ văn phòng",
            Size = "50",
            Goal = "Khảo sát năng lực số ban đầu trước khi lựa chọn mua khóa học",
            StartedAt = now.AddDays(-12),
            EndsAt = now.AddDays(48),
            PolicyJson = "{}",
        });
        await db.SaveChangesAsync(cancellationToken);

        var competencies = SkillGapSeeder.SeedFramework(db, org.Id);
        await db.SaveChangesAsync(cancellationToken);

        var departments = await SeedDepartmentsAsync(db, org.Id);
        var positions = await SeedPositionsAndRequirementsAsync(db, org.Id, owner.Id, competencies);
        await SkillGapSeeder.EnsureOrganizationFrameworkAndCoursesAsync(db, org.Id, owner.Id);
        await PulseContentSeeder.SeedAsync(db, org.Id, owner.Id);
        await SeedCeilingsAsync(db, org.Id, owner.Id, departments);

        var catalog = new PulseCatalogReader(db);
        var modulesReader = new PulseModuleReader(db);
        var trialPaper = new TrialAssessmentPaper(db, catalog, modulesReader);
        var skillGapRunService = new SkillGapRunService(db, new SkillGapSettingsProvider(db, NullLogger<SkillGapSettingsProvider>.Instance));
        var domains = await trialPaper.LoadDomainsAsync(org.Id);

        var trialRoster = new (int Index, string DepartmentCode, string PositionCode, int[] GapDomains)[]
        {
            (1,  "ACC",      "ACCOUNTANT", new[] { 1, 2 }),
            (2,  "ACC",      "ACCOUNTANT", new[] { 4 }),
            (3,  "ACC",      "CEO",        new[] { 1, 4 }),
            (4,  "ACC",      "ACCOUNTANT", Array.Empty<int>()),
            (5,  "SALE",     "SALES_CRM",  new[] { 2, 4 }),
            (6,  "MKT",      "MARKETING",  new[] { 1 }),
            (7,  "SALE",     "SALES_CRM",  new[] { 2 }),
            (8,  "MKT",      "MARKETING",  Array.Empty<int>()),
            (9,  "HR_ADMIN", "HR",         new[] { 2, 4 }),
            (10, "HR_ADMIN", "HR",         new[] { 4 }),
            (11, "HR_ADMIN", "HR",         new[] { 2 }),
            (12, "HR_ADMIN", "HR",         Array.Empty<int>()),
        };

        foreach (var member in trialRoster)
        {
            var dept = departments[member.DepartmentCode];
            var pos = positions[member.PositionCode];
            var posSpec = PositionSpecs.Single(p => p.Code == member.PositionCode);
            var email = $"emp{member.Index:00}.trial{DemoEmailDomain}";
            var fullName = FictionalName(99, member.Index);

            var (empUser, empCreated, empPwd) = await EnsureOrgUserAsync(
                db, passwordHasher, org.Id, email, fullName, Roles.Employee);
            if (empCreated) usersCreated++;
            accounts.Add(new DemoSeedAccountRecord(
                TrialProspectOrgName, TrialProspectOrgCode, Roles.Employee, fullName, dept.Name, pos.Name,
                TrialProspectEmployeePurpose, email, empPwd, ExportToCsv: true));

            var emp = new Employee
            {
                OrganizationId = org.Id,
                DepartmentId = dept.Id,
                JobPositionId = pos.Id,
                UserId = empUser.Id,
                EmployeeCode = $"TRIAL-{member.Index:00}",
                FullName = fullName,
                WorkEmail = email,
                Status = Statuses.Employee.Active,
            };
            db.Employees.Add(emp);
            await db.SaveChangesAsync(cancellationToken);
            employeesCreated++;

            var isMet = member.GapDomains.Length == 0;
            await SeedBaselineSurvey90Async(
                db, trialPaper, org.Id, emp, domains, posSpec.DomainLevels, isMet, member.GapDomains,
                submittedAt: now.AddDays(-5));
            await SeedBaselineEvidencesFromTargetsAsync(
                db, emp, owner.Id, competencies, posSpec, member.GapDomains, assessedAt: now.AddDays(-5));
            await skillGapRunService.StageRunsAsync(new[] { emp }, org.Id, Statuses.SkillGapGeneratedBy.UserRequest);
            await db.SaveChangesAsync(cancellationToken);
            db.ChangeTracker.Clear();
        }

        return (true, usersCreated, employeesCreated);
    }

    private const string TrialProspectOwnerPurpose = "Đoạn 1: dùng thử, 12 nhân viên đã làm khảo sát, xem kết quả và Khung năng lực số";
    private const string TrialProspectEmployeePurpose = "Đoạn 1: nhân viên đã làm khảo sát (dùng thử), xem kết quả của mình";

    private static async Task CollectExistingTrialProspectForCsvAsync(
        AppDbContext db,
        Organization org,
        List<DemoSeedAccountRecord> accounts,
        CancellationToken cancellationToken)
    {
        var owner = await (
            from u in db.Users.AsNoTracking()
            join ur in db.UserRoles.AsNoTracking() on u.Id equals ur.UserId
            join r in db.Roles.AsNoTracking() on ur.RoleId equals r.Id
            where u.OrganizationId == org.Id && r.Code == Roles.Owner
            orderby u.CreatedAt
            select u
        ).FirstOrDefaultAsync(cancellationToken);

        if (owner != null)
        {
            accounts.Add(new DemoSeedAccountRecord(
                TrialProspectOrgName, org.Code, Roles.Owner, owner.DisplayName,
                "Ban Giám đốc", "Chủ doanh nghiệp", TrialProspectOwnerPurpose, owner.Email,
                KeptPassword, ExportToCsv: true));
        }

        var members = await (
            from employee in db.Employees.AsNoTracking()
            join user in db.Users.AsNoTracking() on employee.UserId equals user.Id
            join department in db.Departments.AsNoTracking() on employee.DepartmentId equals department.Id
            join position in db.JobPositions.AsNoTracking() on employee.JobPositionId equals position.Id
            where employee.OrganizationId == org.Id
            orderby user.Email
            select new { user.DisplayName, user.Email, Department = department.Name, Position = position.Name }
        ).ToListAsync(cancellationToken);
        accounts.AddRange(members.Select(m => new DemoSeedAccountRecord(
            TrialProspectOrgName, org.Code, Roles.Employee, m.DisplayName, m.Department, m.Position,
            TrialProspectEmployeePurpose, m.Email, KeptPassword, ExportToCsv: true)));
    }

    private static async Task<(User User, bool Created, string Password)> EnsurePlatformUserAsync(
        AppDbContext db, IPasswordHasher hasher, string email, string displayName, string roleCode) =>
        await EnsureOrgUserAsync(db, hasher, organizationId: null, email, displayName, roleCode);

    private static async Task<(User User, bool Created, string Password)> EnsureOrgUserAsync(
        AppDbContext db, IPasswordHasher hasher, Guid? organizationId, string email, string displayName, string roleCode)
    {
        var normalized = email.Trim().ToLowerInvariant();
        var existing = await db.Users
            .Include(u => u.UserRoles)
            .FirstOrDefaultAsync(u => u.Email == normalized);
        if (existing != null)
        {
            if (existing.LastLoginAt == null)
            {
                existing.LastLoginAt = DateTimeOffset.UtcNow.AddDays(-2);
                await db.SaveChangesAsync();
            }
            return (existing, false, KeptPassword);
        }

        var now = DateTimeOffset.UtcNow;
        var password = _sharedPassword ?? GenerateStrongPassword();
        var user = new User
        {
            OrganizationId = organizationId,
            Email = normalized,
            DisplayName = displayName,
            PasswordHash = hasher.Hash(password),
            EmailVerifiedAt = now,
            LastLoginAt = now.AddDays(-2),
            Status = Statuses.User.Active,
        };
        db.Users.Add(user);

        var roleCodes = roleCode == Roles.Manager ? new[] { Roles.Manager, Roles.Employee } : new[] { roleCode };
        var roles = await db.Roles.Where(r => roleCodes.Contains(r.Code)).ToListAsync();
        foreach (var role in roles)
        {
            user.UserRoles.Add(new UserRole { RoleId = role.Id, AssignedAt = now });
        }

        await db.SaveChangesAsync();
        return (user, true, password);
    }

    /// <summary>
    /// Every account of a case-study organization that already exists, as the first run exports it: the file is written
    /// again, and an account missing from it is one nobody can sign in with.
    /// </summary>
    private static async Task CollectExistingAccountsForCsvAsync(
        AppDbContext db,
        Organization org,
        string orgName,
        bool isMainOrg,
        List<DemoSeedAccountRecord> accounts,
        CancellationToken cancellationToken)
    {
        var users = await db.Users.AsNoTracking()
            .Where(u => u.OrganizationId == org.Id)
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .ToListAsync(cancellationToken);
        var employees = await db.Employees.AsNoTracking()
            .Where(e => e.OrganizationId == org.Id && e.UserId != null)
            .ToDictionaryAsync(e => e.UserId!.Value, cancellationToken);
        var departments = await db.Departments.AsNoTracking()
            .Where(d => d.OrganizationId == org.Id)
            .ToDictionaryAsync(d => d.Id, cancellationToken);
        var positions = await db.JobPositions.AsNoTracking()
            .Where(p => p.OrganizationId == org.Id)
            .ToDictionaryAsync(p => p.Id, cancellationToken);

        var rows = users
            .Select(user =>
            {
                var roles = user.UserRoles.Select(ur => ur.Role.Code).ToList();
                var role = ExportedRoles.FirstOrDefault(roles.Contains) ?? Roles.Employee;
                return (User: user, Role: role, Employee: employees.GetValueOrDefault(user.Id));
            })
            .OrderBy(row => Array.IndexOf(ExportedRoles, row.Role))
            .ThenBy(row => row.User.Email, StringComparer.Ordinal);
        foreach (var (user, role, employee) in rows)
        {
            var template = role == Roles.Employee && employee != null
                ? EmployeeTemplates.FirstOrDefault(t => employee.EmployeeCode == EmployeeCodeOf(t))
                : null;
            accounts.Add(CaseStudyAccount(orgName, org.Code, isMainOrg, role, user, KeptPassword,
                employee == null ? null : departments.GetValueOrDefault(employee.DepartmentId),
                employee?.JobPositionId is { } positionId ? positions.GetValueOrDefault(positionId) : null,
                template));
        }
    }

    /// <summary>The roles of a case-study organization, in the order the account file lists them.</summary>
    private static readonly string[] ExportedRoles = { Roles.Owner, Roles.Research, Roles.Manager, Roles.Employee };

    private static string EmployeeCodeOf(EmployeeTemplate template) => $"EMP-{template.Index:000}";

    /// <summary>One line of the account file for a case-study organization: where the person sits and what the demo uses the account for.</summary>
    private static DemoSeedAccountRecord CaseStudyAccount(
        string orgName, string orgCode, bool isMainOrg, string role, User user, string password,
        Department? department = null, JobPosition? position = null, EmployeeTemplate? template = null)
    {
        var (departmentName, positionName, purpose) = role switch
        {
            Roles.Owner => ("Ban Giám đốc", "Chủ doanh nghiệp",
                "Đoạn 2, 4, 5, 6: khoảng trống, mua khóa, bật R&D, mở đợt Đánh giá sau học, báo cáo, chatbot"),
            Roles.Research => ("Khối Nghiên cứu & Đào tạo", "Chuyên viên R&D",
                "Đoạn 2: duyệt và sửa khóa vừa mua, AI gợi ý (R&D đang tắt, Owner bật trước)"),
            Roles.Manager => (department?.Name ?? "—", position?.Name ?? "—", department?.Code switch
            {
                "SALE" => "Đoạn 5: trưởng phòng Sale soạn bài, giao bài, chấm và công bố; Đoạn 6: dashboard phòng",
                "MKT" => "Đoạn 5: trưởng phòng Marketing nhận nhiệm vụ đánh giá",
                _ => "Trưởng phòng: dashboard phòng, nhiệm vụ đánh giá (bộ phận chưa ai đủ điều kiện)",
            }),
            _ => (department?.Name ?? "—", position?.Name ?? "—", template?.Purpose ?? "Tài khoản thêm sau khi tạo dữ liệu demo"),
        };
        return new DemoSeedAccountRecord(orgName, orgCode, role, user.DisplayName, departmentName, positionName,
            (isMainOrg ? string.Empty : "Tập (bản sao DEMO-MAIN): ") + purpose, user.Email, password, ExportToCsv: true);
    }

    private static decimal[] SplitWeightsTo100(int count)
    {
        var cents = 10_000 / count;
        var weights = Enumerable.Repeat(cents / 100m, count).ToArray();
        weights[^1] += (10_000 - cents * count) / 100m;
        return weights;
    }

    private static string FictionalName(int orgIndex, int personIndex)
    {
        var seed = orgIndex * 43 + personIndex * 17;
        var last = LastNames[(seed + orgIndex) % LastNames.Length];
        var mid = MiddleNames[(seed * 3 + personIndex) % MiddleNames.Length];
        var first = FirstNames[(seed * 5 + orgIndex * 7 + personIndex) % FirstNames.Length];
        return $"{last} {mid} {first}";
    }

    public static string GenerateStrongPassword()
    {
        // Dạng dễ đọc DemoXXX-xxxx-xxxx: không dùng l, I, 1, O, 0 và không dùng ký tự đặc biệt ngoài dấu gạch '-'.
        const string upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
        const string lower = "abcdefghijkmnopqrstuvwxyz";
        const string digits = "23456789";
        const string upperDigits = upper + digits;
        const string lowerDigits = lower + digits;

        var xxx = new[]
        {
            upper[RandomNumberGenerator.GetInt32(upper.Length)],
            digits[RandomNumberGenerator.GetInt32(digits.Length)],
            upperDigits[RandomNumberGenerator.GetInt32(upperDigits.Length)],
        };
        var part1 = new[]
        {
            lower[RandomNumberGenerator.GetInt32(lower.Length)],
            digits[RandomNumberGenerator.GetInt32(digits.Length)],
            lowerDigits[RandomNumberGenerator.GetInt32(lowerDigits.Length)],
            lowerDigits[RandomNumberGenerator.GetInt32(lowerDigits.Length)],
        };
        var part2 = new[]
        {
            lower[RandomNumberGenerator.GetInt32(lower.Length)],
            lowerDigits[RandomNumberGenerator.GetInt32(lowerDigits.Length)],
            digits[RandomNumberGenerator.GetInt32(digits.Length)],
            lowerDigits[RandomNumberGenerator.GetInt32(lowerDigits.Length)],
        };

        return $"Demo{new string(xxx)}-{new string(part1)}-{new string(part2)}";
    }

    private static void WriteCsv(string path, IReadOnlyList<DemoSeedAccountRecord> rows)
    {
        var fullPath = Path.GetFullPath(path);
        var dir = Path.GetDirectoryName(fullPath);
        if (!string.IsNullOrWhiteSpace(dir)) Directory.CreateDirectory(dir);

        static string Escape(string value) =>
            value.Contains(',') || value.Contains('"') || value.Contains('\n')
                ? $"\"{value.Replace("\"", "\"\"")}\""
                : value;

        var sb = new StringBuilder();
        sb.AppendLine("Tổ chức,Vai trò,Họ tên,Phòng ban,Vị trí,Mục đích,Email đăng nhập,Mật khẩu");
        foreach (var r in rows)
        {
            sb.AppendLine(string.Join(",",
                Escape(r.OrganizationName),
                Escape(r.Role),
                Escape(r.FullName),
                Escape(r.DepartmentName),
                Escape(r.PositionName),
                Escape(r.StatusGroup),
                Escape(r.Email),
                Escape(r.Password)));
        }
        File.WriteAllText(fullPath, sb.ToString(), new UTF8Encoding(encoderShouldEmitUTF8Identifier: true));
    }

    private sealed class DemoMentorCurrentUser(Guid mentorUserId) : ICurrentUser
    {
        public Guid? UserId => mentorUserId;
        public Guid? EmployeeId => null;
        public Guid? OrganizationId => null;
        public Guid? DepartmentId => null;
        public bool IsAuthenticated => true;
        public bool IsAdmin => false;
        public bool IsDepartmentManager => false;
        public List<string> Roles { get; } = new() { DigiTalent.Domain.Constants.Authorization.Roles.Mentor };
        public string? IpAddress => "127.0.0.1";
        public bool IsInRole(string roleCode) => Roles.Contains(roleCode, StringComparer.OrdinalIgnoreCase);
        public Guid GetRequiredOrganizationId() => throw new InvalidOperationException("Mentor has no organization.");
        public Guid GetRequiredDepartmentId() => throw new InvalidOperationException("Mentor has no department.");
    }
}
