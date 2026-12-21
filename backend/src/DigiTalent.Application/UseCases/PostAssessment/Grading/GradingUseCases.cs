using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class GetGradingSheetUseCaseInput
{
    public Guid AssignmentId { get; set; }
}

/// <summary>SHR-09 / MT-09: a submitted paper with its answers, the grade so far and the AI suggestion saved.</summary>
public class GetGradingSheetUseCase : IUseCase<GetGradingSheetUseCaseInput, GradingSheetDto>
{
    private readonly GradingDesk _desk;
    private readonly GradingSheetReader _reader;
    private readonly PostAssessmentAccess _access;

    public GetGradingSheetUseCase(GradingDesk desk, GradingSheetReader reader, PostAssessmentAccess access)
    {
        _desk = desk;
        _reader = reader;
        _access = access;
    }

    public async Task<GradingSheetDto> ExecuteAsync(GetGradingSheetUseCaseInput input)
    {
        var work = await _desk.LoadAsync(input.AssignmentId);
        if (work.Submission == null)
        {
            throw new ConflictException("Nhân viên chưa nộp bài này.", "status", "NOT_SUBMITTED");
        }
        return await _reader.ReadAsync(work, _access.CallerUserId!.Value);
    }
}

public class SaveEvaluationUseCaseInput
{
    [JsonIgnore]
    public Guid AssignmentId { get; set; }
    /// <summary>The revision the page was filled from (0 = none yet); another save since → EVALUATION_CHANGED.</summary>
    public long? Revision { get; set; }
    /// <summary>PASSED | FAILED | null.</summary>
    public string? Verdict { get; set; }
    public string? Feedback { get; set; }
}

public class SaveEvaluationUseCaseValidator : AbstractValidator<SaveEvaluationUseCaseInput>
{
    public SaveEvaluationUseCaseValidator()
    {
        RuleFor(x => x.Feedback)
            .MaximumLength(PostAssessments.FeedbackMaxLength).WithMessage($"Nhận xét tối đa {PostAssessments.FeedbackMaxLength} ký tự.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage);
        RuleFor(x => x.Revision).GreaterThanOrEqualTo(0).When(x => x.Revision != null).WithMessage("Phiên bản phiếu chấm không hợp lệ.");
    }
}

/// <summary>
/// Writes a grade (spec §22): Đạt / Chưa đạt and a comment for the employee. A draft may be partial; completing needs
/// both. The person who runs the task completes straight to FINAL; R&amp;D or a mentor completes to AWAITING_APPROVAL.
/// No score, no criteria, no level: a pass never raises a competency level (the course final does).
/// </summary>
public class EvaluationWriter
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentAssignments _assignments;
    private readonly TimeProvider _clock;

    public EvaluationWriter(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentAssignments assignments,
        TimeProvider clock)
    {
        _context = context;
        _access = access;
        _assignments = assignments;
        _clock = clock;
    }

    public async Task<TaskEvaluation> WriteAsync(GradingWork work, SaveEvaluationUseCaseInput input, bool complete)
    {
        GradingDesk.EnsureCanGrade(work);
        var evaluation = work.Evaluation;
        if (input.Revision is { } revision && (evaluation?.RowVersion ?? 0) != revision)
        {
            throw new ConflictException("Phiếu chấm vừa được lưu ở nơi khác. Tải lại để xem bản mới.", "revision", "EVALUATION_CHANGED");
        }

        var verdict = Verdict(input.Verdict);
        var feedback = string.IsNullOrWhiteSpace(input.Feedback) ? null : input.Feedback.Trim();
        if (complete)
        {
            EnsureComplete(verdict, feedback);
        }

        var now = _clock.GetUtcNow();
        var caller = _access.CallerUserId!.Value;
        if (evaluation == null)
        {
            evaluation = new TaskEvaluation { TaskSubmissionId = work.Submission!.Id, RowVersion = 1 };
            _context.TaskEvaluations.Add(evaluation);
        }
        else
        {
            evaluation.RowVersion += 1;
        }
        evaluation.ReviewerUserId = caller;
        evaluation.OverallScore = null;
        evaluation.Verdict = verdict;
        evaluation.CountsAsEvidence = false;
        evaluation.Feedback = feedback;
        evaluation.EvaluatedAt = now;
        evaluation.ApprovedByUserId = null;
        evaluation.ApprovedAt = null;
        if (!complete)
        {
            evaluation.Status = Statuses.TaskEvaluation.Draft;
            work.Assignment.Status = Statuses.TaskAssignment.Submitted;
        }
        else if (work.IsExternalGrader)
        {
            evaluation.Status = Statuses.TaskEvaluation.AwaitingApproval;
            evaluation.ReturnNote = null;
        }
        else
        {
            evaluation.Status = Statuses.TaskEvaluation.Final;
            evaluation.ApprovedByUserId = caller;
            evaluation.ApprovedAt = now;
            evaluation.ReturnNote = null;
            work.Assignment.Status = Statuses.TaskAssignment.Graded;
        }

        if (complete && work.IsExternalGrader)
        {
            var name = await _context.Employees.AsNoTracking().Where(e => e.Id == work.Assignment.EmployeeId).Select(e => e.FullName)
                .FirstOrDefaultAsync();
            foreach (var userId in await _assignments.HandlerUserIdsAsync(work.Task))
            {
                _assignments.Notify(userId, PostAssessments.NotificationType.ApprovalNeeded, "Có phiếu chấm chờ bạn duyệt",
                    $"Bài “{work.Assignment.TitleSnapshot}” của {name} đã được chấm xong.", work.Assignment);
            }
        }
        return evaluation;
    }

