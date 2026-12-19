using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>A multiple-choice block of the paper in the result: how many questions were right (never which ones).</summary>
public sealed class MyResultChoiceDto
{
    public Guid SectionId { get; init; }
    public string Title { get; init; } = string.Empty;
    public int Correct { get; init; }
    public int Total { get; init; }
}

/// <summary>
/// EM-18: what the employee sees once the results are published (Q24) — the conclusion and the comment (spec §22), the
/// number of questions right per multiple-choice block, never the right answers.
/// </summary>
public sealed class MyPaperResultDto
{
    /// <summary>PASSED | FAILED.</summary>
    public string? Verdict { get; init; }
    public string? Feedback { get; init; }
    /// <summary>The person who stands by the result (whoever runs the task).</summary>
    public string? ReviewerName { get; init; }
    public DateTimeOffset PublishedAt { get; init; }
    public List<MyResultChoiceDto> Choices { get; init; } = new();
}

/// <summary>Reads the published result of one paper for its employee.</summary>
public static class MyPaperResult
{
    /// <summary>
    /// What the employee is told about their paper's state: graded but not published reads "submitted" (the grade is the
    /// company's until it publishes it).
    /// </summary>
    public static string PublicStatus(TaskAssignment assignment) =>
        assignment.Status == Statuses.TaskAssignment.Graded && assignment.PublishedAt == null
            ? Statuses.TaskAssignment.Submitted
            : assignment.Status;

    public static async Task<MyPaperResultDto?> LoadAsync(IApplicationDbContext context, TaskAssignment assignment,
        IReadOnlyList<PaperSection> sections)
    {
        if (assignment.PublishedAt is not { } publishedAt
            || assignment.Status is not (Statuses.TaskAssignment.Passed or Statuses.TaskAssignment.Failed))
        {
            return null;
        }
        var submission = await context.TaskSubmissions.AsNoTracking()
            .Where(s => s.TaskAssignmentId == assignment.Id && s.Status != Statuses.TaskSubmission.Superseded)
            .OrderByDescending(s => s.VersionNo)
            .FirstOrDefaultAsync();
        var evaluation = submission == null
            ? null
            : await context.TaskEvaluations.AsNoTracking()
                .FirstOrDefaultAsync(e => e.TaskSubmissionId == submission.Id && e.Status == Statuses.TaskEvaluation.Final);
        if (submission == null || evaluation == null)
        {
            return null;
        }
        var responses = await context.TaskSectionResponses.AsNoTracking().Where(r => r.SubmissionId == submission.Id).ToListAsync();
        var reviewerId = evaluation.ApprovedByUserId ?? evaluation.ReviewerUserId;
        var reviewer = await context.Employees.AsNoTracking().Where(e => e.UserId == reviewerId).Select(e => e.FullName).FirstOrDefaultAsync()
                       ?? await context.Users.AsNoTracking().Where(u => u.Id == reviewerId).Select(u => u.DisplayName).FirstOrDefaultAsync();

        return new MyPaperResultDto
        {
            Verdict = evaluation.Verdict,
            Feedback = evaluation.Feedback,
            ReviewerName = reviewer,
            PublishedAt = publishedAt,
            Choices = sections
                .Where(s => s.Kind == PostAssessments.SectionKind.MultipleChoice)
                .Select(section =>
                {
                    var response = responses.FirstOrDefault(r => r.SectionId == section.Id);
                    return new MyResultChoiceDto
                    {
                        SectionId = section.Id,
                        Title = section.Title,
                        Correct = (int)(response?.AutoPoints ?? 0),
                        Total = (int)(response?.MaxPoints ?? section.Questions.Count),
                    };
                })
                .ToList(),
        };
    }
}
