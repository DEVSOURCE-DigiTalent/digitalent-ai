using System.Text.Json.Serialization;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class AssignPaperUseCaseInput
{
    [JsonIgnore]
    public Guid TaskId { get; set; }
    public List<Guid> EmployeeIds { get; set; } = new();
    /// <summary>The last day to submit (Vietnam time, until 23:59:59).</summary>
    public DateOnly DueDate { get; set; }
}

public class AssignPaperUseCaseValidator : AbstractValidator<AssignPaperUseCaseInput>
{
    public AssignPaperUseCaseValidator()
    {
        RuleFor(x => x.EmployeeIds).NotEmpty().WithMessage("Chọn ít nhất một người làm bài.");
        RuleFor(x => x.DueDate).Must(PostAssessmentCampaignFormValidator.IsRealDay)
            .WithMessage(PostAssessmentCampaignFormValidator.DayInvalidMessage);
    }
}

public sealed class AssignPaperUseCaseOutput
{
    public int AssignedCount { get; init; }
}

/// <summary>
/// Hands the paper of a task to the people picked: all or nothing. From then on the paper cannot be changed (R13); more
/// people may be added until the campaign's assign due date.
/// </summary>
public class AssignPaperUseCase : IUseCase<AssignPaperUseCaseInput, AssignPaperUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly PostAssessmentAccess _access;
    private readonly PaperEditor _editor;
    private readonly PaperReader _reader;
    private readonly PostAssessmentEligibility _eligibility;
    private readonly PostAssessmentAssignments _assignments;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;

    public AssignPaperUseCase(IApplicationDbContext context, ICurrentUser currentUser, PostAssessmentAccess access, PaperEditor editor,
        PaperReader reader, PostAssessmentEligibility eligibility, PostAssessmentAssignments assignments, IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _currentUser = currentUser;
        _access = access;
        _editor = editor;
        _reader = reader;
        _eligibility = eligibility;
        _assignments = assignments;
        _audit = audit;
        _clock = clock;
    }

    public async Task<AssignPaperUseCaseOutput> ExecuteAsync(AssignPaperUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var employeeIds = input.EmployeeIds.Distinct().ToList();
        var title = await _context.InSerializableTransactionAsync(() => AssignAsync(organizationId, input, employeeIds));
        await _audit.LogAsync(PostAssessments.AuditAction.Assigned, PostAssessments.TaskEntity, input.TaskId,
            newValues: new { employeeIds, dueDate = input.DueDate }, entityLabel: title);
        return new AssignPaperUseCaseOutput { AssignedCount = employeeIds.Count };
    }

    private async Task<string> AssignAsync(Guid organizationId, AssignPaperUseCaseInput input, List<Guid> employeeIds)
    {
        var work = await _editor.LoadAsync(organizationId, input.TaskId);
        var now = _clock.GetUtcNow();
        if (now > work.Campaign.AssignDueAt)
        {
            throw new ConflictException(
                $"Hạn giao bài của đợt là {PostAssessmentAssignments.Day(work.Campaign.AssignDueAt)}. Chủ doanh nghiệp dời hạn thì mới giao tiếp được.",
                "dueDate", "ASSIGN_WINDOW_CLOSED");
        }
        var paper = work.Paper ?? throw new BadRequestException("Soạn bài trước khi giao.", "paper", "PAPER_INCOMPLETE");
        var problems = PaperChecker.Problems(work.Sections, work.Criteria, await _reader.CompetencyNamesAsync(work.Campaign.Criteria));
        if (problems.Count > 0)
        {
            throw new BadRequestException($"Bài còn {problems.Count} mục chưa xong: {problems[0].Message}", "paper", "PAPER_INCOMPLETE");
        }
        var dueAt = PostAssessmentCalendar.EndOf(input.DueDate);
        if (dueAt <= now || dueAt > work.Campaign.SubmitDueAt)
        {
            throw new BadRequestException(
                $"Hạn nộp phải từ hôm nay đến {PostAssessmentAssignments.Day(work.Campaign.SubmitDueAt)} (hạn nộp bài của đợt).",
                "dueDate", "TASK_DUE_OUTSIDE_CAMPAIGN");
        }
        await EnsureAssignableAsync(organizationId, work, employeeIds);

        var userId = _currentUser.UserId ?? throw new ForbiddenException("Bạn cần đăng nhập lại.");
        var created = employeeIds.Select(employeeId => new TaskAssignment
        {
            TaskTemplateId = paper.Id,
            EmployeeId = employeeId,
            AssignedByUserId = userId,
            ReviewerUserId = userId,
            AssignedAt = now,
            DueAt = dueAt,
            Status = Statuses.TaskAssignment.Assigned,
            CampaignId = work.Campaign.Id,
            ManagerTaskId = work.Task.Id,
            TitleSnapshot = paper.Title,
            DescriptionSnapshot = paper.Description,
        }).ToList();
        _context.TaskAssignments.AddRange(created);
        paper.LockedAt ??= now;
        paper.Status = Statuses.TaskTemplate.Active;
        work.Task.Status = Statuses.PostAssessmentTask.Assigned;
        await _assignments.NotifyAssignedAsync(work.Campaign, created);
        await _context.SaveChangesAsync();
        return paper.Title;
    }

    /// <summary>Everyone picked may be assessed by this task, right now; the message names who may not and why.</summary>
    private async Task EnsureAssignableAsync(Guid organizationId, PaperWork work, List<Guid> employeeIds)
    {
        if (_access.CallerEmployeeId is { } self && employeeIds.Contains(self))
        {
            throw new BadRequestException("Bạn không tự giao bài cho mình được.", "employeeIds", "SELF_ASSESSMENT");
        }
        var people = await _context.Employees.AsNoTracking()
            .Where(e => e.OrganizationId == organizationId && employeeIds.Contains(e.Id))
            .Select(e => new { e.Id, e.FullName, e.DepartmentId })
            .ToDictionaryAsync(e => e.Id);
        string NamesOf(IEnumerable<Guid> ids) =>
            string.Join(", ", ids.Select(id => people.GetValueOrDefault(id)?.FullName ?? "một người không có trong công ty").Distinct().Take(5));

        var given = await _context.TaskAssignments.AsNoTracking()
            .Where(a => a.CampaignId == work.Campaign.Id && a.Status != Statuses.TaskAssignment.Cancelled && employeeIds.Contains(a.EmployeeId))
            .Select(a => a.EmployeeId)
            .ToListAsync();
        if (given.Count > 0)
        {
            throw new ConflictException($"Đã có bài trong đợt này: {NamesOf(given)}.", "employeeIds", "DUPLICATE_ASSIGNMENT");
        }

        var codes = await _context.PostAssessmentCampaignCourses.AsNoTracking()
            .Where(c => c.CampaignId == work.Campaign.Id)
            .Select(c => c.CourseCode)
            .ToListAsync();
        var departmentIds = work.Task.DepartmentId is { } departmentId
            ? new List<Guid> { departmentId }
            : await _context.PostAssessmentCampaignDepartments.AsNoTracking()
                .Where(d => d.CampaignId == work.Campaign.Id)
                .Select(d => d.DepartmentId)
                .ToListAsync();
        var pools = await _eligibility.ComputeAsync(organizationId, codes, work.Campaign.CompletedFrom, departmentIds);
        var eligible = (work.Task.DepartmentId is { } id
                ? pools.Departments.GetValueOrDefault(id)?.Eligible ?? new List<PostAssessmentPerson>()
                : pools.Managers)
            .Select(p => p.EmployeeId)
            .ToHashSet();
        var refused = employeeIds.Where(e => !eligible.Contains(e)).ToList();
        if (refused.Count == 0)
        {
            return;
        }
        var outside = refused
            .Where(e => !people.TryGetValue(e, out var person)
                        || (work.Task.DepartmentId != null && person.DepartmentId != work.Task.DepartmentId))
            .ToList();
        throw outside.Count > 0
            ? new BadRequestException($"Không thuộc bộ phận này: {NamesOf(outside)}.", "employeeIds", "EMPLOYEE_NOT_IN_DEPARTMENT")
            : new BadRequestException($"Chưa học xong khóa của đợt hoặc tài khoản không đăng nhập được: {NamesOf(refused)}.",
                "employeeIds", "COURSE_NOT_COMPLETED");
    }
}
