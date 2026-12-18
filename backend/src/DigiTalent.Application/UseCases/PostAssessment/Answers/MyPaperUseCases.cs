using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>A paper given to the caller, as the list and the home page show it.</summary>
public class MyPaperDto
{
    public Guid Id { get; init; }
    public string Title { get; init; } = string.Empty;
    public string CampaignName { get; init; } = string.Empty;
    /// <summary>ASSIGNED | IN_PROGRESS | SUBMITTED | PASSED | FAILED | EXPIRED | CANCELLED (graded, not published = SUBMITTED).</summary>
    public string Status { get; init; } = string.Empty;
    public DateTimeOffset AssignedAt { get; init; }
    public DateTimeOffset DueAt { get; init; }
    public bool Reopened { get; init; }
    public bool Overdue { get; init; }
    public DateTimeOffset? SubmittedAt { get; init; }
    public string? CancelReason { get; init; }
    public List<string> SectionKinds { get; init; } = new();
    /// <summary>Once the results are published.</summary>
    public decimal? Score { get; init; }
    public DateTimeOffset? PublishedAt { get; init; }
}

public sealed class MyPaperAnswerDto
{
    public Guid SectionId { get; init; }
    public string? Text { get; init; }
    /// <summary>Question → option picked, once submitted.</summary>
    public Dictionary<Guid, Guid> Choices { get; init; } = new();
    public List<AnswerFileDto> Files { get; init; } = new();
}

public sealed class MyPaperDetailDto : MyPaperDto
{
    public string Instructions { get; init; } = string.Empty;
    public string Objective { get; init; } = string.Empty;
    public string? AssignedByName { get; init; }
    public bool CanAnswer { get; init; }
    /// <summary>Empty until the employee starts; never holds the right answers.</summary>
    public List<PaperSectionDto> Sections { get; init; } = new();
    public List<MyPaperAnswerDto> Answers { get; init; } = new();
    /// <summary>EM-19, only once the results are published.</summary>
    public MyPaperResultDto? Result { get; init; }
}

public class GetMyPapersUseCaseInput
{
}

/// <summary>EM-17: the papers given to the caller, what is left to do first. A paper taken back leaves the list.</summary>
public class GetMyPapersUseCase : IUseCase<GetMyPapersUseCaseInput, List<MyPaperDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly PostAssessmentAssignments _assignments;
    private readonly TimeProvider _clock;

    public GetMyPapersUseCase(IApplicationDbContext context, ICurrentUser currentUser, PostAssessmentAssignments assignments, TimeProvider clock)
    {
        _context = context;
        _currentUser = currentUser;
        _assignments = assignments;
        _clock = clock;
    }

    public async Task<List<MyPaperDto>> ExecuteAsync(GetMyPapersUseCaseInput input)
    {
        var organizationId = _currentUser.GetRequiredOrganizationId();
        // The home page asks this for everyone: nothing to show while the feature is closed, never an error there.
        if (_currentUser.EmployeeId is not { } employeeId || await PostAssessmentAccess.IsTrialLimitedAsync(_context, organizationId))
        {
            return new List<MyPaperDto>();
        }
        var rows = await (
                from assignment in _context.TaskAssignments.AsNoTracking()
                join campaign in _context.PostAssessmentCampaigns.AsNoTracking() on assignment.CampaignId equals (Guid?)campaign.Id
                where assignment.EmployeeId == employeeId && campaign.OrganizationId == organizationId
                      && assignment.Status != Statuses.TaskAssignment.Cancelled
                select new { Assignment = assignment, CampaignName = campaign.Name })
            .ToListAsync();
        var paperIds = rows.Select(r => r.Assignment.TaskTemplateId).OfType<Guid>().Distinct().ToList();
        var kinds = (await _context.PaperSections.AsNoTracking()
                .Where(s => paperIds.Contains(s.TemplateId) && s.Status == Statuses.PaperSection.Active)
                .OrderBy(s => s.SortOrder)
                .Select(s => new { s.TemplateId, s.Kind })
                .ToListAsync())
            .ToLookup(s => s.TemplateId, s => s.Kind);
        var submitted = await _assignments.SubmittedAtAsync(rows.Select(r => r.Assignment.Id).ToList());
        var grades = await _assignments.GradesAsync(rows.Where(r => r.Assignment.PublishedAt != null).Select(r => r.Assignment.Id).ToList());
        var now = _clock.GetUtcNow();

        return rows
            .Select(r => new MyPaperDto
            {
                Id = r.Assignment.Id,
                Title = r.Assignment.TitleSnapshot,
                CampaignName = r.CampaignName,
                Status = MyPaperResult.PublicStatus(r.Assignment),
                AssignedAt = r.Assignment.AssignedAt,
                DueAt = PostAssessmentAssignments.DueOf(r.Assignment),
                Reopened = r.Assignment.ReopenedUntil != null,
                Overdue = PostAssessmentAssignments.IsPending(r.Assignment.Status) && now > PostAssessmentAssignments.DueOf(r.Assignment),
                SubmittedAt = submitted.TryGetValue(r.Assignment.Id, out var at) ? at : null,
                SectionKinds = r.Assignment.TaskTemplateId is { } paperId ? kinds[paperId].ToList() : new List<string>(),
                Score = r.Assignment.PublishedAt != null ? grades.GetValueOrDefault(r.Assignment.Id)?.OverallScore : null,
                PublishedAt = r.Assignment.PublishedAt,
            })
            .OrderBy(p => !PostAssessmentAssignments.IsPending(p.Status) ? 2 : p.Overdue ? 1 : 0)
            .ThenBy(p => PostAssessmentAssignments.IsPending(p.Status) ? p.DueAt : DateTimeOffset.MaxValue)
            .ThenByDescending(p => p.SubmittedAt)
            .ToList();
    }
}

