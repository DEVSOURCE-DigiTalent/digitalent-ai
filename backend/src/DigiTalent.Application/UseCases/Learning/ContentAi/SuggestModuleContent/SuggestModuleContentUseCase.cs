using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;

namespace DigiTalent.Application.UseCases.Learning.ContentAi;

/// <summary>
/// "Gợi ý bằng AI" in the course builder (admin catalog draft or company R&amp;D draft): Gemini drafts lesson pages
/// and review questions for the module from the requirements of its competency at the course level (chosen circular).
/// Nothing is saved — the author adds what they keep.
/// </summary>
public class SuggestModuleContentUseCase : IUseCase<SuggestModuleContentUseCaseInput, ModuleContentSuggestionOutput>
{
    private readonly IGeminiService _gemini;
    private readonly IContentAiCircularSource _circulars;
    private readonly IHtmlContentSanitizer _sanitizer;
    private readonly ContentAiAccess _access;

    public SuggestModuleContentUseCase(IGeminiService gemini, IContentAiCircularSource circulars, IHtmlContentSanitizer sanitizer, ContentAiAccess access)
    {
        _access = access;
        _gemini = gemini;
        _circulars = circulars;
        _sanitizer = sanitizer;
    }

    public async Task<ModuleContentSuggestionOutput> ExecuteAsync(SuggestModuleContentUseCaseInput input)
    {
        await _access.EnsureAsync();
        if (!_gemini.IsConfigured)
        {
            throw new BadRequestException("Chưa cấu hình khóa AI (Gemini).", "ai", "AI_NOT_CONFIGURED");
        }

        var framework = await _circulars.ResolveAsync(input.CircularId);
        var (request, competencies) = ContentAiRequests.Build(input, framework, _sanitizer);
        var result = await _gemini.SuggestModuleContentAsync(request)
                     ?? throw new BadRequestException("AI chưa trả lời được, thử lại sau ít phút.", "ai", "AI_UNAVAILABLE");

        result.Circular = ContentAiCircularDto.From(framework);
        result.Competencies = competencies;
        result.Lessons = result.Lessons
            .Select(l => SuggestionCleaner.Lesson(l, _sanitizer))
            .OfType<SuggestedLessonDto>()
            .ToList();
        var known = SuggestionCleaner.Outcomes(competencies);
        result.Questions = result.Questions.Select(q => SuggestionCleaner.Question(q, known)).ToList();

        return result;
    }
}
