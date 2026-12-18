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

/// <summary>SHR-09 / MT-09: a submitted paper with its answers, the criteria, the grade so far and the AI suggestions saved.</summary>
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

public class EvaluationScoreInput
{
    public Guid RubricItemId { get; set; }
    /// <summary>Null = not scored yet.</summary>
    public decimal? Points { get; set; }
    public string? Comment { get; set; }
}

public class EvaluationCriterionInput
{
    public Guid CompetencyId { get; set; }
    /// <summary>0 (below Cơ bản) .. the criterion's expected level; null = not decided yet.</summary>
    public int? AchievedLevel { get; set; }
    public string? Comment { get; set; }
}

public class EvaluationDomainInput
{
    public Guid CategoryId { get; set; }
    public int? AchievedLevel { get; set; }
}

public class SaveEvaluationUseCaseInput
{
    [JsonIgnore]
    public Guid AssignmentId { get; set; }
    /// <summary>The revision the page was filled from (0 = none yet); another save since → EVALUATION_CHANGED.</summary>
    public long? Revision { get; set; }
    public List<EvaluationScoreInput>? Scores { get; set; }
    public List<EvaluationCriterionInput>? Criteria { get; set; }
    public List<EvaluationDomainInput>? Domains { get; set; }
    /// <summary>PASSED | FAILED | null.</summary>
    public string? Verdict { get; set; }
    public bool CountsAsEvidence { get; set; }
    public string? Feedback { get; set; }
}

