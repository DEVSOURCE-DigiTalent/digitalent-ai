using System.Text.Json;
using DigiTalent.Application.UseCases.ReportStudio.SuggestInsight;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace DigiTalent.Infrastructure.AI;

public sealed partial class GeminiService
{
    internal async Task<string?> GenerateReportInsightAsync(string prompt, CancellationToken cancellationToken)
    {
        var (answer, _) = await GenerateJsonAsync(prompt, 2048, cancellationToken);
        if (string.IsNullOrWhiteSpace(answer)) return null;

        using var json = JsonDocument.Parse(TrimCodeFences(answer));
        if (json.RootElement.ValueKind != JsonValueKind.Object ||
            !json.RootElement.TryGetProperty("insight", out var value) || value.ValueKind != JsonValueKind.String)
            return null;
        var insight = value.GetString()?.Trim();
        return insight is { Length: > 0 and <= 1000 } ? insight : null;
    }
}

public sealed class ReportStudioGeminiProvider(
    HttpClient http, IConfiguration config, ILogger<ReportStudioGeminiProvider> logger) : IReportStudioInsightProvider
{
    private readonly GeminiService _client = CreateClient(http, config);

    public bool IsConfigured => _client.IsConfigured;

    public async Task<string?> SuggestAsync(string aggregateSummary, CancellationToken cancellationToken = default)
    {
        if (!IsConfigured) return null;

        var prompt = """
            Soạn nhận xét ngắn bằng tiếng Việt cho quản lý, dựa hoàn toàn trên số liệu tổng hợp bên dưới.
            Viết tối đa ba câu: một quan sát và một đề xuất có thể thực hiện. Không suy đoán nguyên nhân,
            không suy ra năng lực của cá nhân, không nhầm trần đào tạo với chuẩn vị trí.
            Chỉ sử dụng số đã cung cấp. Nếu thiếu dữ liệu, ghi ngắn gọn cần bổ sung dữ liệu gì.
            Trả về JSON thuần {"insight":"..."}.

            """ + aggregateSummary;
        try
        {
            return await _client.GenerateReportInsightAsync(prompt, cancellationToken);
        }
        catch (Exception ex) when (ex is JsonException or HttpRequestException or TaskCanceledException && !cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning("Report Studio insight request failed ({ErrorType}).", ex.GetType().Name);
            return null;
        }
    }

    private static GeminiService CreateClient(HttpClient http, IConfiguration config)
    {
        var reportKey = config["ReportStudio:GeminiApiKey"];
        var reportModel = config["ReportStudio:GeminiModel"];
        var sharedModel = config["Gemini:Model"];
        var fallbackModels = config.GetSection("Gemini:FallbackModels").Get<string[]>() ?? [];
        if (!string.IsNullOrWhiteSpace(reportModel) && !string.IsNullOrWhiteSpace(sharedModel))
            fallbackModels = [sharedModel, .. fallbackModels];

        var settings = new Dictionary<string, string?>
        {
            ["Gemini:ApiKey"] = string.IsNullOrWhiteSpace(reportKey) ? GeminiService.ResolveApiKey(config) : reportKey,
            ["Gemini:Model"] = string.IsNullOrWhiteSpace(reportModel) ? sharedModel : reportModel,
        };
        for (var i = 0; i < fallbackModels.Length; i++)
            settings[$"Gemini:FallbackModels:{i}"] = fallbackModels[i];

        using var reportConfig = new ConfigurationManager();
        reportConfig.AddInMemoryCollection(settings);
        // Provider response bodies may echo report data. The report client logs only sanitized failures.
        return new GeminiService(http, reportConfig, NullLogger<GeminiService>.Instance);
    }
}
