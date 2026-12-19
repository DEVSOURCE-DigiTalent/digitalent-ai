using System.Text;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>What the owner fills in on OW-49 / OW-50. Dates are Vietnam calendar days.</summary>
public class PostAssessmentCampaignFormInput
{
    public string Name { get; set; } = string.Empty;
    public string? Objective { get; set; }
    /// <summary>Canonical course codes (an "A" alias is accepted).</summary>
    public List<string> CourseCodes { get; set; } = new();
    public DateOnly? CompletedFrom { get; set; }
    public List<Guid> DepartmentIds { get; set; } = new();
    public DateOnly StartDate { get; set; }
    public DateOnly AssignDueDate { get; set; }
    public DateOnly SubmitDueDate { get; set; }
    public DateOnly ReviewDueDate { get; set; }
}

/// <summary>What a typed text must be before it is stored or shown to the heads.</summary>
public static class PostAssessmentText
{
    public const string InvalidCharacterMessage = "Nội dung có ký tự không hợp lệ.";

    /// <summary>Holds a letter or a digit: blanks, invisible characters or "..." say nothing.</summary>
    public static bool HasWords(string? text) => text != null && text.Any(char.IsLetterOrDigit);

    /// <summary>No control character but line breaks and tabs (PostgreSQL refuses U+0000).</summary>
    public static bool IsStorable(string? text) =>
        text == null || !text.Any(c => char.IsControl(c) && c is not ('\n' or '\r' or '\t'));

    /// <summary>One line: shown in titles and notifications.</summary>
    public static bool IsOneLine(string? text) => text == null || !text.Any(char.IsControl);
}

public class PostAssessmentCampaignFormValidator : AbstractValidator<PostAssessmentCampaignFormInput>
{
    /// <summary>
    /// Days outside this window are not real campaign days (an omitted date arrives as 0001-01-01, which cannot even be
    /// stored as a Vietnam instant).
    /// </summary>
    public static readonly DateOnly MinDay = new(2000, 1, 1);
    public static readonly DateOnly MaxDay = new(2100, 12, 31);
    public const string DayInvalidMessage = "Ngày không hợp lệ.";

    public static bool IsRealDay(DateOnly day) => day >= MinDay && day <= MaxDay;

