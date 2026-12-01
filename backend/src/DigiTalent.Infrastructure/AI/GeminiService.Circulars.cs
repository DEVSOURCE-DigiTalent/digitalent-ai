using System.Text.Json;
using System.Text.Json.Serialization;
using DigiTalent.Application.UseCases.Platform.Circulars;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Infrastructure.AI;

/// <summary>
/// "Nhập từ file Word" (PA-19): Gemini reads a circular's text into the framework template — first the outline, then each
/// domain with every level and requirement copied word for word (a legal text: never summarised or rephrased). The whole
/// text is sent each time (the domains are not cut out of it: headings vary from one circular to another).
/// </summary>
public sealed partial class GeminiService
{
    private static readonly JsonSerializerOptions CircularJson = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = true,
        NumberHandling = JsonNumberHandling.AllowReadingFromString,
    };

    private const string CircularRole =
        "Bạn là chuyên viên pháp chế, đọc văn bản quy phạm pháp luật Việt Nam quy định một khung năng lực "
        + "(ví dụ Thông tư 02/2025/TT-BGDĐT quy định Khung năng lực số cho người học). ";

    private const string Verbatim =
        "Chỉ lấy những gì có trong văn bản. CHÉP NGUYÊN VĂN câu chữ (giữ dấu tiếng Việt), không tóm tắt, không diễn đạt lại, "
        + "không gộp hay tách ý, không thêm ý không có trong văn bản; bỏ ký hiệu đầu dòng (-, •, a), 1.).";

    public async Task<CircularOutline?> ReadOutlineAsync(string text, CancellationToken cancellationToken = default)
    {
        if (!IsConfigured) return null;
        var prompt = CircularRole
            + "Từ VĂN BẢN dưới đây hãy lấy:\n"
            + "- documentNumber: số hiệu văn bản (ví dụ \"02/2025/TT-BGDĐT\"); title: trích yếu (ví dụ \"Quy định Khung năng lực số cho người học\"); "
            + "issuer: cơ quan ban hành; issuedOn, effectiveOn: ngày ban hành, ngày có hiệu lực dạng yyyy-mm-dd (không ghi thì null).\n"
            + "- domains: các miền / nhóm năng lực theo đúng thứ tự trong văn bản, đánh số 1, 2, 3…; mỗi miền: number, name (nguyên văn), "
            + "overview (đoạn giới thiệu chung của miền, nếu có), description (đoạn mô tả miền, nếu có), "
            + "competencies: các năng lực thành phần của miền, mỗi năng lực: code (\"số miền.thứ tự\", ví dụ 1.1, 1.2), name (nguyên văn).\n"
            + "- note: một câu nói văn bản có những bậc / trình độ nào (ví dụ \"8 bậc: Cơ bản 1–2, Trung cấp 3–4, Nâng cao 5–6, Chuyên sâu 7–8\").\n"
            + Verbatim + "\n"
            + "Trả JSON thuần (không markdown): {\"documentNumber\":\"…\",\"title\":\"…\",\"issuer\":\"…\",\"issuedOn\":\"2025-01-24\",\"effectiveOn\":\"2025-03-11\","
            + "\"note\":\"…\",\"domains\":[{\"number\":1,\"name\":\"…\",\"overview\":\"…\",\"description\":\"…\",\"competencies\":[{\"code\":\"1.1\",\"name\":\"…\"}]}]}\n\n"
            + Document(text);

        try
        {
            var (answer, _) = await GenerateJsonAsync(prompt, 16_384, cancellationToken);
            return string.IsNullOrWhiteSpace(answer) ? null : JsonSerializer.Deserialize<CircularOutline>(TrimCodeFences(answer), CircularJson);
        }
        catch (Exception ex) when (ex is JsonException or HttpRequestException or TaskCanceledException && !cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning(ex, "Gemini circular outline failed.");
            return null;
        }
    }

    public async Task<List<CircularCompetencyContent>?> ReadDomainAsync(string text, CircularOutlineDomain domain, CancellationToken cancellationToken = default)
    {
        if (!IsConfigured) return null;
        var names = string.Join("\n", domain.Competencies.Select(c => $"  {c.Code} {c.Name}"));
        var prompt = CircularRole
            + $"Từ VĂN BẢN dưới đây hãy chép đầy đủ miền {domain.Number} \"{domain.Name}\", gồm các năng lực thành phần:\n{names}\n"
            + LevelRules + "\n"
            + "Trả JSON thuần (không markdown): {\"competencies\":[" + CompetencyShape + "]}, đủ các năng lực trên, theo thứ tự trên.\n\n"
            + Document(text);

        try
        {
            var (answer, _) = await GenerateJsonAsync(prompt, 32_768, cancellationToken);
            if (string.IsNullOrWhiteSpace(answer)) return null;
            return JsonSerializer.Deserialize<DomainAnswer>(TrimCodeFences(answer), CircularJson)?.Competencies?.Where(c => c != null).ToList();
        }
        catch (Exception ex) when (ex is JsonException or HttpRequestException or TaskCanceledException && !cancellationToken.IsCancellationRequested)
        {
            // Usually a long domain cut off at the output limit: the caller reads it one competency at a time.
            _logger.LogWarning(ex, "Gemini circular domain {Domain} failed.", domain.Number);
            return null;
        }
    }

    public async Task<CircularCompetencyContent?> ReadCompetencyAsync(string text, CircularOutlineDomain domain, CircularOutlineCompetency competency,
        CancellationToken cancellationToken = default)
    {
        if (!IsConfigured) return null;
        var prompt = CircularRole
            + $"Từ VĂN BẢN dưới đây hãy chép đầy đủ năng lực thành phần {competency.Code} \"{competency.Name}\" của miền {domain.Number} \"{domain.Name}\".\n"
            + LevelRules + "\n"
            + "Trả JSON thuần (không markdown): " + CompetencyShape + "\n\n"
            + Document(text);

        try
        {
            var (answer, _) = await GenerateJsonAsync(prompt, 16_384, cancellationToken);
            if (string.IsNullOrWhiteSpace(answer)) return null;
            using var json = JsonDocument.Parse(TrimCodeFences(answer));
            var root = json.RootElement.ValueKind == JsonValueKind.Object && json.RootElement.TryGetProperty("competency", out var inner) ? inner : json.RootElement;
            return root.Deserialize<CircularCompetencyContent>(CircularJson);
        }
        catch (Exception ex) when (ex is JsonException or HttpRequestException or TaskCanceledException && !cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning(ex, "Gemini circular competency {Competency} failed.", competency.Code);
            return null;
        }
    }

    private const string LevelRules =
        "Với mỗi năng lực: code, name, description (đoạn mô tả năng lực, nguyên văn), levels: mỗi bậc (mức độ thông thạo) một mục gồm "
        + "bac (số bậc, ví dụ 1…8), tier (tên trình độ của bậc, ví dụ Cơ bản, Trung cấp, Nâng cao, Chuyên sâu), "
        + "context (câu dẫn trước các yêu cầu của bậc, ví dụ \"Ở trình độ cơ bản và có hướng dẫn, người học có thể:\"), "
        + "outcomes (từng yêu cầu cần đạt của bậc, mỗi yêu cầu một chuỗi). " + Verbatim;

    private const string CompetencyShape =
        "{\"code\":\"1.1\",\"name\":\"…\",\"description\":\"…\",\"levels\":[{\"bac\":1,\"tier\":\"Cơ bản\",\"context\":\"…\",\"outcomes\":[\"…\",\"…\"]}]}";

    private static string Document(string text) => "VĂN BẢN:\n<<<\n" + text + "\n>>>";

    private sealed class DomainAnswer
    {
        public List<CircularCompetencyContent>? Competencies { get; set; }
    }
}
