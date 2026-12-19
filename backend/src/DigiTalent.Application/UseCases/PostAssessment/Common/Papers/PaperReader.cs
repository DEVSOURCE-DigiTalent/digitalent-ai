using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>Reads the paper of a task: blocks in order, their files with signed links, what is still missing.</summary>
public class PaperReader
{
    private readonly IApplicationDbContext _context;
    private readonly IAssessmentFileUrlSigner _signer;

    public PaperReader(IApplicationDbContext context, IAssessmentFileUrlSigner signer)
    {
        _context = context;
        _signer = signer;
    }

    /// <summary>The paper in use of a task; null = none yet.</summary>
    public async Task<PracticalTaskTemplate?> OfTaskAsync(Guid taskId) => await _context.PracticalTaskTemplates.AsNoTracking()
        .FirstOrDefaultAsync(p => p.ManagerTaskId == taskId && p.Status != Statuses.TaskTemplate.Archived);

    public async Task<List<PaperSection>> SectionsAsync(Guid paperId) => Sorted(await _context.PaperSections.AsNoTracking()
        .Include(s => s.Questions)
        .Where(s => s.TemplateId == paperId && s.Status == Statuses.PaperSection.Active)
        .ToListAsync());

    public static List<PaperSection> Sorted(IEnumerable<PaperSection> sections) =>
        sections.OrderBy(s => s.SortOrder).ThenBy(s => s.CreatedAt).ThenBy(s => s.Id).ToList();

    public async Task<PaperDto?> PaperAsync(Guid taskId, bool canEdit)
    {
        var paper = await OfTaskAsync(taskId);
        if (paper == null)
        {
            return null;
        }
        var sections = await SectionsAsync(paper.Id);
        var files = await FilesAsync(sections.Select(s => s.MaterialFileId));
        return new PaperDto
        {
            Id = paper.Id,
            TaskId = taskId,
            Title = paper.Title,
            Instructions = paper.Description,
            Locked = paper.LockedAt != null,
            CanEdit = canEdit && paper.LockedAt == null,
            Sections = sections.Select(s => SectionDto(s, files, withAnswers: true)).ToList(),
            Problems = PaperChecker.Problems(sections),
            UpdatedAt = paper.UpdatedAt,
        };
    }

    public async Task<PaperSummaryDto?> SummaryAsync(Guid taskId)
    {
        var paper = await OfTaskAsync(taskId);
        if (paper == null)
        {
            return null;
        }
        var sections = await SectionsAsync(paper.Id);
        return new PaperSummaryDto
        {
            Id = paper.Id,
            Title = paper.Title,
            Locked = paper.LockedAt != null,
            SectionKinds = sections.Select(s => s.Kind).ToList(),
            ProblemCount = PaperChecker.Problems(sections).Count,
        };
    }

    public async Task<Dictionary<Guid, AssessmentFileDto>> FilesAsync(IEnumerable<Guid?> fileIds)
    {
        var ids = fileIds.OfType<Guid>().Distinct().ToList();
        var files = await _context.FileObjects.AsNoTracking().Where(f => ids.Contains(f.Id)).ToListAsync();
        return files.ToDictionary(f => f.Id, FileDto);
    }

    public AssessmentFileDto FileDto(FileObject file) => new()
    {
        Id = file.Id,
        FileName = file.OriginalName,
        ContentType = file.MimeType ?? "application/octet-stream",
        SizeBytes = file.SizeBytes,
        Url = _signer.ContentPath(file.Id),
    };

    /// <param name="withAnswers">False for the employee: no right answers.</param>
    public static PaperSectionDto SectionDto(PaperSection section, IReadOnlyDictionary<Guid, AssessmentFileDto> files, bool withAnswers) => new()
    {
        Id = section.Id,
        Kind = section.Kind,
        Title = section.Title,
        Prompt = section.Prompt,
        Settings = PaperSettings.Parse(section.Kind, section.Settings),
        Material = section.MaterialFileId is { } fileId ? files.GetValueOrDefault(fileId) : null,
        Questions = section.Questions.OrderBy(q => q.SortOrder).Select(q => new PaperQuestionDto
        {
            Id = q.Id,
            Text = q.QuestionText,
            Options = PaperOptions.Parse(q.Options)
                .Select(o => new PaperOptionDto { Id = o.Id, Text = o.Text, IsCorrect = withAnswers ? o.IsCorrect : null })
                .ToList(),
        }).ToList(),
    };
}
