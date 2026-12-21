using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class GetPaperUseCaseInput
{
    public Guid TaskId { get; set; }
}

public sealed class GetPaperUseCaseOutput
{
    /// <summary>Null = the task has no paper yet: choose how to start.</summary>
    public PaperDto? Paper { get; init; }
    public Guid CampaignId { get; init; }
    public string CampaignName { get; init; } = string.Empty;
    /// <summary>What the company wants to see after the courses: the paper is written for it.</summary>
    public string CampaignObjective { get; init; } = string.Empty;
    public string TaskTitle { get; init; } = string.Empty;
    /// <summary>The courses the people of the task finished for their positions.</summary>
    public List<PostAssessmentCourseDto> Courses { get; init; } = new();
    /// <summary>The caller runs the task and the campaign is running.</summary>
    public bool CanEdit { get; init; }
}

/// <summary>SHR-08: the paper of a task with the campaign's objective and what its people learned. Whoever sees the task may read it.</summary>
public class GetPaperUseCase : IUseCase<GetPaperUseCaseInput, GetPaperUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentTasks _tasks;
    private readonly PostAssessmentCampaignReader _campaigns;
    private readonly PaperEditor _editor;
    private readonly PaperReader _reader;

    public GetPaperUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentTasks tasks,
        PostAssessmentCampaignReader campaigns, PaperEditor editor, PaperReader reader)
    {
        _context = context;
        _access = access;
        _tasks = tasks;
        _campaigns = campaigns;
        _editor = editor;
        _reader = reader;
    }

    public async Task<GetPaperUseCaseOutput> ExecuteAsync(GetPaperUseCaseInput input)
    {
        var organizationId = await _editor.OrganizationForAsync(input.TaskId);
        var task = await _editor.ReachableTaskAsync(organizationId, input.TaskId);
        await _editor.EnsureNotOwnPaperAsync(task.Id);
        var campaign = await _context.PostAssessmentCampaigns.AsNoTracking()
            .FirstAsync(c => c.Id == task.CampaignId);
        var courses = await _campaigns.TaskCoursesAsync(organizationId, task);
        var canEdit = campaign.Status == Statuses.PostAssessmentCampaign.Open
                      && task.Status is Statuses.PostAssessmentTask.Open or Statuses.PostAssessmentTask.Assigned
                      && await _editor.HandlesAsync(organizationId, task);
        var department = task.DepartmentId is { } departmentId
            ? (await _tasks.HeadUsersAsync(organizationId, new[] { departmentId })).GetValueOrDefault(departmentId)?.DepartmentName
            : null;
        return new GetPaperUseCaseOutput
        {
            Paper = await _reader.PaperAsync(task.Id, canEdit),
            CampaignId = campaign.Id,
            CampaignName = campaign.Name,
            CampaignObjective = campaign.Objective,
            TaskTitle = department ?? PostAssessmentCampaignReader.ManagersTaskTitle,
            Courses = courses,
            CanEdit = canEdit,
        };
    }
}

public sealed class PaperPresetDto
{
    public string Code { get; init; } = string.Empty;
    public string Title { get; init; } = string.Empty;
    public string Description { get; init; } = string.Empty;
    public List<string> SectionKinds { get; init; } = new();
}

public sealed class PaperCopySourceDto
{
    public Guid Id { get; init; }
    public string Title { get; init; } = string.Empty;
    public string CampaignName { get; init; } = string.Empty;
    public string DepartmentName { get; init; } = string.Empty;
    public List<string> SectionKinds { get; init; } = new();
    public DateTimeOffset UpdatedAt { get; init; }
}

public class GetPaperSourcesUseCaseInput
{
    public Guid TaskId { get; set; }
}

public sealed class GetPaperSourcesUseCaseOutput
{
    public List<PaperPresetDto> Presets { get; init; } = new();
    public List<PaperCopySourceDto> Copies { get; init; } = new();
}

