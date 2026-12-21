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

/// <summary>Loads one paper handed out by a task the caller runs, still to be submitted, to change it.</summary>
public class AssignmentEditor
{
    private readonly IApplicationDbContext _context;
    private readonly PaperEditor _editor;

    public AssignmentEditor(IApplicationDbContext context, PaperEditor editor)
    {
        _context = context;
        _editor = editor;
    }

    public async Task<(PaperWork Work, TaskAssignment Assignment)> PendingAsync(Guid organizationId, Guid taskId, Guid assignmentId)
    {
        var work = await _editor.LoadAsync(organizationId, taskId);
        var assignment = await _context.TaskAssignments.FirstOrDefaultAsync(a => a.Id == assignmentId && a.ManagerTaskId == taskId)
                         ?? throw new NotFoundException("Không tìm thấy bài đã giao.");
        if (!PostAssessmentAssignments.IsPending(assignment.Status))
        {
            throw assignment.Status == Statuses.TaskAssignment.Cancelled
                ? new ConflictException("Bài này đã được thu hồi.", "status", "ASSIGNMENT_CANCELLED")
                : new ConflictException("Nhân viên đã nộp bài này.", "status", "ALREADY_SUBMITTED");
        }
        return (work, assignment);
    }

    /// <summary>A reason somebody else reads: at least 10 characters, with words.</summary>
    public static void RequireReason<T>(IRuleBuilderInitial<T, string?> rule) => rule.Cascade(CascadeMode.Stop)
        .Must(r => (r ?? string.Empty).Trim().Length >= PostAssessments.ReasonMinLength)
        .WithMessage($"Lý do cần ít nhất {PostAssessments.ReasonMinLength} ký tự.")
        .Must(PostAssessmentText.HasWords).WithMessage("Ghi lý do bằng chữ.")
        .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage)
        .MaximumLength(PostAssessments.ReasonMaxLength).WithMessage($"Lý do tối đa {PostAssessments.ReasonMaxLength} ký tự.");
}

public class ReopenAssignmentUseCaseInput
{
    [JsonIgnore]
    public Guid TaskId { get; set; }
    [JsonIgnore]
    public Guid AssignmentId { get; set; }
    /// <summary>The new last day to submit.</summary>
    public DateOnly Until { get; set; }
    public string? Reason { get; set; }
}

public class ReopenAssignmentUseCaseValidator : AbstractValidator<ReopenAssignmentUseCaseInput>
{
    public ReopenAssignmentUseCaseValidator()
    {
        RuleFor(x => x.Until).Must(PostAssessmentCampaignFormValidator.IsRealDay)
            .WithMessage(PostAssessmentCampaignFormValidator.DayInvalidMessage);
        AssignmentEditor.RequireReason(RuleFor(x => x.Reason));
    }
}

/// <summary>One person gets more time, at most until the campaign's review due date, with a reason kept on the paper.</summary>
public class ReopenAssignmentUseCase : IUseCase<ReopenAssignmentUseCaseInput, List<AssignmentDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly AssignmentEditor _editor;
    private readonly PostAssessmentAssignments _assignments;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;

    public ReopenAssignmentUseCase(IApplicationDbContext context, PostAssessmentAccess access, AssignmentEditor editor,
        PostAssessmentAssignments assignments, IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _editor = editor;
        _assignments = assignments;
        _audit = audit;
        _clock = clock;
    }

    public async Task<List<AssignmentDto>> ExecuteAsync(ReopenAssignmentUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var (title, before) = await _context.InSerializableTransactionAsync(() => ReopenAsync(organizationId, input));
        await _audit.LogAsync(PostAssessments.AuditAction.Reopened, PostAssessments.AssignmentEntity, input.AssignmentId,
            oldValues: new { dueAt = before }, newValues: new { until = input.Until, reason = input.Reason!.Trim() }, entityLabel: title);
        return await _assignments.ListAsync(input.TaskId, _access.CallerEmployeeId);
    }

    private async Task<(string Title, DateTimeOffset Before)> ReopenAsync(Guid organizationId, ReopenAssignmentUseCaseInput input)
    {
        var (work, assignment) = await _editor.PendingAsync(organizationId, input.TaskId, input.AssignmentId);
        var until = PostAssessmentCalendar.EndOf(input.Until);
        var before = PostAssessmentAssignments.DueOf(assignment);
        if (until <= before || until <= _clock.GetUtcNow() || until > work.Campaign.ReviewDueAt)
        {
            throw new BadRequestException(
                $"Hạn mới phải sau {PostAssessmentAssignments.Day(before)} và không quá {PostAssessmentAssignments.Day(work.Campaign.ReviewDueAt)} (hạn chấm của đợt).",
                "until", "REOPEN_INVALID");
        }
        assignment.ReopenedUntil = until;
        assignment.ReopenedByUserId = _access.CallerUserId;
        assignment.ReopenReason = input.Reason!.Trim();
        await _assignments.NotifyReopenedAsync(assignment);
        await _context.SaveChangesAsync();
        return (assignment.TitleSnapshot, before);
    }
}

