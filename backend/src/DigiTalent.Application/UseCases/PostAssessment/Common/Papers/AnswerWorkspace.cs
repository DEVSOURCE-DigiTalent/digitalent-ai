using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>An employee's paper with the campaign and the task it belongs to.</summary>
public sealed record AnswerWork(Guid OrganizationId, TaskAssignment Assignment, PostAssessmentCampaign Campaign, PostAssessmentManagerTask Task);

/// <summary>
/// What an employee does with their own paper: only theirs, only once started, only while the campaign runs and their due
/// date is ahead. The answers are files (stored as they come) and the text / choices sent with the submission.
/// </summary>
public class AnswerWorkspace
{
    public const string NotFoundMessage = "Không tìm thấy bài đánh giá.";

    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PaperReader _reader;
    private readonly TimeProvider _clock;

    public AnswerWorkspace(IApplicationDbContext context, PostAssessmentAccess access, PaperReader reader, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _reader = reader;
        _clock = clock;
    }

    public async Task<AnswerWork> LoadAsync(Guid assignmentId, bool tracking = false)
    {
        var organizationId = await _access.OrganizationAsync();
        var employeeId = _access.CallerEmployeeId ?? throw new NotFoundException(NotFoundMessage);
        var mode = tracking ? QueryTrackingBehavior.TrackAll : QueryTrackingBehavior.NoTracking;
        var assignment = await _context.TaskAssignments.AsTracking(mode)
                             .FirstOrDefaultAsync(a => a.Id == assignmentId && a.EmployeeId == employeeId && a.CampaignId != null)
                         ?? throw new NotFoundException(NotFoundMessage);
        var campaign = await _context.PostAssessmentCampaigns.AsNoTracking()
                           .FirstOrDefaultAsync(c => c.Id == assignment.CampaignId && c.OrganizationId == organizationId)
                       ?? throw new NotFoundException(NotFoundMessage);
        var task = await _context.PostAssessmentManagerTasks.AsNoTracking().FirstAsync(t => t.Id == assignment.ManagerTaskId);
        return new AnswerWork(organizationId, assignment, campaign, task);
    }

    /// <summary>The paper may be worked on now; says why not otherwise.</summary>
    public void EnsureOpen(AnswerWork work, bool started = true)
    {
        if (!PostAssessmentAssignments.IsPending(work.Assignment.Status))
        {
            throw work.Assignment.Status == Statuses.TaskAssignment.Cancelled
                ? new ConflictException("Bài này đã được thu hồi.", "status", "ASSIGNMENT_CANCELLED")
                : new ConflictException("Bạn đã nộp bài này.", "status", "ALREADY_SUBMITTED");
        }
        if (work.Campaign.Status != Statuses.PostAssessmentCampaign.Open)
        {
            throw new ConflictException("Đợt đánh giá không còn chạy.", "status", "CAMPAIGN_NOT_OPEN");
        }
        if (_clock.GetUtcNow() > PostAssessmentAssignments.DueOf(work.Assignment))
        {
            throw new ConflictException("Đã hết hạn nộp bài. Nhờ người giao bài gia hạn nếu cần.", "status", "SUBMISSION_CLOSED");
        }
        if (started && work.Assignment.Status != Statuses.TaskAssignment.InProgress)
        {
            throw new ConflictException("Bấm “Bắt đầu làm” trước.", "status", "NOT_STARTED");
        }
    }

    public bool CanAnswer(AnswerWork work) =>
        PostAssessmentAssignments.IsPending(work.Assignment.Status) && work.Campaign.Status == Statuses.PostAssessmentCampaign.Open
        && _clock.GetUtcNow() <= PostAssessmentAssignments.DueOf(work.Assignment);

    /// <summary>A block of this paper with how it is answered.</summary>
    public async Task<(PaperSection Section, PaperSettingsDto Settings)> SectionAsync(AnswerWork work, Guid sectionId)
    {
        var section = await _context.PaperSections.AsNoTracking()
                          .FirstOrDefaultAsync(s => s.Id == sectionId && s.TemplateId == work.Assignment.TaskTemplateId
                                                    && s.Status == Statuses.PaperSection.Active)
                      ?? throw new NotFoundException("Không tìm thấy phần này trong bài.");
        return (section, PaperSettings.Parse(section.Kind, section.Settings));
    }

    /// <summary>What the employee handed in or is preparing, in one block: the documents, or the recording that counts.</summary>
    public async Task<Dictionary<Guid, List<AnswerFileDto>>> FilesAsync(Guid assignmentId)
    {
        var rows = await _context.TaskAnswerFiles.AsNoTracking()
            .Where(f => f.AssignmentId == assignmentId && f.Status != Statuses.AnswerFile.Removed)
            .OrderBy(f => f.CreatedAt)
            .ToListAsync();
        var files = await _reader.FilesAsync(rows.Where(r => r.Status == Statuses.AnswerFile.Ready).Select(r => r.FileObjectId));
        return rows.GroupBy(r => r.SectionId).ToDictionary(g => g.Key, g => Counting(g.ToList())
            .Select(r => new AnswerFileDto
            {
                Id = r.Id,
                Kind = r.Kind,
                DurationMs = r.DurationMs,
                File = r.FileObjectId is { } id ? files.GetValueOrDefault(id) : null,
            })
            .ToList());
    }

    /// <summary>The files that make the answer: every document, or the last recording uploaded whole.</summary>
    public static List<TaskAnswerFile> Counting(IReadOnlyCollection<TaskAnswerFile> rows)
    {
        var documents = rows.Where(r => r.TakeNo == 0 && r.Status == Statuses.AnswerFile.Ready).ToList();
        if (documents.Count > 0)
        {
            return documents;
        }
        return rows.Where(r => r.TakeNo > 0 && r.Status != Statuses.AnswerFile.Removed)
            .GroupBy(r => r.TakeNo)
            .Where(g => g.All(r => r.Status == Statuses.AnswerFile.Ready))
            .OrderByDescending(g => g.Key)
            .Select(g => g.OrderBy(r => r.Kind).ToList())
            .FirstOrDefault() ?? new List<TaskAnswerFile>();
    }

    /// <summary>The n-th recording of a block; it counts once every track of it is whole.</summary>
    public async Task<int> NextTakeAsync(Guid assignmentId, Guid sectionId) =>
        (await _context.TaskAnswerFiles.AsNoTracking()
            .Where(f => f.AssignmentId == assignmentId && f.SectionId == sectionId)
            .Select(f => (int?)f.TakeNo)
            .MaxAsync() ?? 0) + 1;

    /// <summary>
    /// Takes recordings out of the answer: REMOVED rows. Returns the contents to delete once this is saved.
    /// </summary>
    public async Task<List<string>> RemoveTakesAsync(Guid assignmentId, Guid sectionId, Func<TaskAnswerFile, bool> which)
    {
        var rows = (await _context.TaskAnswerFiles
                .Where(f => f.AssignmentId == assignmentId && f.SectionId == sectionId && f.TakeNo > 0
                            && f.Status != Statuses.AnswerFile.Removed)
                .ToListAsync())
            .Where(which)
            .ToList();
        foreach (var row in rows)
        {
            row.Status = Statuses.AnswerFile.Removed;
        }
        return await PathsAsync(rows);
    }

    public async Task<List<string>> PathsAsync(IEnumerable<TaskAnswerFile> rows)
    {
        var ids = rows.Select(r => r.FileObjectId).OfType<Guid>().ToList();
        return await _context.FileObjects.AsNoTracking().Where(f => ids.Contains(f.Id)).Select(f => f.ObjectKey).ToListAsync();
    }
}