    private static string? Verdict(string? verdict)
    {
        if (string.IsNullOrWhiteSpace(verdict))
        {
            return null;
        }
        var value = verdict.Trim().ToUpperInvariant();
        if (!PostAssessments.Verdict.All.Contains(value))
        {
            throw new BadRequestException("Kết luận phải là Đạt hoặc Chưa đạt.", "verdict", "VERDICT_INVALID");
        }
        return value;
    }

    private static void EnsureComplete(string? verdict, string? feedback)
    {
        var missing = new List<string>();
        if (verdict == null)
        {
            missing.Add("chưa chọn Đạt hay Chưa đạt");
        }
        if (feedback == null || feedback.Length < PostAssessments.FeedbackMinLength || !PostAssessmentText.HasWords(feedback))
        {
            missing.Add($"nhận xét cần ít nhất {PostAssessments.FeedbackMinLength} ký tự");
        }
        if (missing.Count > 0)
        {
            throw new BadRequestException($"Chưa hoàn tất được: {string.Join(", ", missing)}.", "evaluation", "EVALUATION_INCOMPLETE");
        }
    }
}

/// <summary>"Lưu nháp": the grade is kept as it is, whatever is missing. Editing a final grade not published reopens it.</summary>
public class SaveEvaluationUseCase : IUseCase<SaveEvaluationUseCaseInput, GradingSheetDto>
{
    private readonly IApplicationDbContext _context;
    private readonly GradingDesk _desk;
    private readonly EvaluationWriter _writer;
    private readonly IUseCase<GetGradingSheetUseCaseInput, GradingSheetDto> _get;

    public SaveEvaluationUseCase(IApplicationDbContext context, GradingDesk desk, EvaluationWriter writer,
        IUseCase<GetGradingSheetUseCaseInput, GradingSheetDto> get)
    {
        _context = context;
        _desk = desk;
        _writer = writer;
        _get = get;
    }

    public async Task<GradingSheetDto> ExecuteAsync(SaveEvaluationUseCaseInput input)
    {
        await _context.InSerializableTransactionAsync(async () =>
        {
            var work = await _desk.LoadAsync(input.AssignmentId, tracking: true);
            await _writer.WriteAsync(work, input, complete: false);
            await _context.SaveChangesAsync();
            return true;
        });
        return await _get.ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = input.AssignmentId });
    }
}

public class CompleteEvaluationUseCaseInput : SaveEvaluationUseCaseInput
{
}

public class CompleteEvaluationUseCaseValidator : AbstractValidator<CompleteEvaluationUseCaseInput>
{
    public CompleteEvaluationUseCaseValidator()
    {
        Include(new SaveEvaluationUseCaseValidator());
    }
}

/// <summary>"Hoàn tất chấm" (R18): everything filled in; FINAL for the person who runs the task, else waiting for them.</summary>
public class CompleteEvaluationUseCase : IUseCase<CompleteEvaluationUseCaseInput, GradingSheetDto>
{
    private readonly IApplicationDbContext _context;
    private readonly GradingDesk _desk;
    private readonly EvaluationWriter _writer;
    private readonly IAuditService _audit;
    private readonly IUseCase<GetGradingSheetUseCaseInput, GradingSheetDto> _get;

