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
    // Share the application's Gemini configuration while keeping report responses out of logs.
    private readonly GeminiService _client = new(http, config, NullLogger<GeminiService>.Instance);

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
}
