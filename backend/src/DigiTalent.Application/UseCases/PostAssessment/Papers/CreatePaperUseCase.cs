using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>Where a new paper starts from.</summary>
public static class PaperSource
{
    public const string Blank = "BLANK";
    public const string Preset = "PRESET";
    public const string Copy = "COPY";
}

public class CreatePaperUseCaseInput
{
    public Guid TaskId { get; set; }
    /// <summary>BLANK | PRESET | COPY.</summary>
    public string? Source { get; set; }
    public string? PresetCode { get; set; }
    public Guid? CopyFromId { get; set; }
    /// <summary>The task already has a paper being written: put it aside.</summary>
    public bool Replace { get; set; }
}

/// <summary>
/// Starts the paper of a task: empty, from a ready-made set of blocks, or a copy of a paper already written (the criteria
/// that are not in this campaign are left to choose again).
/// </summary>
public class CreatePaperUseCase : IUseCase<CreatePaperUseCaseInput, PaperDto>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly PostAssessmentAccess _access;
    private readonly PaperEditor _editor;
    private readonly PaperReader _reader;

    public CreatePaperUseCase(IApplicationDbContext context, ICurrentUser currentUser, PostAssessmentAccess access, PaperEditor editor,
        PaperReader reader)
    {
        _context = context;
        _currentUser = currentUser;
        _access = access;
        _editor = editor;
        _reader = reader;
    }

    public async Task<PaperDto> ExecuteAsync(CreatePaperUseCaseInput input)
    {
        var organizationId = await _editor.OrganizationForAsync(input.TaskId);
        await _context.InSerializableTransactionAsync(() => CreateAsync(organizationId, input));
        return await _editor.ReadAsync(input.TaskId);
    }

    private async Task<bool> CreateAsync(Guid organizationId, CreatePaperUseCaseInput input)
    {
        var work = await _editor.LoadAsync(organizationId, input.TaskId);
        PaperEditor.EnsureUnlocked(work.Paper);
        if (work.Paper != null)
        {
            if (work.Sections.Count > 0 && !input.Replace)
            {
                throw new ConflictException("Nhiệm vụ đã có bài đang soạn.", "paper", "PAPER_EXISTS");
            }
            work.Paper.Status = Statuses.TaskTemplate.Archived;
            await _context.SaveChangesAsync(); // one paper in use per task (unique index): set the old one aside first
        }

        var paper = new PracticalTaskTemplate
        {
            OrganizationId = organizationId,
            Kind = PostAssessments.PaperKind.PostAssessment,
            ManagerTaskId = work.Task.Id,
            Title = Shorten(work.Campaign.Name),
            SourceType = "MANUAL",
            Status = Statuses.TaskTemplate.Draft,
            CreatedByUserId = _currentUser.UserId ?? throw new ForbiddenException("Bạn cần đăng nhập lại."),
        };
        _context.PracticalTaskTemplates.Add(paper);
        var target = new PaperWork { OrganizationId = organizationId, Task = work.Task, Campaign = work.Campaign, Paper = paper };

        switch (input.Source)
        {
            case PaperSource.Preset:
                var preset = PaperPresets.All.FirstOrDefault(p => p.Code == input.PresetCode)
                             ?? throw new BadRequestException("Bài dựng sẵn không còn dùng được. Chọn bài khác.", "presetCode", "PRESET_INVALID");
                paper.Description = preset.Instructions;
                foreach (var block in preset.Blocks)
                {
                    await _editor.AddSectionAsync(target, paper, block.Kind, null, block.Title, block.Prompt, block.Settings);
                }
                break;
            case PaperSource.Copy:
                await CopyAsync(target, paper, input.CopyFromId);
                break;
            case PaperSource.Blank:
                break;
            default:
                throw new BadRequestException("Chọn cách bắt đầu bài.", "source", "SOURCE_INVALID");
        }
        await _context.SaveChangesAsync();
        return true;
    }

    private async Task CopyAsync(PaperWork target, PracticalTaskTemplate paper, Guid? sourceId)
    {
        var source = await (await CopySources.QueryAsync(_context, _access, target.OrganizationId)).FirstOrDefaultAsync(p => p.Id == sourceId)
                     ?? throw new NotFoundException("Không tìm thấy bài để chép.");
        paper.Title = source.Title;
        paper.Description = source.Description;
        paper.CopiedFromTemplateId = source.Id;
        var criteria = target.Campaign.Criteria.Select(c => c.CompetencyId).ToHashSet();
        Guid? Keep(Guid? id) => id is { } value && criteria.Contains(value) ? value : null;

        foreach (var from in await _reader.SectionsAsync(source.Id))
        {
            var section = new PaperSection
            {
                TemplateId = paper.Id, Kind = from.Kind, Title = from.Title, Prompt = from.Prompt, Settings = from.Settings,
                MaterialFileId = from.MaterialFileId, SortOrder = target.Sections.Count,
            };
            _context.PaperSections.Add(section);
            target.Sections.Add(section);
            _context.PaperQuestions.AddRange(from.Questions.Select(q => new PaperQuestion
            {
                SectionId = section.Id, CompetencyId = Keep(q.CompetencyId), QuestionText = q.QuestionText, Options = q.Options,
                Points = q.Points, SortOrder = q.SortOrder,
            }));
            _context.PaperRubricItems.AddRange(from.RubricItems.Select(r => new PaperRubricItem
            {
                SectionId = section.Id, CompetencyId = Keep(r.CompetencyId), Title = r.Title, Description = r.Description,
                MaxPoints = r.MaxPoints, SortOrder = r.SortOrder,
            }));
        }
    }

    private static string Shorten(string text) => text.Length <= PostAssessments.NameMaxLength ? text : text[..PostAssessments.NameMaxLength];
}

/// <summary>
/// The papers a person may copy: the owner any paper of the company; a head those of their own departments, and the ones
/// other departments already handed out — never the paper the owner writes for the heads, nor one they were given to do.
/// </summary>
public static class CopySources
{
    public static async Task<IQueryable<PracticalTaskTemplate>> QueryAsync(IApplicationDbContext context, PostAssessmentAccess access,
        Guid organizationId)
    {
        var papers = context.PracticalTaskTemplates.AsNoTracking()
            .Where(p => p.OrganizationId == organizationId && p.Kind == PostAssessments.PaperKind.PostAssessment
                        && p.Status != Statuses.TaskTemplate.Archived
                        && context.PaperSections.Any(s => s.TemplateId == p.Id && s.Status == Statuses.PaperSection.Active));
        if (access.CallerOrganizationId != organizationId)
        {
            return papers.Where(_ => false); // a mentor writing for a company never sees its other papers
        }
        if (access.IsOwner)
        {
            return papers;
        }
        var caller = access.CallerEmployeeId;
        papers = papers.Where(p => !context.TaskAssignments.Any(a => a.TaskTemplateId == p.Id && a.EmployeeId == caller
                                                                    && a.Status != Statuses.TaskAssignment.Cancelled));
        var headed = await access.HeadedDepartmentIdsAsync(organizationId);
        return papers.Where(p => context.PostAssessmentManagerTasks.Any(t => t.Id == p.ManagerTaskId
            && t.Kind == PostAssessments.TaskKind.Department
            && (p.LockedAt != null || (t.DepartmentId != null && headed.Contains(t.DepartmentId.Value)))));
    }
}