    public PostAssessmentCampaignFormValidator()
    {
        RuleFor(x => x.Name).Cascade(CascadeMode.Stop)
            .Must(PostAssessmentText.HasWords).WithMessage("Nhập tên đợt.")
            .MaximumLength(PostAssessments.NameMaxLength).WithMessage($"Tên đợt tối đa {PostAssessments.NameMaxLength} ký tự.")
            .Must(PostAssessmentText.IsOneLine).WithMessage("Tên đợt chỉ gồm một dòng chữ.");
        RuleFor(x => x.Objective).MaximumLength(PostAssessments.ObjectiveMaxLength)
            .WithMessage($"Mục tiêu tối đa {PostAssessments.ObjectiveMaxLength} ký tự.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage);
        RuleFor(x => x.CourseCodes).Cascade(CascadeMode.Stop)
            .NotNull().WithMessage("Danh sách khóa học không hợp lệ.")
            .Must(c => c.Count <= PostAssessments.MaxCourses).WithMessage($"Tối đa {PostAssessments.MaxCourses} khóa học.");
        RuleForEach(x => x.CourseCodes).NotEmpty().WithMessage("Mã khóa học không hợp lệ.");
        RuleFor(x => x.DepartmentIds).NotNull().WithMessage("Danh sách bộ phận không hợp lệ.");
        RuleFor(x => x.StartDate).Must(IsRealDay).WithMessage(DayInvalidMessage);
        RuleFor(x => x.AssignDueDate).Must(IsRealDay).WithMessage(DayInvalidMessage);
        RuleFor(x => x.SubmitDueDate).Must(IsRealDay).WithMessage(DayInvalidMessage);
        RuleFor(x => x.ReviewDueDate).Must(IsRealDay).WithMessage(DayInvalidMessage);
        RuleFor(x => x.CompletedFrom).Must(d => d == null || IsRealDay(d.Value)).WithMessage(DayInvalidMessage);
    }
}

/// <summary>The form checked against the organization (courses, departments) with the dates as instants.</summary>
public sealed class PostAssessmentCampaignValues
{
    public string Name { get; init; } = string.Empty;
    public string Objective { get; init; } = string.Empty;
    public List<PostAssessmentCourseRef> Courses { get; init; } = new();
    public DateOnly? CompletedFrom { get; init; }
    public List<Guid> DepartmentIds { get; init; } = new();
    public DateTimeOffset StartsAt { get; init; }
    public DateTimeOffset AssignDueAt { get; init; }
    public DateTimeOffset SubmitDueAt { get; init; }
    public DateTimeOffset ReviewDueAt { get; init; }
}

/// <summary>
/// Server rules of the campaign form (spec §6.1, §8 R1–R4): date order, courses the organization owns, departments of the
/// organization. What may change once the campaign is opened. No criteria nor pass mark since v3.20 (spec §22): a paper
/// is graded Đạt / Chưa đạt with a comment.
/// </summary>
public class PostAssessmentCampaignForm
{
    public const string DatesInvalidMessage =
        "Các mốc phải theo thứ tự: ngày bắt đầu < hạn giao bài < hạn nộp < hạn chấm.";
    public const string FieldLockedMessage =
        "Đợt đã mở: không đổi được khóa học, ngày hoàn thành hay ngày bắt đầu.";
    public const string DeadlineEarlierMessage = "Đợt đã mở: các hạn chỉ được lùi về sau.";
    public const string LateDepartmentMessage =
        "Hạn giao bài đã qua: lùi hạn giao bài trước khi thêm bộ phận, để trưởng phòng còn thời gian giao bài.";
    public const string OpenedNeedsObjectiveMessage = "Đợt đã mở cần có mục tiêu.";
    public const string OpenedNeedsDepartmentMessage = "Đợt đã mở cần ít nhất một bộ phận tham gia.";

    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentCatalog _catalog;

    public PostAssessmentCampaignForm(IApplicationDbContext context, PostAssessmentCatalog catalog)
    {
        _context = context;
        _catalog = catalog;
    }

    /// <param name="keptDepartmentIds">Departments already in the campaign: they may stay after being archived.</param>
    public async Task<PostAssessmentCampaignValues> CheckAsync(Guid organizationId, PostAssessmentCampaignFormInput input,
        IReadOnlyCollection<Guid>? keptDepartmentIds = null)
    {
        if (!(input.StartDate < input.AssignDueDate && input.AssignDueDate < input.SubmitDueDate
              && input.SubmitDueDate < input.ReviewDueDate))
        {
            throw new BadRequestException(DatesInvalidMessage, "dates", "CAMPAIGN_DATES_INVALID");
        }
        if (input.CompletedFrom is { } from && from > input.StartDate)
        {
            throw new BadRequestException("Ngày học xong khóa không được sau ngày bắt đầu đợt.", "completedFrom",
                "CAMPAIGN_DATES_INVALID");
        }

        var catalog = (await _catalog.CoursesAsync(organizationId)).ToDictionary(c => c.Code, StringComparer.OrdinalIgnoreCase);
        var courses = new List<PostAssessmentCourseRef>();
        foreach (var code in input.CourseCodes.Select(CourseCodes.Canonical).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            if (!catalog.TryGetValue(code, out var course))
            {
                throw new BadRequestException($"Không có khóa học {code} trong chương trình của doanh nghiệp.", "courseCodes",
                    "COURSE_INVALID");
            }
            if (!course.Owned)
            {
                throw new BadRequestException($"Doanh nghiệp chưa mua khóa “{course.Title}”, chưa ai học xong được.", "courseCodes",
                    "COURSE_NOT_OWNED");
            }
            courses.Add(course);
        }

        var departmentIds = input.DepartmentIds.Distinct().ToList();
        var kept = keptDepartmentIds?.ToHashSet() ?? new HashSet<Guid>();
        var known = await _context.Departments.AsNoTracking()
            .Where(d => d.OrganizationId == organizationId && departmentIds.Contains(d.Id))
            .Select(d => new { d.Id, d.Status })
            .ToListAsync();
        if (departmentIds.Any(id => known.All(d => d.Id != id)
                                    || (!kept.Contains(id) && known.First(d => d.Id == id).Status == Statuses.MasterData.Archived)))
        {
            throw new BadRequestException("Có bộ phận không thuộc doanh nghiệp hoặc đã lưu trữ.", "departmentIds",
                "DEPARTMENT_INVALID");
        }

        return new PostAssessmentCampaignValues
        {
            Name = input.Name.Trim(),
            Objective = input.Objective?.Trim() ?? string.Empty,
            Courses = courses,
            CompletedFrom = input.CompletedFrom,
            DepartmentIds = departmentIds,
            StartsAt = PostAssessmentCalendar.StartOf(input.StartDate),
            AssignDueAt = PostAssessmentCalendar.EndOf(input.AssignDueDate),
            SubmitDueAt = PostAssessmentCalendar.EndOf(input.SubmitDueDate),
            ReviewDueAt = PostAssessmentCalendar.EndOf(input.ReviewDueDate),
        };
    }

