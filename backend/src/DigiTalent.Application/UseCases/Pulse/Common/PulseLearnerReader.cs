using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Competency.Ceilings;
using DigiTalent.Application.UseCases.Me;
using DigiTalent.Application.UseCases.TrialProgram;
using DigiTalent.Application.UseCases.JobArchitecture.JobPositions;
using DigiTalent.Application.UseCases.Competency.Common;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Pulse;

/// <summary>Một năng lực thành phần mà vị trí yêu cầu (bộ yêu cầu ACTIVE), mã theo Khung TT02 ("1.1").</summary>
public sealed record PulseCompetencyRequirement(string Code, string Name, int RequiredLevel, bool Core);

/// <summary>Một lĩnh vực năng lực (competency_categories có khóa PUBLISHED) với các mốc của nhân viên.</summary>
public sealed class PulseDomainState
{
    public Guid CategoryId { get; init; }
    public int Number { get; init; }
    public string Code { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    /// <summary>Mục tiêu vị trí (0 = vị trí không yêu cầu lĩnh vực).</summary>
    public int Target { get; init; }
    /// <summary>Mức cần đạt hiệu lực của vị trí (mức chủ doanh nghiệp đặt, chưa đặt thì chuẩn vị trí), 0..3.</summary>
    public int Ceiling { get; init; } = PulseRules.MaxLevel;
    /// <summary>Mức chủ doanh nghiệp đặt cho vị trí của nhân viên ở Khung năng lực số; null = chưa đặt, theo chuẩn vị trí.</summary>
    public int? OwnerLevel { get; init; }
    /// <summary>Mức tối thiểu đến từ mức chủ doanh nghiệp đặt cho vị trí (không phải đề xuất của hệ thống).</summary>
    public bool RequiredByPosition => Target > 0 && OwnerLevel.HasValue;
    /// <summary>
    /// Mức tối thiểu doanh nghiệp yêu cầu = đỉnh phần bắt buộc của lộ trình: mức vị trí đã đặt, chưa đặt thì chuẩn vị trí;
    /// 0 = không yêu cầu. Khóa doanh nghiệp đã có ở cấp cao hơn là học vượt.
    /// </summary>
    public int PathTop => Target == 0 ? 0 : OwnerLevel ?? Target;
    /// <summary>Mức đã xác nhận = max(cấp khóa được công nhận, minh chứng thực tế được duyệt).</summary>
    public int Verified { get; init; }
    public string Source { get; init; } = PulseLevelSource.None;
    public string Status { get; init; } = PulseDomainStatus.Pending;
    public int Gap => Status == PulseDomainStatus.Gap ? PathTop - Verified : 0;
    public IReadOnlyList<PulseCompetencyRequirement> Competencies { get; init; } = Array.Empty<PulseCompetencyRequirement>();
}

public sealed class PulseCourseRef
{
    public Guid CourseId { get; init; }
    public string Code { get; init; } = string.Empty;
    public string Title { get; init; } = string.Empty;
    public string? Description { get; init; }
    public string? Purpose { get; init; }
    public int? EstimatedMinutes { get; init; }
    public int VersionNo { get; init; }
    public Guid CategoryId { get; init; }
    public int Tier { get; init; }
}

/// <summary>Trạng thái một khóa (lĩnh vực × cấp) đối với nhân viên.</summary>
public sealed class PulseCourseState
{
    public PulseCourseRef Course { get; init; } = null!;
    public PulseDomainState Domain { get; init; } = null!;
    /// <summary>PATH | OPTIONAL | ABOVE_CEILING | OUTSIDE_PATH — xem <see cref="PulseCourseZone"/>.</summary>
    public string Zone { get; init; } = PulseCourseZone.Path;
    public bool InPath => Zone == PulseCourseZone.Path;
    public string Access { get; init; } = PulseCourseAccess.FreeFull;
    public Enrollment? Enrollment { get; init; }
    /// <summary>
    /// The course got new content while this employee was learning the old one with a grace period: the day they move to
    /// the new content unless they finish first (<see cref="Learning.CourseUpdates.CourseRelearn"/>).
    /// </summary>
    public DateTimeOffset? ContentSwitchAt { get; init; }
    /// <summary>A minor change: on <see cref="ContentSwitchAt"/> the employee goes on with the new content and keeps the progress.</summary>
    public bool ContentSwitchKeepsProgress { get; init; }
    /// <summary>A course just bought that waits for the company's review (R&amp;D, else the owner): when it was bought (null = not waiting).</summary>
    public DateTimeOffset? ReviewPendingSince { get; init; }
    public bool Approved { get; init; }
    /// <summary>PRE_ASSESSMENT | FINAL | LEGACY khi đã được công nhận.</summary>
    public string? ApprovedVia { get; init; }
    public bool PrereqApproved { get; init; }
    public CoursePreAssessment? PreAssessment { get; init; }
    public string PreStatus { get; init; } = PulsePreStatus.Locked;
    public string? BlockReason { get; init; }
    public bool CanWork => BlockReason == null;
    public string SlotStatus { get; init; } = PulseSlotStatus.AfterPriorLevel;
    public string FinalStatus { get; init; } = PulseFinalStatus.NotStarted;
    public IReadOnlyList<CourseFinalSubmission> Submissions { get; init; } = Array.Empty<CourseFinalSubmission>();
    public IReadOnlyList<PulseModuleInfo> Modules { get; init; } = Array.Empty<PulseModuleInfo>();
    public IReadOnlyDictionary<Guid, PulseModuleProgress>? Progress { get; init; }
    public int ModulesPassed => PulseModuleReader.CountPassed(Modules, Progress);
    public bool AllModulesPassed => Modules.Count > 0 && ModulesPassed == Modules.Count;
    public int ProgressPercent => PulseRules.ProgressPercent(Modules, Progress);
    /// <summary>
    /// Bài đánh giá trước khi học cũ (trắc nghiệm + tự luận, có giám sát, người chấm) không còn mở: bài đầu vào nay là bài
    /// kiểm tra trắc nghiệm tự chấm (<see cref="PulseSkipTest"/>). Giữ thuộc tính để API cũ trả lời "chưa mở".
    /// </summary>
    public bool CanStartPreAssessment => false;
    /// <summary>Có thể bắt đầu bài cuối khóa (có giám sát) ngay bây giờ.</summary>
    public bool CanStartFinal => CanWork && Enrollment != null && PulseRules.CanSubmitFinal(FinalStatus);
}

/// <summary>Người đánh giá quá trình học của nhân viên: quản lý phòng ban, hoặc chủ doanh nghiệp khi nhân viên là quản lý.</summary>
public sealed record PulseReviewerInfo(string Name, string Role);

/// <summary>Trạng thái bài đánh giá phân loại năng lực đầu vào của nhân viên.</summary>
public sealed record PulsePlacementTestInfo(
    bool HasTaken,
    Guid? AssessmentId,
    DateTimeOffset? SubmittedAt,
    int PassedDomains,
    int TotalDomains,
    int? ChoiceScore,
    int? ChoiceTotal);

/// <summary>Toàn bộ trạng thái học của một nhân viên — nguồn dữ liệu cho Hôm nay, Lộ trình, Thực hành và Hồ sơ.</summary>
public sealed class PulseLearnerSnapshot
{
    public Employee Employee { get; init; } = null!;
    public string? DepartmentName { get; init; }
    public string? PositionName { get; init; }
    public string? OrganizationName { get; init; }
    public bool HasPosition { get; init; }
    public bool AwaitingFramework { get; init; }
    public PulseReviewerInfo? Reviewer { get; init; }
    public PulsePlacementTestInfo? PlacementTest { get; init; }
    public IReadOnlyList<PulseDomainState> Domains { get; init; } = Array.Empty<PulseDomainState>();
    public IReadOnlyList<PulseCourseState> Courses { get; init; } = Array.Empty<PulseCourseState>();

