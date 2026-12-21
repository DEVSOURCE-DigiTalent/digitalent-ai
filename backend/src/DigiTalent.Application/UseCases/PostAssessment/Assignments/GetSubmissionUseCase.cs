using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class GetSubmissionUseCaseInput
{
    public Guid TaskId { get; set; }
    public Guid AssignmentId { get; set; }
}

public sealed class SubmissionChoiceDto
{
    public Guid QuestionId { get; init; }
    public Guid? OptionId { get; init; }
    public bool IsCorrect { get; init; }
}

public sealed class SubmissionAnswerDto
{
    public Guid SectionId { get; init; }
    public string? Text { get; init; }
    /// <summary>Multiple choice: questions answered right, for the grader's reference; null for the other blocks.</summary>
    public int? CorrectCount { get; init; }
    public int QuestionCount { get; init; }
    public List<SubmissionChoiceDto> Choices { get; init; } = new();
    public List<AnswerFileDto> Files { get; init; } = new();
}

public sealed class GetSubmissionUseCaseOutput
{
    public AssignmentDto Assignment { get; init; } = new();
    public string CampaignName { get; init; } = string.Empty;
    public string PaperTitle { get; init; } = string.Empty;
    public List<PaperSectionDto> Sections { get; init; } = new();
    public List<SubmissionAnswerDto> Answers { get; init; } = new();
    /// <summary>The next and the previous people who submitted, in the order of the list.</summary>
    public Guid? PreviousId { get; init; }
    public Guid? NextId { get; init; }
}

/// <summary>The answers of a submission in the order of the paper, with the files behind signed links.</summary>
public static class SubmissionAnswers
{
    public static async Task<List<SubmissionAnswerDto>> LoadAsync(IApplicationDbContext context, AnswerWorkspace workspace,
        Guid submissionId, Guid assignmentId, IEnumerable<PaperSection> sections)
    {
        var responses = await context.TaskSectionResponses.AsNoTracking().Where(r => r.SubmissionId == submissionId).ToListAsync();
        var ids = responses.Select(r => r.Id).ToList();
        var choices = (await context.TaskChoiceAnswers.AsNoTracking().Where(c => ids.Contains(c.ResponseId)).ToListAsync())
            .ToLookup(c => c.ResponseId);
        var files = await workspace.FilesAsync(assignmentId);
        return sections
            .Select(s => responses.FirstOrDefault(r => r.SectionId == s.Id))
            .OfType<TaskSectionResponse>()
            .Select(r => new SubmissionAnswerDto
            {
                SectionId = r.SectionId,
                Text = r.AnswerText,
                CorrectCount = r.AutoPoints is { } correct ? (int)correct : null,
                QuestionCount = (int)r.MaxPoints,
                Choices = choices[r.Id].Select(c => new SubmissionChoiceDto
                {
                    QuestionId = c.QuestionId, OptionId = c.OptionId, IsCorrect = c.IsCorrect,
                }).ToList(),
                Files = files.GetValueOrDefault(r.SectionId) ?? new List<AnswerFileDto>(),
            })
            .ToList();
    }
}

