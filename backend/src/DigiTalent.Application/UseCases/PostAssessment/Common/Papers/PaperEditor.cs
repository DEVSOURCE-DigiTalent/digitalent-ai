using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>A task with everything an action on its paper needs, loaded to be changed.</summary>
public sealed class PaperWork
{
    public Guid OrganizationId { get; init; }
    public PostAssessmentManagerTask Task { get; init; } = null!;
    public PostAssessmentCampaign Campaign { get; init; } = null!;
    /// <summary>Null = the task has no paper yet.</summary>
    public PracticalTaskTemplate? Paper { get; init; }
    /// <summary>The blocks in order.</summary>
    public List<PaperSection> Sections { get; init; } = new();

    public IReadOnlyList<PostAssessmentCriterion> Criteria => Campaign.Criteria.OrderBy(c => c.SortOrder).ToList();

    public PaperSection Section(Guid id) => Sections.FirstOrDefault(s => s.Id == id)
                                            ?? throw new NotFoundException("Không tìm thấy khối này trong bài.");
}

/// <summary>
/// Every change to a paper goes through here: only whoever runs the task, only while the campaign runs and the paper has
/// not been handed out (R13). Each change is one serializable transaction, so a block is never edited while the same
/// paper is being handed out in another tab.
/// </summary>
public class PaperEditor
{
    public const string LockedMessage = "Bài đã giao cho nhân viên nên không sửa được nữa.";

    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentTasks _tasks;
    private readonly PaperReader _reader;
    private readonly PostAssessmentSupportScope _scope;

    public PaperEditor(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentTasks tasks, PaperReader reader,
        PostAssessmentSupportScope scope)
    {
        _context = context;
        _access = access;
        _tasks = tasks;
        _reader = reader;
        _scope = scope;
    }

    /// <summary>The writing request on this task that R&amp;D or a mentor took and is working on (§4), else null.</summary>
    public async Task<PostAssessmentSupportRequest?> ComposingAsync(Guid taskId) =>
        _access.CallerUserId is { } user && (_access.IsResearch || _access.IsMentor)
            ? await _scope.WorkingOnAsync(taskId, user, compose: true)
            : null;

    /// <summary>
    /// The organization of a task whose paper the caller reaches: the task's for a helper writing it (a mentor has no
    /// organization of their own), the caller's otherwise. The trial lock holds either way.
    /// </summary>
    public async Task<Guid> OrganizationForAsync(Guid taskId)
    {
        if (await ComposingAsync(taskId) is not { } request)
        {
            return await _access.OrganizationAsync();
        }
        if (await PostAssessmentAccess.IsTrialLimitedAsync(_context, request.OrganizationId))
        {
            throw new ForbiddenException(PostAssessmentAccess.TrialLockedMessage);
        }
        return request.OrganizationId;
    }

    /// <summary>A task of the organization the caller may read the paper of: visible to them, or being written by them as a helper.</summary>
    public async Task<PostAssessmentManagerTask> ReachableTaskAsync(Guid organizationId, Guid taskId)
    {
        var task = await (await _access.VisibleTasksAsync(organizationId)).FirstOrDefaultAsync(t => t.Id == taskId);
        if (task == null && await ComposingAsync(taskId) != null)
        {
            task = await _context.PostAssessmentManagerTasks.AsNoTracking()
                .FirstOrDefaultAsync(t => t.Id == taskId && t.OrganizationId == organizationId);
        }
        return task ?? throw new NotFoundException(PostAssessmentAccess.TaskNotFoundMessage);
    }

    /// <summary>A task the caller runs, in a running campaign: 404 outside their reach, 409 when somebody else runs it.</summary>
    /// <param name="tracking">False for a check made before the transaction that changes it.</param>
    public async Task<PaperWork> LoadAsync(Guid organizationId, Guid taskId, bool tracking = true)
    {
        var mode = tracking ? QueryTrackingBehavior.TrackAll : QueryTrackingBehavior.NoTracking;
        var visible = await (await _access.VisibleTasksAsync(organizationId)).AnyAsync(t => t.Id == taskId)
                      || await ComposingAsync(taskId) != null;
        var task = visible
            ? await _context.PostAssessmentManagerTasks.AsTracking(mode).FirstOrDefaultAsync(t => t.Id == taskId && t.OrganizationId == organizationId)
            : null;
        if (task == null)
        {
            throw new NotFoundException(PostAssessmentAccess.TaskNotFoundMessage);
        }
        var campaign = await _context.PostAssessmentCampaigns.AsTracking(mode)
            .Include(c => c.Criteria)
            .FirstAsync(c => c.Id == task.CampaignId);
        await EnsureHandlesAsync(organizationId, task);
        await EnsureNotOwnPaperAsync(task.Id);
        if (campaign.Status != Statuses.PostAssessmentCampaign.Open
            || task.Status is not (Statuses.PostAssessmentTask.Open or Statuses.PostAssessmentTask.Assigned))
        {
            throw new ConflictException("Đợt không còn chạy nên không thay đổi được.", "status", "CAMPAIGN_NOT_OPEN");
        }

        var paper = await _context.PracticalTaskTemplates.AsTracking(mode)
            .FirstOrDefaultAsync(p => p.ManagerTaskId == taskId && p.Status != Statuses.TaskTemplate.Archived);
        var sections = paper == null
            ? new List<PaperSection>()
            : PaperReader.Sorted(await _context.PaperSections.AsTracking(mode)
                .Include(s => s.Questions)
                .Include(s => s.RubricItems)
                .AsSplitQuery()
                .Where(s => s.TemplateId == paper.Id && s.Status == Statuses.PaperSection.Active)
                .ToListAsync());
        return new PaperWork { OrganizationId = organizationId, Task = task, Campaign = campaign, Paper = paper, Sections = sections };
    }