    public bool HasTargets => Domains.Any(d => d.PathTop > 0);

    public PulseCourseState? FindCourse(Guid courseId) => Courses.FirstOrDefault(c => c.Course.CourseId == courseId);

    public PulseCourseState? Slot(Guid categoryId, int tier) =>
        Courses.FirstOrDefault(c => c.Course.CategoryId == categoryId && c.Course.Tier == tier);

    /// <summary>
    /// Việc nên làm tiếp, theo thứ tự: nộp bài cuối của khóa đã học xong, học tiếp khóa đang dở (bắt đầu sớm nhất trước),
    /// làm bài kiểm tra đầu vào, rồi bắt đầu học khóa chưa đạt. Khóa bắt buộc trước; chỉ khi phần bắt buộc không còn việc
    /// thì mới gợi ý khóa học vượt (doanh nghiệp đã có khóa, cao hơn mức yêu cầu).
    /// </summary>
    public IReadOnlyList<PulseCourseState> NextSteps(int count = 3)
    {
        var required = Steps(Courses.Where(c => c.InPath)).Take(count).ToList();
        return required.Count > 0
            ? required
            : Steps(Courses.Where(c => c.Zone == PulseCourseZone.Optional)).Take(count).ToList();
    }

    private static IEnumerable<PulseCourseState> Steps(IEnumerable<PulseCourseState> courses)
    {
        static DateTimeOffset Started(PulseCourseState c) => c.Enrollment?.StartedAt ?? c.Enrollment?.CreatedAt ?? DateTimeOffset.MaxValue;
        var list = courses.ToList();
        return list.Where(c => c.SlotStatus == PulseSlotStatus.FinalReady).OrderBy(Started)
            .Concat(list.Where(c => c.SlotStatus == PulseSlotStatus.InProgress).OrderBy(Started))
            .Concat(list.Where(c => c.SlotStatus == PulseSlotStatus.PreAssessment).OrderBy(c => c.Domain.Number).ThenBy(c => c.Course.Tier))
            .Concat(list.Where(c => c.SlotStatus == PulseSlotStatus.ToLearn).OrderBy(c => c.Domain.Number).ThenBy(c => c.Course.Tier));
    }