    public CompleteEvaluationUseCase(IApplicationDbContext context, GradingDesk desk, EvaluationWriter writer, IAuditService audit,
        IUseCase<GetGradingSheetUseCaseInput, GradingSheetDto> get)
    {
        _context = context;
        _desk = desk;
        _writer = writer;
        _audit = audit;
        _get = get;
    }

    public async Task<GradingSheetDto> ExecuteAsync(CompleteEvaluationUseCaseInput input)
    {
        var (title, evaluation) = await _context.InSerializableTransactionAsync(async () =>
        {
            var work = await _desk.LoadAsync(input.AssignmentId, tracking: true);
            var written = await _writer.WriteAsync(work, input, complete: true);
            await _context.SaveChangesAsync();
            return (work.Assignment.TitleSnapshot, new { written.Status, written.Verdict });
        });
        await _audit.LogAsync(PostAssessments.AuditAction.EvaluationCompleted, PostAssessments.AssignmentEntity, input.AssignmentId,
            newValues: evaluation, entityLabel: title);
        return await _get.ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = input.AssignmentId });
    }
}

public class ApproveEvaluationUseCaseInput
{
    [JsonIgnore]
    public Guid AssignmentId { get; set; }
    public long? Revision { get; set; }
}

/// <summary>The person who runs the task stands by a grade R&amp;D or a mentor wrote (spec §6.4).</summary>
public class ApproveEvaluationUseCase : IUseCase<ApproveEvaluationUseCaseInput, GradingSheetDto>
{
    private readonly IApplicationDbContext _context;
    private readonly GradingDesk _desk;
    private readonly PostAssessmentAccess _access;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;
    private readonly IUseCase<GetGradingSheetUseCaseInput, GradingSheetDto> _get;

    public ApproveEvaluationUseCase(IApplicationDbContext context, GradingDesk desk, PostAssessmentAccess access, IAuditService audit,
        TimeProvider clock, IUseCase<GetGradingSheetUseCaseInput, GradingSheetDto> get)
    {
        _context = context;
        _desk = desk;
        _access = access;
        _audit = audit;
        _clock = clock;
        _get = get;
    }

    public async Task<GradingSheetDto> ExecuteAsync(ApproveEvaluationUseCaseInput input)
    {
        var title = await _context.InSerializableTransactionAsync(async () =>
        {
            var work = await ApprovalWorkAsync(_desk, input.AssignmentId, input.Revision);
            var evaluation = work.Evaluation!;
            evaluation.Status = Statuses.TaskEvaluation.Final;
            evaluation.ApprovedByUserId = _access.CallerUserId;
            evaluation.ApprovedAt = _clock.GetUtcNow();
            evaluation.ReturnNote = null;
            evaluation.RowVersion += 1;
            work.Assignment.Status = Statuses.TaskAssignment.Graded;
            await _context.SaveChangesAsync();
            return work.Assignment.TitleSnapshot;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.EvaluationApproved, PostAssessments.AssignmentEntity, input.AssignmentId,
            newValues: new { Status = Statuses.TaskEvaluation.Final }, entityLabel: title);
        return await _get.ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = input.AssignmentId });
    }

    /// <summary>R19: only the person who runs the task approves (anyone else → 404), and only a grade waiting for it.</summary>
    public static async Task<GradingWork> ApprovalWorkAsync(GradingDesk desk, Guid assignmentId, long? revision)
    {
        var work = await desk.LoadAsync(assignmentId, tracking: true);
        if (!work.IsHandler)
        {
            throw new NotFoundException(GradingDesk.NotFoundMessage);
        }
        if (work.Published)
        {
            throw new ConflictException("Kết quả đã công bố nên không sửa được nữa.", "evaluation", "RESULTS_PUBLISHED");
        }
        if (work.Evaluation?.Status != Statuses.TaskEvaluation.AwaitingApproval)
        {
            throw new ConflictException("Phiếu chấm này không chờ duyệt.", "evaluation", "EVALUATION_NOT_AWAITING");
        }
        if (revision is { } value && work.Evaluation.RowVersion != value)
        {
            throw new ConflictException("Phiếu chấm vừa thay đổi. Tải lại để xem bản mới.", "revision", "EVALUATION_CHANGED");
        }
        if (work.Campaign.Status != Statuses.PostAssessmentCampaign.Open)
        {
            throw new ConflictException("Đợt không còn chạy.", "status", "CAMPAIGN_NOT_OPEN");
        }
        return work;
    }
}

