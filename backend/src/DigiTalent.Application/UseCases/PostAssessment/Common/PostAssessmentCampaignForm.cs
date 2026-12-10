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
    public int PassPercent { get; set; } = PostAssessments.DefaultPassPercent;
    public List<PostAssessmentCriterionInput> Criteria { get; set; } = new();
}

public class PostAssessmentCriterionInput
{
    public Guid CompetencyId { get; set; }
    /// <summary>1 Cơ bản, 2 Trung cấp, 3 Nâng cao — the company's call, not tied to the courses.</summary>
    public int TargetLevel { get; set; }
    public PostAssessmentRubricDto? Rubric { get; set; }
}

public class PostAssessmentCampaignFormValidator : AbstractValidator<PostAssessmentCampaignFormInput>
{
    public PostAssessmentCampaignFormValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Nhập tên đợt.")
            .MaximumLength(PostAssessments.NameMaxLength).WithMessage($"Tên đợt tối đa {PostAssessments.NameMaxLength} ký tự.");
        RuleFor(x => x.Objective).MaximumLength(PostAssessments.ObjectiveMaxLength)
            .WithMessage($"Mục tiêu tối đa {PostAssessments.ObjectiveMaxLength} ký tự.");
        RuleFor(x => x.CourseCodes).Must(c => c.Count <= PostAssessments.MaxCourses)
            .WithMessage($"Tối đa {PostAssessments.MaxCourses} khóa học.");
        RuleFor(x => x.PassPercent).InclusiveBetween(1, 100).WithMessage("Ngưỡng đạt từ 1 đến 100%.");
        RuleFor(x => x.Criteria).Must(c => c.Count <= PostAssessments.MaxCriteria)
            .WithMessage($"Tối đa {PostAssessments.MaxCriteria} tiêu chí.");
        RuleForEach(x => x.Criteria).ChildRules(criterion =>
        {
            criterion.RuleFor(c => c.CompetencyId).NotEmpty().WithMessage("Chọn năng lực cho tiêu chí.");
            criterion.RuleFor(c => c.TargetLevel).InclusiveBetween(1, 3).WithMessage("Mức cần đạt là Cơ bản, Trung cấp hoặc Nâng cao.");
            criterion.RuleForEach(c => c.Rubric!.Levels).ChildRules(level =>
            {
                level.RuleFor(l => l.Level).InclusiveBetween(1, 3).WithMessage("Mức của rubric là 1, 2 hoặc 3.");
                level.RuleFor(l => l.Description).MaximumLength(PostAssessments.RubricTextMaxLength)
                    .WithMessage($"Mô tả mức tối đa {PostAssessments.RubricTextMaxLength} ký tự.");
            }).When(c => c.Rubric != null);
            criterion.RuleFor(c => c.Rubric!.Guidance).MaximumLength(PostAssessments.RubricTextMaxLength)
                .WithMessage($"Hướng dẫn chấm tối đa {PostAssessments.RubricTextMaxLength} ký tự.").When(c => c.Rubric != null);
            criterion.RuleFor(c => c.Rubric!.Levels)
                .Must(levels => levels.Select(l => l.Level).Distinct().Count() == levels.Count)
                .WithMessage("Mỗi mức của rubric chỉ mô tả một lần.").When(c => c.Rubric != null);
        });
    }
}

/// <summary>The form checked against the organization (courses, departments, competencies) with the dates as instants.</summary>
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
    public short PassPercent { get; init; }
    public List<(Guid CompetencyId, short TargetLevel, string Rubric)> Criteria { get; init; } = new();
}

/// <summary>
/// Server rules of the campaign form (spec §6.1, §8 R1–R4): date order, courses the organization owns, departments of the
/// organization, competencies of its framework once each. What may change once the campaign is opened.
/// </summary>
public class PostAssessmentCampaignForm
{
    public const string DatesInvalidMessage =
        "Các mốc phải theo thứ tự: ngày bắt đầu < hạn giao bài < hạn nộp < hạn chấm.";
    public const string FieldLockedMessage =
        "Đợt đã mở: không đổi được khóa học, ngày hoàn thành, tiêu chí, ngưỡng đạt hay ngày bắt đầu.";
    public const string DeadlineEarlierMessage = "Đợt đã mở: các hạn chỉ được lùi về sau.";

    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentCatalog _catalog;

