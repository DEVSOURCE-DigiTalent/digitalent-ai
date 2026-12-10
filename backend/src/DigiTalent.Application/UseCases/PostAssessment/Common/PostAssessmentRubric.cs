using System.Text.Json;
using System.Text.Json.Serialization;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>Rubric of a criterion: what each level looks like in the work, plus a note for the reviewer.</summary>
public sealed class PostAssessmentRubricDto
{
    public List<PostAssessmentRubricLevelDto> Levels { get; set; } = new();
    public string? Guidance { get; set; }
}

public sealed class PostAssessmentRubricLevelDto
{
    /// <summary>1 Cơ bản, 2 Trung cấp, 3 Nâng cao.</summary>
    public int Level { get; set; }
    public string Description { get; set; } = string.Empty;
}

/// <summary>Reads and writes post_assessment_criteria.rubric (jsonb).</summary>
public static class PostAssessmentRubric
{
    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    /// <summary>Trims the texts, drops empty levels, sorts by level: two equal rubrics give the same JSON.</summary>
    public static PostAssessmentRubricDto Normalize(PostAssessmentRubricDto? rubric)
    {
        var levels = (rubric?.Levels ?? new List<PostAssessmentRubricLevelDto>())
            .Select(l => new PostAssessmentRubricLevelDto { Level = l.Level, Description = (l.Description ?? string.Empty).Trim() })
            .Where(l => l.Description.Length > 0)
            .OrderBy(l => l.Level)
            .ToList();
        var guidance = rubric?.Guidance?.Trim();
        return new PostAssessmentRubricDto { Levels = levels, Guidance = string.IsNullOrEmpty(guidance) ? null : guidance };
    }

    public static string Serialize(PostAssessmentRubricDto? rubric) => JsonSerializer.Serialize(Normalize(rubric), Json);

    public static PostAssessmentRubricDto Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return new PostAssessmentRubricDto();
        }
        try
        {
            return Normalize(JsonSerializer.Deserialize<PostAssessmentRubricDto>(json, Json));
        }
        catch (JsonException)
        {
            return new PostAssessmentRubricDto();
        }
    }
}
