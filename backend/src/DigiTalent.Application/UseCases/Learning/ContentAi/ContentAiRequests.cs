using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Circulars;
using FluentValidation;

namespace DigiTalent.Application.UseCases.Learning.ContentAi;

/// <summary>
/// Turns a module of the course builder into what the AI is given, with the circular chosen for the scan: the course
/// code gives the domain and the level (F = Cơ bản, I = Trung cấp, A = Nâng cao), the circular says which of its bậc
/// that level covers (Circular 02: 1–2, 3–4, 5–6), module k teaches competency domain.k (or the competency given), and
/// only the requirements of those bậc are sent — never the whole circular.
/// </summary>
public static class ContentAiRequests
{
    /// <summary>Stands for a page without text (an image or an empty page), so the page numbers stay aligned.</summary>
    public const string EmptyPage = "(trang này không có chữ)";

    public const int MaxLessons = 40;

    public static bool HasText(ModuleContentAiRequest request) => request.Lessons.Any(l => l != EmptyPage);
    public const int MaxQuestions = 60;
    public const int MaxTextLength = 60_000;

    public static (ModuleContentAiRequest Request, List<ContentAiCompetencyDto> Competencies) Build(
        ModuleContentAiInput input, CircularFramework framework, IHtmlContentSanitizer sanitizer)
    {
        var code = CourseCodes.Canonical(input.CourseCode).ToUpperInvariant();
        if (code.Length != 4 || code[0] != 'M' || code[1] is < '1' or > '6' || code[2] != '-' || code[3] is not ('F' or 'I' or 'A'))
        {
            throw new BadRequestException(
                "Chỉ gợi ý và kiểm tra được 18 khóa chuẩn (mã M1-F … M6-A).", "courseCode", "COURSE_NOT_STANDARD");
        }

        var domain = code[1] - '0';
        var level = code[3] switch { 'F' => 1, 'I' => 2, _ => 3 };
        if (!framework.HasDomain(domain))
        {
            throw new BadRequestException(
                $"{framework.Name} không có miền {domain}, nên chưa kiểm tra được khóa {code}. Chọn thông tư khác để AI quét.",
                "circularId", "CIRCULAR_DOMAIN_MISSING");
        }
        var bacs = framework.BacsOf(level);
        var competencies = Resolve(input, framework, domain);
        var dtos = competencies.Select(c => ToDto(c, level, bacs)).ToList();

        // Every page keeps its place (page n = the n-th page sent), so the AI's per-page review maps back to the block.
        var lessons = input.Lessons
            .Select(l => string.Join("\n", new[] { l.Title?.Trim(), Squeeze(sanitizer.PlainText(l.Html)) }.Where(s => !string.IsNullOrWhiteSpace(s))))
            .Select(text => text.Length > 0 ? text : EmptyPage)
            .ToList();
        var questions = input.Questions
            .Where(q => !string.IsNullOrWhiteSpace(q.Text))
            .Select(q => new ModuleContentQuestionInput
            {
                Text = q.Text.Trim(),
                Options = q.Options.Where(o => !string.IsNullOrWhiteSpace(o.Text))
                    .Select(o => new ModuleContentOptionInput { Text = o.Text.Trim(), IsCorrect = o.IsCorrect }).ToList(),
            })
            .ToList();

        var request = new ModuleContentAiRequest(
            code, level, CircularFramework.LevelName(level), framework.DomainName(domain),
            string.IsNullOrWhiteSpace(input.ModuleTitle) ? $"Mô-đun {input.ModuleIndex + 1}" : input.ModuleTitle.Trim(),
            competencies, lessons, questions, framework.Name, bacs);
        return (request, dtos);
    }

    /// <summary>Plain text with runs of spaces collapsed (removed tags leave double spaces).</summary>
    private static string Squeeze(string text) =>
        System.Text.RegularExpressions.Regex.Replace(text, @"[ \t]{2,}", " ").Trim();