public class GetMyPaperUseCaseInput
{
    public Guid AssignmentId { get; set; }
}

/// <summary>EM-18: the caller's own paper. The blocks come once it is started, without the right answers.</summary>
public class GetMyPaperUseCase : IUseCase<GetMyPaperUseCaseInput, MyPaperDetailDto>
{
    private readonly IApplicationDbContext _context;
    private readonly AnswerWorkspace _workspace;
    private readonly PaperReader _reader;
    private readonly PostAssessmentAssignments _assignments;
    private readonly TimeProvider _clock;

    public GetMyPaperUseCase(IApplicationDbContext context, AnswerWorkspace workspace, PaperReader reader,
        PostAssessmentAssignments assignments, TimeProvider clock)
    {
        _context = context;
        _workspace = workspace;
        _reader = reader;
        _assignments = assignments;
        _clock = clock;
    }

    public async Task<MyPaperDetailDto> ExecuteAsync(GetMyPaperUseCaseInput input)
    {
        var work = await _workspace.LoadAsync(input.AssignmentId);
        var assignment = work.Assignment;
        var sections = assignment.TaskTemplateId is { } paperId ? await _reader.SectionsAsync(paperId) : new List<PaperSection>();
        var visible = assignment.Status != Statuses.TaskAssignment.Cancelled && assignment.StartedAt != null;
        var result = await MyPaperResult.LoadAsync(_context, assignment, work.Campaign, sections);
        var due = PostAssessmentAssignments.DueOf(assignment);
        var submitted = await _assignments.SubmittedAtAsync(new[] { assignment.Id });
        var author = await _context.Employees.AsNoTracking()
                         .Where(e => e.UserId == assignment.AssignedByUserId)
                         .Select(e => e.FullName)
                         .FirstOrDefaultAsync()
                     ?? await _context.Users.AsNoTracking()
                         .Where(u => u.Id == assignment.AssignedByUserId)
                         .Select(u => u.DisplayName)
                         .FirstOrDefaultAsync();

        return new MyPaperDetailDto
        {
            Id = assignment.Id,
            Title = assignment.TitleSnapshot,
            CampaignName = work.Campaign.Name,
            Status = MyPaperResult.PublicStatus(assignment),
            AssignedAt = assignment.AssignedAt,
            DueAt = due,
            Reopened = assignment.ReopenedUntil != null,
            Overdue = PostAssessmentAssignments.IsPending(assignment.Status) && _clock.GetUtcNow() > due,
            SubmittedAt = submitted.TryGetValue(assignment.Id, out var at) ? at : null,
            CancelReason = assignment.CancelReason,
            SectionKinds = sections.Select(s => s.Kind).ToList(),
            Instructions = assignment.DescriptionSnapshot,
            Objective = work.Campaign.Objective,
            AssignedByName = author,
            CanAnswer = _workspace.CanAnswer(work),
            Sections = visible ? await SectionsAsync(sections) : new List<PaperSectionDto>(),
            Answers = visible ? await AnswersAsync(assignment.Id, sections) : new List<MyPaperAnswerDto>(),
            Score = result?.OverallScore,
            PublishedAt = assignment.PublishedAt,
            Result = result,
        };
    }