public class ReturnEvaluationUseCaseInput
{
    [JsonIgnore]
    public Guid AssignmentId { get; set; }
    public string? Note { get; set; }
    public long? Revision { get; set; }
}

public class ReturnEvaluationUseCaseValidator : AbstractValidator<ReturnEvaluationUseCaseInput>
{
    public ReturnEvaluationUseCaseValidator()
    {
        RuleFor(x => x.Note).Cascade(CascadeMode.Stop)
            .Must(r => (r ?? string.Empty).Trim().Length >= PostAssessments.ReasonMinLength)
            .WithMessage($"Ghi chú cần ít nhất {PostAssessments.ReasonMinLength} ký tự.")
            .Must(PostAssessmentText.HasWords).WithMessage("Ghi chú bằng chữ.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage)
            .MaximumLength(PostAssessments.NoteMaxLength).WithMessage($"Ghi chú tối đa {PostAssessments.NoteMaxLength} ký tự.");
    }
}

/// <summary>Sends a grade back to R&amp;D or the mentor who wrote it, with what to change; it becomes a draft again.</summary>
public class ReturnEvaluationUseCase : IUseCase<ReturnEvaluationUseCaseInput, GradingSheetDto>
{
    private readonly IApplicationDbContext _context;
    private readonly GradingDesk _desk;
    private readonly PostAssessmentAssignments _assignments;
    private readonly IAuditService _audit;
    private readonly IUseCase<GetGradingSheetUseCaseInput, GradingSheetDto> _get;

    public ReturnEvaluationUseCase(IApplicationDbContext context, GradingDesk desk, PostAssessmentAssignments assignments,
        IAuditService audit, IUseCase<GetGradingSheetUseCaseInput, GradingSheetDto> get)
    {
        _context = context;
        _desk = desk;
        _assignments = assignments;
        _audit = audit;
        _get = get;
    }

    public async Task<GradingSheetDto> ExecuteAsync(ReturnEvaluationUseCaseInput input)
    {
        var note = input.Note!.Trim();
        var title = await _context.InSerializableTransactionAsync(async () =>
        {
            var work = await ApproveEvaluationUseCase.ApprovalWorkAsync(_desk, input.AssignmentId, input.Revision);
            var evaluation = work.Evaluation!;
            evaluation.Status = Statuses.TaskEvaluation.Draft;
            evaluation.ReturnNote = note;
            evaluation.RowVersion += 1;
            _assignments.Notify(evaluation.ReviewerUserId, PostAssessments.NotificationType.Returned, "Phiếu chấm được trả lại",
                $"“{work.Assignment.TitleSnapshot}”: {note}", work.Assignment);
            await _context.SaveChangesAsync();
            return work.Assignment.TitleSnapshot;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.EvaluationReturned, PostAssessments.AssignmentEntity, input.AssignmentId,
            newValues: new { note }, entityLabel: title);
        return await _get.ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = input.AssignmentId });
    }
}

public class RequestAiReviewUseCaseInput
{
    [JsonIgnore]
    public Guid AssignmentId { get; set; }
}

/// <summary>
/// "AI gợi ý kết quả" for a whole paper (spec §22): the AI reads the campaign's objective, the blocks and the answers
/// written in words (anonymised, Q23; files and recordings are only named, Q22) and suggests Đạt / Chưa đạt with a draft
/// comment. Kept on the submission and reused while the paper and the answers stay the same. Never fills the grade.
/// </summary>
public class RequestAiReviewUseCase : IUseCase<RequestAiReviewUseCaseInput, GradingAiReviewDto>
{
    public const string AnonymousName = "[Người làm bài]";
    private const int MaxReasons = 4;
    private const int MaxReasonLength = 300;

    private readonly IApplicationDbContext _context;
    private readonly GradingDesk _desk;
    private readonly PaperReader _papers;
    private readonly PostAssessmentCampaignReader _campaigns;
    private readonly IGeminiService _gemini;
    private readonly TimeProvider _clock;