    public PostAssessmentCampaignForm(IApplicationDbContext context, PostAssessmentCatalog catalog)
    {
        _context = context;
        _catalog = catalog;
    }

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
            throw new BadRequestException("Ngày hoàn thành khóa phải trước ngày bắt đầu đợt.", "completedFrom",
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

        var competencies = (await _catalog.CompetenciesAsync(organizationId)).Select(c => c.Id).ToHashSet();
        var criteria = new List<(Guid, short, string)>();
        var seen = new HashSet<Guid>();
        foreach (var criterion in input.Criteria)
        {
            if (!competencies.Contains(criterion.CompetencyId))
            {
                throw new BadRequestException("Tiêu chí phải là một năng lực của Khung năng lực số đang dùng.", "criteria",
                    "CRITERION_INVALID");
            }
            if (!seen.Add(criterion.CompetencyId))
            {
                throw new BadRequestException("Mỗi năng lực chỉ là một tiêu chí.", "criteria", "CRITERION_DUPLICATE");
            }
            criteria.Add((criterion.CompetencyId, (short)criterion.TargetLevel, PostAssessmentRubric.Serialize(criterion.Rubric)));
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
            PassPercent = (short)input.PassPercent,
            Criteria = criteria,
        };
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
        campaign.PassPercent = values.PassPercent;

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

        foreach (var criterion in campaign.Criteria.Where(c => values.Criteria.All(v => v.CompetencyId != c.CompetencyId)).ToList())
        {
            campaign.Criteria.Remove(criterion);
            _context.PostAssessmentCriteria.Remove(criterion);
        }
        var order = 0;
        foreach (var (competencyId, targetLevel, rubric) in values.Criteria)
        {
            order++;
            var row = campaign.Criteria.FirstOrDefault(c => c.CompetencyId == competencyId);
            if (row == null)
            {
                row = new PostAssessmentCriterion { CampaignId = campaign.Id, CompetencyId = competencyId };
                campaign.Criteria.Add(row);
                _context.PostAssessmentCriteria.Add(row);
            }
            row.TargetLevel = targetLevel;
            row.Rubric = rubric;
            row.SortOrder = order;
        }
    }

    /// <summary>
    /// An opened campaign: name, objective and departments change; deadlines only move later; anything else that differs
    /// → 409 CAMPAIGN_FIELD_LOCKED.
    /// </summary>
    public void ApplyOpened(PostAssessmentCampaign campaign, PostAssessmentCampaignValues values)
    {
        var sameCourses = campaign.Courses.Select(c => c.CourseCode.ToUpperInvariant()).ToHashSet()
            .SetEquals(values.Courses.Select(c => c.Code.ToUpperInvariant()));
        var current = campaign.Criteria.OrderBy(c => c.SortOrder)
            .Select(c => (c.CompetencyId, c.TargetLevel, PostAssessmentRubric.Serialize(PostAssessmentRubric.Parse(c.Rubric))))
            .ToList();
        var sameCriteria = current.SequenceEqual(values.Criteria);
        if (!sameCourses || !sameCriteria || campaign.CompletedFrom != values.CompletedFrom
            || campaign.PassPercent != values.PassPercent || campaign.StartsAt != values.StartsAt)
        {
            throw new ConflictException(FieldLockedMessage, "campaign", "CAMPAIGN_FIELD_LOCKED");
        }
        if (values.AssignDueAt < campaign.AssignDueAt || values.SubmitDueAt < campaign.SubmitDueAt
            || values.ReviewDueAt < campaign.ReviewDueAt)
        {
            throw new BadRequestException(DeadlineEarlierMessage, "dates", "CAMPAIGN_DATES_INVALID");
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