/// <summary>How a paper can start: the ready-made ones and the last 30 papers that may be copied.</summary>
public class GetPaperSourcesUseCase : IUseCase<GetPaperSourcesUseCaseInput, GetPaperSourcesUseCaseOutput>
{
    private const int MaxCopies = 30;

    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PaperEditor _editor;

    public GetPaperSourcesUseCase(IApplicationDbContext context, PostAssessmentAccess access, PaperEditor editor)
    {
        _context = context;
        _access = access;
        _editor = editor;
    }

    public async Task<GetPaperSourcesUseCaseOutput> ExecuteAsync(GetPaperSourcesUseCaseInput input)
    {
        var organizationId = await _editor.OrganizationForAsync(input.TaskId);
        await _editor.ReachableTaskAsync(organizationId, input.TaskId);
        var papers = await (
                from paper in await CopySources.QueryAsync(_context, _access, organizationId)
                join task in _context.PostAssessmentManagerTasks.AsNoTracking() on paper.ManagerTaskId equals (Guid?)task.Id
                join campaign in _context.PostAssessmentCampaigns.AsNoTracking() on task.CampaignId equals campaign.Id
                where task.Id != input.TaskId
                orderby paper.UpdatedAt descending
                select new { paper.Id, paper.Title, paper.UpdatedAt, CampaignName = campaign.Name, task.DepartmentId })
            .Take(MaxCopies)
            .ToListAsync();
        var ids = papers.Select(p => p.Id).ToList();
        var kinds = await _context.PaperSections.AsNoTracking()
            .Where(s => ids.Contains(s.TemplateId) && s.Status == Statuses.PaperSection.Active)
            .OrderBy(s => s.SortOrder)
            .Select(s => new { s.TemplateId, s.Kind })
            .ToListAsync();
        var departmentIds = papers.Select(p => p.DepartmentId).OfType<Guid>().Distinct().ToList();
        var departments = await _context.Departments.AsNoTracking()
            .Where(d => departmentIds.Contains(d.Id))
            .ToDictionaryAsync(d => d.Id, d => d.Name);

        return new GetPaperSourcesUseCaseOutput
        {
            Presets = PaperPresets.All.Select(p => new PaperPresetDto
            {
                Code = p.Code, Title = p.Title, Description = p.Description, SectionKinds = p.Blocks.Select(b => b.Kind).ToList(),
            }).ToList(),
            Copies = papers.Select(p => new PaperCopySourceDto
            {
                Id = p.Id,
                Title = p.Title,
                CampaignName = p.CampaignName,
                DepartmentName = p.DepartmentId is { } id ? departments.GetValueOrDefault(id) ?? string.Empty : PostAssessmentCampaignReader.ManagersTaskTitle,
                SectionKinds = kinds.Where(k => k.TemplateId == p.Id).Select(k => k.Kind).ToList(),
                UpdatedAt = p.UpdatedAt,
            }).ToList(),
        };
    }
}

public class GetPaperCourseQuestionsUseCaseInput
{
    public Guid TaskId { get; set; }
}

public sealed class PaperCourseQuestionDto
{
    public Guid Id { get; init; }
    public string ModuleTitle { get; init; } = string.Empty;
    public string Text { get; init; } = string.Empty;
    public List<PaperOptionDto> Options { get; init; } = new();
}

public sealed class PaperCourseQuestionsDto
{
    public string CourseCode { get; init; } = string.Empty;
    public string CourseTitle { get; init; } = string.Empty;
    /// <summary>A head who has not finished the course does not see its questions with the answers.</summary>
    public bool Locked { get; init; }
    public List<PaperCourseQuestionDto> Questions { get; init; } = new();
}