    public RequestAiReviewUseCase(IApplicationDbContext context, GradingDesk desk, PaperReader papers,
        PostAssessmentCampaignReader campaigns, IGeminiService gemini, TimeProvider clock)
    {
        _context = context;
        _desk = desk;
        _papers = papers;
        _campaigns = campaigns;
        _gemini = gemini;
        _clock = clock;
    }

    public async Task<GradingAiReviewDto> ExecuteAsync(RequestAiReviewUseCaseInput input)
    {
        var work = await _desk.LoadAsync(input.AssignmentId);
        if (!work.CanGrade && !work.CanApprove)
        {
            GradingDesk.EnsureCanGrade(work);
        }
        var sections = await _papers.SectionsAsync(work.Assignment.TaskTemplateId!.Value);
        var responses = await _context.TaskSectionResponses.AsNoTracking()
            .Where(r => r.SubmissionId == work.Submission!.Id)
            .ToListAsync();
        if (!GradingSheetReader.AiReviewable(responses))
        {
            throw new BadRequestException("AI chỉ gợi ý khi bài có câu trả lời viết bằng chữ.", "assignmentId", "AI_NOT_APPLICABLE");
        }
        if (!_gemini.IsConfigured)
        {
            throw new BadRequestException("Chưa cấu hình khóa AI (Gemini).", "ai", "AI_NOT_CONFIGURED");
        }

        var request = await RequestAsync(work, sections, responses);
        var hash = Hash(request);
        var submission = await _context.TaskSubmissions.FirstAsync(s => s.Id == work.Submission!.Id);
        if (submission.AiInputHash == hash && StoredAiReview.Parse(submission.AiReview) is { } cached)
        {
            return cached.Dto(submission);
        }
        var result = await _gemini.ReviewAssessmentPaperAsync(request);
        var verdict = result?.Verdict?.Trim().ToUpperInvariant();
        var comment = result?.Comment?.Trim();
        if (result == null || verdict == null || !PostAssessments.Verdict.All.Contains(verdict) || string.IsNullOrWhiteSpace(comment))
        {
            throw new BadRequestException("AI chưa trả lời được, thử lại sau.", "ai", "AI_UNAVAILABLE");
        }
        var review = new StoredAiReview
        {
            Verdict = verdict,
            Comment = comment.Length > PostAssessments.FeedbackMaxLength ? comment[..PostAssessments.FeedbackMaxLength] : comment,
            Reasons = (result.Reasons ?? Array.Empty<string>())
                .Select(r => (r ?? string.Empty).Trim())
                .Where(r => r.Length > 0)
                .Select(r => r.Length > MaxReasonLength ? r[..MaxReasonLength] : r)
                .Take(MaxReasons)
                .ToList(),
        };
        submission.AiReview = review.ToJson();
        submission.AiModel = result.Model.Length > 100 ? result.Model[..100] : result.Model;
        submission.AiReviewedAt = _clock.GetUtcNow();
        submission.AiInputHash = hash;
        await _context.SaveChangesAsync();
        return review.Dto(submission);
    }