    public PulseCourseState? NextCourse() => NextSteps(1).FirstOrDefault();
}

/// <summary>
/// Dựng <see cref="PulseLearnerSnapshot"/> cho nhân viên đang đăng nhập:
///   - Lĩnh vực = competency_categories của tổ chức có khóa PUBLISHED; mỗi (lĩnh vực, cấp) một khóa (PulseCatalogReader).
///   - Mục tiêu vị trí = mức yêu cầu lớn nhất trong lĩnh vực của bộ yêu cầu ACTIVE. Mức tối thiểu doanh nghiệp yêu cầu = mức
///     chủ doanh nghiệp đặt cho phòng ban (CapabilityCeilingReader), chưa đặt thì mục tiêu vị trí; phần bắt buộc của lộ trình
///     = Cơ bản → mức đó. Mọi khóa doanh nghiệp đã có (Cơ bản miễn phí, khóa đã mua) ở cấp cao hơn là học vượt, mở để học.
///   - Khóa được công nhận = lượt học COMPLETED của bất kỳ phiên bản nào của mã khóa (bài cuối khóa được duyệt, bài đánh
///     giá trước khi học đạt, hoặc luồng học trước).
///   - Bài đánh giá trước khi học bắt buộc trước khi học một khóa chưa bắt đầu (một bài cho mỗi mã khóa).
/// </summary>
public class PulseLearnerReader
{
    private readonly IApplicationDbContext _context;
    private readonly MyEmployeeContext _me;
    private readonly PulseModuleReader _modules;
    private readonly PulseCatalogReader _catalog;
    private readonly CapabilityCeilingReader _ceilings;
    private readonly TimeProvider _clock;

    public PulseLearnerReader(
        IApplicationDbContext context,
        MyEmployeeContext me,
        PulseModuleReader modules,
        PulseCatalogReader catalog,
        CapabilityCeilingReader ceilings,
        TimeProvider clock)
    {
        _context = context;
        _me = me;
        _modules = modules;
        _catalog = catalog;
        _ceilings = ceilings;
        _clock = clock;
    }

    public Task<Employee> GetEmployeeAsync() => _me.GetAsync();

    public DateTimeOffset Now => _clock.GetUtcNow();

    public async Task<PulseLearnerSnapshot> LoadAsync(bool includeContent = false)
    {
        var employee = await _me.GetAsync();
        return await LoadForAsync(employee, includeContent);
    }