public class CancelAssignmentUseCaseInput
{
    [JsonIgnore]
    public Guid TaskId { get; set; }
    [JsonIgnore]
    public Guid AssignmentId { get; set; }
    public string? Reason { get; set; }
}

public class CancelAssignmentUseCaseValidator : AbstractValidator<CancelAssignmentUseCaseInput>
{
    public CancelAssignmentUseCaseValidator()
    {
        AssignmentEditor.RequireReason(RuleFor(x => x.Reason));
    }
}

/// <summary>
/// Takes back a paper not submitted yet. Once nobody has it any more, the task is to hand out again and its paper can be
/// changed.
/// </summary>
public class CancelAssignmentUseCase : IUseCase<CancelAssignmentUseCaseInput, List<AssignmentDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly AssignmentEditor _editor;
    private readonly PostAssessmentAssignments _assignments;
    private readonly IAuditService _audit;

    public CancelAssignmentUseCase(IApplicationDbContext context, PostAssessmentAccess access, AssignmentEditor editor,
        PostAssessmentAssignments assignments, IAuditService audit)
    {
        _context = context;
        _access = access;
        _editor = editor;
        _assignments = assignments;
        _audit = audit;
    }

    public async Task<List<AssignmentDto>> ExecuteAsync(CancelAssignmentUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var title = await _context.InSerializableTransactionAsync(() => CancelAsync(organizationId, input));
        await _audit.LogAsync(PostAssessments.AuditAction.AssignmentCancelled, PostAssessments.AssignmentEntity, input.AssignmentId,
            newValues: new { Status = Statuses.TaskAssignment.Cancelled, reason = input.Reason!.Trim() }, entityLabel: title);
        return await _assignments.ListAsync(input.TaskId, _access.CallerEmployeeId);
    }

    private async Task<string> CancelAsync(Guid organizationId, CancelAssignmentUseCaseInput input)
    {
        var (work, assignment) = await _editor.PendingAsync(organizationId, input.TaskId, input.AssignmentId);
        assignment.Status = Statuses.TaskAssignment.Cancelled;
        assignment.CancelReason = input.Reason!.Trim();
        var others = await _context.TaskAssignments.AsNoTracking()
            .AnyAsync(a => a.ManagerTaskId == input.TaskId && a.Id != assignment.Id && a.Status != Statuses.TaskAssignment.Cancelled);
        if (!others)
        {
            work.Task.Status = Statuses.PostAssessmentTask.Open;
            if (work.Paper != null)
            {
                work.Paper.LockedAt = null;
                work.Paper.Status = Statuses.TaskTemplate.Draft;
            }
        }
        await _assignments.NotifyCancelledAsync(new[] { assignment }, assignment.CancelReason);
        await _context.SaveChangesAsync();
        return assignment.TitleSnapshot;
    }
}
