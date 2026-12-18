using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>Points earned and points possible for one competency of the campaign.</summary>
public sealed record CriterionPoints(decimal Earned, decimal Max)
{
    /// <summary>Share of the points, 0–100, two decimals; null when nothing on the paper measures it.</summary>
    public decimal? Percent => Max <= 0 ? null : GradingMath.Percent(Earned, Max);
}

/// <summary>
/// The arithmetic of a grade (spec §8 R18, §9, §14): the total is the machine's points for the multiple-choice blocks plus
/// the grader's points for every score line, over the points of the whole paper. Pure: the use cases and the tests share it.
/// </summary>
public static class GradingMath
{
    public static decimal Percent(decimal earned, decimal max) =>
        max <= 0 ? 0 : Math.Round(Math.Clamp(earned, 0, max) * 100m / max, 2, MidpointRounding.AwayFromZero);

    /// <summary>Points a person gives: at most two decimals (numeric(5,2)), from 0 to the line's maximum.</summary>
    public static bool IsValidPoints(decimal points, decimal max) =>
        points >= 0 && points <= max && decimal.Round(points, 2) == points;

    /// <summary>Points of the whole paper.</summary>
    public static decimal TotalOf(IEnumerable<PaperSection> sections) => sections.Sum(PaperBlocks.PointsOf);

    /// <summary>The machine's points (multiple choice) plus the grader's points given so far.</summary>
    public static decimal EarnedOf(IEnumerable<TaskSectionResponse> responses, IReadOnlyDictionary<Guid, decimal> rubricPoints) =>
        responses.Sum(r => r.AutoPoints ?? 0) + rubricPoints.Values.Sum();

    public static decimal OverallOf(IReadOnlyList<PaperSection> sections, IEnumerable<TaskSectionResponse> responses,
        IReadOnlyDictionary<Guid, decimal> rubricPoints) =>
        Percent(EarnedOf(responses, rubricPoints), TotalOf(sections));

    /// <summary>
    /// Points per competency: each question and each score line measures one criterion of the campaign. A question counts
    /// its points when answered right; a score line counts what the grader gave (nothing yet = 0).
    /// </summary>
    public static Dictionary<Guid, CriterionPoints> ByCompetency(IReadOnlyList<PaperSection> sections,
        IEnumerable<TaskChoiceAnswer> choices, IReadOnlyDictionary<Guid, decimal> rubricPoints)
    {
        var picked = choices.ToDictionary(c => c.QuestionId);
        var result = new Dictionary<Guid, CriterionPoints>();
        void Add(Guid? competencyId, decimal earned, decimal max)
        {
            if (competencyId is not { } id)
            {
                return;
            }
            var before = result.GetValueOrDefault(id) ?? new CriterionPoints(0, 0);
            result[id] = new CriterionPoints(before.Earned + earned, before.Max + max);
        }
        foreach (var section in sections)
        {
            if (section.Kind == PostAssessments.SectionKind.MultipleChoice)
            {
                foreach (var question in section.Questions)
                {
                    Add(question.CompetencyId, picked.TryGetValue(question.Id, out var answer) && answer.IsCorrect ? question.Points : 0,
                        question.Points);
                }
                continue;
            }
            foreach (var item in section.RubricItems)
            {
                Add(item.CompetencyId, rubricPoints.GetValueOrDefault(item.Id), item.MaxPoints);
            }
        }
        return result;
    }

    /// <summary>
    /// A starting point for the grader: the expected level when the criterion's points reach the pass mark, one level
    /// below otherwise. Only shown; the grader decides (Q4).
    /// </summary>
    public static short SuggestedLevel(short targetLevel, decimal? percent, int passPercent) =>
        percent is not { } value ? targetLevel : value >= passPercent ? targetLevel : (short)Math.Max(0, targetLevel - 1);

    /// <summary>The level suggested for a domain: the lowest level reached by its criteria (spec §9).</summary>
    public static short? SuggestedDomainLevel(IEnumerable<short?> criterionLevels)
    {
        var levels = criterionLevels.ToList();
        return levels.Count == 0 || levels.Any(l => l == null) ? null : levels.Min();
    }

    /// <summary>
    /// The level an evidence confirms for a criterion passed: what the grader saw, never above the level they settled
    /// for its domain.
    /// </summary>
    public static short EvidenceLevel(short achieved, short? domainLevel) =>
        domainLevel is { } domain ? Math.Min(achieved, domain) : achieved;
}