    /// <summary>
    /// Two campaigns still in use (draft, waiting or running) never share a name: the heads know a campaign by its name
    /// only, in their list and in the notifications. A closed, cancelled or archived campaign frees its name.
    /// </summary>
    public async Task EnsureNameIsFreeAsync(Guid organizationId, string name, Guid? campaignId = null)
    {
        var inUse = await _context.PostAssessmentCampaigns.AsNoTracking()
            .Where(c => c.OrganizationId == organizationId && c.Id != campaignId
                        && (c.Status == Statuses.PostAssessmentCampaign.Draft || c.Status == Statuses.PostAssessmentCampaign.Scheduled
                            || c.Status == Statuses.PostAssessmentCampaign.Open))
            .Select(c => c.Name)
            .ToListAsync();
        if (inUse.Any(other => SameName(other, name)))
        {
            throw new ConflictException($"Đã có đợt tên “{name.Trim()}”. Đặt tên khác để trưởng phòng phân biệt được.", "name",
                "CAMPAIGN_NAME_TAKEN");
        }
    }

    /// <summary>Case, extra spaces and how the accents are typed do not make another name.</summary>
    public static bool SameName(string a, string b)
    {
        static string Key(string name) =>
            string.Join(' ', name.Normalize(NormalizationForm.FormC).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        return string.Equals(Key(a), Key(b), StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>A draft takes every value.</summary>
    public void ApplyDraft(PostAssessmentCampaign campaign, PostAssessmentCampaignValues values)
    {
        campaign.Name = values.Name;
        campaign.Objective = values.Objective;
        campaign.CompletedFrom = values.CompletedFrom;
        campaign.StartsAt = values.StartsAt;
        campaign.AssignDueAt = values.AssignDueAt;
        campaign.SubmitDueAt = values.SubmitDueAt;
        campaign.ReviewDueAt = values.ReviewDueAt;

        foreach (var course in campaign.Courses.Where(c => values.Courses.All(v => !v.Code.Equals(c.CourseCode, StringComparison.OrdinalIgnoreCase))).ToList())
        {
            campaign.Courses.Remove(course);
            _context.PostAssessmentCampaignCourses.Remove(course);
        }
        foreach (var course in values.Courses.Where(v => campaign.Courses.All(c => !c.CourseCode.Equals(v.Code, StringComparison.OrdinalIgnoreCase))))
        {
            var row = new PostAssessmentCampaignCourse
            {
                CampaignId = campaign.Id,
                CourseCode = course.Code,
                CategoryId = course.CategoryId,
                Tier = (short)course.Tier,
            };
            campaign.Courses.Add(row);
            _context.PostAssessmentCampaignCourses.Add(row);
        }

        ApplyDepartments(campaign, values.DepartmentIds);
    }

    /// <summary>
    /// "Mở đợt" checks what a draft refers to once more: since it was saved a department may have been archived (a draft
    /// keeps it). Opening would give an empty department a task nobody can take.
    /// </summary>
    public async Task CheckReferencesAsync(Guid organizationId, PostAssessmentCampaign campaign)
    {
        var departmentIds = campaign.Departments.Select(d => d.DepartmentId).ToList();
        var archived = await _context.Departments.AsNoTracking()
            .Where(d => d.OrganizationId == organizationId && departmentIds.Contains(d.Id) && d.Status == Statuses.MasterData.Archived)
            .Select(d => d.Name)
            .ToListAsync();
        if (archived.Count > 0)
        {
            throw new BadRequestException($"Bộ phận đã lưu trữ: {string.Join(", ", archived)}. Bỏ khỏi đợt rồi mở.", "departmentIds",
                "DEPARTMENT_INVALID");
        }
    }

    /// <summary>
    /// An opened campaign: name, objective and departments change; deadlines only move later; anything else that differs
    /// → 409 CAMPAIGN_FIELD_LOCKED. It stays complete (an objective, a department), and a department joins only while
    /// its head can still hand out the paper (the assign due date, as saved now, is ahead).
    /// </summary>
    public void ApplyOpened(PostAssessmentCampaign campaign, PostAssessmentCampaignValues values, DateTimeOffset now)
    {
        var sameCourses = campaign.Courses.Select(c => c.CourseCode.ToUpperInvariant()).ToHashSet()
            .SetEquals(values.Courses.Select(c => c.Code.ToUpperInvariant()));
        if (!sameCourses || campaign.CompletedFrom != values.CompletedFrom || campaign.StartsAt != values.StartsAt)
        {
            throw new ConflictException(FieldLockedMessage, "campaign", "CAMPAIGN_FIELD_LOCKED");
        }
        if (values.AssignDueAt < campaign.AssignDueAt || values.SubmitDueAt < campaign.SubmitDueAt
            || values.ReviewDueAt < campaign.ReviewDueAt)
        {
            throw new BadRequestException(DeadlineEarlierMessage, "dates", "CAMPAIGN_DATES_INVALID");
        }
        if (!PostAssessmentText.HasWords(values.Objective))
        {
            throw new BadRequestException(OpenedNeedsObjectiveMessage, "objective", "CAMPAIGN_INCOMPLETE");
        }
        if (values.DepartmentIds.Count == 0)
        {
            throw new BadRequestException(OpenedNeedsDepartmentMessage, "departmentIds", "CAMPAIGN_INCOMPLETE");
        }
        var joining = values.DepartmentIds.Any(id => campaign.Departments.All(d => d.DepartmentId != id));
        if (joining && values.AssignDueAt <= now)
        {
            throw new BadRequestException(LateDepartmentMessage, "departmentIds", "CAMPAIGN_DATES_INVALID");
        }

        campaign.Name = values.Name;
        campaign.Objective = values.Objective;
        campaign.AssignDueAt = values.AssignDueAt;
        campaign.SubmitDueAt = values.SubmitDueAt;
        campaign.ReviewDueAt = values.ReviewDueAt;
        ApplyDepartments(campaign, values.DepartmentIds);
    }

    private void ApplyDepartments(PostAssessmentCampaign campaign, IReadOnlyCollection<Guid> departmentIds)
    {
        foreach (var department in campaign.Departments.Where(d => !departmentIds.Contains(d.DepartmentId)).ToList())
        {
            campaign.Departments.Remove(department);
            _context.PostAssessmentCampaignDepartments.Remove(department);
        }
        foreach (var departmentId in departmentIds.Where(id => campaign.Departments.All(d => d.DepartmentId != id)))
        {
            var row = new PostAssessmentCampaignDepartment { CampaignId = campaign.Id, DepartmentId = departmentId };
            campaign.Departments.Add(row);
            _context.PostAssessmentCampaignDepartments.Add(row);
        }
    }
}
