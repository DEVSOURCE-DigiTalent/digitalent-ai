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

public class SectionAnswerInput
{
    public Guid SectionId { get; set; }
    public string? Text { get; set; }
    /// <summary>Question → option picked.</summary>
    public Dictionary<Guid, Guid>? Choices { get; set; }
}

public class SubmitMyPaperUseCaseInput
{
    [JsonIgnore]
    public Guid AssignmentId { get; set; }
    public List<SectionAnswerInput> Answers { get; set; } = new();
}

public class SubmitMyPaperUseCaseValidator : AbstractValidator<SubmitMyPaperUseCaseInput>
{
    public SubmitMyPaperUseCaseValidator()
    {
        RuleFor(x => x.Answers).NotNull().WithMessage("Bài làm không hợp lệ.");
        RuleForEach(x => x.Answers).NotNull().WithMessage("Câu trả lời không hợp lệ.").ChildRules(answer =>
        {
            answer.RuleFor(a => a.Text)
                .MaximumLength(PostAssessments.AnswerMaxLength).WithMessage($"Mỗi phần viết tối đa {PostAssessments.AnswerMaxLength} ký tự.")
                .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage);
        });
    }
}

/// <summary>
/// Hands the paper in, once. Every block must be answered (a missing file or recording is refused, not stored as empty);
/// the multiple-choice points are counted here, the rest waits for a person.
/// </summary>
public class SubmitMyPaperUseCase : IUseCase<SubmitMyPaperUseCaseInput, MyPaperDetailDto>
{
    private readonly IApplicationDbContext _context;
    private readonly AnswerWorkspace _workspace;
    private readonly PaperReader _reader;
    private readonly PostAssessmentAssignments _assignments;
    private readonly AssessmentFiles _files;
    private readonly IUseCase<GetMyPaperUseCaseInput, MyPaperDetailDto> _get;
    private readonly TimeProvider _clock;

    public SubmitMyPaperUseCase(IApplicationDbContext context, AnswerWorkspace workspace, PaperReader reader,
        PostAssessmentAssignments assignments, AssessmentFiles files, IUseCase<GetMyPaperUseCaseInput, MyPaperDetailDto> get, TimeProvider clock)
    {
        _context = context;
        _workspace = workspace;
        _reader = reader;
        _assignments = assignments;
        _files = files;
        _get = get;
        _clock = clock;
    }