public class SaveEvaluationUseCaseValidator : AbstractValidator<SaveEvaluationUseCaseInput>
{
    public SaveEvaluationUseCaseValidator()
    {
        RuleFor(x => x.Scores).Must(l => l == null || l.All(i => i != null)).WithMessage("Danh sách điểm không hợp lệ.");
        RuleFor(x => x.Criteria).Must(l => l == null || l.All(i => i != null)).WithMessage("Danh sách tiêu chí không hợp lệ.");
        RuleFor(x => x.Domains).Must(l => l == null || l.All(i => i != null)).WithMessage("Danh sách lĩnh vực không hợp lệ.");
        RuleForEach(x => x.Scores).ChildRules(score => score.RuleFor(s => s.Comment)
            .MaximumLength(PostAssessments.CommentMaxLength).WithMessage($"Nhận xét tối đa {PostAssessments.CommentMaxLength} ký tự.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage));
        RuleForEach(x => x.Criteria).ChildRules(criterion => criterion.RuleFor(c => c.Comment)
            .MaximumLength(PostAssessments.CommentMaxLength).WithMessage($"Nhận xét tối đa {PostAssessments.CommentMaxLength} ký tự.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage));
        RuleFor(x => x.Feedback)
            .MaximumLength(PostAssessments.FeedbackMaxLength).WithMessage($"Nhận xét chung tối đa {PostAssessments.FeedbackMaxLength} ký tự.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage);
        RuleFor(x => x.Revision).GreaterThanOrEqualTo(0).When(x => x.Revision != null).WithMessage("Phiên bản phiếu chấm không hợp lệ.");
    }
}

/// <summary>
/// Writes a grade (spec §6.4, R18): the points of every score line, the level reached for each criterion and for each
/// domain, the conclusion and whether it counts as evidence. A draft may be partial; completing needs everything. The
/// person who runs the task completes straight to FINAL; R&amp;D or a mentor completes to AWAITING_APPROVAL.
/// </summary>
public class EvaluationWriter
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PaperReader _papers;
    private readonly PostAssessmentAssignments _assignments;
    private readonly TimeProvider _clock;

    public EvaluationWriter(IApplicationDbContext context, PostAssessmentAccess access, PaperReader papers,
        PostAssessmentAssignments assignments, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _papers = papers;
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

        var sections = await _papers.SectionsAsync(work.Assignment.TaskTemplateId!.Value);
        var responses = await _context.TaskSectionResponses.Where(r => r.SubmissionId == work.Submission!.Id).ToListAsync();
        var responseIds = responses.Select(r => r.Id).ToList();
        var choices = await _context.TaskChoiceAnswers.AsNoTracking().Where(c => responseIds.Contains(c.ResponseId)).ToListAsync();
        var items = sections.Where(s => PaperBlocks.IsGradedByPeople(s.Kind)).SelectMany(s => s.RubricItems).ToDictionary(i => i.Id);
        var criteria = work.Criteria.ToDictionary(c => c.CompetencyId);
        var categoryOf = await _context.Competencies.AsNoTracking()
            .Where(c => criteria.Keys.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, c => c.CategoryId);
        var domainMax = criteria.Values
            .Where(c => categoryOf.ContainsKey(c.CompetencyId))
            .GroupBy(c => categoryOf[c.CompetencyId])
            .ToDictionary(g => g.Key, g => (short)g.Max(c => c.TargetLevel));

        var scores = Scores(input.Scores ?? new(), items);
        var levels = CriterionLevels(input.Criteria ?? new(), criteria);
        var domains = DomainLevels(input.Domains ?? new(), domainMax);
        var points = scores.Where(s => s.Value.Points != null).ToDictionary(s => s.Key, s => s.Value.Points!.Value);
        var overall = GradingMath.OverallOf(sections, responses, points);
        var verdict = Verdict(input.Verdict, overall, work.Campaign.PassPercent);
        if (input.CountsAsEvidence && verdict != PostAssessments.Verdict.Passed)
        {
            throw new BadRequestException("Chỉ bài kết luận Đạt mới được tính là minh chứng năng lực.", "countsAsEvidence",
                "EVIDENCE_REQUIRES_PASS");
        }
        if (complete)
        {
            EnsureComplete(items, points, criteria, levels, domainMax, domains, verdict);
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
        evaluation.OverallScore = overall;
        evaluation.Verdict = verdict;
        evaluation.CountsAsEvidence = input.CountsAsEvidence;
        evaluation.Feedback = string.IsNullOrWhiteSpace(input.Feedback) ? null : input.Feedback.Trim();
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

        await WriteScoresAsync(evaluation.Id, scores, responses);
        await WriteCriteriaAsync(evaluation.Id, levels, criteria, GradingMath.ByCompetency(sections, choices, points));
        await WriteDomainsAsync(evaluation.Id, domains);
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

    private static Dictionary<Guid, EvaluationScoreInput> Scores(List<EvaluationScoreInput> input, IReadOnlyDictionary<Guid, PaperRubricItem> items)
    {
        var result = new Dictionary<Guid, EvaluationScoreInput>();
        foreach (var score in input)
        {
            if (!items.TryGetValue(score.RubricItemId, out var item) || !result.TryAdd(score.RubricItemId, score))
            {
                throw new BadRequestException("Có mục chấm không thuộc bài này.", "scores", "EVALUATION_ITEM_INVALID");
            }
            if (score.Points is { } points && !GradingMath.IsValidPoints(points, item.MaxPoints))
            {
                throw new BadRequestException(
                    $"Điểm của “{item.Title}” phải từ 0 đến {item.MaxPoints:0.##}, tối đa hai chữ số thập phân.", "scores", "SCORE_OUT_OF_RANGE");
            }
        }
        return result;
    }

    private static Dictionary<Guid, EvaluationCriterionInput> CriterionLevels(List<EvaluationCriterionInput> input,
        IReadOnlyDictionary<Guid, PostAssessmentCriterion> criteria)
    {
        var result = new Dictionary<Guid, EvaluationCriterionInput>();
        foreach (var level in input)
        {
            if (!criteria.TryGetValue(level.CompetencyId, out var criterion) || !result.TryAdd(level.CompetencyId, level))
            {
                throw new BadRequestException("Có tiêu chí không thuộc đợt này.", "criteria", "EVALUATION_ITEM_INVALID");
            }
            if (level.AchievedLevel is { } value && (value < 0 || value > criterion.TargetLevel))
            {
                throw new BadRequestException($"Mức đạt của tiêu chí phải từ 0 đến {criterion.TargetLevel} (mức cần đạt).", "criteria",
                    "LEVEL_OUT_OF_RANGE");
            }
        }
        return result;
    }

    private static Dictionary<Guid, short> DomainLevels(List<EvaluationDomainInput> input, IReadOnlyDictionary<Guid, short> domainMax)
    {
        var result = new Dictionary<Guid, short>();
        foreach (var domain in input)
        {
            if (!domainMax.TryGetValue(domain.CategoryId, out var max) || result.ContainsKey(domain.CategoryId))
            {
                throw new BadRequestException("Có lĩnh vực không thuộc tiêu chí của đợt.", "domains", "EVALUATION_ITEM_INVALID");
            }
            if (domain.AchievedLevel is not { } value)
            {
                continue;
            }
            if (value < 0 || value > max)
            {
                throw new BadRequestException($"Mức của lĩnh vực phải từ 0 đến {max}.", "domains", "LEVEL_OUT_OF_RANGE");
            }
            result[domain.CategoryId] = (short)value;
        }
        return result;
    }

    private static string? Verdict(string? verdict, decimal overall, int passPercent)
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
        if (value == PostAssessments.Verdict.Passed && overall < passPercent)
        {
            throw new BadRequestException($"Điểm tổng {overall:0.##}% chưa tới ngưỡng đạt {passPercent}% của đợt.", "verdict",
                "VERDICT_BELOW_PASS");
        }
        return value;
    }

    private static void EnsureComplete(IReadOnlyDictionary<Guid, PaperRubricItem> items, IReadOnlyDictionary<Guid, decimal> points,
        IReadOnlyDictionary<Guid, PostAssessmentCriterion> criteria, IReadOnlyDictionary<Guid, EvaluationCriterionInput> levels,
        IReadOnlyDictionary<Guid, short> domainMax, IReadOnlyDictionary<Guid, short> domains, string? verdict)
    {
        var missing = new List<string>();
        var unscored = items.Keys.Count(id => !points.ContainsKey(id));
        if (unscored > 0)
        {
            missing.Add($"{unscored} mục chưa có điểm");
        }
        var undecided = criteria.Keys.Count(id => levels.GetValueOrDefault(id)?.AchievedLevel == null);
        if (undecided > 0)
        {
            missing.Add($"{undecided} tiêu chí chưa chọn mức đạt");
        }
        var domainsLeft = domainMax.Keys.Count(id => !domains.ContainsKey(id));
        if (domainsLeft > 0)
        {
            missing.Add($"{domainsLeft} lĩnh vực chưa chốt mức");
        }
        if (verdict == null)
        {
            missing.Add("chưa có kết luận");
        }
        if (missing.Count > 0)
        {
            throw new BadRequestException($"Chưa hoàn tất được: {string.Join(", ", missing)}.", "evaluation", "EVALUATION_INCOMPLETE");
        }
    }

    private async Task WriteScoresAsync(Guid evaluationId, IReadOnlyDictionary<Guid, EvaluationScoreInput> scores,
        IReadOnlyList<TaskSectionResponse> responses)
    {
        var suggested = responses
            .SelectMany(r => StoredAiReview.Parse(r.AiReview)?.Items ?? new List<GradingAiItemDto>())
            .GroupBy(i => i.RubricItemId)
            .ToDictionary(g => g.Key, g => g.First().Points);
        var existing = await _context.TaskRubricScores.Where(s => s.EvaluationId == evaluationId).ToListAsync();
        foreach (var row in existing.Where(r => scores.GetValueOrDefault(r.RubricItemId)?.Points == null))
        {
            _context.TaskRubricScores.Remove(row);
        }
        foreach (var (itemId, score) in scores)
        {
            if (score.Points is not { } points)
            {
                continue;
            }
            var row = existing.FirstOrDefault(r => r.RubricItemId == itemId);
            if (row == null)
            {
                row = new TaskRubricScore { EvaluationId = evaluationId, RubricItemId = itemId };
                _context.TaskRubricScores.Add(row);
            }
            row.Points = points;
            row.AiPoints = suggested.TryGetValue(itemId, out var ai) ? ai : null;
            row.Comment = string.IsNullOrWhiteSpace(score.Comment) ? null : score.Comment.Trim();
        }
    }

    private async Task WriteCriteriaAsync(Guid evaluationId, IReadOnlyDictionary<Guid, EvaluationCriterionInput> levels,
        IReadOnlyDictionary<Guid, PostAssessmentCriterion> criteria, IReadOnlyDictionary<Guid, CriterionPoints> points)
    {
        var existing = await _context.CompetencyEvaluationResults.Where(r => r.TaskEvaluationId == evaluationId).ToListAsync();
        foreach (var row in existing.Where(r => levels.GetValueOrDefault(r.CompetencyId)?.AchievedLevel == null))
        {
            _context.CompetencyEvaluationResults.Remove(row);
        }
        foreach (var (competencyId, level) in levels)
        {
            if (level.AchievedLevel is not { } achieved)
            {
                continue;
            }
            var criterion = criteria[competencyId];
            var row = existing.FirstOrDefault(r => r.CompetencyId == competencyId);
            if (row == null)
            {
                row = new CompetencyEvaluationResult { TaskEvaluationId = evaluationId, CompetencyId = competencyId };
                _context.CompetencyEvaluationResults.Add(row);
            }
            row.TargetLevel = criterion.TargetLevel;
            row.AchievedLevel = (short)achieved;
            row.Score = points.GetValueOrDefault(competencyId)?.Percent;
            row.Verdict = achieved >= criterion.TargetLevel ? Statuses.TaskVerdict.Passed : Statuses.TaskVerdict.Failed;
            row.LevelConfirming = false;
            row.ConfirmedLevel = null;
            row.Feedback = string.IsNullOrWhiteSpace(level.Comment) ? null : level.Comment.Trim();
        }
    }

    private async Task WriteDomainsAsync(Guid evaluationId, IReadOnlyDictionary<Guid, short> domains)
    {
        var existing = await _context.TaskEvaluationDomains.Where(d => d.EvaluationId == evaluationId).ToListAsync();
        foreach (var row in existing.Where(r => !domains.ContainsKey(r.CategoryId)))
        {
            _context.TaskEvaluationDomains.Remove(row);
        }
        foreach (var (categoryId, level) in domains)
        {
            var row = existing.FirstOrDefault(r => r.CategoryId == categoryId);
            if (row == null)
            {
                _context.TaskEvaluationDomains.Add(new TaskEvaluationDomain { EvaluationId = evaluationId, CategoryId = categoryId, AchievedLevel = level });
            }
            else
            {
                row.AchievedLevel = level;
            }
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
            return (work.Assignment.TitleSnapshot, new { written.Status, written.OverallScore, written.Verdict, written.CountsAsEvidence });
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
    /// <summary>Q19: the approver confirms the evidence box again.</summary>
    public bool CountsAsEvidence { get; set; }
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
            if (input.CountsAsEvidence && evaluation.Verdict != PostAssessments.Verdict.Passed)
            {
                throw new BadRequestException("Chỉ bài kết luận Đạt mới được tính là minh chứng năng lực.", "countsAsEvidence",
                    "EVIDENCE_REQUIRES_PASS");
            }
            evaluation.Status = Statuses.TaskEvaluation.Final;
            evaluation.CountsAsEvidence = input.CountsAsEvidence;
            evaluation.ApprovedByUserId = _access.CallerUserId;
            evaluation.ApprovedAt = _clock.GetUtcNow();
            evaluation.ReturnNote = null;
            evaluation.RowVersion += 1;
            work.Assignment.Status = Statuses.TaskAssignment.Graded;
            await _context.SaveChangesAsync();
            return work.Assignment.TitleSnapshot;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.EvaluationApproved, PostAssessments.AssignmentEntity, input.AssignmentId,
            newValues: new { input.CountsAsEvidence }, entityLabel: title);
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
    public Guid SectionId { get; set; }
}

/// <summary>
/// "AI gợi ý điểm" for one block answered in writing (spec §10): the answer goes out anonymised; only the lines sent come
/// back, within their points; kept on the answer and reused while the block and the answer stay the same. Never fills a
/// score box. No AI for recordings (Q22).
/// </summary>
public class RequestAiReviewUseCase : IUseCase<RequestAiReviewUseCaseInput, GradingAiReviewDto>
{
    public const string AnonymousName = "[Người làm bài]";

    private readonly IApplicationDbContext _context;
    private readonly GradingDesk _desk;
    private readonly PaperReader _papers;
    private readonly IGeminiService _gemini;
    private readonly TimeProvider _clock;

    public RequestAiReviewUseCase(IApplicationDbContext context, GradingDesk desk, PaperReader papers, IGeminiService gemini, TimeProvider clock)
    {
        _context = context;
        _desk = desk;
        _papers = papers;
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
        var section = (await _papers.SectionsAsync(work.Assignment.TaskTemplateId!.Value)).FirstOrDefault(s => s.Id == input.SectionId)
                      ?? throw new NotFoundException("Không tìm thấy khối này trong bài.");
        var response = await _context.TaskSectionResponses.AsNoTracking()
            .FirstOrDefaultAsync(r => r.SubmissionId == work.Submission!.Id && r.SectionId == section.Id);
        if (!GradingSheetReader.AiReviewable(section, response))
        {
            throw new BadRequestException("AI chỉ gợi ý điểm cho câu trả lời bằng chữ có bảng điểm.", "sectionId", "AI_NOT_APPLICABLE");
        }
        if (!_gemini.IsConfigured)
        {
            throw new BadRequestException("Chưa cấu hình khóa AI (Gemini).", "ai", "AI_NOT_CONFIGURED");
        }

        var criteria = work.Criteria.ToDictionary(c => c.CompetencyId);
        var names = await _context.Competencies.AsNoTracking()
            .Where(c => criteria.Keys.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, c => $"{c.Code.Replace("TT02-", string.Empty)} {c.Name}");
        var lines = section.RubricItems.OrderBy(i => i.SortOrder).ToList();
        var rubric = lines.Select((item, index) => new AssessmentRubricAiItem(index + 1, item.Title, item.Description, item.MaxPoints,
            item.CompetencyId is { } id ? names.GetValueOrDefault(id) : null,
            item.CompetencyId is { } cid && criteria.TryGetValue(cid, out var c) ? c.TargetLevel : null)).ToList();
        var answer = await AnonymiseAsync(work.Assignment.EmployeeId, response!.AnswerText!);
        var request = new AssessmentAnswerAiInput(PaperBlocks.LabelOf(section.Kind), section.Prompt, rubric, answer);
        var hash = Hash(request);

        var stored = await _context.TaskSectionResponses.FirstAsync(r => r.Id == response.Id);
        if (stored.AiInputHash == hash && StoredAiReview.Parse(stored.AiReview) is { } cached)
        {
            return Dto(stored, cached);
        }
        var result = await _gemini.EvaluateAssessmentAnswerAsync(request)
                     ?? throw new BadRequestException("AI chưa trả lời được, thử lại sau.", "ai", "AI_UNAVAILABLE");
        var kept = result.Items
            .Where(i => i.Number >= 1 && i.Number <= lines.Count)
            .GroupBy(i => i.Number)
            .Select(g => g.First())
            .Select(i => new GradingAiItemDto
            {
                RubricItemId = lines[i.Number - 1].Id,
                Points = Math.Round(Math.Clamp(i.Points, 0, lines[i.Number - 1].MaxPoints), 2, MidpointRounding.AwayFromZero),
                Reason = (i.Reason ?? string.Empty).Trim(),
            })
            .ToList();
        if (kept.Count == 0)
        {
            throw new BadRequestException("AI chưa trả lời được, thử lại sau.", "ai", "AI_UNAVAILABLE");
        }
        var review = new StoredAiReview { Items = kept, Summary = result.Summary.Trim() };
        stored.AiReview = review.ToJson();
        stored.AiModel = result.Model.Length > 100 ? result.Model[..100] : result.Model;
        stored.AiReviewedAt = _clock.GetUtcNow();
        stored.AiInputHash = hash;
        await _context.SaveChangesAsync();
        return Dto(stored, review);
    }

    /// <summary>
    /// Q23: the person's name, email and employee code never leave the server. Names and codes are matched as written
    /// (a short name such as "An" must not swallow "an toàn"); the email whatever its case.
    /// </summary>
    private async Task<string> AnonymiseAsync(Guid employeeId, string answer)
    {
        var person = await (
                from employee in _context.Employees.AsNoTracking()
                join user in _context.Users.AsNoTracking() on employee.UserId equals (Guid?)user.Id into users
                from user in users.DefaultIfEmpty()
                where employee.Id == employeeId
                select new { employee.FullName, employee.EmployeeCode, Email = user == null ? null : user.Email, Display = user == null ? null : user.DisplayName })
            .FirstOrDefaultAsync();
        return Anonymise(answer, person?.Email, new[] { person?.FullName, person?.Display, person?.EmployeeCode });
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

    private static string Hash(AssessmentAnswerAiInput request)
    {
        var json = JsonSerializer.Serialize(request);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(json))).ToLowerInvariant();
    }

    private static GradingAiReviewDto Dto(TaskSectionResponse response, StoredAiReview review) => new()
    {
        SectionId = response.SectionId,
        Items = review.Items,
        Summary = review.Summary,
        Model = response.AiModel,
        ReviewedAt = response.AiReviewedAt,
    };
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
        Score = evaluation?.Status == Statuses.TaskEvaluation.Draft ? null : evaluation?.OverallScore,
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