    public async Task<PulseLearnerSnapshot> LoadForAsync(Employee employee, bool includeContent = false)
    {
        var organizationId = employee.OrganizationId;
        var placement = await EffectiveJobPositions.Resolve(_context, _context.Employees.AsNoTracking().Where(e => e.Id == employee.Id))
            .Select(row => row.PositionId).FirstOrDefaultAsync();
        var names = await (
                from e in _context.Employees.AsNoTracking()
                join d in _context.Departments.AsNoTracking() on e.DepartmentId equals d.Id
                join o in _context.Organizations.AsNoTracking() on e.OrganizationId equals o.Id
                where e.Id == employee.Id
                select new
                {
                    DepartmentName = d.Name,
                    OrganizationName = o.Name,
                    PositionName = _context.JobPositions.Where(p => p.Id == placement).Select(p => p.Name).FirstOrDefault(),
                })
            .FirstOrDefaultAsync();

        var trialAccess = new TrialLearningAccess(_context);
        var learningMode = await trialAccess.GetModeAsync(employee);
        var awaitingFramework = learningMode == TrialLearningMode.PublicBasics;
        var courses = learningMode switch
        {
            TrialLearningMode.AwaitingResult => new List<PulseCourseRef>(),
            TrialLearningMode.PublicBasics => await _catalog.LoadAsync(organizationId, await trialAccess.LoadPublicBasicCodesAsync()),
            _ => await _catalog.LoadAsync(organizationId),
        };
        var categoryIds = courses.Select(c => c.CategoryId).Distinct().ToList();
        var categories = await _context.CompetencyCategories
            .AsNoTracking()
            .Where(c => categoryIds.Contains(c.Id))
            .OrderBy(c => c.SortOrder).ThenBy(c => c.Code)
            .Select(c => new { c.Id, c.Code, c.Name })
            .ToListAsync();

        var requirements = await LoadRequirementsAsync(placement);
        var standard = placement is Guid positionId
            ? (await new PositionTargetsReader(_context).LoadAsync(organizationId, [positionId])).GetValueOrDefault(positionId)
            : null;
        var targets = standard?.Levels.ToDictionary(row => row.Key, row => row.Value) ?? new Dictionary<Guid, int>();
        if (standard?.UsesSystemReference == true)
        {
            requirements = requirements.Select(row => (row.CategoryId, row.Requirement with
            {
                RequiredLevel = targets.GetValueOrDefault(row.CategoryId, row.Requirement.RequiredLevel),
            })).ToList();
        }
        // Khung năng lực số theo vị trí: mức chủ doanh nghiệp đặt cho vị trí, chưa đặt thì chuẩn vị trí.
        var positionLevels = await _ceilings.ForPositionAsync(organizationId, placement, categoryIds);
        var ceilings = positionLevels.ToDictionary(row => row.Key, row => row.Value.Level);

        // Khung năng lực & Lộ trình của nhân viên:
        // 1. Nếu vị trí công việc đã có requirements cụ thể trong PositionRequirementSets ACTIVE thì lấy theo vị trí.
        // 2. Với các lĩnh vực chưa có requirements riêng (hoặc nhân viên được thêm/seed bằng Excel vào phòng ban/vị trí),
        //    mục tiêu tự động thừa hưởng theo đúng phạm vi năng lực mà doanh nghiệp / phòng ban đã thiết lập (ceilings).
        // 3. Đảm bảo nhân viên ở phòng ban và vị trí luôn có lộ trình học đúng với khung năng lực doanh nghiệp đã set.
        foreach (var id in categoryIds)
        {
            if (!targets.TryGetValue(id, out var t) || t <= 0)
            {
                targets[id] = ceilings.TryGetValue(id, out var c) && c > 0 ? c : 1;
            }
        }
        var evidenceLevels = await LoadEvidenceLevelsAsync(employee.Id);

        // Lượt học của nhân viên theo mã khóa (mọi phiên bản), bỏ lượt đã hủy.
        var codes = courses.Select(c => c.Code).ToList();
        var enrollmentRows = await (
                from enrollment in _context.Enrollments.AsNoTracking()
                join course in _context.Courses.AsNoTracking() on enrollment.CourseId equals course.Id
                where enrollment.EmployeeId == employee.Id
                      && course.OrganizationId == organizationId
                      && codes.Contains(course.Code)
                      && enrollment.Status != Statuses.Enrollment.Cancelled
                select new { Enrollment = enrollment, course.Code })
            .ToListAsync();
        var approvedCodes = enrollmentRows
            .Where(r => r.Enrollment.Status == Statuses.Enrollment.Completed)
            .Select(r => r.Code)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        // Bài đánh giá dùng thử (TrialAssessment) của nhân viên: chỉ để doanh nghiệp quyết định mua khóa, chỉ hiển thị. Kết
        // quả không công nhận khóa nào và không đổi mức đã xác nhận; muốn bỏ qua phần học, nhân viên làm bài kiểm tra đầu
        // vào (PulseSkipTest) của từng khóa.
        var placementTest = await _context.TrialAssessments
            .AsNoTracking()
            .Where(a => a.EmployeeId == employee.Id)
            .OrderByDescending(a => a.SubmittedAt)
            .FirstOrDefaultAsync();

        var placementDomains = placementTest != null
            ? await _context.TrialAssessmentDomains
                .AsNoTracking()
                .Where(d => d.TrialAssessmentId == placementTest.Id)
                .ToListAsync()
            : new List<TrialAssessmentDomain>();

        var placementHasResult = TrialAssessmentResults.IsReady(placementTest, placementDomains);
        var placementLevels = placementDomains.ToDictionary(
            d => d.CategoryId,
            d => (d.MentorLevel ?? (placementHasResult ? TrialAssessmentResults.SuggestedLevelOf(d) : 0)));

        var placementInfo = new PulsePlacementTestInfo(
            HasTaken: placementTest != null,
            AssessmentId: placementTest?.Id,
            SubmittedAt: placementTest?.SubmittedAt,
            PassedDomains: placementLevels.Values.Count(level => level > 0),
            TotalDomains: placementDomains.Count > 0 ? placementDomains.Count : categoryIds.Count,
            ChoiceScore: placementTest?.ChoiceScore,
            ChoiceTotal: placementTest?.ChoiceTotal);

        var enrollmentByCode = enrollmentRows
            .GroupBy(r => r.Code, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(
                g => g.Key,
                g => g.OrderBy(r => r.Enrollment.Status == Statuses.Enrollment.Completed ? 1 : 0)
                    .ThenByDescending(r => r.Enrollment.CreatedAt)
                    .First().Enrollment,
                StringComparer.OrdinalIgnoreCase);

        // The revision new learners start from, per code (an enrollment on another one learns older content).
        var currentIdByCode = courses.GroupBy(c => CourseCodes.Canonical(c.Code), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First().CourseId, StringComparer.OrdinalIgnoreCase);
        var graces = await Learning.CourseUpdates.CourseRelearn.GracesAsync(_context, organizationId);

        // The grace of a course whose old content this employee is still learning (none once finished or on the newest).
        Learning.CourseUpdates.CourseRelearn.GraceState? OldContentGrace(Enrollment? enrollment, string code) =>
            enrollment != null && enrollment.Status != Statuses.Enrollment.Completed
            && currentIdByCode.TryGetValue(CourseCodes.Canonical(code), out var currentId) && currentId != enrollment.CourseId
            && graces.TryGetValue(CourseCodes.Canonical(code), out var grace) ? grace : null;

        // Display the same revision as the enrollment's modules/questions, rather than a new title with old lessons.
        var enrolledCourseIds = enrollmentByCode.Values.Select(e => e.CourseId).Distinct().ToList();
        var enrolledCourses = await _context.Courses.AsNoTracking().Where(c => enrolledCourseIds.Contains(c.Id)).ToDictionaryAsync(c => c.Id);
        courses = courses.Select(course =>
        {
            var enrollment = enrollmentByCode.GetValueOrDefault(course.Code);
            if (enrollment == null || !enrolledCourses.TryGetValue(enrollment.CourseId, out var enrolled)) return course;
            return new PulseCourseRef
            {
                CourseId = enrolled.Id, Code = enrolled.Code, Title = enrolled.Title, Description = enrolled.Description,
                Purpose = enrolled.Purpose, EstimatedMinutes = enrolled.EstimatedDurationMinutes, VersionNo = enrolled.VersionNo,
                CategoryId = course.CategoryId, Tier = course.Tier,
            };
        }).ToList();
        var enrollmentIds = enrollmentByCode.Values.Select(e => e.Id).ToList();
        var submissions = await _context.CourseFinalSubmissions
            .AsNoTracking()
            .Where(s => enrollmentIds.Contains(s.EnrollmentId))
            .OrderBy(s => s.AttemptNo)
            .ToListAsync();
        var submissionsByEnrollment = submissions.GroupBy(s => s.EnrollmentId).ToDictionary(g => g.Key, g => (IReadOnlyList<CourseFinalSubmission>)g.ToList());

        // Bài đánh giá trước khi học cũ (có tự luận, người chấm) theo mã khóa — chỉ bài đã có kết luận, giữ làm lịch sử.
        // Bài cũ còn chờ chấm đã bị thay bằng bài kiểm tra đầu vào trắc nghiệm (PulseSkipTest): không tính, nhân viên làm bài mới.
        var preRows = await (
                from pre in _context.CoursePreAssessments.AsNoTracking()
                join course in _context.Courses.AsNoTracking() on pre.CourseId equals course.Id
                where pre.EmployeeId == employee.Id && course.OrganizationId == organizationId && pre.Decision != null
                select new { Pre = pre, course.Code })
            .ToListAsync();
        var preByCode = preRows
            .GroupBy(r => r.Code, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(r => r.Pre.SubmittedAt).First().Pre, StringComparer.OrdinalIgnoreCase);

        // Bài kiểm tra đầu vào trắc nghiệm (PulseSkipTest): đã nộp, hoặc bỏ dở quá giờ = đã làm bài đầu vào, khóa mở để học.
        var readAt = Now;
        var skipAttempts = enrollmentIds.Count == 0
            ? new List<(Guid EnrollmentId, PulseSkipAttemptRow Row)>()
            : (await (
                    from attempt in _context.AssessmentAttempts.AsNoTracking()
                    join test in _context.Assessments.AsNoTracking() on attempt.AssessmentId equals test.Id
                    where enrollmentIds.Contains(attempt.EnrollmentId) && test.Code == PulseRules.SkipTestCode && test.ModuleId == null
                    select new { attempt.EnrollmentId, attempt.Id, attempt.AttemptNo, attempt.Status, attempt.StartedAt, attempt.SubmittedAt, attempt.Score, attempt.Passed })
                .ToListAsync())
                .Select(a => (EnrollmentId: a.EnrollmentId, Row: new PulseSkipAttemptRow(a.Id, a.AttemptNo, a.Status, a.StartedAt, a.SubmittedAt, a.Score, a.Passed)))
                .ToList();
        var skipDoneEnrollments = skipAttempts
            .Where(a => a.Row.Status != Statuses.AssessmentAttempt.Started || PulseSkipTest.Expired(a.Row, readAt))
            .Select(a => a.EnrollmentId)
            .ToHashSet();

        var modulesByCourse = await _modules.LoadModulesAsync(courses.Select(c => c.CourseId).Concat(enrollmentByCode.Values.Select(e => e.CourseId)).Distinct().ToList(), includeContent);
        var progress = await _modules.LoadProgressAsync(
            enrollmentByCode.Values.Select(e => (e.Id, e.Status, e.CourseId)).ToList(),
            modulesByCourse);

        // Lĩnh vực: mức đã xác nhận = max(cấp khóa được công nhận, minh chứng thực tế).
        var approvedTierByCategory = courses
            .Where(c => approvedCodes.Contains(c.Code))
            .GroupBy(c => c.CategoryId)
            .ToDictionary(g => g.Key, g => g.Max(c => c.Tier));
        var requirementsByCategory = requirements
            .GroupBy(r => r.CategoryId)
            .ToDictionary(g => g.Key, g => (IReadOnlyList<PulseCompetencyRequirement>)g.Select(r => r.Requirement).OrderBy(r => r.Code, NaturalCode).ToList());
        var domains = categories.Select((category, index) =>
        {
            var target = awaitingFramework ? 0 : targets.GetValueOrDefault(category.Id);
            var ceiling = ceilings.TryGetValue(category.Id, out var value) ? value : PulseRules.MaxLevel;
            var courseLevel = approvedTierByCategory.GetValueOrDefault(category.Id);
            var evidenceLevel = evidenceLevels.GetValueOrDefault(category.Id);
            var verified = Math.Max(courseLevel, evidenceLevel);
            var source = verified == 0 ? PulseLevelSource.None
                : courseLevel >= evidenceLevel ? PulseLevelSource.Course
                : PulseLevelSource.PracticalEvidence;
            int? ownerLevel = positionLevels.TryGetValue(category.Id, out var level) && level.IsCustom ? level.Level : null;
            var pathTop = target == 0 ? 0 : ownerLevel ?? target;
            var status = pathTop == 0 ? PulseDomainStatus.OutsidePath
                : verified >= pathTop ? PulseDomainStatus.Met
                : verified == 0 ? PulseDomainStatus.Pending
                : PulseDomainStatus.Gap;
            return new PulseDomainState
            {
                CategoryId = category.Id,
                Number = index + 1,
                Code = category.Code,
                Name = DisplayName(category.Name),
                Target = target,
                Ceiling = ceiling,
                OwnerLevel = ownerLevel,
                Verified = verified,
                Source = source,
                Status = status,
                Competencies = requirementsByCategory.GetValueOrDefault(category.Id) ?? Array.Empty<PulseCompetencyRequirement>(),
            };
        }).ToList();

        // A paid course is open to every employee once the organization bought it (or Platform Admin granted it).
        var unlockedCodes = await CourseOwnership.PurchasedCodesAsync(_context, organizationId);
        bool IsUnlocked(string code) => unlockedCodes.Contains(CourseCodes.Canonical(code));
        // A course just bought waits for the company's review (R&D, else the owner) before employees learn it.
        var reviewPending = await Organization.Research.ResearchReview.PendingAsync(_context, organizationId);

        var hasPosition = placement.HasValue;
        var now = Now;
        var states = courses
            .Where(c => domains.Any(d => d.CategoryId == c.CategoryId))
            .Select(course =>
            {
                var domain = domains.First(d => d.CategoryId == course.CategoryId);
                var enrollment = enrollmentByCode.GetValueOrDefault(course.Code);
                var purchased = IsUnlocked(course.Code)
                    || courses.Any(higher => higher.CategoryId == course.CategoryId
                                             && higher.Tier > course.Tier
                                             && IsUnlocked(higher.Code));
                var approved = approvedCodes.Contains(course.Code);
                // Khóa mở cho nhân viên: Cơ bản miễn phí, khóa doanh nghiệp đã mua, khóa đã được giao, hoặc khóa nhân viên đã
                // đạt (bài cuối khóa / luồng học trước) — khóa đã đạt luôn hiện trên lộ trình.
                var available = course.Tier == 1 || purchased || enrollment != null || approved;
                var zone = awaitingFramework ? PulseCourseZone.Optional : PulseRules.ZoneOf(course.Tier, domain.PathTop, available);
                var prior = courses.FirstOrDefault(c => c.CategoryId == course.CategoryId && c.Tier == course.Tier - 1);
                var prereqApproved = course.Tier == 1 || prior == null || approvedCodes.Contains(prior.Code);
                var pre = preByCode.GetValueOrDefault(course.Code);
                var courseSubmissions = enrollment != null
                    ? submissionsByEnrollment.GetValueOrDefault(enrollment.Id) ?? Array.Empty<CourseFinalSubmission>()
                    : Array.Empty<CourseFinalSubmission>();
                // Đã bắt đầu học trước khi có bài đánh giá (luồng cũ), hoặc sau khi bài đánh giá chưa đạt.
                var started = enrollment != null && (enrollment.Status != Statuses.Enrollment.NotStarted || courseSubmissions.Count > 0);
                // Bài đầu vào nay là bài kiểm tra trắc nghiệm tự chấm (PulseSkipTest): đã làm thì khóa mở để học; khóa có
                // ngân hàng ôn tập quá nhỏ để ra đề thì không chặn việc học.
                var entryModules = enrollment != null
                    ? modulesByCourse.GetValueOrDefault(enrollment.CourseId)
                    : modulesByCourse.GetValueOrDefault(course.CourseId);
                var entryDone = enrollment != null && skipDoneEnrollments.Contains(enrollment.Id);
                var entryOffered = PulseSkipTest.Offered(entryModules ?? new List<PulseModuleInfo>());
                var preStatus = pre != null
                    ? pre.Decision == null ? PulsePreStatus.Pending
                    : pre.Decision == Statuses.FinalSubmissionDecision.Passed ? PulsePreStatus.Passed
                    : PulsePreStatus.NotYet
                    : approved || started || entryDone || !entryOffered || awaitingFramework ? PulsePreStatus.NotNeeded
                    : !hasPosition || zone is PulseCourseZone.OutsidePath or PulseCourseZone.AboveCeiling || !prereqApproved ? PulsePreStatus.Locked
                    : PulsePreStatus.Required;
                var access = course.Tier == 1 ? PulseCourseAccess.FreeFull
                    : (enrollment != null || purchased) ? PulseCourseAccess.Purchased
                    : PulseCourseAccess.Preview;
                // Changes to the roadmap apply to new learning. Keep existing in-progress courses usable.
                var enforceRoadmap = !started;
                DateTimeOffset? reviewPendingSince = course.Tier > 1 && enrollment == null
                    && reviewPending.TryGetValue(CourseCodes.Canonical(course.Code), out var since) ? since : null;
                var block = enforceRoadmap && !hasPosition && !awaitingFramework ? PulseBlockReason.NoPosition
                    : enforceRoadmap && zone == PulseCourseZone.OutsidePath ? PulseBlockReason.OutsidePath
                    : enforceRoadmap && zone == PulseCourseZone.AboveCeiling ? PulseBlockReason.AboveCeiling
                    : enforceRoadmap && !prereqApproved ? PulseBlockReason.PriorLevelRequired
                    : reviewPendingSince != null ? PulseBlockReason.ResearchReview
                    : preStatus == PulsePreStatus.Required ? PulseBlockReason.PreAssessmentRequired
                    : preStatus == PulsePreStatus.Pending ? PulseBlockReason.PreAssessmentPending
                    : course.Tier > 1 && enrollment == null && !purchased ? PulseBlockReason.PurchaseRequired
                    : null;
                var modules = enrollment != null
                    ? modulesByCourse.GetValueOrDefault(enrollment.CourseId) ?? new List<PulseModuleInfo>()
                    : modulesByCourse.GetValueOrDefault(course.CourseId) ?? new List<PulseModuleInfo>();
                var moduleProgress = enrollment != null ? progress.GetValueOrDefault(enrollment.Id) : null;
                var allPassed = modules.Count > 0 && PulseModuleReader.CountPassed(modules, moduleProgress) == modules.Count;
                var finalStatus = PulseRules.FinalStatusOf(enrollment, courseSubmissions, allPassed, now);
                var approvedVia = !approved ? null
                    : pre?.Decision == Statuses.FinalSubmissionDecision.Passed ? PulseApprovedVia.PreAssessment
                    : courseSubmissions.Any(s => s.Decision == Statuses.FinalSubmissionDecision.Passed) ? PulseApprovedVia.Final
                    : PulseApprovedVia.Legacy;
                var slot = enforceRoadmap && !hasPosition && !awaitingFramework ? PulseSlotStatus.NoPosition
                    : approved ? PulseSlotStatus.Completed
                    : enforceRoadmap && zone == PulseCourseZone.OutsidePath ? PulseSlotStatus.OutsidePath
                    : enforceRoadmap && zone == PulseCourseZone.AboveCeiling ? PulseSlotStatus.AboveCeiling
                    : enforceRoadmap && !prereqApproved ? PulseSlotStatus.AfterPriorLevel
                    : reviewPendingSince != null ? PulseSlotStatus.ResearchReview
                    : preStatus == PulsePreStatus.Required ? PulseSlotStatus.PreAssessment
                    : preStatus == PulsePreStatus.Pending ? PulseSlotStatus.PreReview
                    : finalStatus == PulseFinalStatus.Pending ? PulseSlotStatus.InReview
                    : finalStatus is PulseFinalStatus.Flagged or PulseFinalStatus.DeadlineMissed ? PulseSlotStatus.NeedsSupport
                    : finalStatus == PulseFinalStatus.RetryWait ? PulseSlotStatus.RetryWait
                    : enrollment != null && PulseRules.CanSubmitFinal(finalStatus) ? PulseSlotStatus.FinalReady
                    : course.Tier > 1 && enrollment == null && !purchased ? PulseSlotStatus.PurchaseNeeded
                    : enrollment != null && enrollment.Status != Statuses.Enrollment.NotStarted ? PulseSlotStatus.InProgress
                    : PulseSlotStatus.ToLearn;
                return new PulseCourseState
                {
                    Course = course,
                    Domain = domain,
                    Zone = zone,
                    Access = access,
                    Enrollment = enrollment,
                    ContentSwitchAt = OldContentGrace(enrollment, course.Code)?.SwitchAt,
                    ContentSwitchKeepsProgress = OldContentGrace(enrollment, course.Code) is { Major: false },
                    ReviewPendingSince = reviewPendingSince,
                    Approved = approved,
                    ApprovedVia = approvedVia,
                    PrereqApproved = prereqApproved,
                    PreAssessment = pre,
                    PreStatus = preStatus,
                    BlockReason = block,
                    SlotStatus = slot,
                    FinalStatus = finalStatus,
                    Submissions = courseSubmissions,
                    Modules = modules,
                    Progress = moduleProgress,
                };
            })
            .OrderBy(s => s.Domain.Number).ThenBy(s => s.Course.Tier)
            .ToList();

        return new PulseLearnerSnapshot
        {
            Employee = employee,
            AwaitingFramework = awaitingFramework,
            DepartmentName = names?.DepartmentName,
            PositionName = names?.PositionName,
            OrganizationName = names?.OrganizationName,
            HasPosition = hasPosition,
            Reviewer = await LoadReviewerAsync(employee),
            PlacementTest = placementInfo,
            Domains = domains,
            Courses = states,
        };
    }

    /// <summary>Tên lĩnh vực bỏ số thứ tự đầu dòng ("1. Khai thác…" → "Khai thác…"); FE tự đánh số.</summary>
    public static string DisplayName(string categoryName)
    {
        var trimmed = categoryName.Trim();
        var dot = trimmed.IndexOf(". ", StringComparison.Ordinal);
        return dot is > 0 and <= 3 && trimmed[..dot].All(char.IsDigit) ? trimmed[(dot + 2)..].Trim() : trimmed;
    }

    /// <summary>Mục tiêu theo lĩnh vực của vị trí: mức yêu cầu lớn nhất trong lĩnh vực (bộ yêu cầu ACTIVE).</summary>
    public async Task<Dictionary<Guid, int>> LoadTargetsAsync(Guid? jobPositionId) =>
        (await LoadRequirementsAsync(jobPositionId))
            .GroupBy(r => r.CategoryId)
            .ToDictionary(g => g.Key, g => Math.Clamp(g.Max(r => r.Requirement.RequiredLevel), 0, PulseRules.MaxLevel));

    /// <summary>Các năng lực vị trí yêu cầu (bộ ACTIVE), kèm mã theo Khung TT02 khi có ánh xạ.</summary>
    private async Task<List<(Guid CategoryId, PulseCompetencyRequirement Requirement)>> LoadRequirementsAsync(Guid? jobPositionId)
    {
        if (!jobPositionId.HasValue)
        {
            return new List<(Guid, PulseCompetencyRequirement)>();
        }

        var rows = await (
                from set in _context.PositionRequirementSets.AsNoTracking()
                join item in _context.PositionRequirementItems.AsNoTracking() on set.Id equals item.RequirementSetId
                join competency in _context.Competencies.AsNoTracking() on item.CompetencyId equals competency.Id
                where set.JobPositionId == jobPositionId.Value && set.Status == Statuses.PositionRequirementSet.Active
                select new { CompetencyId = competency.Id, competency.CategoryId, competency.Code, competency.Name, item.RequiredLevel })
            .ToListAsync();
        if (rows.Count == 0)
        {
            return new List<(Guid, PulseCompetencyRequirement)>();
        }

        var competencyIds = rows.Select(r => r.CompetencyId).Distinct().ToList();
        var sourceCodes = await (
                from mapping in _context.CompetencyFrameworkMappings.AsNoTracking()
                join framework in _context.CompetencyFrameworks.AsNoTracking() on mapping.FrameworkId equals framework.Id
                where framework.Code == CompetencyFrameworks.Tt02.Code && competencyIds.Contains(mapping.CompetencyId)
                select new { mapping.CompetencyId, mapping.SourceCode })
            .ToListAsync();
        var sourceByCompetency = sourceCodes
            .GroupBy(s => s.CompetencyId)
            .ToDictionary(g => g.Key, g => g.First().SourceCode);

        return rows
            .GroupBy(r => r.CompetencyId)
            .Select(g =>
            {
                var row = g.OrderByDescending(r => r.RequiredLevel).First();
                var code = sourceByCompetency.GetValueOrDefault(row.CompetencyId) ?? row.Code;
                var level = Math.Clamp(row.RequiredLevel, 0, PulseRules.MaxLevel);
                return (row.CategoryId, new PulseCompetencyRequirement(code, row.Name, level, CompetencyFrameworks.Tt02.CoreCompetencyCodes.Contains(code)));
            })
            .Where(r => r.Item2.RequiredLevel > 0)
            .ToList();
    }

    private async Task<PulseReviewerInfo?> LoadReviewerAsync(Employee employee)
    {
        // Doanh nghiệp dùng thử: mentor DigiTalent được phân công chấm mọi bài.
        var trial = await _context.TrialWorkspaces.AsNoTracking()
            .Where(t => t.OrganizationId == employee.OrganizationId && t.ConvertedAt == null)
            .Select(t => new { t.MentorUserId, MentorName = _context.Users.Where(u => u.Id == t.MentorUserId).Select(u => u.DisplayName).FirstOrDefault() })
            .FirstOrDefaultAsync();
        if (trial != null)
        {
            return trial.MentorUserId == null ? null : new PulseReviewerInfo(trial.MentorName ?? "Mentor DigiTalent", "Mentor DigiTalent");
        }

        var hasMentor = await (
                from userRole in _context.UserRoles.AsNoTracking()
                join role in _context.Roles.AsNoTracking() on userRole.RoleId equals role.Id
                join user in _context.Users.AsNoTracking() on userRole.UserId equals user.Id
                where role.Code == Roles.Mentor && role.Status == Statuses.Simple.Active
                      && user.Status == Statuses.User.Active && user.Id != employee.UserId
                select user.Id)
            .AnyAsync();
        if (hasMentor)
        {
            return new PulseReviewerInfo("Mentor DigiTalent", "Mentor DigiTalent");
        }

        var owner = await (
                from userRole in _context.UserRoles.AsNoTracking()
                join role in _context.Roles.AsNoTracking() on userRole.RoleId equals role.Id
                join user in _context.Users.AsNoTracking() on userRole.UserId equals user.Id
                where role.Code == Roles.Owner && user.OrganizationId == employee.OrganizationId && user.Id != employee.UserId
                orderby user.CreatedAt
                select new
                {
                    user.DisplayName,
                    EmployeeName = _context.Employees.Where(e => e.UserId == user.Id).Select(e => e.FullName).FirstOrDefault(),
                })
            .FirstOrDefaultAsync();
        return owner == null ? null : new PulseReviewerInfo(owner.EmployeeName ?? owner.DisplayName, "Chủ doanh nghiệp");
    }

    /// <summary>Mức cao nhất được xác nhận qua nhiệm vụ thực tế do quản lý duyệt, theo lĩnh vực.</summary>
    private async Task<Dictionary<Guid, int>> LoadEvidenceLevelsAsync(Guid employeeId)
    {
        var rows = await (
                from evidence in _context.CompetencyEvidences.AsNoTracking()
                join competency in _context.Competencies.AsNoTracking() on evidence.CompetencyId equals competency.Id
                where evidence.EmployeeId == employeeId
                      && evidence.SourceType == Statuses.EvidenceSourceType.PracticalTask
                      && evidence.Status == Statuses.EvidenceStatus.Confirmed
                      && evidence.IsLevelConfirming
                      && evidence.ConfirmedLevel != null
                select new { competency.CategoryId, Level = (int)evidence.ConfirmedLevel!.Value })
            .ToListAsync();

        return rows
            .GroupBy(r => r.CategoryId)
            .ToDictionary(g => g.Key, g => Math.Clamp(g.Max(r => r.Level), 0, PulseRules.MaxLevel));
    }

    /// <summary>So "1.10" sau "1.9": mã năng lực theo thứ tự số của từng phần.</summary>
    private static readonly IComparer<string> NaturalCode = Comparer<string>.Create((a, b) =>
    {
        var left = a.Split('.');
        var right = b.Split('.');
        for (var i = 0; i < Math.Min(left.Length, right.Length); i++)
        {
            var compared = int.TryParse(left[i], out var x) && int.TryParse(right[i], out var y)
                ? x.CompareTo(y)
                : string.CompareOrdinal(left[i], right[i]);
            if (compared != 0)
            {
                return compared;
            }
        }

        return left.Length.CompareTo(right.Length);
    });
}