    public async Task<MyPaperDetailDto> ExecuteAsync(SubmitMyPaperUseCaseInput input)
    {
        var abandoned = await _context.InSerializableTransactionAsync(() => SubmitAsync(input));
        foreach (var path in abandoned)
        {
            await _files.DeleteContentAsync(path);
        }
        return await _get.ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = input.AssignmentId });
    }

    /// <returns>Recordings never finished: they are not part of the answer.</returns>
    private async Task<List<string>> SubmitAsync(SubmitMyPaperUseCaseInput input)
    {
        var work = await _workspace.LoadAsync(input.AssignmentId, tracking: true);
        _workspace.EnsureOpen(work);
        var sections = await _reader.SectionsAsync(work.Assignment.TaskTemplateId!.Value);
        var answers = input.Answers.GroupBy(a => a.SectionId).ToDictionary(g => g.Key, g => g.Last());
        var rows = await _context.TaskAnswerFiles
            .Where(f => f.AssignmentId == input.AssignmentId && f.Status != Statuses.AnswerFile.Removed)
            .ToListAsync();
        EnsureComplete(sections, answers, rows);

        var now = _clock.GetUtcNow();
        var submission = new TaskSubmission
        {
            TaskAssignmentId = work.Assignment.Id,
            VersionNo = 1,
            SubmittedAt = now,
            Status = Statuses.TaskSubmission.Submitted,
        };
        _context.TaskSubmissions.Add(submission);
        foreach (var section in sections)
        {
            AddResponse(submission, section, answers.GetValueOrDefault(section.Id));
        }
        var unfinished = rows.Where(r => r.Status == Statuses.AnswerFile.Uploading).ToList();
        foreach (var row in unfinished)
        {
            row.Status = Statuses.AnswerFile.Removed;
        }
        work.Assignment.Status = Statuses.TaskAssignment.Submitted;
        var name = await _context.Employees.AsNoTracking().Where(e => e.Id == work.Assignment.EmployeeId).Select(e => e.FullName).FirstAsync();
        await _assignments.NotifySubmittedAsync(work.Task, work.Assignment, name);
        await _context.SaveChangesAsync();
        return await _workspace.PathsAsync(unfinished);
    }

    private static void EnsureComplete(IReadOnlyList<PaperSection> sections, IReadOnlyDictionary<Guid, SectionAnswerInput> answers,
        IReadOnlyCollection<TaskAnswerFile> files)
    {
        var missing = new List<(PaperSection Section, string Code, string What)>();
        foreach (var section in sections)
        {
            var answer = answers.GetValueOrDefault(section.Id);
            switch (PaperSettings.Parse(section.Kind, section.Settings).AnswerMode)
            {
                case PostAssessments.AnswerMode.Choice:
                    var left = section.Questions.Count(q => !IsAnswered(q, answer));
                    if (left > 0)
                    {
                        missing.Add((section, "ANSWER_MISSING", $"còn {left} câu chưa chọn"));
                    }
                    break;
                case PostAssessments.AnswerMode.Text:
                    if (!PostAssessmentText.HasWords(answer?.Text))
                    {
                        missing.Add((section, "ANSWER_MISSING", "chưa viết câu trả lời"));
                    }
                    break;
                default:
                    var counting = AnswerWorkspace.Counting(files.Where(f => f.SectionId == section.Id).ToList());
                    if (counting.Count == 0)
                    {
                        var document = PaperSettings.Parse(section.Kind, section.Settings).AnswerMode == PostAssessments.AnswerMode.File;
                        missing.Add((section, document ? "FILE_REQUIRED" : "RECORDING_REQUIRED", document ? "chưa có file" : "chưa có bản ghi"));
                    }
                    break;
            }
        }
        if (missing.Count > 0)
        {
            throw new BadRequestException(
                "Chưa nộp được. " + string.Join("; ", missing.Select(m => $"“{m.Section.Title}” {m.What}")) + ".",
                "answers", missing[0].Code);
        }
    }

    private static bool IsAnswered(PaperQuestion question, SectionAnswerInput? answer) =>
        answer?.Choices != null && answer.Choices.TryGetValue(question.Id, out var optionId)
        && PaperOptions.Parse(question.Options).Any(o => o.Id == optionId);

    private void AddResponse(TaskSubmission submission, PaperSection section, SectionAnswerInput? answer)
    {
        var settings = PaperSettings.Parse(section.Kind, section.Settings);
        var response = new TaskSectionResponse
        {
            SubmissionId = submission.Id,
            SectionId = section.Id,
            AnswerText = settings.AnswerMode == PostAssessments.AnswerMode.Text ? answer!.Text!.Trim() : null,
            MaxPoints = section.Kind == PostAssessments.SectionKind.MultipleChoice ? section.Questions.Count : 0,
        };
        _context.TaskSectionResponses.Add(response);
        if (settings.AnswerMode != PostAssessments.AnswerMode.Choice)
        {
            return;
        }
        // v3.22: one per question right, for the grader's reference — the conclusion is theirs.
        decimal points = 0;
        foreach (var question in section.Questions)
        {
            var picked = answer!.Choices![question.Id];
            var correct = PaperOptions.Parse(question.Options).Any(o => o.Id == picked && o.IsCorrect == true);
            points += correct ? 1 : 0;
            _context.TaskChoiceAnswers.Add(new TaskChoiceAnswer
            {
                ResponseId = response.Id,
                QuestionId = question.Id,
                OptionId = picked,
                IsCorrect = correct,
                Points = correct ? 1 : 0,
            });
        }
        response.AutoPoints = points;
    }
}