    private async Task<List<PaperSectionDto>> SectionsAsync(List<PaperSection> sections)
    {
        var files = await _reader.FilesAsync(sections.Select(s => s.MaterialFileId));
        return sections.Select(s => PaperReader.SectionDto(s, files, withAnswers: false)).ToList();
    }

    private async Task<List<MyPaperAnswerDto>> AnswersAsync(Guid assignmentId, List<PaperSection> sections)
    {
        var files = await _workspace.FilesAsync(assignmentId);
        var responses = await (
                from response in _context.TaskSectionResponses.AsNoTracking()
                join submission in _context.TaskSubmissions.AsNoTracking() on response.SubmissionId equals submission.Id
                where submission.TaskAssignmentId == assignmentId && submission.Status != Statuses.TaskSubmission.Superseded
                select response)
            .ToListAsync();
        var responseIds = responses.Select(r => r.Id).ToList();
        var choices = (await _context.TaskChoiceAnswers.AsNoTracking().Where(c => responseIds.Contains(c.ResponseId)).ToListAsync())
            .ToLookup(c => c.ResponseId);
        return sections.Select(s =>
        {
            var response = responses.FirstOrDefault(r => r.SectionId == s.Id);
            return new MyPaperAnswerDto
            {
                SectionId = s.Id,
                Text = response?.AnswerText,
                Choices = response == null
                    ? new Dictionary<Guid, Guid>()
                    : choices[response.Id].Where(c => c.OptionId != null).ToDictionary(c => c.QuestionId, c => c.OptionId!.Value),
                Files = files.GetValueOrDefault(s.Id) ?? new List<AnswerFileDto>(),
            };
        }).ToList();
    }
}

public class StartMyPaperUseCaseInput
{
    public Guid AssignmentId { get; set; }
}

/// <summary>"Bắt đầu làm": the blocks appear, whoever gave the paper sees it is being done.</summary>
public class StartMyPaperUseCase : IUseCase<StartMyPaperUseCaseInput, MyPaperDetailDto>
{
    private readonly IApplicationDbContext _context;
    private readonly AnswerWorkspace _workspace;
    private readonly IUseCase<GetMyPaperUseCaseInput, MyPaperDetailDto> _get;
    private readonly TimeProvider _clock;

    public StartMyPaperUseCase(IApplicationDbContext context, AnswerWorkspace workspace,
        IUseCase<GetMyPaperUseCaseInput, MyPaperDetailDto> get, TimeProvider clock)
    {
        _context = context;
        _workspace = workspace;
        _get = get;
        _clock = clock;
    }

    public async Task<MyPaperDetailDto> ExecuteAsync(StartMyPaperUseCaseInput input)
    {
        await _context.InSerializableTransactionAsync(async () =>
        {
            var work = await _workspace.LoadAsync(input.AssignmentId, tracking: true);
            _workspace.EnsureOpen(work, started: false);
            if (work.Assignment.Status == Statuses.TaskAssignment.Assigned)
            {
                work.Assignment.Status = Statuses.TaskAssignment.InProgress;
                work.Assignment.StartedAt = _clock.GetUtcNow();
                await _context.SaveChangesAsync();
            }
            return true;
        });
        return await _get.ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = input.AssignmentId });
    }
}
