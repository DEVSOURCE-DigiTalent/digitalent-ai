using System.Text.Json;
using System.Text.Json.Serialization;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>practical_task_sections.settings (jsonb): reads, writes and completes what a block's kind needs.</summary>
public static class PaperSettings
{
    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public const string InvalidCode = "SECTION_SETTINGS_INVALID";

    public static PaperSettingsDto Default(string kind) => Normalize(kind, null);

    /// <summary>Keeps the fields the kind uses, fills the missing ones, refuses values that make no sense.</summary>
    public static PaperSettingsDto Normalize(string kind, PaperSettingsDto? input)
    {
        var modes = PostAssessments.AnswerMode.AllowedFor(kind);
        var mode = input?.AnswerMode ?? modes[0];
        if (!modes.Contains(mode))
        {
            throw Invalid("Cách trả lời không hợp với loại khối này.");
        }

        switch (mode)
        {
            case PostAssessments.AnswerMode.File:
            {
                var types = (input?.DocumentTypes ?? AssessmentFileRules.DefaultDocumentTypes.ToList()).Distinct().ToList();
                if (types.Count == 0 || types.Any(t => !AssessmentFileRules.DocumentTypes.Contains(t)))
                {
                    throw Invalid("Chọn ít nhất một loại file được nhận.");
                }
                return new PaperSettingsDto
                {
                    AnswerMode = mode,
                    DocumentTypes = AssessmentFileRules.DocumentTypes.Where(types.Contains).ToList(),
                    MaxFiles = InRange(input?.MaxFiles ?? PostAssessments.DefaultMaxFiles, PostAssessments.MaxFiles,
                        $"Số file từ 1 đến {PostAssessments.MaxFiles}."),
                };
            }
            case PostAssessments.AnswerMode.Video:
            {
                // A scenario is answered to the camera; only a presentation may show the screen.
                var source = kind == PostAssessments.SectionKind.VideoPresentation
                    ? input?.Source ?? PostAssessments.RecordingSource.Camera
                    : PostAssessments.RecordingSource.Camera;
                if (!PostAssessments.RecordingSource.All.Contains(source))
                {
                    throw Invalid("Chọn quay camera, màn hình hoặc cả hai.");
                }
                return new PaperSettingsDto
                {
                    AnswerMode = mode,
                    Source = source,
                    MaxMinutes = Minutes(input, PostAssessments.DefaultVideoMinutes),
                    AllowUpload = input?.AllowUpload ?? true,
                };
            }
            case PostAssessments.AnswerMode.Audio:
                return new PaperSettingsDto
                {
                    AnswerMode = mode,
                    MaxMinutes = Minutes(input, PostAssessments.DefaultAudioMinutes),
                    AllowUpload = input?.AllowUpload ?? true,
                };
            default:
                return new PaperSettingsDto { AnswerMode = mode };
        }
    }

    public static string Serialize(PaperSettingsDto settings) => JsonSerializer.Serialize(settings, Json);

    public static PaperSettingsDto Parse(string kind, string json)
    {
        try
        {
            return Normalize(kind, JsonSerializer.Deserialize<PaperSettingsDto>(json, Json));
        }
        catch (Exception ex) when (ex is JsonException or BadRequestException)
        {
            return Default(kind);
        }
    }

    /// <summary>The recordings one take is made of.</summary>
    public static IReadOnlyList<string> TracksOf(PaperSettingsDto settings) => settings.AnswerMode switch
    {
        PostAssessments.AnswerMode.Audio => new[] { PostAssessments.AnswerFileKind.Audio },
        PostAssessments.AnswerMode.Video => settings.Source switch
        {
            PostAssessments.RecordingSource.Screen => new[] { PostAssessments.AnswerFileKind.Screen },
            PostAssessments.RecordingSource.Both => new[] { PostAssessments.AnswerFileKind.Camera, PostAssessments.AnswerFileKind.Screen },
            _ => new[] { PostAssessments.AnswerFileKind.Camera },
        },
        _ => Array.Empty<string>(),
    };

    private static int Minutes(PaperSettingsDto? input, int fallback) =>
        InRange(input?.MaxMinutes ?? fallback, PostAssessments.MaxRecordingMinutes,
            $"Thời lượng từ 1 đến {PostAssessments.MaxRecordingMinutes} phút.");

    private static int InRange(int value, int max, string message) => value >= 1 && value <= max ? value : throw Invalid(message);

    private static BadRequestException Invalid(string message) => new(message, "settings", InvalidCode);
}

/// <summary>practical_task_questions.options (jsonb).</summary>
public static class PaperOptions
{
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    public static string Serialize(IEnumerable<PaperOptionDto> options) =>
        JsonSerializer.Serialize(options.Select(o => new { o.Id, o.Text, IsCorrect = o.IsCorrect == true }), Json);

    public static List<PaperOptionDto> Parse(string json)
    {
        try
        {
            return JsonSerializer.Deserialize<List<PaperOptionDto>>(json, Json) ?? new List<PaperOptionDto>();
        }
        catch (JsonException)
        {
            return new List<PaperOptionDto>();
        }
    }
}
