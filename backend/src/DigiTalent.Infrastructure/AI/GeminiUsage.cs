using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Infrastructure.AI;

/// <summary>The token counters of one Gemini answer (<c>usageMetadata</c>).</summary>
public sealed record GeminiTokenUsage(int PromptTokens, int OutputTokens, int ThoughtsTokens, int TotalTokens);

/// <summary>
/// One log line per Gemini call with its token usage, so the real cost of each feature can be added up from the logs
/// instead of guessed. The line carries counters only: never the prompt or the answer.
/// </summary>
public static class GeminiUsage
{
    /// <summary>Reads <c>usageMetadata</c> from a GenerateContentResponse (a streamed chunk too); null when it carries none.</summary>
    public static GeminiTokenUsage? Read(JsonNode? response)
    {
        if (response is not JsonObject root || root["usageMetadata"] is not JsonObject usage)
        {
            return null;
        }

        var prompt = Counter(usage, "promptTokenCount");
        var output = Counter(usage, "candidatesTokenCount");
        var thoughts = Counter(usage, "thoughtsTokenCount");
        var total = Counter(usage, "totalTokenCount");
        if (prompt == null && output == null && total == null)
        {
            return null;
        }

        return new GeminiTokenUsage(prompt ?? 0, output ?? 0, thoughts ?? 0, total ?? (prompt ?? 0) + (output ?? 0) + (thoughts ?? 0));
    }

    public static void Log(ILogger logger, string feature, string model, GeminiTokenUsage? usage, TimeSpan elapsed)
    {
        if (usage == null)
        {
            logger.LogInformation("Gemini usage feature={Feature} model={Model} tokens=unknown elapsedMs={ElapsedMs}",
                feature, model, (long)elapsed.TotalMilliseconds);
            return;
        }

        logger.LogInformation(
            "Gemini usage feature={Feature} model={Model} promptTokens={PromptTokens} outputTokens={OutputTokens} thoughtsTokens={ThoughtsTokens} totalTokens={TotalTokens} elapsedMs={ElapsedMs}",
            feature, model, usage.PromptTokens, usage.OutputTokens, usage.ThoughtsTokens, usage.TotalTokens, (long)elapsed.TotalMilliseconds);
    }

    private static int? Counter(JsonObject usage, string name) =>
        usage[name] is JsonValue value && value.TryGetValue<int>(out var number) ? number : null;
}