    private async Task<AssessmentPaperAiInput> RequestAsync(GradingWork work, IReadOnlyList<PaperSection> sections,
        IReadOnlyList<TaskSectionResponse> responses)
    {
        var person = await PersonAsync(work.Assignment.EmployeeId);
        var files = await _context.TaskAnswerFiles.AsNoTracking()
            .Where(f => f.AssignmentId == work.Assignment.Id && f.Status == Statuses.AnswerFile.Ready)
            .GroupBy(f => f.SectionId)
            .Select(g => new { SectionId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.SectionId, g => g.Count);
        var paper = await _context.PracticalTaskTemplates.AsNoTracking()
            .Where(t => t.Id == work.Assignment.TaskTemplateId)
            .Select(t => new { t.Title, Instructions = t.Description })
            .FirstOrDefaultAsync();
        // What this person learned for their position; the task's courses when they are no longer counted (moved, path changed).
        var people = await _campaigns.PeopleOfAsync(work.OrganizationId, work.Task);
        var own = people.Where(p => p.EmployeeId == work.Assignment.EmployeeId).ToList();
        var courses = await _campaigns.CoursesOfAsync(work.OrganizationId, own.Count > 0 ? own : people);

        var blocks = sections.Select((section, index) =>
        {
            var response = responses.FirstOrDefault(r => r.SectionId == section.Id);
            var answer = string.IsNullOrWhiteSpace(response?.AnswerText) ? null : Anonymise(response!.AnswerText!, person.Email, person.Names);
            var isChoice = section.Kind == PostAssessments.SectionKind.MultipleChoice;
            var fileCount = files.GetValueOrDefault(section.Id);
            var note = isChoice ? null : fileCount > 0 ? $"Có {fileCount} tệp hoặc bản ghi kèm theo (AI không xem được)." : null;
            return new AssessmentPaperAiBlock(index + 1, PaperBlocks.LabelOf(section.Kind), section.Title, section.Prompt, answer,
                isChoice && response?.AutoPoints is { } right ? (int)right : null,
                isChoice ? (int)(response?.MaxPoints ?? section.Questions.Count) : null,
                note);
        }).ToList();
        return new AssessmentPaperAiInput(work.Campaign.Objective, courses.Select(c => c.Title).ToList(),
            paper?.Title ?? work.Assignment.TitleSnapshot, paper?.Instructions ?? string.Empty, blocks);
    }

    private sealed record Person(string? Email, IReadOnlyList<string?> Names);

    /// <summary>
    /// Q23: the person's name, email and employee code never leave the server. Names and codes are matched as written
    /// (a short name such as "An" must not swallow "an toàn"); the email whatever its case.
    /// </summary>
    private async Task<Person> PersonAsync(Guid employeeId)
    {
        var person = await (
                from employee in _context.Employees.AsNoTracking()
                join user in _context.Users.AsNoTracking() on employee.UserId equals (Guid?)user.Id into users
                from user in users.DefaultIfEmpty()
                where employee.Id == employeeId
                select new { employee.FullName, employee.EmployeeCode, Email = user == null ? null : user.Email, Display = user == null ? null : user.DisplayName })
            .FirstOrDefaultAsync();
        return new Person(person?.Email, new[] { person?.FullName, person?.Display, person?.EmployeeCode });
    }

    public static string Anonymise(string answer, string? email, IEnumerable<string?> exact)
    {
        static string Word(string value) => $@"(?<![\p{{L}}\p{{N}}]){Regex.Escape(value)}(?![\p{{L}}\p{{N}}])";
        var text = answer;
        if (!string.IsNullOrWhiteSpace(email))
        {
            text = Regex.Replace(text, Regex.Escape(email.Trim()), AnonymousName, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        }
        foreach (var value in exact.Where(v => !string.IsNullOrWhiteSpace(v) && v!.Trim().Length >= 2)
                     .Select(v => v!.Trim())
                     .Distinct()
                     .OrderByDescending(v => v.Length))
        {
            text = Regex.Replace(text, Word(value), AnonymousName, RegexOptions.CultureInvariant);
        }
        return text;
    }

    private static string Hash(AssessmentPaperAiInput request)
    {
        var json = JsonSerializer.Serialize(request);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(json))).ToLowerInvariant();
    }
}

public class GetGradingQueueUseCaseInput
{
    /// <summary>One of <see cref="GradingBucket.All"/>; null = every paper still to act on (not published).</summary>
    public string? Bucket { get; set; }
    public Guid? TaskId { get; set; }
}

