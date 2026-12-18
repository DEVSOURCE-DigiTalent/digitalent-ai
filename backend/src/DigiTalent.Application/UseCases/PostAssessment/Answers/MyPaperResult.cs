using System.Text.RegularExpressions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public sealed class MyResultScoreDto
{
    public string Title { get; init; } = string.Empty;
    public decimal Points { get; init; }
    public decimal MaxPoints { get; init; }
    public string? Comment { get; init; }
}

/// <summary>One block of the paper in the result: the points it earned, and the grader's lines for blocks graded by a person.</summary>
public sealed class MyResultSectionDto
{
    public Guid SectionId { get; init; }
    public string Kind { get; init; } = string.Empty;
    public string Title { get; init; } = string.Empty;
    public decimal Earned { get; init; }
    public decimal MaxPoints { get; init; }
    public List<MyResultScoreDto> Scores { get; init; } = new();
}

public sealed class MyResultCriterionDto
{
    public string CompetencyCode { get; init; } = string.Empty;
    public string CompetencyName { get; init; } = string.Empty;
    public int DomainNumber { get; init; }
    public string DomainName { get; init; } = string.Empty;
    public int TargetLevel { get; init; }
    public int? AchievedLevel { get; init; }
    public string? Comment { get; init; }
    /// <summary>Written into the person's competency profile.</summary>
    public bool Confirmed { get; init; }
    public int? ConfirmedLevel { get; init; }
}

/// <summary>EM-19: what the employee sees once the results are published (Q24) — never the right answers of the questions.</summary>
public sealed class MyPaperResultDto
{
    public decimal OverallScore { get; init; }
    public int PassPercent { get; init; }
    /// <summary>PASSED | FAILED.</summary>
    public string? Verdict { get; init; }
    public string? Feedback { get; init; }
    public DateTimeOffset PublishedAt { get; init; }
    public List<MyResultSectionDto> Sections { get; init; } = new();
    public List<MyResultCriterionDto> Criteria { get; init; } = new();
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
        PostAssessmentCampaign campaign, IReadOnlyList<PaperSection> sections)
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
        var scores = await context.TaskRubricScores.AsNoTracking().Where(s => s.EvaluationId == evaluation.Id)
            .ToDictionaryAsync(s => s.RubricItemId);
        var results = await context.CompetencyEvaluationResults.AsNoTracking()
            .Where(r => r.TaskEvaluationId == evaluation.Id)
            .ToDictionaryAsync(r => r.CompetencyId);
        var criteria = await context.PostAssessmentCriteria.AsNoTracking()
            .Where(c => c.CampaignId == campaign.Id)
            .OrderBy(c => c.SortOrder)
            .ToListAsync();
        var criterionIds = criteria.Select(c => c.CompetencyId).ToList();
        var competencies = await (
                from competency in context.Competencies.AsNoTracking()
                join category in context.CompetencyCategories.AsNoTracking() on competency.CategoryId equals category.Id
                where criterionIds.Contains(competency.Id)
                select new { competency.Id, competency.Code, competency.Name, category.SortOrder, CategoryName = category.Name })
            .ToDictionaryAsync(c => c.Id);

        return new MyPaperResultDto
        {
            OverallScore = evaluation.OverallScore ?? 0,
            PassPercent = campaign.PassPercent,
            Verdict = evaluation.Verdict,
            Feedback = evaluation.Feedback,
            PublishedAt = publishedAt,
            Sections = sections.Select(section =>
            {
                var response = responses.FirstOrDefault(r => r.SectionId == section.Id);
                var lines = section.RubricItems.OrderBy(i => i.SortOrder).Select(item => new MyResultScoreDto
                {
                    Title = item.Title,
                    Points = scores.GetValueOrDefault(item.Id)?.Points ?? 0,
                    MaxPoints = item.MaxPoints,
                    Comment = scores.GetValueOrDefault(item.Id)?.Comment,
                }).ToList();
                return new MyResultSectionDto
                {
                    SectionId = section.Id,
                    Kind = section.Kind,
                    Title = section.Title,
                    Earned = PaperBlocks.IsGradedByPeople(section.Kind) ? lines.Sum(l => l.Points) : response?.AutoPoints ?? 0,
                    MaxPoints = PaperBlocks.PointsOf(section),
                    Scores = PaperBlocks.IsGradedByPeople(section.Kind) ? lines : new List<MyResultScoreDto>(),
                };
            }).ToList(),
            Criteria = criteria.Select(criterion =>
            {
                var competency = competencies.GetValueOrDefault(criterion.CompetencyId);
                var result = results.GetValueOrDefault(criterion.CompetencyId);
                return new MyResultCriterionDto
                {
                    CompetencyCode = competency?.Code ?? string.Empty,
                    CompetencyName = competency?.Name ?? string.Empty,
                    DomainNumber = competency?.SortOrder ?? 0,
                    DomainName = Regex.Replace(competency?.CategoryName ?? string.Empty, @"^\s*\d+\s*[.)]\s*", string.Empty),
                    TargetLevel = criterion.TargetLevel,
                    AchievedLevel = result?.AchievedLevel,
                    Comment = result?.Feedback,
                    Confirmed = result?.LevelConfirming == true,
                    ConfirmedLevel = result?.ConfirmedLevel,
                };
            }).ToList(),
        };
    }
}
