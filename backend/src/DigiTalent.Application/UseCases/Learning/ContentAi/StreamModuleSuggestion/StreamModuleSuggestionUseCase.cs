using System.Runtime.CompilerServices;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;

namespace DigiTalent.Application.UseCases.Learning.ContentAi;

/// <summary>
/// "Gợi ý bằng AI" streamed (POST /content-ai/module/suggest/stream): the same suggestion as
/// <see cref="SuggestModuleContentUseCase"/>, but each lesson page and question reaches the builder as soon as the AI
/// has written it, cleaned the same way, so the author watches the module being written instead of waiting a minute.
/// Access and key are checked before anything is sent; nothing is saved.
/// </summary>
public class StreamModuleSuggestionUseCase : IUseCase<StreamModuleSuggestionUseCaseInput, ModuleSuggestionStream>
{
    private readonly IGeminiService _gemini;
    private readonly IContentAiCircularSource _circulars;
    private readonly IHtmlContentSanitizer _sanitizer;
    private readonly ContentAiAccess _access;

    public StreamModuleSuggestionUseCase(IGeminiService gemini, IContentAiCircularSource circulars, IHtmlContentSanitizer sanitizer, ContentAiAccess access)
    {
        _gemini = gemini;
        _circulars = circulars;
        _sanitizer = sanitizer;
        _access = access;
    }

    public async Task<ModuleSuggestionStream> ExecuteAsync(StreamModuleSuggestionUseCaseInput input)
    {
        await _access.EnsureAsync();
        if (!_gemini.IsConfigured)
        {
            throw new BadRequestException("Chưa cấu hình khóa AI (Gemini).", "ai", "AI_NOT_CONFIGURED");
        }

        var framework = await _circulars.ResolveAsync(input.CircularId);
        var (request, competencies) = ContentAiRequests.Build(input, framework, _sanitizer);
        return new ModuleSuggestionStream
        {
            Circular = ContentAiCircularDto.From(framework),
            Competencies = competencies,
            Pieces = CleanAsync(_gemini.StreamModuleContentAsync(request), SuggestionCleaner.Outcomes(competencies)),
        };
    }

    /// <summary>Cleaned pieces, numbered again after the empty pages are dropped.</summary>
    private async IAsyncEnumerable<ModuleSuggestionPiece> CleanAsync(
        IAsyncEnumerable<ModuleSuggestionPiece> pieces,
        IReadOnlySet<string> knownOutcomes,
        [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        var lessons = 0;
        var questions = 0;
        await foreach (var piece in pieces.WithCancellation(cancellationToken))
        {
            if (piece.Kind == ModuleSuggestionPieceKind.Lesson && piece.Lesson != null)
            {
                var lesson = SuggestionCleaner.Lesson(piece.Lesson, _sanitizer);
                if (lesson == null) continue;
                yield return new ModuleSuggestionPiece { Kind = piece.Kind, Index = lessons++, Lesson = lesson };
            }
            else if (piece.Kind == ModuleSuggestionPieceKind.Question && piece.Question != null)
            {
                yield return new ModuleSuggestionPiece
                {
                    Kind = piece.Kind, Index = questions++, Question = SuggestionCleaner.Question(piece.Question, knownOutcomes),
                };
            }
            else if (piece.Kind == ModuleSuggestionPieceKind.Note)
            {
                yield return new ModuleSuggestionPiece
                {
                    Kind = piece.Kind, Note = piece.Note is null ? null : ContentAiRequests.Clean(piece.Note), Model = piece.Model,
                };
            }
        }
    }
}