    /// <summary>
    /// What the AI writes for learners must not carry the requirement ids it was given ("[5.2-b1-1]") or its own page
    /// numbers ("Trang 4: …"); the ids belong in outcomeId / covers only.
    /// </summary>
    public static string Clean(string? text, bool title = false)
    {
        var cleaned = System.Text.RegularExpressions.Regex.Replace(text ?? "", @"\s*[\[(]\s*\d+\.\d+-b\d+-\d+\s*[\])]", "");
        if (title) cleaned = System.Text.RegularExpressions.Regex.Replace(cleaned, @"^\s*trang\s*\d+\s*[:.\-–]\s*", "",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        return cleaned.Trim();
    }

    /// <summary>"3–4" for consecutive bậc, "3, 5" otherwise.</summary>
    public static string BacLabel(IReadOnlyList<int> bacs) =>
        bacs.Count == 0 ? ""
        : bacs.Count > 1 && bacs[^1] - bacs[0] == bacs.Count - 1 ? $"{bacs[0]}–{bacs[^1]}"
        : string.Join(", ", bacs);

    /// <summary>Stable id of one requirement: "{competency}-b{bậc}-{n}".</summary>
    public static string OutcomeId(string competency, int bac, int index) => $"{competency}-b{bac}-{index + 1}";

    private static IReadOnlyList<CircularCompetency> Resolve(ModuleContentAiInput input, CircularFramework framework, int domain)
    {
        if (!string.IsNullOrWhiteSpace(input.CompetencyCode))
        {
            var chosen = framework.Find(input.CompetencyCode)
                         ?? throw new BadRequestException($"Không có năng lực thành phần này trong {framework.Name}.", "competencyCode", "COMPETENCY_UNKNOWN");
            if (chosen.Domain != domain)
            {
                throw new BadRequestException("Năng lực này không thuộc miền của khóa học.", "competencyCode", "COMPETENCY_OTHER_DOMAIN");
            }

            return new[] { chosen };
        }

        // Module k teaches competency domain.k; a module past the domain's competencies is checked against the domain.
        var standard = framework.Find($"{domain}.{input.ModuleIndex + 1}");
        return standard != null ? new[] { standard } : framework.OfDomain(domain);
    }

    private static ContentAiCompetencyDto ToDto(CircularCompetency competency, int level, IReadOnlyList<int> bacs)
    {
        var levels = competency.LevelsFor(bacs);
        return new ContentAiCompetencyDto
        {
            Code = competency.Code,
            Name = competency.Name,
            LevelName = CircularFramework.LevelName(level),
            Bac = BacLabel(bacs),
            Outcomes = levels
                .SelectMany(l => l.Outcomes.Select((text, i) => new ContentAiOutcomeDto { Id = OutcomeId(competency.Code, l.Bac, i), Bac = l.Bac, Text = text }))
                .ToList(),
        };
    }
}

/// <summary>Shared limits of the module sent by the builder.</summary>
public abstract class ModuleContentAiInputValidator<T> : AbstractValidator<T> where T : ModuleContentAiInput
{
    protected ModuleContentAiInputValidator()
    {
        RuleFor(x => x.CourseCode).NotEmpty().WithMessage("Thiếu mã khóa học.");
        RuleFor(x => x.ModuleIndex).GreaterThanOrEqualTo(0);
        RuleFor(x => x.Lessons).Must(l => l.Count <= ContentAiRequests.MaxLessons)
            .WithMessage($"Một mô-đun gửi tối đa {ContentAiRequests.MaxLessons} trang.");
        RuleFor(x => x.Questions).Must(q => q.Count <= ContentAiRequests.MaxQuestions)
            .WithMessage($"Một mô-đun gửi tối đa {ContentAiRequests.MaxQuestions} câu hỏi.");
        RuleFor(x => x).Must(x => x.Lessons.Sum(l => (l.Html?.Length ?? 0) + (l.Title?.Length ?? 0)) + x.Questions.Sum(q => q.Text.Length) <= ContentAiRequests.MaxTextLength)
            .WithName("Lessons").WithMessage("Nội dung mô-đun quá dài để AI đọc một lần.");
    }
}