    /// <summary>
    /// Somebody given this paper who became the head since: the right answers stay hidden from them, whatever they run now.
    /// </summary>
    public async Task EnsureNotOwnPaperAsync(Guid taskId)
    {
        var employeeId = _access.CallerEmployeeId;
        if (employeeId != null && await _context.TaskAssignments.AsNoTracking()
                .AnyAsync(a => a.ManagerTaskId == taskId && a.EmployeeId == employeeId && a.Status != Statuses.TaskAssignment.Cancelled))
        {
            throw new ForbiddenException("Bạn cũng được giao bài này nên không xem được đề kèm đáp án. Nhờ chủ doanh nghiệp làm thay nhiệm vụ.");
        }
    }

    public async Task EnsureHandlesAsync(Guid organizationId, PostAssessmentManagerTask task)
    {
        if (!await HandlesAsync(organizationId, task))
        {
            throw new ConflictException("Trưởng phòng đang phụ trách nhiệm vụ này. Bấm “Tôi làm thay” trong đợt để tự làm.",
                "taskId", "TASK_NOT_YOURS");
        }
    }

    /// <summary>Whether the caller writes this task's paper: whoever runs the task, or the helper working on a writing request.</summary>
    public async Task<bool> HandlesAsync(Guid organizationId, PostAssessmentManagerTask task)
    {
        if (await ComposingAsync(task.Id) != null)
        {
            return true;
        }
        var head = task.DepartmentId is { } departmentId
            ? (await _tasks.HeadUsersAsync(organizationId, new[] { departmentId })).GetValueOrDefault(departmentId)
            : null;
        return _access.Handles(task, head?.UserId);
    }

    /// <summary>Changes the paper of a task and returns the whole paper, as the builder shows it.</summary>
    public async Task<PaperDto> EditAsync(Guid taskId, Func<PaperWork, PracticalTaskTemplate, Task> change)
    {
        var organizationId = await OrganizationForAsync(taskId);
        await _context.InSerializableTransactionAsync(async () =>
        {
            var work = await LoadAsync(organizationId, taskId);
            var paper = work.Paper ?? throw new NotFoundException("Nhiệm vụ này chưa có bài đánh giá.");
            EnsureUnlocked(paper);
            await change(work, paper);
            paper.UpdatedAt = DateTimeOffset.UtcNow;
            await _context.SaveChangesAsync();
            return true;
        });
        return await ReadAsync(taskId);
    }

    public static void EnsureUnlocked(PracticalTaskTemplate? paper)
    {
        if (paper?.LockedAt != null)
        {
            throw new ConflictException(LockedMessage, "paper", "PAPER_LOCKED");
        }
    }

    public async Task<PaperDto> ReadAsync(Guid taskId) =>
        await _reader.PaperAsync(taskId, canEdit: true) ?? throw new NotFoundException("Nhiệm vụ này chưa có bài đánh giá.");

    /// <summary>Adds a block with the settings of its kind and a score sheet to start from.</summary>
    public async Task<PaperSection> AddSectionAsync(PaperWork work, PracticalTaskTemplate paper, string kind, int? index,
        string? title = null, string? prompt = null, PaperSettingsDto? settings = null)
    {
        if (work.Sections.Count >= PostAssessments.MaxSections)
        {
            throw TooManySections();
        }
        var section = new PaperSection
        {
            TemplateId = paper.Id,
            Kind = kind,
            Title = title ?? PaperBlocks.LabelOf(kind),
            Prompt = prompt ?? string.Empty,
            Settings = PaperSettings.Serialize(PaperSettings.Normalize(kind, settings)),
        };
        _context.PaperSections.Add(section);
        if (PaperBlocks.IsGradedByPeople(kind))
        {
            var names = await _reader.CompetencyNamesAsync(work.Campaign.Criteria);
            foreach (var item in PaperBlocks.StartingRubric(work.Criteria, names, work.Sections))
            {
                item.SectionId = section.Id;
                section.RubricItems.Add(item);
                _context.PaperRubricItems.Add(item);
            }
        }
        work.Sections.Insert(Math.Clamp(index ?? work.Sections.Count, 0, work.Sections.Count), section);
        Renumber(work.Sections);
        return section;
    }

    /// <summary>Puts a block taken out by mistake back at the place it had.</summary>
    public async Task RestoreSectionAsync(PaperWork work, PracticalTaskTemplate paper, Guid sectionId)
    {
        if (work.Sections.Any(s => s.Id == sectionId))
        {
            return;
        }
        if (work.Sections.Count >= PostAssessments.MaxSections)
        {
            throw TooManySections();
        }
        var section = await _context.PaperSections.FirstOrDefaultAsync(s => s.Id == sectionId && s.TemplateId == paper.Id)
                      ?? throw new NotFoundException("Không tìm thấy khối này trong bài.");
        section.Status = Statuses.PaperSection.Active;
        work.Sections.Insert(Math.Clamp(section.SortOrder, 0, work.Sections.Count), section);
        Renumber(work.Sections);
    }

    private static BadRequestException TooManySections() =>
        new($"Một bài có tối đa {PostAssessments.MaxSections} khối.", "sections", "TOO_MANY_SECTIONS");

    public static void Renumber(IReadOnlyList<PaperSection> sections)
    {
        for (var i = 0; i < sections.Count; i++)
        {
            sections[i].SortOrder = i;
        }
    }
}