/// <summary>
/// What one person handed in, read by whoever sees the task: text, choices against the right answers, files and
/// recordings behind signed links. Never the caller's own paper, never an unfinished one.
/// </summary>
public class GetSubmissionUseCase : IUseCase<GetSubmissionUseCaseInput, GetSubmissionUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PaperEditor _editor;
    private readonly PaperReader _reader;
    private readonly PostAssessmentAssignments _assignments;
    private readonly AnswerWorkspace _workspace;

    public GetSubmissionUseCase(IApplicationDbContext context, PostAssessmentAccess access, PaperEditor editor, PaperReader reader,
        PostAssessmentAssignments assignments, AnswerWorkspace workspace)
    {
        _context = context;
        _access = access;
        _editor = editor;
        _reader = reader;
        _assignments = assignments;
        _workspace = workspace;
    }

    public async Task<GetSubmissionUseCaseOutput> ExecuteAsync(GetSubmissionUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var task = await (await _access.VisibleTasksAsync(organizationId)).FirstOrDefaultAsync(t => t.Id == input.TaskId)
                   ?? throw new NotFoundException(PostAssessmentAccess.TaskNotFoundMessage);
        var people = await _assignments.ListAsync(task.Id, _access.CallerEmployeeId);
        var person = people.FirstOrDefault(p => p.Id == input.AssignmentId) ?? throw new NotFoundException("Không tìm thấy bài đã giao.");
        if (person.IsSelf)
        {
            throw new ForbiddenException("Bạn không xem bài của chính mình ở đây. Mở “Bài đánh giá” trong trang của bạn.");
        }
        await _editor.EnsureNotOwnPaperAsync(task.Id); // the right answers are on this page
        var submission = await _context.TaskSubmissions.AsNoTracking()
                             .Where(s => s.TaskAssignmentId == input.AssignmentId && s.Status != Statuses.TaskSubmission.Superseded)
                             .OrderByDescending(s => s.VersionNo)
                             .FirstOrDefaultAsync()
                         ?? throw new ConflictException("Nhân viên chưa nộp bài này.", "status", "NOT_SUBMITTED");

        var assignment = await _context.TaskAssignments.AsNoTracking().FirstAsync(a => a.Id == input.AssignmentId);
        var sections = await _reader.SectionsAsync(assignment.TaskTemplateId!.Value);
        var materials = await _reader.FilesAsync(sections.Select(s => s.MaterialFileId));
        var submitted = people.Where(p => p.SubmittedAt != null && !p.IsSelf).Select(p => p.Id).ToList();
        var at = submitted.IndexOf(input.AssignmentId);
        return new GetSubmissionUseCaseOutput
        {
            Assignment = person,
            CampaignName = await _context.PostAssessmentCampaigns.AsNoTracking().Where(c => c.Id == task.CampaignId).Select(c => c.Name).FirstAsync(),
            PaperTitle = assignment.TitleSnapshot,
            Sections = sections.Select(s => PaperReader.SectionDto(s, materials, withAnswers: true)).ToList(),
            Answers = await AnswersAsync(submission, input.AssignmentId, sections),
            PreviousId = at > 0 ? submitted[at - 1] : null,
            NextId = at >= 0 && at < submitted.Count - 1 ? submitted[at + 1] : null,
        };
    }

    private Task<List<SubmissionAnswerDto>> AnswersAsync(TaskSubmission submission, Guid assignmentId, IEnumerable<PaperSection> sections) =>
        SubmissionAnswers.LoadAsync(_context, _workspace, submission.Id, assignmentId, sections);
}

public class GetAssessmentFileContentUseCaseInput
{
    public Guid FileId { get; set; }
    public long ExpiresAt { get; set; }
    public string? Signature { get; set; }
}

public sealed class GetAssessmentFileContentUseCaseOutput
{
    public Stream Content { get; init; } = Stream.Null;
    public string ContentType { get; init; } = "application/octet-stream";
    public string FileName { get; init; } = string.Empty;
    /// <summary>Shown in the page; false = downloaded under its name.</summary>
    public bool Inline { get; init; }
    public string? RedirectUrl { get; init; }
}

/// <summary>
/// The bytes behind a signed link (a player or a download link sends no token). The link was given only to someone
/// allowed to see the file, and it expires.
/// </summary>
public class GetAssessmentFileContentUseCase : IUseCase<GetAssessmentFileContentUseCaseInput, GetAssessmentFileContentUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly IFileStorageService _storage;
    private readonly IAssessmentFileUrlSigner _signer;
    private readonly IDirectFileStorageService? _directStorage;

    public GetAssessmentFileContentUseCase(IApplicationDbContext context, IFileStorageService storage, IAssessmentFileUrlSigner signer,
        IDirectFileStorageService? directStorage = null)
    {
        _context = context;
        _storage = storage;
        _signer = signer;
        _directStorage = directStorage;
    }

    public async Task<GetAssessmentFileContentUseCaseOutput> ExecuteAsync(GetAssessmentFileContentUseCaseInput input)
    {
        if (!_signer.IsValid(input.FileId, input.ExpiresAt, input.Signature))
        {
            throw new ForbiddenException("Link mở file đã hết hạn. Hãy tải lại trang.");
        }
        var file = await _context.FileObjects.AsNoTracking()
                       .FirstOrDefaultAsync(f => f.Id == input.FileId && f.Bucket == AssessmentFiles.Bucket)
                   ?? throw new NotFoundException("Không tìm thấy file.");
        var contentType = file.MimeType ?? "application/octet-stream";
        var inline = AssessmentFileRules.OpensInBrowser(contentType);
        if (_directStorage is { SupportsDirectAccess: true }
            && await _directStorage.GetPresignedDownloadUrlAsync(file.ObjectKey, TimeSpan.FromMinutes(15), file.OriginalName, inline) is { Length: > 0 } url)
        {
            return new GetAssessmentFileContentUseCaseOutput { RedirectUrl = url, ContentType = contentType, FileName = file.OriginalName, Inline = inline };
        }
        return new GetAssessmentFileContentUseCaseOutput
        {
            Content = await _storage.DownloadAsync(file.ObjectKey),
            ContentType = contentType,
            FileName = file.OriginalName,
            Inline = inline,
        };
    }
}
