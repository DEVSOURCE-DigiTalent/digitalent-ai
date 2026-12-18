using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// What R&amp;D or a mentor may reach through a request given to them (spec §4): the paper of the task while they write it,
/// the papers they were chosen to grade while they grade, and — read only — what they handled until the campaign ends
/// (Q26). Nothing else of the company: no list of employees, no report.
/// </summary>
public class PostAssessmentSupportScope
{
    private readonly IApplicationDbContext _context;

    public PostAssessmentSupportScope(IApplicationDbContext context)
    {
        _context = context;
    }

    /// <summary>The request on this task the user took and is working on.</summary>
    public async Task<PostAssessmentSupportRequest?> WorkingOnAsync(Guid taskId, Guid userId, bool compose) =>
        await _context.PostAssessmentSupportRequests.AsNoTracking()
            .Where(r => r.ManagerTaskId == taskId && r.HandlerUserId == userId && r.Status == Statuses.SupportRequest.InProgress
                        && (compose ? r.WantsCompose : r.WantsGrading))
            .FirstOrDefaultAsync();

    /// <summary>A request on this task the user handled or handles (working or done): enough to read what they did.</summary>
    public async Task<PostAssessmentSupportRequest?> HandledAsync(Guid taskId, Guid userId) =>
        await _context.PostAssessmentSupportRequests.AsNoTracking()
            .Where(r => r.ManagerTaskId == taskId && r.HandlerUserId == userId
                        && (r.Status == Statuses.SupportRequest.InProgress || r.Status == Statuses.SupportRequest.Done))
            .OrderByDescending(r => r.Status == Statuses.SupportRequest.InProgress)
            .FirstOrDefaultAsync();

    /// <summary>The people grading this task's papers for the person who runs it now (a grading request being worked on).</summary>
    public async Task<HashSet<Guid>> ActiveGradersAsync(Guid taskId) =>
        (await _context.PostAssessmentSupportRequests.AsNoTracking()
            .Where(r => r.ManagerTaskId == taskId && r.WantsGrading && r.Status == Statuses.SupportRequest.InProgress
                        && r.HandlerUserId != null)
            .Select(r => r.HandlerUserId!.Value)
            .ToListAsync())
        .ToHashSet();

    /// <summary>Per task, the people grading for the person who runs it.</summary>
    public async Task<Dictionary<Guid, HashSet<Guid>>> ActiveGradersAsync(IReadOnlyCollection<Guid> taskIds) =>
        (await _context.PostAssessmentSupportRequests.AsNoTracking()
            .Where(r => taskIds.Contains(r.ManagerTaskId) && r.WantsGrading && r.Status == Statuses.SupportRequest.InProgress
                        && r.HandlerUserId != null)
            .Select(r => new { r.ManagerTaskId, UserId = r.HandlerUserId!.Value })
            .ToListAsync())
        .GroupBy(r => r.ManagerTaskId)
        .ToDictionary(g => g.Key, g => g.Select(r => r.UserId).ToHashSet());

    /// <summary>Who grades this paper: its chosen reviewer when they are grading for the task now, else whoever runs it.</summary>
    public static Guid? ExternalReviewerOf(TaskAssignment assignment, IReadOnlySet<Guid> activeGraders) =>
        activeGraders.Contains(assignment.ReviewerUserId) ? assignment.ReviewerUserId : null;
}