/// <summary>
/// The papers waiting for the caller (MG-15 "Cần chấm / cần duyệt", RD-02, MT-08): to grade, to approve, graded by
/// somebody else for them, and what they graded that waits for approval.
/// </summary>
public class GetGradingQueueUseCase : IUseCase<GetGradingQueueUseCaseInput, GradingQueueDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentTasks _tasks;
    private readonly PostAssessmentSupportScope _support;
    private readonly TimeProvider _clock;

    public GetGradingQueueUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentTasks tasks,
        PostAssessmentSupportScope support, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _tasks = tasks;
        _support = support;
        _clock = clock;
    }

    public async Task<GradingQueueDto> ExecuteAsync(GetGradingQueueUseCaseInput input)
    {
        if (input.Bucket != null && !GradingBucket.All.Contains(input.Bucket))
        {
            throw new BadRequestException("Bộ lọc không hợp lệ.", "bucket", "BUCKET_INVALID");
        }
        var caller = _access.CallerUserId ?? throw new NotFoundException(GradingDesk.NotFoundMessage);
        var handled = new HashSet<Guid>();
        if (_access.CallerOrganizationId is { } organizationId && !await PostAssessmentAccess.IsTrialLimitedAsync(_context, organizationId))
        {
            var visible = await (await _access.VisibleTasksAsync(organizationId))
                .Where(t => t.Status == Statuses.PostAssessmentTask.Assigned || t.Status == Statuses.PostAssessmentTask.Published)
                .ToListAsync();
            var heads = await _tasks.HeadUsersAsync(organizationId,
                visible.Where(t => t.DepartmentId != null).Select(t => t.DepartmentId!.Value).Distinct().ToList());
            handled = visible.Where(t => _access.Handles(t, t.DepartmentId is { } d ? heads.GetValueOrDefault(d)?.UserId : null))
                .Select(t => t.Id).ToHashSet();
        }
        var supported = await _context.PostAssessmentSupportRequests.AsNoTracking()
            .Where(r => r.HandlerUserId == caller && r.WantsGrading && r.Status == Statuses.SupportRequest.InProgress)
            .Select(r => r.ManagerTaskId)
            .ToListAsync();
        var taskIds = handled.Concat(supported).Distinct().ToList();
        if (input.TaskId is { } only)
        {
            taskIds = taskIds.Where(id => id == only).ToList();
        }

        var rows = await (
                from assignment in _context.TaskAssignments.AsNoTracking()
                join task in _context.PostAssessmentManagerTasks.AsNoTracking() on assignment.ManagerTaskId equals (Guid?)task.Id
                join campaign in _context.PostAssessmentCampaigns.AsNoTracking() on task.CampaignId equals campaign.Id
                join employee in _context.Employees.AsNoTracking() on assignment.EmployeeId equals employee.Id
                join department in _context.Departments.AsNoTracking() on employee.DepartmentId equals department.Id
                join organization in _context.Organizations.AsNoTracking() on task.OrganizationId equals organization.Id into organizations
                from organization in organizations.DefaultIfEmpty()
                where taskIds.Contains(task.Id)
                      && (assignment.Status == Statuses.TaskAssignment.Submitted || assignment.Status == Statuses.TaskAssignment.Graded
                          || assignment.Status == Statuses.TaskAssignment.Passed || assignment.Status == Statuses.TaskAssignment.Failed)
                select new
                {
                    Assignment = assignment,
                    Task = task,
                    CampaignName = campaign.Name,
                    campaign.ReviewDueAt,
                    employee.FullName,
                    Department = department.Name,
                    Organization = organization == null ? string.Empty : organization.Name,
                })
            .ToListAsync();
        var assignmentIds = rows.Select(r => r.Assignment.Id).ToList();
        var evaluations = await (
                from submission in _context.TaskSubmissions.AsNoTracking()
                join evaluation in _context.TaskEvaluations.AsNoTracking() on submission.Id equals evaluation.TaskSubmissionId
                where assignmentIds.Contains(submission.TaskAssignmentId) && submission.Status != Statuses.TaskSubmission.Superseded
                select new { submission.TaskAssignmentId, Evaluation = evaluation })
            .ToListAsync();
        var byAssignment = evaluations.GroupBy(e => e.TaskAssignmentId).ToDictionary(g => g.Key, g => g.First().Evaluation);
        var submitted = await _context.TaskSubmissions.AsNoTracking()
            .Where(s => assignmentIds.Contains(s.TaskAssignmentId))
            .GroupBy(s => s.TaskAssignmentId)
            .Select(g => new { g.Key, At = g.Max(s => s.SubmittedAt) })
            .ToDictionaryAsync(g => g.Key, g => g.At);
        var graders = await _support.ActiveGradersAsync(taskIds);
        var reviewerIds = rows.Select(r => r.Assignment.ReviewerUserId).Distinct().ToList();
        var reviewerNames = await ReviewerNamesAsync(reviewerIds);
        var now = _clock.GetUtcNow();

        var all = new List<GradingQueueItemDto>();
        foreach (var row in rows)
        {
            var external = PostAssessmentSupportScope.ExternalReviewerOf(row.Assignment, graders.GetValueOrDefault(row.Task.Id) ?? new HashSet<Guid>());
            var mine = handled.Contains(row.Task.Id);
            if (!mine && external != caller)
            {
                continue; // R&D / a mentor: only the papers they were chosen to grade
            }
            if (_access.CallerEmployeeId is { } self && row.Assignment.EmployeeId == self)
            {
                continue;
            }
            var evaluation = byAssignment.GetValueOrDefault(row.Assignment.Id);
            var bucket = BucketOf(row.Assignment.Status, evaluation?.Status, mine, external, caller);
            all.Add(Item(row.Assignment, row.Task, row.CampaignName, row.ReviewDueAt, row.FullName, row.Department, row.Organization,
                bucket, evaluation, submitted, reviewerNames, external, now));
        }

        return new GradingQueueDto
        {
            Items = all
                .Where(i => input.Bucket != null ? i.Bucket == input.Bucket : i.Bucket != GradingBucket.Published)
                .OrderBy(i => Array.IndexOf(GradingBucket.All, i.Bucket))
                .ThenBy(i => i.SubmittedAt)
                .ThenBy(i => i.FullName, StringComparer.CurrentCulture)
                .ToList(),
            ToGrade = all.Count(i => i.Bucket == GradingBucket.ToGrade),
            ToApprove = all.Count(i => i.Bucket == GradingBucket.ToApprove),
            WithReviewer = all.Count(i => i.Bucket == GradingBucket.WithReviewer),
            Awaiting = all.Count(i => i.Bucket == GradingBucket.Awaiting),
            Graded = all.Count(i => i.Bucket == GradingBucket.Graded),
            Published = all.Count(i => i.Bucket == GradingBucket.Published),
        };
    }

    private static string BucketOf(string assignmentStatus, string? evaluationStatus, bool handles, Guid? external, Guid caller)
    {
        if (assignmentStatus is Statuses.TaskAssignment.Passed or Statuses.TaskAssignment.Failed)
        {
            return GradingBucket.Published;
        }
        if (evaluationStatus == Statuses.TaskEvaluation.Final)
        {
            return GradingBucket.Graded;
        }
        if (evaluationStatus == Statuses.TaskEvaluation.AwaitingApproval)
        {
            return handles ? GradingBucket.ToApprove : GradingBucket.Awaiting;
        }
        return external != null && external != caller ? GradingBucket.WithReviewer : GradingBucket.ToGrade;
    }

    private static GradingQueueItemDto Item(TaskAssignment assignment, PostAssessmentManagerTask task, string campaignName,
        DateTimeOffset reviewDueAt, string fullName, string department, string organization, string bucket, TaskEvaluation? evaluation,
        IReadOnlyDictionary<Guid, DateTimeOffset> submitted, IReadOnlyDictionary<Guid, string> reviewerNames, Guid? external,
        DateTimeOffset now) => new()
    {
        AssignmentId = assignment.Id,
        TaskId = task.Id,
        CampaignId = task.CampaignId,
        CampaignName = campaignName,
        TaskTitle = task.Kind == PostAssessments.TaskKind.Managers ? PostAssessmentCampaignReader.ManagersTaskTitle : department,
        OrganizationName = organization,
        FullName = fullName,
        DepartmentName = department,
        PaperTitle = assignment.TitleSnapshot,
        Bucket = bucket,
        EvaluationStatus = evaluation?.Status,
        Verdict = evaluation?.Status == Statuses.TaskEvaluation.Draft ? null : evaluation?.Verdict,
        ReviewerName = external is { } id ? reviewerNames.GetValueOrDefault(id) : null,
        SubmittedAt = submitted.TryGetValue(assignment.Id, out var at) ? at : null,
        ReviewDueAt = reviewDueAt,
        ReviewOverdue = bucket is GradingBucket.ToGrade or GradingBucket.ToApprove && now > reviewDueAt,
    };

    private async Task<Dictionary<Guid, string>> ReviewerNamesAsync(IReadOnlyCollection<Guid> userIds)
    {
        var employees = await _context.Employees.AsNoTracking()
            .Where(e => e.UserId != null && userIds.Contains(e.UserId.Value))
            .Select(e => new { UserId = e.UserId!.Value, e.FullName })
            .ToListAsync();
        var users = await _context.Users.AsNoTracking()
            .Where(u => userIds.Contains(u.Id))
            .Select(u => new { u.Id, u.DisplayName })
            .ToListAsync();
        var names = users.ToDictionary(u => u.Id, u => u.DisplayName ?? string.Empty);
        foreach (var employee in employees)
        {
            names[employee.UserId] = employee.FullName;
        }
        return names;
    }
}
