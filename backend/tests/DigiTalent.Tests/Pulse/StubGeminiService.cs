using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Application.UseCases.TrialProgram;

namespace DigiTalent.Tests.Pulse;

/// <summary>AI giả cho test: bài cuối khóa chấm bằng từ khóa.</summary>
internal sealed class StubGeminiService : IGeminiService
{
    public bool IsConfigured { get; init; } = true;

    public Task<PulseAiHintDto> EvaluateEvidenceAsync(
        string evidenceText,
        string finalPrompt,
        IReadOnlyList<string> criteria,
        IReadOnlyList<ProctoringEventInfo>? proctoringEvents = null,
        string? courseContent = null,
        string? domainName = null,
        int? tier = null,
        IReadOnlyList<PulseCriterionDto>? rubric = null,
        bool streamResponse = false,
        CancellationToken cancellationToken = default)
    {
        var domainNumber = PulseEssayRubric.ResolveDomainNumber(null, domainName);
        return Task.FromResult(PulseRules.AiHint(evidenceText, finalPrompt, rubric, domainNumber, tier));
    }
}
