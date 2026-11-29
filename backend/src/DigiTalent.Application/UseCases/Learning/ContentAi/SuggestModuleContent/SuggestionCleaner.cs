using DigiTalent.Application.Common.Interfaces;

namespace DigiTalent.Application.UseCases.Learning.ContentAi;

/// <summary>
/// What the builder receives from an AI suggestion, whole or streamed: HTML through the TEXT block sanitizer, page
/// numbers and requirement ids out of the texts, an outcome id kept only when it is one of the module's requirements.
/// </summary>
internal static class SuggestionCleaner
{
    /// <summary>The page, or null when nothing readable is left once cleaned.</summary>
    public static SuggestedLessonDto? Lesson(SuggestedLessonDto lesson, IHtmlContentSanitizer sanitizer)
    {
        var cleaned = new SuggestedLessonDto
        {
            Title = ContentAiRequests.Clean(lesson.Title, title: true),
            Html = ContentAiRequests.Clean(sanitizer.Sanitize(lesson.Html)),
        };
        return sanitizer.PlainText(cleaned.Html).Trim().Length > 0 ? cleaned : null;
    }

    public static SuggestedQuestionDto Question(SuggestedQuestionDto question, IReadOnlySet<string> knownOutcomes)
    {
        question.Text = ContentAiRequests.Clean(question.Text);
        question.Explanation = question.Explanation is null ? null : ContentAiRequests.Clean(question.Explanation);
        foreach (var option in question.Options) option.Text = ContentAiRequests.Clean(option.Text);
        if (question.OutcomeId != null && !knownOutcomes.Contains(question.OutcomeId)) question.OutcomeId = null;
        return question;
    }

    public static IReadOnlySet<string> Outcomes(IEnumerable<ContentAiCompetencyDto> competencies) =>
        competencies.SelectMany(c => c.Outcomes).Select(o => o.Id).ToHashSet();
}