/// <summary>
/// The review questions of the courses the task's people finished for their positions, to copy into a block. Never the questions kept for the course final;
/// and a head who has not completed a course does not get its answers — they still have its entry test to take.
/// </summary>
public class GetPaperCourseQuestionsUseCase : IUseCase<GetPaperCourseQuestionsUseCaseInput, List<PaperCourseQuestionsDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly PostAssessmentAccess _access;
    private readonly PulseCatalogReader _catalog;
    private readonly PostAssessmentCampaignReader _campaigns;
    private readonly PaperEditor _editor;

    public GetPaperCourseQuestionsUseCase(IApplicationDbContext context, ICurrentUser currentUser, PostAssessmentAccess access,
        PulseCatalogReader catalog, PostAssessmentCampaignReader campaigns, PaperEditor editor)
    {
        _context = context;
        _currentUser = currentUser;
        _access = access;
        _catalog = catalog;
        _campaigns = campaigns;
        _editor = editor;
    }

    public async Task<List<PaperCourseQuestionsDto>> ExecuteAsync(GetPaperCourseQuestionsUseCaseInput input)
    {
        var organizationId = await _editor.OrganizationForAsync(input.TaskId);
        var task = await _editor.ReachableTaskAsync(organizationId, input.TaskId);
        var codes = (await _campaigns.TaskCoursesAsync(organizationId, task))
            .Select(c => c.Code)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var courses = (await _catalog.LoadAsync(organizationId))
            .Select(c => new { Id = c.CourseId, c.Title, Code = CourseCodes.Canonical(c.Code) })
            .Where(c => codes.Contains(c.Code))
            .GroupBy(c => c.Code, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .OrderBy(c => c.Code, StringComparer.OrdinalIgnoreCase)
            .ToList();
        // R&D and mentors know the course content: they write it or teach it.
        var open = _access.IsOwner || await _editor.ComposingAsync(task.Id) != null ? codes : await CompletedCodesAsync(organizationId, codes);
        var openIds = courses.Where(c => open.Contains(c.Code)).Select(c => c.Id).ToList();

        var questions = await (
                from link in _context.AssessmentQuestions.AsNoTracking()
                join assessment in _context.Assessments.AsNoTracking() on link.AssessmentId equals assessment.Id
                join question in _context.Questions.AsNoTracking() on link.QuestionId equals question.Id
                join module in _context.CourseModules.AsNoTracking() on assessment.ModuleId equals (Guid?)module.Id
                where openIds.Contains(assessment.CourseId) && assessment.AssessmentType == Statuses.AssessmentType.Quiz
                      && !question.IsFinalQuiz
                orderby module.SortOrder, link.SortOrder
                select new { assessment.CourseId, question.Id, question.Content, ModuleTitle = module.Title })
            .ToListAsync();
        var questionIds = questions.Select(q => q.Id).ToList();
        var options = (await _context.QuestionOptions.AsNoTracking()
                .Where(o => questionIds.Contains(o.QuestionId))
                .OrderBy(o => o.SortOrder)
                .Select(o => new { o.Id, o.QuestionId, o.Content, o.IsCorrect })
                .ToListAsync())
            .ToLookup(o => o.QuestionId);

        return courses.Select(c => new PaperCourseQuestionsDto
        {
            CourseCode = c.Code,
            CourseTitle = c.Title,
            Locked = !open.Contains(c.Code),
            Questions = questions.Where(q => q.CourseId == c.Id).Select(q => new PaperCourseQuestionDto
            {
                Id = q.Id,
                ModuleTitle = q.ModuleTitle,
                Text = q.Content,
                Options = options[q.Id].Select(o => new PaperOptionDto { Id = o.Id, Text = o.Content, IsCorrect = o.IsCorrect }).ToList(),
            }).ToList(),
        }).ToList();
    }

    private async Task<HashSet<string>> CompletedCodesAsync(Guid organizationId, IReadOnlyCollection<string> codes)
    {
        var employeeId = _currentUser.EmployeeId;
        var aliases = codes.SelectMany(CourseCodes.Aliases).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var completed = await (
                from enrollment in _context.Enrollments.AsNoTracking()
                join course in _context.Courses.AsNoTracking() on enrollment.CourseId equals course.Id
                where enrollment.EmployeeId == employeeId && course.OrganizationId == organizationId && aliases.Contains(course.Code)
                      && enrollment.CompletedAt != null
                select course.Code)
            .ToListAsync();
        return completed.Select(CourseCodes.Canonical).ToHashSet(StringComparer.OrdinalIgnoreCase);
    }
}
